import type { CelestialObject, PhysicalProperties, ShapeType } from './CelestialObject';
import type { HabitatDesign } from './habitatDesign';
import { validateHabitatDesign } from './habitatDesignValidation';
import type { HabitatAssignment } from './proceduralHabitat';
import { seededRandom } from './proceduralSeed';
import { PLANET_GM_KM3_S2, PLANET_OBLATENESS, PLANET_POLE_J2000_DEG, PLANET_SIDEREAL_DAY_S, SUN_POLE_J2000_DEG, synchronousOrbitRadiusKm } from './planetPhysics';
import { AU_KM, sunDirectionFrom, type Vector3AU } from '../orbital-mechanics/coordinates';
import { J2000_JD, orbitMeanMotionRadPerDay, type OrbitalElements } from '../orbital-mechanics/elements';
import { computePosition } from '../orbital-mechanics/kepler';
import { eclipticToEquatorial, equatorialToEcliptic, orbitNormal, poleToEclipticNormal } from '../orbital-mechanics/orientation';

/**
 * Turns the handful of parametric entries in public/data/synthetic-bodies.json into the bodies the
 * map actually shows — a few thousand of them, from about eight descriptions.
 *
 * **Expansion happens here, in the browser, not in the build.** It used to run at build time and
 * ship every member written out, which was fine at 500 bodies (6 KB gzipped) and stopped being fine
 * at 1,711 (93 KB, against a 233 KB bundle). The parametric form is ~3 KB and does not grow with
 * member count, so a swarm of 10,000 costs the same as a swarm of 10.
 *
 * What did *not* move is validation: the build still checks every authored habitat record and fails
 * there, so a typo is a broken build rather than a broken page. And the habitat records themselves
 * are still stated in full, one per design — only *placement* is generated, which is the carve-out
 * that keeps 'authored entries state the complete record' true where it matters.
 *
 * Shared by the client (src/ui/MapCanvas.tsx) and the pipeline (data-pipeline/build-statistics.ts),
 * so the statistics page counts exactly the bodies the map draws.
 */

