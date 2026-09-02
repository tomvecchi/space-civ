import { seededRandom } from '../../data/proceduralSeed';

/**
 * The actual per-vertex displacement math behind AsteroidGeometry.ts, split out into its own
 * framework-agnostic module (no THREE.js — plain {x,y,z} triples instead of THREE.Vector3) so it
 * can run unchanged inside asteroidShape.worker.ts as well as (in principle) anywhere else that
 * doesn't want a three.js dependency, the same reasoning orbital-mechanics/coordinates.ts gives for
 * staying framework-agnostic.
 */

/** Below this diameter, a body is treated as maximally irregular — no hydrostatic-equilibrium rounding at all. */
const MIN_ROUND_DIAMETER_KM = 1;
/** Above this diameter, a body is treated as fully rounded. Real reference points: Ceres (~940 km) and Hygiea (~430 km) are both close to hydrostatic equilibrium; Vesta (~525 km) and Pallas (~510 km) notably aren't, so this is a smooth statistical trend, not a hard physical cutoff. */
const MAX_ROUND_DIAMETER_KM = 600;

/** Overall lumpiness (as a fraction of radius) for a maximally irregular (smallest) body — roughly matches the axis-ratio variation real small asteroids like Itokawa/Eros show. */
const MAX_MACRO_BUMP_HEIGHT = 0.35;

/** Diameter below which boulders become visible on the surface, fading in linearly as the body gets smaller — real rubble-pile bodies like Bennu/Itokawa/Ryugu are all well under this. */
const BOULDER_VISIBLE_DIAMETER_KM = 15;
const MAX_BOULDER_COUNT = 30;

/** A crater's raised rim as a fraction of its own bowl depth. */
const CRATER_RIM_HEIGHT_FACTOR = 0.5;
/**
 * How sharply a crater's rim falls off on either side of its nominal radius. Lower than it once
 * was (was 10): the mesh this displaces is a fixed ICOSPHERE_DETAIL=7 icosphere (~163,842
 * vertices, ~0.01 radian average vertex spacing — see AsteroidGeometry.ts) regardless of the
 * body's actual diameterKm, so a crater's *angular* radius (not its absolute km size) is what
 * determines how many vertices sample its profile. A sharper rim than the mesh can resolve doesn't
 * fail gracefully — it produces a locally near-vertical, under-sampled "cliff" a couple of vertices
 * wide that, viewed from a grazing angle (only reachable by zooming in close — see
 * buildCraterFeatures's MIN_CRATER_ANGULAR_RADIUS comment for why the inspector sidebar's camera
 * never shows this), reads as the crater's own unlit bowl interior bleeding through its lit rim.
 */
const CRATER_RIM_SHARPNESS = 6;
/** Never let overlapping features push a vertex closer to the center than this fraction of the mean radius — cheap insurance against pathological stacking, not something normal parameters ever approach. */
const MIN_RADIUS_FRACTION = 0.3;

interface Vec3 {
  x: number;
  y: number;
  z: number;
}

function dot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

interface CraterFeature {
  kind: 'crater';
  center: Vec3;
  angularRadius: number;
  /** Bowl depth, as a fraction of radius (always positive — the crater profile itself is what makes this a depression). */
  depth: number;
}

interface BumpFeature {
  kind: 'bump';
  center: Vec3;
  angularRadius: number;
  /** Fraction of radius — signed for macro shape (dents and bumps both), always positive for boulders. */
  height: number;
}

type SurfaceFeature = CraterFeature | BumpFeature;

/** Uniform random unit vector (point on the unit sphere). */
function randomUnitVector(random: () => number): Vec3 {
  const z = random() * 2 - 1;
  const theta = random() * Math.PI * 2;
  const r = Math.sqrt(Math.max(0, 1 - z * z));
  return { x: r * Math.cos(theta), y: r * Math.sin(theta), z };
}

function smoothstep01(t: number): number {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
}

/** 0 (smallest, maximally irregular) to 1 (largest, hydrostatic-equilibrium-round), eased and log-scaled since asteroid diameters span many orders of magnitude. */
function roundnessFactor(diameterKm: number): number {
  const logMin = Math.log10(MIN_ROUND_DIAMETER_KM);
  const logMax = Math.log10(MAX_ROUND_DIAMETER_KM);
  const logD = Math.log10(Math.max(diameterKm, MIN_ROUND_DIAMETER_KM));
  return smoothstep01((logD - logMin) / (logMax - logMin));
}

