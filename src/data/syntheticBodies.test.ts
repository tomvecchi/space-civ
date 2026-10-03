import { describe, expect, it } from 'vitest';
import planetsAsset from '../../public/data/planets.json';
import moonsAsset from '../../public/data/moons.json';
import syntheticAsset from '../../public/data/synthetic-bodies.json';
import epochAsset from '../../public/data/epoch.json';
import type { CelestialObject } from './CelestialObject';
import { AU_KM, sunDirectionFrom, type Vector3AU } from '../orbital-mechanics/coordinates';
import { computePosition } from '../orbital-mechanics/kepler';
import { orbitalPeriodDays } from '../orbital-mechanics/elements';
import { eclipticToEquatorial, equatorialToEcliptic, orbitNormal } from '../orbital-mechanics/orientation';
import { expandSyntheticBodies, SYNTHETIC_ID_PREFIX, type SyntheticBodySource } from './syntheticBodies';
import { PLANET_POLE_J2000_DEG, PLANET_SIDEREAL_DAY_S } from './planetPhysics';
import { HABITAT_FAMILY } from './habitatCatalog';
import { STATITE_MAX_TEMPERATURE_K, STATITE_MIN_DISTANCE_AU } from './habitatSizing';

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
   * The geosynchronous rings, which are the one orbit kind with no free parameters: a synchronous
   * orbit has exactly one radius, and it has to lie in the parent's *equator*. Both are easy to get
   * subtly wrong and impossible to see on the map — a ring built in the ecliptic plane instead of the
   * equator looks perfectly plausible, and one sized off the solar day instead of the sidereal one is
   * 115 km out.
   */
  describe.each([
    ['Earth GEO', 'synthetic-earth-geosync-ring', 'earth', 42_164.2],
    ['Mars GEO', 'synthetic-mars-geosync-ring', 'mars', 20_427.7],
  ])('%s ring', (_label, idPrefix, parentId, expectedRadiusKm) => {
    const members = bodies.filter((body) => body.id.startsWith(idPrefix));

    it('puts every member on the one synchronous radius, around the right parent', () => {
      expect(members.length).toBeGreaterThan(0);
      for (const member of members) {
        expect(member.parentId).toBe(parentId);
        expect(member.elements.a * AU_KM).toBeCloseTo(expectedRadiusKm, 0);
        expect(member.elements.e).toBe(0);
      }
    });

    /** The period has to be the parent's sidereal day, which is what "synchronous" means. */
    it('orbits once per sidereal day', () => {
      const expectedDays = Math.abs(PLANET_SIDEREAL_DAY_S[parentId]) / 86_400;
      for (const member of members.slice(0, 5)) {
        expect((2 * Math.PI) / member.elements.meanMotionRadPerDayOverride!).toBeCloseTo(expectedDays, 6);
      }
    });

    /**
     * The plane check, and the reason this block exists: the ring's normal must be the parent's own
     * pole, expressed in the ecliptic frame the app stores elements in. Earth's comes out at the
     * 23.44° obliquity and Mars' at 26.72° — neither is zero, which is exactly what would happen if
     * the conversion were skipped and the equator taken for the ecliptic.
     */
    it('lies in the parent\'s equatorial plane, not the ecliptic', () => {
      const pole = PLANET_POLE_J2000_DEG[parentId];
      const rad = Math.PI / 180;
      const expected = equatorialToEcliptic({
        x: Math.cos(pole.declinationDeg * rad) * Math.cos(pole.rightAscensionDeg * rad),
        y: Math.cos(pole.declinationDeg * rad) * Math.sin(pole.rightAscensionDeg * rad),
        z: Math.sin(pole.declinationDeg * rad),
      });
      for (const member of members.slice(0, 5)) {
        const normal = orbitNormal(member.elements.iDeg, member.elements.omDeg);
        // Same plane means the normals are parallel, so their dot product is 1.
        expect(normal.x * expected.x + normal.y * expected.y + normal.z * expected.z).toBeCloseTo(1, 9);
      }
      expect(members[0].elements.iDeg).toBeGreaterThan(20);
    });

    it('spaces the ring evenly all the way round', () => {
      const anomalies = members.map((member) => member.elements.ma0Deg).sort((a, b) => a - b);
      const step = 360 / members.length;
      for (let index = 0; index < anomalies.length; index++) {
        expect(anomalies[index]).toBeCloseTo(index * step, 6);
      }
    });
  });

  /**
   * All four swarms, across both branches of the resolver: the Earth–Moon pair share a *moon's*
   * orbit and so come out Earth-relative, while the Sun–Earth pair share a *planet's* and come out
   * heliocentric with no parent at all.
   */
  /**
   * Counts and mixes are read out of the shipped source rather than written here. Hardcoding them
   * meant every rescale of a swarm broke these tests for no reason — and worse, the hardcoded numbers
   * were the *assertion*, so they had to be rewritten to match whatever the new value was, which is
   * no test at all. What is actually worth pinning is the relationship: that the expansion produces
   * exactly `count` members, numbered and named consistently, dealt out in the authored proportions
   * and interleaved rather than blocked.
   */
  const sourceFor = (idPrefix: string) => {
    const entry = (syntheticAsset as unknown as SyntheticBodySource[]).find(
      (candidate) => `${SYNTHETIC_ID_PREFIX}${candidate.id}` === idPrefix,
    );
    if (!entry) throw new Error(`no synthetic source entry for "${idPrefix}"`);
    const count = entry.constellation?.count ?? 1;
    const variants = entry.constellation?.variants ?? [{ share: 1, habitat: entry.habitat }];
    const shareTotal = variants.reduce((total, variant) => total + variant.share, 0);
    const mix: Record<string, number> = {};
    for (const variant of variants) {
      const type = (variant.habitat ?? entry.habitat)!.type;
      mix[type] = (mix[type] ?? 0) + Math.round((count * variant.share) / shareTotal);
    }
    return { count, mix, variantCount: variants.length };
  };

  describe.each([
    ['EML4', 'synthetic-eml4-swarm', 'moon-luna', 'earth'],
    ['EML5', 'synthetic-eml5-swarm', 'moon-luna', 'earth'],
    ['SEL4', 'synthetic-sel4-swarm', 'earth', undefined],
    ['SEL5', 'synthetic-sel5-swarm', 'earth', undefined],
    ['SVL4', 'synthetic-svl4-swarm', 'venus', undefined],
    ['SVL5', 'synthetic-svl5-swarm', 'venus', undefined],
    ['SML4', 'synthetic-sml4-swarm', 'mars', undefined],
    ['SML5', 'synthetic-sml5-swarm', 'mars', undefined],
  ])('%s swarm', (label, idPrefix, referenceId, expectedParentId) => {
    const { count, mix: expectedMix, variantCount } = sourceFor(idPrefix);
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
      // One full cycle through the variants should hit every distinct type at least once. Counted over
      // the variant count rather than the type count, since a swarm may run two variants of one type.
      const firstCycle = members.slice(0, variantCount).map((member) => member.authoredHabitat!.type);
      expect(new Set(firstCycle).size).toBe(Object.keys(expectedMix).length);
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

/**
 * The polar statite arrays — the one orbit kind whose bodies do not orbit.
 *
 * Worth pinning harder than the rest, because the resolver's whole job here is a *fiction that has
 * to come out exactly right*: a hovering sail has no trajectory, but every position on the map is
 * read out of `computePosition`, so the kind emits the circular element set that happens to evaluate
 * to the intended point. Get the inverse of `orbitNormal` backwards, or measure mean anomaly from
 * the wrong in-plane axis, and the bodies still load and render — somewhere else entirely, and
 * nothing downstream can tell. So the checks below work the same way the map does: resolve each
 * member's position from its elements, then ask where it ended up.
 *
 * Constants restated rather than imported, same as above: the IAU solar pole, the solar constant, GM
 * and c, so a test can't confirm the arithmetic against the same wrong number the code used.
 */
describe('polar statite arrays', () => {
  /** The Sun's north pole of rotation, IAU J2000 — 7.25° off the ecliptic pole, which is the point of stating it rather than using the ecliptic axis. */
  const SUN_POLE_RA_DEG = 286.13;
  const SUN_POLE_DEC_DEG = 63.87;
  const CAP_ANGLE_DEG = 35;

  const SOLAR_CONSTANT_W_M2 = 1361;
  const AU_M = 1.495978707e11;
  const SUN_GM_M3_S2 = 1.32712440018e20;
  const SPEED_OF_LIGHT_M_S = 299_792_458;
  const STEFAN_BOLTZMANN = 5.670374419e-8;
  const GAS_CONSTANT = 8.314462618;
  /**
   * `S·(1 AU)²/(GM☉·c)` — the areal density at which radiation pressure cancels solar gravity. Both
   * fall as 1/r², so the r² cancels and the figure holds at every distance.
   *
   * No factor of 2, unlike the textbook statite: these sails are graphene, which reflects nothing and
   * absorbs, so each photon deposits `E/c` once rather than twice. Half the pressure of a mirror,
   * hence half the permitted mass.
   */
  const HOVER_AREAL_DENSITY_KG_M2 =
    (SOLAR_CONSTANT_W_M2 * AU_M ** 2) / (SUN_GM_M3_S2 * SPEED_OF_LIGHT_M_S);

  /**
   * The sublimation floor, re-derived from first principles rather than imported — carbon's own
   * numbers, a 1,000-year life and a 10% mass-loss allowance, through Langmuir evaporation and
   * Clausius–Clapeyron. Deliberately a second implementation of `STATITE_MIN_DISTANCE_AU`: this is
   * the one place in the project where a constant is *derived* from thermochemistry rather than
   * stated, so a transcribed enthalpy or a dropped factor would otherwise go unnoticed.
   */
  const CARBON_SUBLIMATION_POINT_K = 3915;
  const CARBON_SUBLIMATION_ENTHALPY_J_PER_MOL = 716_700;
  const sublimationFloorAU = (): { temperatureK: number; distanceAU: number } => {
    const flux = (HOVER_AREAL_DENSITY_KG_M2 * 0.1) / (1000 * 365.25 * 86_400) / 2;
    let temperatureK = 1500;
    for (let i = 0; i < 100; i++) {
      const pressurePa = flux / Math.sqrt(0.012 / (2 * Math.PI * GAS_CONSTANT * temperatureK));
      temperatureK =
        1 /
        (1 / CARBON_SUBLIMATION_POINT_K -
          (GAS_CONSTANT / CARBON_SUBLIMATION_ENTHALPY_J_PER_MOL) * Math.log(pressurePa / 101_325));
    }
    // A black sail radiates from both faces: S/d² = 2σT⁴.
    return { temperatureK, distanceAU: Math.sqrt(SOLAR_CONSTANT_W_M2 / (2 * STEFAN_BOLTZMANN * temperatureK ** 4)) };
  };

  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const northAxis = equatorialToEcliptic({
    x: Math.cos(toRad(SUN_POLE_DEC_DEG)) * Math.cos(toRad(SUN_POLE_RA_DEG)),
    y: Math.cos(toRad(SUN_POLE_DEC_DEG)) * Math.sin(toRad(SUN_POLE_RA_DEG)),
    z: Math.sin(toRad(SUN_POLE_DEC_DEG)),
  });

  /**
   * One shell per pole, and that is the point. Power per kg of sail rises monotonically inward and a
   * statite gains nothing from distance, so there is no graded set of shells worth building — nested
   * layers only pay when each runs on the one inside it, which is the Matrioshka-brain cascade and
   * not this. Both shells therefore sit together, just outside the sublimation floor.
   */
  const SHELLS = [
    ['north', 0.055, 1050],
    ['south', 0.055, 1050],
  ] as const;

  it('places the Sun\'s rotation axis 7.25° off the ecliptic pole', () => {
    expect((Math.acos(northAxis.z) * 180) / Math.PI).toBeCloseTo(7.25, 2);
  });

  describe.each(SHELLS)('%s array at %f AU', (pole, distanceAU, count) => {
    const members = bodies.filter((body) => body.id.startsWith(`${SYNTHETIC_ID_PREFIX}sol-polar-statites-${pole}`));
    const sign = pole === 'north' ? 1 : -1;
    const axis = { x: sign * northAxis.x, y: sign * northAxis.y, z: sign * northAxis.z };
    const positions = members.map((member) => computePosition(member.elements, epochJD));
    /** Angle from the pole axis — the cap coordinate everything below is expressed in. */
    const polarAngleDeg = (position: Vector3AU) =>
      (Math.acos(dot(position, axis) / length(position)) * 180) / Math.PI;

    it('expands to the full shell, each member flagged as holding station', () => {
      expect(members).toHaveLength(count);
      expect(new Set(members.map((member) => member.id)).size).toBe(count);
      expect(new Set(members.map((member) => member.name)).size).toBe(count);
      for (const member of members) {
        // The flag the UI reads to know not to draw an orbit for these elements, or quote a period.
        expect(member.hovers, member.id).toBe(true);
        // Heliocentric: a statite hovers against the Sun's gravity, so it has no parent body.
        expect(member.parentId, member.id).toBeUndefined();
      }
    });

    /**
     * The headline property: the elements resolve to the distance asked for. This is what fails if
     * the element emission is wrong in almost any way — the position would still be *somewhere*, but
     * not on the shell.
     */
    it('resolves every member onto the shell, to machine precision', () => {
      for (const position of positions) {
        expect(length(position) / distanceAU).toBeCloseTo(1, 12);
      }
    });

    it('keeps every member inside the polar cap', () => {
      for (let i = 0; i < members.length; i++) {
        const angle = polarAngleDeg(positions[i]);
        expect(angle, members[i].id).toBeGreaterThan(0);
        expect(angle, members[i].id).toBeLessThan(CAP_ANGLE_DEG);
      }
      // And it genuinely uses the cap rather than bunching on the axis.
      expect(Math.max(...positions.map(polarAngleDeg))).toBeGreaterThan(CAP_ANGLE_DEG - 1);
    });

    /**
     * Over the pole in the sense that matters: nothing in the array shadows the inhabited system.
     * A 35° cap around an axis itself 7.25° from the ecliptic pole can reach no closer to the
     * ecliptic than 90 − 35 − 7.25 ≈ 47.75° of latitude.
     */
    it('stays far out of the ecliptic', () => {
      for (let i = 0; i < positions.length; i++) {
        const latitudeDeg = (Math.asin(positions[i].z / length(positions[i])) * 180) / Math.PI;
        expect(Math.sign(latitudeDeg), members[i].id).toBe(sign);
        expect(Math.abs(latitudeDeg), members[i].id).toBeGreaterThan(90 - CAP_ANGLE_DEG - 7.3);
      }
    });

    /**
     * Even density over the cap, which needs equal *solid angle* per member rather than equal angle:
     * a ring at polar angle θ has circumference ∝ sin θ, so stepping θ linearly would pile the array
     * onto its own axis. Checked by inverting the relation — half the members should fall inside the
     * angle that bisects the cap's area, not the angle that bisects its width.
     */
    it('spreads evenly over the cap rather than crowding the axis', () => {
      const halfAreaAngleDeg =
        (Math.acos(1 - 0.5 * (1 - Math.cos(toRad(CAP_ANGLE_DEG)))) * 180) / Math.PI;
      // The area-bisecting angle is well inside the width-bisecting one, so the two tests differ.
      expect(halfAreaAngleDeg).toBeGreaterThan(CAP_ANGLE_DEG / 2 + 2);
      const inside = positions.filter((position) => polarAngleDeg(position) < halfAreaAngleDeg).length;
      expect(inside / count).toBeCloseTo(0.5, 2);
    });

    /**
     * Azimuth must not track polar angle. The member index drives the polar angle monotonically, so
     * advancing azimuth evenly alongside it would keep the two in lockstep and wind the whole shell
     * into a single spiral arm — the reason the resolver phases by the golden angle. Same correlation
     * measure the sun-synchronous band uses, for the same failure.
     */
    it('decorrelates azimuth from polar angle', () => {
      // Any in-plane basis will do: a correlation is unchanged by where azimuth is measured from.
      const reference = Math.abs(axis.x) < 0.9 ? { x: 1, y: 0, z: 0 } : { x: 0, y: 1, z: 0 };
      const u = ((): Vector3AU => {
        const raw = { x: axis.y * reference.z - axis.z * reference.y, y: axis.z * reference.x - axis.x * reference.z, z: axis.x * reference.y - axis.y * reference.x };
        const norm = length(raw);
        return { x: raw.x / norm, y: raw.y / norm, z: raw.z / norm };
      })();
      const v = { x: axis.y * u.z - axis.z * u.y, y: axis.z * u.x - axis.x * u.z, z: axis.x * u.y - axis.y * u.x };

      const polars = positions.map(polarAngleDeg);
      const azimuths = positions.map((position) => Math.atan2(dot(position, v), dot(position, u)));
      const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
      const meanPolar = mean(polars);
      const meanAzimuth = mean(azimuths);
      const spread = (values: number[], average: number) => Math.sqrt(mean(values.map((value) => (value - average) ** 2)));
      const covariance = mean(polars.map((polar, index) => (polar - meanPolar) * (azimuths[index] - meanAzimuth)));
      const correlation = covariance / (spread(polars, meanPolar) * spread(azimuths, meanAzimuth));
      expect(Math.abs(correlation)).toBeLessThan(0.1);
    });

    /** The identity that makes these statites rather than falling sails — and the one that lets them hover over a pole at all, since there is no orbit there to use instead. */
    it('gives every sail the one areal density that hovers', () => {
      for (const member of members) {
        const geometry = member.authoredHabitat!.design.geometry;
        if (geometry.kind !== 'statite') throw new Error(`${member.id} is not a statite`);
        expect(geometry.massKg / geometry.sailAreaM2, member.id).toBeCloseTo(HOVER_AREAL_DENSITY_KG_M2, 9);
        // Quoted at this shell's own distance, which is why a shell is one distance and not a band.
        expect(geometry.referenceDistanceAU).toBe(distanceAU);
        const fluxWPerM2 = SOLAR_CONSTANT_W_M2 / distanceAU ** 2;
        expect(geometry.interceptedPowerW / (geometry.sailAreaM2 * fluxWPerM2), member.id).toBeCloseTo(1, 9);
      }
    });
  });

  /** The two poles are one cap built once and reflected, so they cannot drift apart — checked as an exact point reflection, member for member. */
  it('mirrors the southern array onto the northern one', () => {
    const north = bodies.filter((body) => body.id.startsWith(`${SYNTHETIC_ID_PREFIX}sol-polar-statites-north`));
    const south = bodies.filter((body) => body.id.startsWith(`${SYNTHETIC_ID_PREFIX}sol-polar-statites-south`));
    expect(north).not.toHaveLength(0);
    expect(south).toHaveLength(north.length);
    for (let i = 0; i < north.length; i++) {
      const a = computePosition(north[i].elements, epochJD);
      const b = computePosition(south[i].elements, epochJD);
      expect(b.x).toBeCloseTo(-a.x, 12);
      expect(b.y).toBeCloseTo(-a.y, 12);
      expect(b.z).toBeCloseTo(-a.z, 12);
    }
  });

  /**
   * The floor itself: ~1,435 K and 0.0532 AU, re-derived above from carbon's thermochemistry. The
   * headline is the gap between the two temperatures — a sail limited at 1,435 K out of a material
   * that does not sublime until 3,915 K, because at 338 nm the *rate* bites a factor of two and a
   * half earlier than the *point* does.
   */
  it('limits the sail by its sublimation rate, not its sublimation point', () => {
    const { temperatureK, distanceAU } = sublimationFloorAU();
    expect(temperatureK).toBeCloseTo(STATITE_MAX_TEMPERATURE_K, 6);
    expect(distanceAU).toBeCloseTo(STATITE_MIN_DISTANCE_AU, 9);
    // Well under carbon's sublimation point, which is the whole finding.
    expect(temperatureK).toBeLessThan(CARBON_SUBLIMATION_POINT_K / 2);
    // 11.4 solar radii — just outside Parker Solar Probe's 9.86.
    expect(distanceAU / (695_700 / 1.495978707e8)).toBeCloseTo(11.44, 1);
  });

  /** Every authored shell sits outside that floor, which is the one thing a statite's distance is not free to be. */
  it('sites both arrays outside the sublimation floor', () => {
    for (const [, distanceAU] of SHELLS) {
      expect(distanceAU).toBeGreaterThan(STATITE_MIN_DISTANCE_AU);
      // And close to it, since power per kg rises all the way in: no reason to sit further out.
      expect(distanceAU).toBeLessThan(STATITE_MIN_DISTANCE_AU * 1.1);
    }
  });
});