export type SyntheticOrbitSource =
  | { kind: 'heliocentric'; a: number; e: number; iDeg: number; omDeg: number; wDeg: number; ma0Deg: number; epochJD?: number }
  | {
      kind: 'parentRelative';
      parentId: string;
      a: number;
      e: number;
      iDeg: number;
      omDeg: number;
      wDeg: number;
      ma0Deg: number;
      epochJD?: number;
      /** Required — see OrbitalElements.meanMotionRadPerDayOverride: the app has no per-planet GM constants to derive this itself, so the author supplies it directly from their chosen orbital period (2π / period). */
      meanMotionRadPerDayOverride: number;
    }
  | {
      /**
       * A co-orbital (Lagrange point) body: shares another body's orbit, phase-shifted by
       * `phaseOffsetDeg` (−60 for L4/leading, +60 for L5/trailing).
       *
       * `referenceId` is the body whose orbit is shared, not this body's parent — the two differ.
       * Share a *planet's* heliocentric orbit and the result is heliocentric (Sun–planet L4/L5).
       * Share a *moon's* orbit and the result inherits that moon's parent, so Earth–Moon L4/L5
       * comes out as an Earth-relative orbit at the Moon's distance, 60° away from it.
       */
      kind: 'coOrbital';
      referenceId: string;
      phaseOffsetDeg: number;
      /**
       * Scatters a constellation into a cloud around the Lagrange point instead of putting every
       * member on the exact same orbit. Each figure is a standard deviation; members are drawn from
       * a seeded distribution, so the result is a swarm rather than a lattice, and identical on
       * every build.
       *
       * A real cloud at L4/L5 librates around the point in tadpole orbits, which two-body Kepler
       * elements cannot express. This is the static snapshot of one: the right *shape*, frozen.
       */
      spread?: {
        /** Along-orbit, in degrees of mean anomaly. At the Moon's distance 1° is ~6,600 km. */
        phaseDeg?: number;
        /** In and out from the reference's orbit, as a fraction of its semi-major axis. */
        radialFraction?: number;
        /** Out of the reference's orbital plane, in degrees. */
        inclinationDeg?: number;
      };
    }
  | {
      /**
       * A ring of bodies in the parent's **synchronous** orbit — geostationary at Earth,
       * areostationary at Mars — spread evenly around it.
       *
       * Equatorial by definition: a synchronous body hangs over one spot on the surface, which only
       * works in the plane of the parent's own equator. That plane comes from the parent's pole (see
       * PLANET_POLE_J2000_DEG), and since this app stores every element set in the ecliptic frame the
       * pole is *converted* rather than the inclination guessed — so Earth's ring comes out at the
       * 23.44° obliquity and Mars' at 26.72°, each being that planet's equator seen from the ecliptic.
       *
       * Radius is not a parameter, because a synchronous orbit has exactly one: `a = ∛(GM·T²/4π²)`
       * against the parent's *sidereal* day, which is 42,164 km at Earth and 20,428 km at Mars.
       * Letting an author state it would only let them contradict the definition.
       *
       * Like `sunSynchronous` below, nothing precesses — the epoch is fixed, so the ring is simply
       * placed in the right plane at the one instant the map draws.
       */
      kind: 'synchronous';
      parentId: string;
    }
  | {
      /**
       * A circular dawn–dusk sun-synchronous orbit around `parentId`, at `altitudeKm` above its
       * surface. Resolves to ordinary parent-relative elements: `a` and the mean motion from the
       * altitude and the parent's GM (see PLANET_GM_KM3_S2), and a plane whose normal points along
       * the parent→Sun line at the app's epoch, so the orbit rides the terminator and stays in
       * sunlight — which is the whole point for a solar-powered payload.
       *
       * **One thing is faked, and it is worth being precise about which.** A real SSO is
       * sun-synchronous because J2 precesses its node by ~0.9856°/day, matching the parent's motion
       * around the Sun. This model has no J2 and no time evolution at all — the epoch is fixed — so
       * nothing here precesses. What the resolver does instead is place each plane where a
       * sun-synchronous orbit *would have arrived* by the app's epoch. At a single frozen instant
       * the two are indistinguishable, which is the only thing the map ever renders.
       *
       * Everything else is real. The inclination is solved from the actual J2 relation for each
       * member's own radius (see `sunSynchronousInclinationDeg`), so altitudes genuinely differ in
       * plane, and the node is placed for a dawn–dusk (06:00 LTAN) orbit. Those angles are defined
       * against the parent's **equator**, which this model doesn't store elements in, so they are
       * rotated into the ecliptic — which is why the `iDeg` that comes out won't read as the
       * familiar ~98°. Same orbit, different reference frame.
       */
      kind: 'sunSynchronous';
      parentId: string;
      /**
       * A single altitude puts the whole constellation on one circle. A `{ minKm, maxKm }` range
       * spreads it across altitudes instead, so it reads as a ring with real radial width rather
       * than a hairline — see `ringRadiusKm` for how members are placed across the band.
       */
      altitudeKm: number | { minKm: number; maxKm: number };
    }
  | {
      /**
       * A statite array hovering over one of the **Sun's** poles: sails light enough that sunlight
       * pressure cancels solar gravity outright, so they hold station instead of orbiting.
       *
       * The hover condition is a single number and no distance appears in it. Radiation pressure
       * and gravity both fall as 1/r², so the r² cancels and a sail of areal density
       * `S·(1 AU)²/(GM☉·c)` — 0.766 g/m², see STATITE_AREAL_DENSITY_KG_PER_M2 — hovers *anywhere*.
       * That is what makes a polar array possible at all: there is no orbit over a pole, so a
       * conventional swarm has to cross the ecliptic, while a statite simply sits there.
       *
       * Over the pole rather than anywhere else because a statite shadows whatever is behind it. A
       * collector in the ecliptic steals light from the inhabited system; one at 60° solar latitude
       * casts its shadow into empty sky. `capAngleDeg` is the half-angle of the cone around the axis
       * the array fills, measured from the pole, so it never reaches the ecliptic.
       *
       * The axis is the Sun's rotation axis (see SUN_POLE_J2000_DEG), 7.25° off the ecliptic pole.
       *
       * **The emitted elements are a placement device, not a trajectory.** A hovering body has no
       * orbit to describe, but every position on the map comes from `computePosition`, so the
       * resolver emits the circular element set that evaluates to the intended point at the app's
       * fixed epoch — and marks the body `hovers`, which is what stops the UI drawing the orbit
       * those elements would imply or quoting its period (see MapScene and InspectorSidebar).
       */
      kind: 'statite';
      pole: 'north' | 'south';
      /**
       * One distance, so one entry is one spherical shell — not a band, unlike the altitude a
       * sun-synchronous constellation spreads across.
       *
       * The reason is the habitat record, which every member of a variant shares: a statite's
       * `interceptedPowerW` is its area times the flux *at `referenceDistanceAU`*, and the validator
       * enforces that identity. Spread one entry's members over a range of distances and the figure
       * would be right for whichever one matched and quietly wrong for the rest.
       *
       * It is also the right shape for the physics, which is the stronger reason. Power per kg of
       * sail rises monotonically inward and nothing about a statite improves with distance, so there
       * is nothing for a *graded* array of shells to buy — an array belongs in one shell at
       * STATITE_MIN_DISTANCE_AU, the sublimation floor, which the validator also enforces. Nested
       * shells only earn their keep when each runs on the one inside it (the Matrioshka-brain
       * cascade); these all take raw sunlight, so a second shell further out is simply worse.
       */
      distanceAU: number;
      /** Half-angle of the cone around the pole the array fills, degrees from the axis. Must stay under 90° — a cap reaching the equator is not "over a pole". */
      capAngleDeg: number;
    };

