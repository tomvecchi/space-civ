import { describe, expect, it } from 'vitest';
import planetsAsset from '../../public/data/planets.json';
import moonsAsset from '../../public/data/moons.json';
import syntheticAsset from '../../public/data/synthetic-bodies.json';
import epochAsset from '../../public/data/epoch.json';
import type { CelestialObject } from './CelestialObject';
import { AU_KM, sunDirectionFrom, type Vector3AU } from '../orbital-mechanics/coordinates';
import { computePosition } from '../orbital-mechanics/kepler';
import { orbitalPeriodDays } from '../orbital-mechanics/elements';
import { eclipticToEquatorial, orbitNormal } from '../orbital-mechanics/orientation';
import { expandSyntheticBodies, type SyntheticBodySource } from './syntheticBodies';
import { HABITAT_FAMILY } from './habitatCatalog';

/**
 * The synthetic bodies, expanded from the shipped parametric asset exactly as the client expands
 * them on load — so these test the objects the map actually draws, not a description of them.
 *
 * Worth pinning because the resolver solves each sun-synchronous member's inclination from the J2
 * precession relation in the parent's **equatorial** frame and then rotates it into the **ecliptic**
 * frame the app stores elements in, and places each Lagrange swarm by rotating an orbit rather than
 * advancing along it. A sign slip, a swapped argument or a missed obliquity rotation anywhere in
 * that chain still produces bodies that load, render and validate perfectly — just in orbits that
 * aren't sun-synchronous, aren't lit, or aren't where they claim to be. Nothing else notices.
 *
 * The physical constants are restated here rather than imported on purpose: a test that reads the
 * same table the code did would confirm the arithmetic and miss a wrong number.
 */

const planets = planetsAsset as unknown as CelestialObject[];
const moons = moonsAsset as unknown as CelestialObject[];
const epochJD = (epochAsset as { epochJD: number }).epochJD;
const bodies = expandSyntheticBodies(
  syntheticAsset as unknown as SyntheticBodySource[],
  [...planets, ...moons],
  epochJD,
);

const DATACENTER_ID_PREFIX = 'synthetic-earth-sso-datacenter';
/** Earth's 6371 km radius plus the 700–2800 km altitude band the source asks for. */
const INNER_RADIUS_KM = 7071;
const OUTER_RADIUS_KM = 9171;

/** Earth, independently of data-pipeline/planets.ts — see the note above. */
const EARTH_RADIUS_KM = 6371;
const EARTH_GM_KM3_S2 = 398600.4418;
const EARTH_J2 = 1.08263e-3;
const EARTH_J2_REFERENCE_RADIUS_KM = 6378.137;
/** One turn per tropical year, °/day — the rate a sun-synchronous node must precess at. */
const SUN_SYNCHRONOUS_DRIFT_DEG_DAY = 360 / 365.2422;

const length = (v: Vector3AU) => Math.hypot(v.x, v.y, v.z);
const dot = (a: Vector3AU, b: Vector3AU) => a.x * b.x + a.y * b.y + a.z * b.z;

/** Recovers the inclination measured from Earth's equator — where a sun-synchronous orbit is defined — from the ecliptic elements the asset stores. */
function equatorialInclinationDeg(body: CelestialObject): number {
  const normal = eclipticToEquatorial(orbitNormal(body.elements.iDeg, body.elements.omDeg));
  return (Math.acos(normal.z) * 180) / Math.PI;
}

/** How fast J2 would drag this orbit's node round, °/day. */
function nodalDriftDegPerDay(radiusKm: number, inclinationEquatorialDeg: number): number {
  const meanMotionRadS = Math.sqrt(EARTH_GM_KM3_S2 / radiusKm ** 3);
  const radPerSecond =
    -1.5 *
    EARTH_J2 *
    (EARTH_J2_REFERENCE_RADIUS_KM / radiusKm) ** 2 *
    meanMotionRadS *
    Math.cos((inclinationEquatorialDeg * Math.PI) / 180);
  return (radPerSecond * 86_400 * 180) / Math.PI;
}