/** Radius (in x-units) beyond which a crater's rim is forced to exactly zero — see featureDisplacement. Must stay ≤ the `x >= 1.5` cull in displaceVertices's main loop, which otherwise assumes every feature's contribution is already negligible by then. */
const CRATER_RIM_CUTOFF_X = 1.5;
/** Width (in x-units) of the smooth taper bringing the rim to exactly zero at CRATER_RIM_CUTOFF_X — see featureDisplacement. */
const CRATER_RIM_TAPER_WIDTH_X = 0.5;

/**
 * Radial displacement (as a fraction of radius) a single feature contributes at normalized
 * distance `x` (0 = feature center, 1 = its nominal angular radius) from its own center.
 *
 * A crater is a parabolic bowl (zero right at and beyond its own radius) plus a raised rim
 * modeled as a Gaussian centered exactly on that radius — so the rim naturally straddles the
 * boundary (sloping down into the bowl on one side, down into the ejecta blanket on the other),
 * the way a real simple crater's rim does. A bump (used for both the macro shape and boulders) is
 * just a plain rounded dome.
 *
 * Both the bowl and the bump fall off via `smoothstep01`, not a raw `(1 - x²)` parabola truncated
 * at x=1: a plain parabola's *slope* doesn't reach zero at its own edge (it's still falling at
 * `2 * height` there), so simply clamping it to 0 beyond x=1 leaves a real crease in the displaced
 * surface — a geometric discontinuity in the surface normal, not just a shading quirk, right at
 * every single feature's own boundary. It's easy to miss face-on (the crease is nearly
 * imperceptible when the surface it's on is roughly perpendicular to both the camera and the
 * light), but becomes sharply visible at grazing viewing/lighting angles — exactly the "near the
 * limb / terminator" conditions this was originally mistaken for a rendering-pipeline bug (fixed
 * in the *same* main-map view and the inspector sidebar alike, since it's a property of the
 * geometry itself, not of either renderer). `smoothstep01` reaches both its endpoints with zero
 * derivative, so every feature blends into the surrounding surface with no crease.
 *
 * The rim has the same problem in a more severe form: a Gaussian never actually reaches zero, so
 * at `CRATER_RIM_CUTOFF_X` — where displaceVertices's main loop culls a feature as negligible and
 * stops evaluating it — the *raw* Gaussian is still ~8-22% of its own peak height (depending on
 * CRATER_RIM_SHARPNESS), meaning every crater would otherwise have a real, visible step at that
 * boundary circle, not just a slope crease. `taper` forces it smoothly to exactly zero (value and
 * slope) by that same cutoff, so the cull is exact rather than an approximation.
 */
function featureDisplacement(feature: SurfaceFeature, x: number): number {
  if (feature.kind === 'bump') {
    return feature.height * smoothstep01(1 - x);
  }
  const bowl = -feature.depth * smoothstep01(1 - x);
  const rimHeight = feature.depth * CRATER_RIM_HEIGHT_FACTOR;
  const rimDistance = x - 1;
  const rawRim = rimHeight * Math.exp(-(rimDistance * rimDistance) * CRATER_RIM_SHARPNESS);
  const taper = smoothstep01((CRATER_RIM_CUTOFF_X - x) / CRATER_RIM_TAPER_WIDTH_X);
  return bowl + rawRim * taper;
}

function buildMacroFeatures(random: () => number, roundness: number): SurfaceFeature[] {
  const height = MAX_MACRO_BUMP_HEIGHT * (1 - roundness);
  if (height < 0.001) return [];
  const count = 3 + Math.floor(random() * 4); // 3-6 large, overlapping lobes
  const features: SurfaceFeature[] = [];
  for (let i = 0; i < count; i++) {
    features.push({
      kind: 'bump',
      center: randomUnitVector(random),
      angularRadius: 0.9 + random() * 0.6, // ~50-85° across — big enough that a few of these alone give an elongated, lopsided silhouette
      height: (random() * 2 - 1) * height,
    });
  }
  return features;
}

/**
 * Floor on a crater's angular radius (radians), regardless of size class — well below this, the
 * mesh's fixed ~0.01 radian average vertex spacing (ICOSPHERE_DETAIL=7, ~163,842 vertices — see
 * AsteroidGeometry.ts; the same *angular* resolution applies no matter the body's actual
 * diameterKm, since mesh detail doesn't scale with it) can no longer sample the crater's
 * bowl+rim profile smoothly. ~0.06 keeps even the smallest craters spanning a good half-dozen
 * vertices across their radius — coarser than the smallest craters used to go (were down to
 * 0.03, ~3 vertices across), trading a little small-crater size variety for not visibly aliasing
 * at close range (see CRATER_RIM_SHARPNESS's comment for what that aliasing looks like).
 */
const MIN_CRATER_ANGULAR_RADIUS = 0.06;