/**
 * An authored habitat is a complete {@link HabitatDesign}, written out in full and passed through
 * verbatim — nothing is computed for it, here or at runtime. That is what keeps it identical in
 * kind to a generated habitat: both are the same record, and `habitatRows` renders either one the
 * same way, so an authored body can't end up with a different set of rows. What it *can* end up
 * with is a typo, which is what `validateHabitatDesign` is for.
 */
export type SyntheticHabitatSource = HabitatDesign;

/** Same as PhysicalProperties, but `diameterSource` is optional — an author-specified size is neither measured nor estimated in that field's original sense, so it defaults to 'measured' below rather than needing to be repeated on every entry. */
export type SyntheticPhysicalSource = Omit<PhysicalProperties, 'diameterSource'> & { diameterSource?: PhysicalProperties['diameterSource'] };

export interface SyntheticBodySource {
  id: string;
  name: string;
  /** Optional only because a constellation's variants may each supply their own — one or the other must. */
  shapeType?: ShapeType;
  physical?: SyntheticPhysicalSource;
  orbit: SyntheticOrbitSource;
  habitat?: SyntheticHabitatSource;
  /**
   * Turns this entry into `count` identical bodies distributed around its orbit — how, exactly, is
   * the orbit kind's business (see `resolveOrbit`), since only it knows whether there is a radial
   * band to fill as well as a phase. `id` and `name` gain a 1-based index — `name` may contain
   * `{n}` to place it, and gets it appended if not.
   *
   * Why the source is parametric and the output isn't: a constellation is hundreds of bodies that
   * differ in exactly one number, so writing them out by hand is untenable, but *shipping* them
   * written out costs little (500 near-identical records gzip to ~6 KB) and keeps the rule that
   * every shipped record is complete and validated up front rather than assembled in the browser.
   * The expansion happens here, once.
   */
  constellation?: {
    count: number;
    /**
     * A mix of designs rather than `count` copies of one. Members are dealt out round-robin
     * weighted by `share`, so the types stay interleaved along the swarm rather than segregating
     * into blocks — position depends on the member index, so dealing them in runs would sort the
     * swarm by type.
     *
     * Each variant replaces the entry's own `shapeType`/`physical`/`habitat` for the members it
     * covers; the entry-level ones are the fallback for anything a variant leaves out.
     */
    variants?: {
      share: number;
      shapeType?: ShapeType;
      physical?: SyntheticPhysicalSource;
      habitat?: SyntheticHabitatSource;
    }[];
  };
}

/**
 * The variant each member of a constellation gets, as a repeating pattern the members index into.
 * Built by dealing one seat at a time to whichever variant is furthest behind its share — so
 * [2, 1, 1] repeats as A, B, A, C rather than A, A, B, C, and no type clumps.
 */
function variantPattern(shares: number[]): number[] {
  const total = shares.reduce((sum, share) => sum + share, 0);
  const dealt = shares.map(() => 0);
  return Array.from({ length: total }, () => {
    let best = 0;
    for (let candidate = 1; candidate < shares.length; candidate++) {
      if (dealt[candidate] / shares[candidate] < dealt[best] / shares[best]) best = candidate;
    }
    dealt[best]++;
    return best;
  });
}

export const SYNTHETIC_ID_PREFIX = 'synthetic-';

/**
 * 137.507…°, the golden angle. Successive members land the maximum possible distance from every
 * previous one, so a ring fills evenly and never repeats — the arrangement a sunflower head uses.
 *
 * It matters here because radius climbs with the index. Advance the phase *evenly* at the same
 * time and the two stay in lockstep: 500 members stepping 0.72° each while creeping outward trace
 * one Archimedean spiral arm, which is a spiral, not a ring. The golden angle decorrelates them.
 */
const GOLDEN_ANGLE_DEG = 180 * (3 - Math.sqrt(5));

/** Rate a sun-synchronous node has to precess: one full turn per tropical year, rad/s. That is the whole definition — matching it is what keeps the orbit fixed relative to the Sun. */
const SUN_SYNCHRONOUS_NODAL_RATE_RAD_S = (2 * Math.PI) / (365.2422 * 86_400);

/**
 * The inclination that makes a circular orbit of radius `radiusKm` sun-synchronous, degrees.
 *
 * J2 drags an orbit's node around at
 *
 *     dΩ/dt = −(3/2)·J2·(R_ref/a)²·n·cos(i),     n = √(μ/a³)
 *
 * and sun-synchronous means setting that equal to the parent's own rate around the Sun. Solving for
 * `i` gives the relation below. `cos(i)` comes out negative, so every sun-synchronous orbit is
 * retrograde — and it steepens with altitude, because `n` and `(R_ref/a)²` both fall as `a` grows,
 * so a higher orbit needs a `cos(i)` further from zero to precess as fast.
 *
 * Returns NaN past the radius where the required `|cos(i)| > 1` and sun-synchrony is unreachable
 * at any inclination (~12,350 km for Earth, i.e. ~5,980 km altitude); the caller reports that.
 */