describe('sun-synchronous datacenter constellation', () => {
  const members = bodies.filter((body) => body.id.startsWith(DATACENTER_ID_PREFIX));

  it('expands to the full constellation, with unique ids', () => {
    expect(members).toHaveLength(500);
    expect(new Set(members.map((member) => member.id)).size).toBe(members.length);
    expect(new Set(members.map((member) => member.name)).size).toBe(members.length);
  });

  it('gives every member the identical habitat record', () => {
    const [first, ...rest] = members;
    expect(first.authoredHabitat?.type).toBe('solarDatacenter');
    for (const member of rest) expect(member.authoredHabitat).toEqual(first.authoredHabitat);
  });

  it('puts every member in a circular orbit inside the stated altitude band', () => {
    for (const member of members) {
      expect(member.parentId).toBe('earth');
      expect(member.elements.e).toBe(0);
      // e = 0, so the distance from the parent is the semi-major axis at every point in the orbit.
      const radiusKm = length(computePosition(member.elements, epochJD)) * AU_KM;
      expect(radiusKm, member.id).toBeGreaterThanOrEqual(INNER_RADIUS_KM - 1e-6);
      expect(radiusKm, member.id).toBeLessThanOrEqual(OUTER_RADIUS_KM + 1e-6);
    }
    // ...and the band is actually spanned, rather than everything piling up at one radius.
    const radii = members.map((member) => length(computePosition(member.elements, epochJD)) * AU_KM);
    expect(Math.min(...radii)).toBeCloseTo(INNER_RADIUS_KM, 3);
    expect(Math.max(...radii)).toBeCloseTo(OUTER_RADIUS_KM, 3);
  });

  /**
   * The defining property, checked directly: J2 has to drag each orbit's node round exactly once
   * per year, or it is not sun-synchronous at all.
   *
   * This is the test that actually validates the frame handling. It recovers the equatorial
   * inclination back out of the stored ecliptic elements and feeds it to the precession relation
   * independently — so a missed obliquity rotation, a swapped atan2, or a wrong J2 all surface as a
   * drift that isn't a year.
   */
  it('puts every member in a genuinely sun-synchronous orbit', () => {
    for (const member of members) {
      const radiusKm = member.elements.a * AU_KM;
      const drift = nodalDriftDegPerDay(radiusKm, equatorialInclinationDeg(member));
      expect(drift, member.id).toBeCloseTo(SUN_SYNCHRONOUS_DRIFT_DEG_DAY, 4);
    }
  });

  /**
   * Sun-synchrony fixes the inclination for a given altitude, so a constellation spread across a
   * band is spread across planes too — 98.2° at the bottom, 110.6° at the top, all retrograde.
   * These are emphatically not coplanar, which is exactly why it doesn't look like a flat ring.
   */
  it('gives each altitude its own inclination, steepening with height', () => {
    const byRadius = [...members].sort((a, b) => a.elements.a - b.elements.a);
    const inclinations = byRadius.map(equatorialInclinationDeg);

    expect(inclinations[0]).toBeCloseTo(98.16, 1);
    expect(inclinations[inclinations.length - 1]).toBeCloseTo(110.65, 1);
    // Retrograde throughout, and monotonically steeper with altitude.
    for (let index = 0; index < inclinations.length; index++) {
      expect(inclinations[index], byRadius[index].id).toBeGreaterThan(90);
      if (index > 0) expect(inclinations[index]).toBeGreaterThan(inclinations[index - 1]);
    }
  });

  /**
   * Dawn–dusk, which is the whole reason a *solar* payload picks this orbit: the Sun stays far
   * enough out of the orbital plane that the parent never comes between the two. Eclipse-free needs
   * the beta angle above `asin(R / r)` — the half-angle Earth subtends from that altitude — so the
   * bar is highest for the lowest members, at 64.3° for the bottom of this band.
   *
   * Both quarter-turn node placements are dawn–dusk orbits and the resolver picks the better-lit
   * one; at this epoch, near a solstice, the other branch drops to ~58° and starts eclipsing.
   */
  it('keeps every member out of Earth\'s shadow', () => {
    const earth = planets.find((planet) => planet.id === 'earth');
    expect(earth).toBeDefined();
    const toSun = sunDirectionFrom(computePosition(earth!.elements, epochJD));

    for (const member of members) {
      const normal = orbitNormal(member.elements.iDeg, member.elements.omDeg);
      const betaDeg = 90 - (Math.acos(Math.abs(dot(normal, toSun))) * 180) / Math.PI;
      const radiusKm = member.elements.a * AU_KM;
      const eclipseThresholdDeg = (Math.asin(EARTH_RADIUS_KM / radiusKm) * 180) / Math.PI;
      expect(betaDeg, `${member.id} is eclipsed`).toBeGreaterThan(eclipseThresholdDeg);
    }
  });

  /**
   * Even density across the band. Counted in equal-*area* shells: interpolating radius linearly
   * instead of on r² would span the same range while crowding the inner edge, and only an
   * area-weighted count notices the difference.
   */
  it('fills the band at an even density', () => {
    const shells = 5;
    const counts = new Array<number>(shells).fill(0);
    for (const member of members) {
      const radiusKm = member.elements.a * AU_KM;
      const fraction =
        (radiusKm ** 2 - INNER_RADIUS_KM ** 2) / (OUTER_RADIUS_KM ** 2 - INNER_RADIUS_KM ** 2);
      counts[Math.min(shells - 1, Math.floor(fraction * shells))]++;
    }
    for (const count of counts) expect(count).toBe(members.length / shells);
  });

  /**
   * Phase must not track altitude. Radius climbs with the member index, so phasing that advanced
   * evenly alongside it would stay in lockstep and stack the constellation into one swept sheet
   * rather than filling it — the reason the resolver switches to golden-angle phasing once the
   * orbit spreads radially. Measured as the correlation between the two.
   */
  it('decorrelates phase from altitude', () => {
    const radii = members.map((member) => member.elements.a * AU_KM);
    const phases = members.map((member) => member.elements.ma0Deg);
    const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
    const meanRadius = mean(radii);
    const meanPhase = mean(phases);
    const covariance = mean(radii.map((radius, index) => (radius - meanRadius) * (phases[index] - meanPhase)));
    const spread = (values: number[], average: number) =>
      Math.sqrt(mean(values.map((value) => (value - average) ** 2)));
    const correlation = covariance / (spread(radii, meanRadius) * spread(phases, meanPhase));
    // Even phasing over one turn gives ~1.0; the golden angle leaves essentially nothing.
    expect(Math.abs(correlation)).toBeLessThan(0.1);
  });

  it('gives every member the period its own altitude implies', () => {
    // Checked against Kepler's third law directly, so a wrong GM or a wrong radius can't pass.
    for (const member of members) {
      const radiusKm = member.elements.a * AU_KM;
      const expectedMinutes = (2 * Math.PI * Math.sqrt(radiusKm ** 3 / EARTH_GM_KM3_S2)) / 60;
      const actualMinutes = ((2 * Math.PI) / member.elements.meanMotionRadPerDayOverride!) * 24 * 60;
      expect(actualMinutes, member.id).toBeCloseTo(expectedMinutes, 6);
    }
  });
});