/**
 * 3 size classes (few large basins, more medium, many small) with roughly realistic relative
 * counts — real crater populations follow a steep size-frequency power law, far more small craters
 * than large ones. `densityFactor` scales every class down together (see displaceVertices's doc
 * comment for why icy compositions get a much lower value): real icy surfaces (cryovolcanism,
 * viscous relaxation) erase craters over time in a way rocky surfaces don't.
 */
function buildCraterFeatures(random: () => number, densityFactor: number): SurfaceFeature[] {
  const classes: { countRange: [number, number]; radiusRange: [number, number]; depth: number }[] = [
    { countRange: [0, 3], radiusRange: [0.25, 0.45], depth: 0.12 },
    { countRange: [2, 8], radiusRange: [0.1, 0.22], depth: 0.09 },
    { countRange: [6, 20], radiusRange: [MIN_CRATER_ANGULAR_RADIUS, MIN_CRATER_ANGULAR_RADIUS * 2], depth: 0.045 },
  ];
  const features: SurfaceFeature[] = [];
  for (const cls of classes) {
    const [minCount, maxCount] = cls.countRange;
    const count = Math.round((minCount + random() * (maxCount - minCount)) * densityFactor);
    for (let i = 0; i < count; i++) {
      const [minRadius, maxRadius] = cls.radiusRange;
      features.push({
        kind: 'crater',
        center: randomUnitVector(random),
        angularRadius: minRadius + random() * (maxRadius - minRadius),
        depth: cls.depth,
      });
    }
  }
  return features;
}

/** Fades in linearly below BOULDER_VISIBLE_DIAMETER_KM — a rubble-pile surface texture only reads as "boulders" once individual rocks are a non-negligible fraction of the whole body. */
function buildBoulderFeatures(random: () => number, diameterKm: number): SurfaceFeature[] {
  const t = smoothstep01((BOULDER_VISIBLE_DIAMETER_KM - diameterKm) / BOULDER_VISIBLE_DIAMETER_KM);
  if (t < 0.01) return [];
  const count = Math.round(MAX_BOULDER_COUNT * t);
  const features: SurfaceFeature[] = [];
  for (let i = 0; i < count; i++) {
    features.push({
      kind: 'bump',
      center: randomUnitVector(random),
      angularRadius: 0.02 + random() * 0.04,
      height: (0.015 + random() * 0.02) * t,
    });
  }
  return features;
}

/**
 * Displaces `positions` (a flat `[x0,y0,z0,x1,y1,z1,...]` buffer of unit-sphere points) in place —
 * the expensive O(vertices × features) part of asteroid shape generation, run inside
 * asteroidShape.worker.ts so it never blocks the main thread. Deterministic: the same `identity`
 * always produces the same result (see data/proceduralSeed.ts; a different salt from
 * proceduralSpectralType.ts's, so the two draws never correlate). Three layers of randomly-placed
 * radial surface features, largest to smallest — see AsteroidGeometry.ts's doc comment for the
 * full rationale (macro shape / craters / boulders); `isIcy` (spectral type 'D'/'P') cuts crater
 * density to a quarter, standing in for cryovolcanism/viscous relaxation resurfacing.
 */
export function displaceVertices(positions: Float32Array, identity: string, diameterKm: number, spectralType: string): void {
  const random = seededRandom(identity, 'shape');
  const isIcy = spectralType === 'D' || spectralType === 'P';

  const features: SurfaceFeature[] = [
    ...buildMacroFeatures(random, roundnessFactor(diameterKm)),
    ...buildCraterFeatures(random, isIcy ? 0.25 : 1),
    ...buildBoulderFeatures(random, diameterKm),
  ];

  const count = positions.length / 3;
  for (let i = 0; i < count; i++) {
    const vx = positions[i * 3];
    const vy = positions[i * 3 + 1];
    const vz = positions[i * 3 + 2];
    const len = Math.sqrt(vx * vx + vy * vy + vz * vz) || 1;
    const v: Vec3 = { x: vx / len, y: vy / len, z: vz / len };

    let displacement = 0;
    for (const feature of features) {
      const angularDistance = Math.acos(clamp(dot(v, feature.center), -1, 1));
      const x = angularDistance / feature.angularRadius;
      if (x >= CRATER_RIM_CUTOFF_X) continue;
      displacement += featureDisplacement(feature, x);
    }
    const radius = Math.max(MIN_RADIUS_FRACTION, 1 + displacement);
    positions[i * 3] = v.x * radius;
    positions[i * 3 + 1] = v.y * radius;
    positions[i * 3 + 2] = v.z * radius;
  }
}