function sunSynchronousInclinationDeg(radiusKm: number, gm: number, j2: number, referenceRadiusKm: number): number {
  const meanMotionRadS = Math.sqrt(gm / radiusKm ** 3);
  const precessionPerCosI = -1.5 * j2 * (referenceRadiusKm / radiusKm) ** 2 * meanMotionRadS;
  return (Math.acos(SUN_SYNCHRONOUS_NODAL_RATE_RAD_S / precessionPerCosI) * 180) / Math.PI;
}

/**
 * Where member `index` sits across an altitude band, as a radius from the parent's centre.
 *
 * Interpolates on radius *squared*, not radius. Area grows as r², so stepping linearly would crowd
 * the inner edge and thin out the outer one; this way the ring is evenly dense all the way across,
 * which is what makes it read as a surface rather than a set of concentric circles.
 */
function ringRadiusKm(innerKm: number, outerKm: number, index: number, count: number): number {
  if (count < 2 || innerKm === outerKm) return innerKm;
  const fraction = index / (count - 1);
  return Math.sqrt(innerKm ** 2 + (outerKm ** 2 - innerKm ** 2) * fraction);
}

/** An IAU pole as published (equatorial right ascension/declination) turned into a unit vector in the ecliptic frame this app stores every element set in. */
function eclipticPoleAxis(pole: { rightAscensionDeg: number; declinationDeg: number }): Vector3AU {
  return poleToEclipticNormal({ raDeg: pole.rightAscensionDeg, decDeg: pole.declinationDeg });
}

/**
 * The (inclination, ascending node) pair describing the plane whose normal is `normal` — the
 * inverse of `orbitNormal`, which gives ĥ = [sin Ω sin i, −cos Ω sin i, cos i]. Reading `i` off the
 * z component and `Ω` from `atan2(x, −y)` undoes exactly that.
 *
 * Shared because three kinds now need it: a plane is far easier to *build* as a normal (a pole, a
 * terminator, a meridian through a hovering sail) than as a pair of angles, so each one constructs
 * the vector and converts here rather than re-deriving the same two lines.
 */
function planeAngles(normal: Vector3AU): { iDeg: number; omDeg: number } {
  return {
    iDeg: (Math.acos(normal.z) * 180) / Math.PI,
    omDeg: ((((Math.atan2(normal.x, -normal.y) * 180) / Math.PI) % 360) + 360) % 360,
  };
}

/** Unit vector along the ascending node of a plane at longitude `omDeg` — where the perifocal x-axis points when `w` is 0, so it is the direction a circular orbit's mean anomaly is measured from. See `perifocalToEcliptic`'s first column. */
function nodeDirection(omDeg: number): Vector3AU {
  const om = (omDeg * Math.PI) / 180;
  return { x: Math.cos(om), y: Math.sin(om), z: 0 };
}

function cross(a: Vector3AU, b: Vector3AU): Vector3AU {
  return { x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x };
}

function dot(a: Vector3AU, b: Vector3AU): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

/** Any unit vector perpendicular to `axis`, picked via the basis direction `axis` leans on least so the cross product is never near-degenerate. */
function perpendicularTo(axis: Vector3AU): Vector3AU {
  const smallest =
    Math.abs(axis.x) <= Math.abs(axis.y) && Math.abs(axis.x) <= Math.abs(axis.z)
      ? { x: 1, y: 0, z: 0 }
      : Math.abs(axis.y) <= Math.abs(axis.z)
        ? { x: 0, y: 1, z: 0 }
        : { x: 0, y: 0, z: 1 };
  const perpendicular = cross(axis, smallest);
  const length = Math.hypot(perpendicular.x, perpendicular.y, perpendicular.z);
  return { x: perpendicular.x / length, y: perpendicular.y / length, z: perpendicular.z / length };
}

/**
 * Elements for one member of a constellation — `index` of `count`, both 0-based and 1 for a lone
 * body. Every kind spreads its members evenly around the orbit in mean anomaly; the sun-synchronous
 * kind additionally spreads them across its altitude band, and switches to golden-angle phasing
 * when it does (see GOLDEN_ANGLE_DEG for why even spacing would draw a spiral instead of a ring).
 */