/** Angle subtended at the primary between two bodies orbiting it, degrees. */
function separationDeg(a: Vector3AU, b: Vector3AU): number {
  return (Math.acos(dot(a, b) / (length(a) * length(b))) * 180) / Math.PI;
}

describe('Earth–Mars cyclers', () => {
  const cyclers = bodies.filter((body) => body.id.startsWith('synthetic-aldrin-'));
  const earth = planets.find((planet) => planet.id === 'earth')!;
  const mars = planets.find((planet) => planet.id === 'mars')!;
  const perihelion = (body: CelestialObject) => body.elements.a * (1 - body.elements.e);
  const aphelion = (body: CelestialObject) => body.elements.a * (1 + body.elements.e);

  it('is a small fleet, heliocentric and named per cycler', () => {
    expect(cyclers).toHaveLength(8);
    expect(new Set(cyclers.map((cycler) => cycler.id)).size).toBe(cyclers.length);
    for (const cycler of cyclers) expect(cycler.parentId).toBeUndefined();
    expect(cyclers.filter((cycler) => cycler.name.startsWith('Aldrin Outbound'))).toHaveLength(4);
    expect(cyclers.filter((cycler) => cycler.name.startsWith('Aldrin Inbound'))).toHaveLength(4);
  });

  /**
   * What makes a cycler a cycler, rather than just another transfer ellipse: its period is the
   * Earth–Mars *synodic* period, so it comes back round to Earth once per orbit.
   *
   * Derived here from the app's own planet elements rather than hard-coded, so the relationship is
   * stated rather than asserted — and if Earth's or Mars's elements are ever rebuilt from a
   * different ephemeris, this notices that the cycler no longer resonates with them.
   */
  it('orbits in one Earth–Mars synodic period', () => {
    const years = (body: CelestialObject) => orbitalPeriodDays(body.elements) / 365.25;
    const synodicYears = 1 / (1 / years(earth) - 1 / years(mars));
    expect(synodicYears).toBeCloseTo(2.135, 2);

    for (const cycler of cyclers) {
      expect(years(cycler), cycler.name).toBeCloseTo(synodicYears, 3);
    }
  });

  /** It has to actually reach both planets, or it cycles between nothing. */
  it('reaches Earth at perihelion and past Mars at aphelion', () => {
    for (const cycler of cyclers) {
      expect(perihelion(cycler), cycler.name).toBeLessThanOrEqual(aphelion(earth));
      expect(aphelion(cycler), cycler.name).toBeGreaterThanOrEqual(aphelion(mars));
    }
  });

  /** Staggered around the orbit, so the fleet isn't all at the same point of the cycle at once. */
  it('staggers the fleet around each cycler orbit', () => {
    for (const prefix of ['Aldrin Outbound', 'Aldrin Inbound']) {
      const fleet = cyclers.filter((cycler) => cycler.name.startsWith(prefix));
      const anomalies = fleet.map((cycler) => cycler.elements.ma0Deg).sort((a, b) => a - b);
      expect(anomalies).toEqual([0, 90, 180, 270]);
      // Which puts them at genuinely different distances from the Sun at any one moment.
      const radii = fleet.map((cycler) => length(computePosition(cycler.elements, epochJD)));
      expect(Math.max(...radii) - Math.min(...radii)).toBeGreaterThan(1);
    }
  });
});