function resolveOrbit(
  orbit: SyntheticOrbitSource,
  /** Planets and major moons alike — a co-orbital body can share either one's orbit. */
  bodies: Map<string, CelestialObject>,
  epochJD: number,
  index: number,
  count: number,
): { elements: OrbitalElements; parentId?: string; hovers?: boolean } {
  const planets = bodies;
  // Mean anomaly rather than true anomaly, so the spacing is even in *time* as well as in angle —
  // identical for a circular orbit, and the right one to generalise from if an eccentric
  // constellation ever turns up.
  const evenPhaseDeg = (360 * index) / count;
  switch (orbit.kind) {
    case 'heliocentric':
      return {
        elements: {
          a: orbit.a,
          e: orbit.e,
          iDeg: orbit.iDeg,
          omDeg: orbit.omDeg,
          wDeg: orbit.wDeg,
          ma0Deg: (orbit.ma0Deg + evenPhaseDeg) % 360,
          epochJD: orbit.epochJD ?? J2000_JD,
        },
      };
    case 'parentRelative':
      return {
        parentId: orbit.parentId,
        elements: {
          a: orbit.a,
          e: orbit.e,
          iDeg: orbit.iDeg,
          omDeg: orbit.omDeg,
          wDeg: orbit.wDeg,
          ma0Deg: (orbit.ma0Deg + evenPhaseDeg) % 360,
          epochJD: orbit.epochJD ?? J2000_JD,
          meanMotionRadPerDayOverride: orbit.meanMotionRadPerDayOverride,
        },
      };
    case 'coOrbital': {
      const reference = planets.get(orbit.referenceId);
      if (!reference) {
        throw new Error(`coOrbital orbit names unknown referenceId "${orbit.referenceId}" — must be one of ${[...planets.keys()].join(', ')}`);
      }
      const referenceElements = reference.elements;

      // Rebase onto the app's epoch: carry the reference's mean anomaly forward to the instant the
      // map is actually drawn, and store it there. Position-preserving, and it removes a long lever
      // arm — the Moon's elements are quoted at J2000, some 12,200 revolutions before the epoch, so
      // a member whose semi-major axis differs by even a fraction of a percent would propagate to a
      // completely different part of the orbit. Rebasing means a radial spread stays a spread.
      const meanMotionRadPerDay = orbitMeanMotionRadPerDay(referenceElements);
      const daysElapsed = epochJD - referenceElements.epochJD;
      const referenceMeanAnomalyDeg =
        referenceElements.ma0Deg + (meanMotionRadPerDay * daysElapsed * 180) / Math.PI;

      // One seeded stream per member, so a swarm is a cloud rather than a lattice and is identical
      // on every build. Sum of three uniforms ≈ normal, the same idiom habitatSizing.ts draws with.
      const spread = orbit.spread;
      const random = seededRandom(`${orbit.referenceId}:${orbit.phaseOffsetDeg}:${index}`, 'coOrbitalSwarm');
      const normal = () => (spread ? random() + random() + random() - 1.5 : 0) / 0.5;

      const semiMajorAxis = referenceElements.a * (1 + (spread?.radialFraction ?? 0) * normal());
      // A swarm is a cloud *around* the Lagrange point, so the spread does all the distributing and
      // the even-phase term must not also apply — it would smear the members right around the orbit
      // and there would be no swarm left. Without a spread, spacing them around the orbit is the
      // only sensible reading of a co-orbital constellation, so it stays the default.
      const alongOrbitDeg = spread ? (spread.phaseDeg ?? 0) * normal() : evenPhaseDeg;

      return {
        ...(reference.parentId ? { parentId: reference.parentId } : {}),
        elements: {
          ...referenceElements,
          a: semiMajorAxis,
          iDeg: referenceElements.iDeg + (spread?.inclinationDeg ?? 0) * normal(),
          // The offset goes on the argument of periapsis, *not* the mean anomaly — this is the
          // whole trick, and it matters because these orbits are eccentric.
          //
          // L4/L5 are defined by an equilateral triangle: same distance from the parent as the
          // reference, 60° round from it. Advancing mean anomaly by 60° moves 60° *along the
          // ellipse*, which on the Moon's e = 0.065 orbit lands ~25,000 km off in radius and, for
          // the trailing point, 6° short of 60°. Rotating the orbit instead — same a, e and mean
          // anomaly, so the same true anomaly and the same radius — sweeps the position exactly 60°
          // about the orbit normal at unchanged distance. Equilateral by construction, and it stays
          // that way, since both bodies keep identical mean motion.
          wDeg: (((referenceElements.wDeg + orbit.phaseOffsetDeg + alongOrbitDeg) % 360) + 360) % 360,
          ma0Deg: ((referenceMeanAnomalyDeg % 360) + 360) % 360,
          epochJD,
          // Kepler's third law against the reference's own orbit, so a member that sits further out
          // also moves slower — no GM needed, since the reference supplies both `a` and `n`.
          ...(referenceElements.meanMotionRadPerDayOverride !== undefined
            ? {
                meanMotionRadPerDayOverride:
                  referenceElements.meanMotionRadPerDayOverride * (referenceElements.a / semiMajorAxis) ** 1.5,
              }
            : {}),
        },
      };
    }
    case 'synchronous': {
      const parent = planets.get(orbit.parentId);
      if (!parent) {
        throw new Error(`synchronous orbit names unknown parentId "${orbit.parentId}" — must be one of ${[...planets.keys()].join(', ')}`);
      }
      const siderealDayS = PLANET_SIDEREAL_DAY_S[orbit.parentId];
      const pole = PLANET_POLE_J2000_DEG[orbit.parentId];
      const radiusKm = synchronousOrbitRadiusKm(orbit.parentId);
      if (siderealDayS === undefined || pole === undefined || radiusKm === undefined) {
        throw new Error(`no GM, rotation period or pole for "${orbit.parentId}" — see planetPhysics.ts`);
      }
      const periodSeconds = Math.abs(siderealDayS);

      // The equator *is* the plane normal to the pole, so there is no inclination to solve for —
      // only a frame to convert. `orbitNormal` is not needed here the way the SSO case needs it: the
      // pole is already the normal, it just has to be expressed in the ecliptic.
      const normal = eclipticPoleAxis(pole);
      const { iDeg, omDeg } = planeAngles(normal);

      return {
        parentId: orbit.parentId,
        elements: {
          a: radiusKm / AU_KM,
          e: 0,
          iDeg,
          omDeg,
          wDeg: 0,
          // Evenly spaced around the ring: it is one circle, so equal arcs are right and the golden
          // angle would be wrong (see the sunSynchronous case, where radius varies and it isn't).
          ma0Deg: evenPhaseDeg,
          epochJD,
          meanMotionRadPerDayOverride: (2 * Math.PI * 86_400) / periodSeconds,
        },
      };
    }

    case 'sunSynchronous': {
      const parent = planets.get(orbit.parentId);
      const gm = PLANET_GM_KM3_S2[orbit.parentId];
      if (!parent || gm === undefined) {
        throw new Error(`sunSynchronous orbit names unknown parentId "${orbit.parentId}" — must be one of ${Object.keys(PLANET_GM_KM3_S2).join(', ')}`);
      }
      const parentRadiusKm = parent.physical.radiusKm;
      if (parentRadiusKm === undefined) throw new Error(`sunSynchronous orbit needs a radius for "${orbit.parentId}"`);
      const oblateness = PLANET_OBLATENESS[orbit.parentId];
      if (!oblateness) throw new Error(`sunSynchronous orbit needs a J2 for "${orbit.parentId}"`);

      // A band spreads the constellation radially into a ring; a single altitude keeps it a circle.
      const band = typeof orbit.altitudeKm === 'number'
        ? { minKm: orbit.altitudeKm, maxKm: orbit.altitudeKm }
        : orbit.altitudeKm;
      if (band.maxKm < band.minKm) throw new Error(`sunSynchronous altitudeKm range is inverted: ${band.minKm}–${band.maxKm}`);
      const spreadsRadially = band.maxKm > band.minKm;

      const radiusKm = ringRadiusKm(parentRadiusKm + band.minKm, parentRadiusKm + band.maxKm, index, count);
      const periodSeconds = 2 * Math.PI * Math.sqrt(radiusKm ** 3 / gm);
      // Even spacing is right for a single circle — it is a Walker ring, and the members should sit
      // an equal arc apart. It is wrong the moment radius varies, because radius and phase would
      // then advance together and draw one spiral arm. See GOLDEN_ANGLE_DEG.
      const phaseDeg = spreadsRadially ? (index * GOLDEN_ANGLE_DEG) % 360 : evenPhaseDeg;

      // The plane, built where a sun-synchronous orbit is actually defined — against the parent's
      // *equator* — and then rotated into the ecliptic frame the app stores elements in.
      //
      // Inclination is whatever makes this particular radius sun-synchronous, so members at
      // different altitudes sit in genuinely different planes (98.2° at 700 km, 110.6° at 2800 km
      // for Earth). They are emphatically not coplanar, and a constellation spread across a band
      // reads as a fanned rosette rather than a flat ring — which is what a real one looks like.
      const inclinationEquatorialDeg = sunSynchronousInclinationDeg(radiusKm, gm, oblateness.j2, oblateness.referenceRadiusKm);
      if (!Number.isFinite(inclinationEquatorialDeg)) {
        throw new Error(
          `sunSynchronous orbit at ${Math.round(radiusKm - parentRadiusKm)} km above ${orbit.parentId} is out of reach: ` +
            'no inclination precesses fast enough. Lower the altitude band.',
        );
      }

      // The ascending node, placed a quarter turn from the Sun in right ascension — a dawn–dusk
      // orbit, which rides the terminator and keeps the arrays lit. That is the reason a
      // solar-powered payload picks this orbit over any other sun-synchronous one.
      //
      // Both quarter turns are dawn–dusk orbits, and they are *not* equivalent: away from the
      // equinoxes the Sun sits well off the equator, so one branch tips into the sunlight and the
      // other away from it. Rather than fixing a 06:00-or-18:00 convention and hoping, both are
      // tried and the better-lit one wins — measured as how far the Sun sits out of the orbital
      // plane, which is the beta angle that decides whether the orbit is eclipsed at all.
      const toSunEcliptic = sunDirectionFrom(computePosition(parent.elements, epochJD));
      const sunRightAscensionDeg =
        (Math.atan2(eclipticToEquatorial(toSunEcliptic).y, eclipticToEquatorial(toSunEcliptic).x) * 180) / Math.PI;

      // Equatorial (i, Ω) → plane normal → ecliptic → back to (i, Ω). `orbitNormal` is frame-
      // agnostic: it turns a pair of angles into the normal of the plane they describe, in whatever
      // frame they were measured in.
      const normalFor = (nodeDeg: number) => equatorialToEcliptic(orbitNormal(inclinationEquatorialDeg, nodeDeg));
      const sunOutOfPlane = (candidate: Vector3AU) => Math.abs(dot(candidate, toSunEcliptic));
      const [normal] = [normalFor(sunRightAscensionDeg + 90), normalFor(sunRightAscensionDeg - 90)].sort(
        (left, right) => sunOutOfPlane(right) - sunOutOfPlane(left),
      );
      const { iDeg, omDeg } = planeAngles(normal);

      return {
        parentId: orbit.parentId,
        elements: {
          a: radiusKm / AU_KM,
          // Circular, so the periapsis is undefined and the argument of it is arbitrary; mean
          // anomaly is then measured straight from the ascending node, which is what makes spacing
          // a constellation in `ma0Deg` mean spacing it around the ring.
          e: 0,
          iDeg,
          omDeg,
          wDeg: 0,
          ma0Deg: phaseDeg,
          epochJD,
          meanMotionRadPerDayOverride: (2 * Math.PI) / (periodSeconds / 86_400),
        },
      };
    }

    case 'statite': {
      if (!(orbit.distanceAU > 0)) throw new Error(`statite distanceAU must be positive, got ${orbit.distanceAU}`);
      if (!(orbit.capAngleDeg > 0) || orbit.capAngleDeg >= 90) {
        throw new Error(`statite capAngleDeg must be in (0, 90), got ${orbit.capAngleDeg} — a cap reaching the equator is not over a pole`);
      }

      const axis = eclipticPoleAxis(SUN_POLE_J2000_DEG);

      // Where in the cap this member sits. Equal *solid angle* per member, not equal angle:
      // cos θ = 1 − t·(1 − cos α) spreads them evenly over the cap's area, where stepping θ
      // linearly would pile them up on the axis, since a ring at polar angle θ has circumference
      // ∝ sin θ. The half-step keeps the first member off the axis and the last inside the rim.
      const capFraction = count < 2 ? 0 : (index + 0.5) / count;
      const cosPolar = 1 - capFraction * (1 - Math.cos((orbit.capAngleDeg * Math.PI) / 180));
      const sinPolar = Math.sqrt(Math.max(0, 1 - cosPolar ** 2));
      // Golden angle, for the same reason the sun-synchronous band uses it: polar angle climbs
      // monotonically with the index, so advancing azimuth evenly too would keep the two in lockstep
      // and wind the whole array into a single spiral arm. See GOLDEN_ANGLE_DEG.
      const azimuthRad = (((index * GOLDEN_ANGLE_DEG) % 360) * Math.PI) / 180;

      // An orthonormal frame around the **north** axis, for both poles, with the south array taken
      // as the point reflection of the north one at the end. Flipping the axis instead would also
      // flip the frame built from it, reflecting the azimuth pattern rather than reversing it — the
      // two arrays would still be congruent caps but would no longer be member-for-member mirrors,
      // and nothing would hold them in step if either side's spread ever changed.
      //
      // `perpendicularTo` fixes the zero of azimuth arbitrarily, which is fine — there is nothing
      // for a swarm's azimuth to be measured from.
      const u = perpendicularTo(axis);
      const v = cross(axis, u);
      const cosAz = Math.cos(azimuthRad);
      const sinAz = Math.sin(azimuthRad);
      const sign = orbit.pole === 'north' ? 1 : -1;
      const direction = {
        x: sign * (cosPolar * axis.x + sinPolar * (cosAz * u.x + sinAz * v.x)),
        y: sign * (cosPolar * axis.y + sinPolar * (cosAz * u.y + sinAz * v.y)),
        z: sign * (cosPolar * axis.z + sinPolar * (cosAz * u.z + sinAz * v.z)),
      };

      // Now the placement device. There is no orbit here — the whole point of a statite is that it
      // does not have one — but positions on the map come from `computePosition`, so what is emitted
      // is the circular element set that evaluates to `distanceAU · direction` at the app's fixed
      // epoch: a plane through the sail and the pole axis, and a mean anomaly equal to the body's
      // angle from that plane's ascending node. `hovers: true` is what tells the UI not to believe
      // the orbit it could draw from these numbers.
      //
      // The plane's normal is the "east" direction of the frame above, which is perpendicular to
      // `direction` by construction (`direction` has no component along it) and never degenerate —
      // and still perpendicular after the southern reflection, since negating a vector leaves it in
      // every plane through the origin it was already in.
      const normal = { x: -sinAz * u.x + cosAz * v.x, y: -sinAz * u.y + cosAz * v.y, z: -sinAz * u.z + cosAz * v.z };
      const { iDeg, omDeg } = planeAngles(normal);
      const node = nodeDirection(omDeg);
      // With w = 0 and e = 0, `perifocalToEcliptic` maps mean anomaly onto the arc from `node`
      // toward `normal × node` — so the angle of `direction` in that basis is the mean anomaly that
      // lands on it.
      const inPlane = cross(normal, node);
      const ma0Deg = ((((Math.atan2(dot(direction, inPlane), dot(direction, node)) * 180) / Math.PI) % 360) + 360) % 360;

      return {
        hovers: true,
        elements: { a: orbit.distanceAU, e: 0, iDeg, omDeg, wDeg: 0, ma0Deg, epochJD },
      };
    }
  }
}