describe('co-orbital Lagrange bodies', () => {
  /**
   * The equilateral property, on the one entry with no spread to blur it.
   *
   * L4/L5 sit at the same distance from the primary as the reference body and 60° round from it.
   * The resolver gets that by rotating the orbit — offsetting the argument of periapsis — rather
   * than by advancing mean anomaly, which on an eccentric orbit walks along the ellipse to a
   * different radius instead. Earth's e is only 0.0167 and even that is visible; the Moon's 0.065
   * threw the trailing swarm 6° and 25,000 km off before this was fixed.
   */
  it('puts a co-orbital body at an exact equilateral point', () => {
    const station = bodies.find((body) => body.id === 'synthetic-earth-l5-torus');
    const earth = planets.find((planet) => planet.id === 'earth');
    expect(station).toBeDefined();
    expect(earth).toBeDefined();

    const stationPosition = computePosition(station!.elements, epochJD);
    const earthPosition = computePosition(earth!.elements, epochJD);
    expect(separationDeg(stationPosition, earthPosition)).toBeCloseTo(60, 9);
    expect(length(stationPosition)).toBeCloseTo(length(earthPosition), 12);
  });

  /**
   * All four swarms, across both branches of the resolver: the Earth–Moon pair share a *moon's*
   * orbit and so come out Earth-relative, while the Sun–Earth pair share a *planet's* and come out
   * heliocentric with no parent at all.
   */
  const ROTATING_TRIO = { stanfordTorus: 100, oneillClassic: 100, bernalSphere: 100 };
  const MARS_MIX = { stanfordTorus: 50, bernalSphere: 50, millennialSphere: 50 };

  describe.each([
    ['EML4', 'synthetic-eml4-swarm', 'moon-luna', 'earth', 300, ROTATING_TRIO],
    ['EML5', 'synthetic-eml5-swarm', 'moon-luna', 'earth', 300, ROTATING_TRIO],
    ['SEL4', 'synthetic-sel4-swarm', 'earth', undefined, 300, ROTATING_TRIO],
    ['SEL5', 'synthetic-sel5-swarm', 'earth', undefined, 300, ROTATING_TRIO],
    ['SVL4', 'synthetic-svl4-swarm', 'venus', undefined, 200, { solarDatacenter: 200 }],
    ['SVL5', 'synthetic-svl5-swarm', 'venus', undefined, 200, { solarDatacenter: 200 }],
    ['SML4', 'synthetic-sml4-swarm', 'mars', undefined, 150, MARS_MIX],
    ['SML5', 'synthetic-sml5-swarm', 'mars', undefined, 150, MARS_MIX],
  ])('%s swarm', (label, idPrefix, referenceId, expectedParentId, count, expectedMix) => {
    const members = bodies.filter((body) => body.id.startsWith(idPrefix));
    const moon = [...planets, ...moons].find((body) => body.id === referenceId)!;
    const width = String(count).length;

    it('expands to a swarm of uniquely named members', () => {
      expect(members).toHaveLength(count);
      expect(new Set(members.map((member) => member.id)).size).toBe(members.length);
      expect(members[0].name).toBe(`${label} Swarm ${String(1).padStart(width, '0')}`);
      expect(members[members.length - 1].name).toBe(`${label} Swarm ${count}`);
      // Inherits the reference's parent — Earth for a Moon co-orbital, none for an Earth one.
      for (const member of members) expect(member.parentId).toBe(expectedParentId);
    });

    it('holds the habitat types it should, evenly and interleaved rather than in blocks', () => {
      const counts = new Map<string, number>();
      for (const member of members) {
        const type = member.authoredHabitat!.type;
        counts.set(type, (counts.get(type) ?? 0) + 1);
      }
      expect(Object.fromEntries(counts)).toEqual(expectedMix);

      // Interleaved: position follows the member index, so dealing types in runs would sort the
      // swarm by type and leave, say, every O'Neill on one side of it. The first cycle through the
      // variants should therefore hit each type exactly once.
      const variants = Object.keys(expectedMix);
      const firstCycle = members.slice(0, variants.length).map((member) => member.authoredHabitat!.type);
      expect(new Set(firstCycle).size).toBe(variants.length);
    });

    /** The Mars swarm is the one asked to span both families, so its mix is checked as such. */
    it('spans the families its mix implies', () => {
      const families = new Set(members.map((member) => HABITAT_FAMILY[member.authoredHabitat!.type]));
      if (label.startsWith('SML')) expect([...families].sort()).toEqual(['rotating', 'zeroG']);
    });

    /** The swarm as a whole should sit on the Lagrange point, even though individual members scatter around it. */
    it('centres on the Lagrange point, 60° from its reference at the same distance', () => {
      const moonPosition = computePosition(moon.elements, epochJD);
      const positions = members.map((member) => computePosition(member.elements, epochJD));
      const centroid = positions.reduce(
        (sum, position) => ({ x: sum.x + position.x / positions.length, y: sum.y + position.y / positions.length, z: sum.z + position.z / positions.length }),
        { x: 0, y: 0, z: 0 },
      );

      expect(separationDeg(centroid, moonPosition)).toBeCloseTo(60, 0);
      // Within a couple of percent of the Moon's own distance — the cloud's radial spread, not a bias.
      expect(length(centroid) / length(moonPosition)).toBeCloseTo(1, 1);
    });

    it('scatters into a cloud rather than stacking on one orbit', () => {
      const distinctOrbits = new Set(members.map((member) => `${member.elements.a}:${member.elements.iDeg}:${member.elements.wDeg}`));
      expect(distinctOrbits.size).toBe(members.length);

      // Every member still within a sane distance of the point, so the "cloud" isn't a smear.
      const moonRadiusKm = length(computePosition(moon.elements, epochJD)) * AU_KM;
      for (const member of members) {
        const radiusKm = length(computePosition(member.elements, epochJD)) * AU_KM;
        expect(Math.abs(radiusKm - moonRadiusKm) / moonRadiusKm, member.id).toBeLessThan(0.1);
      }
    });
  });
});