function resolveHabitat(
  source: SyntheticHabitatSource | undefined,
  bodyName: string,
  onWarning?: (message: string) => void,
): HabitatAssignment | undefined {
  if (!source) return undefined;
  const { errors, warnings } = validateHabitatDesign(source);
  // Reported only where someone can act on it — the build passes a reporter, the browser doesn't,
  // since a warning about a record that shipped anyway is noise in a user's console.
  for (const warning of warnings) onWarning?.(`${bodyName}: ${warning}`);
  // Errors still throw everywhere. The build validates this very source with this very function, so
  // reaching one at runtime means the shipped asset was edited by hand into an inconsistent state.
  if (errors.length > 0) {
    throw new Error(`${bodyName}'s habitat is inconsistent:\n  - ${errors.join('\n  - ')}`);
  }
  // No `composition`: there is no host asteroid this was rolled from — see HabitatAssignment.
  return { type: source.type, design: source };
}

/** `Meridian {n}` → `Meridian 007`; a name with no placeholder gets the index appended. Zero-padded to the width of the largest index so they sort and align. */
function memberName(pattern: string, index: number, count: number): string {
  const numbered = String(index).padStart(String(count).length, '0');
  return pattern.includes('{n}') ? pattern.replaceAll('{n}', numbered) : `${pattern} ${numbered}`;
}

export function expandSyntheticBodies(
  sources: SyntheticBodySource[],
  bodies: CelestialObject[],
  epochJD: number,
  /** Where validation warnings go. The build passes one; the browser leaves it out. */
  onWarning?: (message: string) => void,
): CelestialObject[] {
  const planetsById = new Map(bodies.map((body) => [body.id, body]));
  const seenIds = new Set<string>();
  const objects: CelestialObject[] = [];

  for (const source of sources) {
    const baseId = source.id.startsWith(SYNTHETIC_ID_PREFIX) ? source.id : `${SYNTHETIC_ID_PREFIX}${source.id}`;
    const count = source.constellation?.count ?? 1;
    if (!Number.isInteger(count) || count < 1) throw new Error(`${baseId}: constellation.count must be a positive integer`);
    // Each distinct design is validated once rather than once per member: every member sharing a
    // variant carries the identical record, so a per-member check would report the same problem
    // hundreds of times.
    const variants = source.constellation?.variants ?? [{ share: 1 }];
    if (variants.some((variant) => !Number.isInteger(variant.share) || variant.share < 1)) {
      throw new Error(`${baseId}: every constellation variant needs a positive integer share`);
    }
    const designs = variants.map((variant) => {
      const habitatSource = variant.habitat ?? source.habitat;
      const shapeType = variant.shapeType ?? source.shapeType;
      if (!shapeType) throw new Error(`${baseId}: no shapeType, on the entry or its variant`);
      return {
        shapeType,
        physical: variant.physical ?? source.physical,
        habitat: habitatSource ? resolveHabitat(habitatSource, `${source.name} (${habitatSource.type})`, onWarning) : undefined,
      };
    });
    const pattern = variantPattern(variants.map((variant) => variant.share));

    for (let index = 0; index < count; index++) {
      const id = count === 1 ? baseId : `${baseId}-${memberName('{n}', index + 1, count)}`;
      if (seenIds.has(id)) throw new Error(`Duplicate synthetic body id "${id}"`);
      seenIds.add(id);

      // Per member: the orbit kind decides how the constellation is distributed, since only it
      // knows whether there is a radial band or a cloud to spread across as well as a phase.
      const { elements, parentId, hovers } = resolveOrbit(source.orbit, planetsById, epochJD, index, count);
      const design = designs[pattern[index % pattern.length]];

      objects.push({
        id,
        name: count === 1 ? source.name : memberName(source.name, index + 1, count),
        kind: 'synthetic',
        elements,
        physical: { diameterSource: 'measured', ...design.physical },
        shapeType: design.shapeType,
        ...(parentId ? { parentId } : {}),
        ...(hovers ? { hovers } : {}),
        ...(design.habitat ? { authoredHabitat: design.habitat } : {}),
      });
    }
  }

  return objects;
}
