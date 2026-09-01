import * as THREE from 'three';
import { seededRandom } from '../../data/proceduralSeed';

/**
 * ~10,242 vertices (20 * 4^5 faces, via Euler's formula) — plenty of resolution for the smallest
 * crater/boulder features to read clearly, and cheap enough not to matter: this only ever runs
 * once per selection change for a single object, never per-frame and never for more than one
 * asteroid at a time (the ~1.5M-object point cloud stays GPU points — see MinorPlanetField).
 */
const ICOSPHERE_DETAIL = 5;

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
/** How sharply a crater's rim falls off on either side of its nominal radius. */
const CRATER_RIM_SHARPNESS = 10;
/** Never let overlapping features push a vertex closer to the center than this fraction of the mean radius — cheap insurance against pathological stacking, not something normal parameters ever approach. */
const MIN_RADIUS_FRACTION = 0.3;

/**
 * Fallback composition for an 'irregular'-shaped body with no real spectral-classification concept
 * — currently just minor moons (see MinorMoonField.getInspectableAt), which never set
 * `physical.spectralType` at all. Defaults to icy rather than rocky: gas-giant satellites, even
 * captured/irregular ones, are predominantly volatile/ice-rich compared to the general
 * asteroid-belt population — see ShapeFactory.buildIrregularAsteroid and MapScene's minor-moon
 * selection handling, the two places this stands in for a real spectral type.
 */
export const DEFAULT_ICY_SPECTRAL_TYPE = 'D';

interface CraterFeature {
  kind: 'crater';
  center: THREE.Vector3;
  angularRadius: number;
  /** Bowl depth, as a fraction of radius (always positive — the crater profile itself is what makes this a depression). */
  depth: number;
}

interface BumpFeature {
  kind: 'bump';
  center: THREE.Vector3;
  angularRadius: number;
  /** Fraction of radius — signed for macro shape (dents and bumps both), always positive for boulders. */
  height: number;
}

type SurfaceFeature = CraterFeature | BumpFeature;

/** Uniform random unit vector (point on the unit sphere). */
function randomUnitVector(random: () => number): THREE.Vector3 {
  const z = random() * 2 - 1;
  const theta = random() * Math.PI * 2;
  const r = Math.sqrt(Math.max(0, 1 - z * z));
  return new THREE.Vector3(r * Math.cos(theta), r * Math.sin(theta), z);
}

function smoothstep01(t: number): number {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
}

/** 0 (smallest, maximally irregular) to 1 (largest, hydrostatic-equilibrium-round), eased and log-scaled since asteroid diameters span many orders of magnitude. */
function roundnessFactor(diameterKm: number): number {
  const logMin = Math.log10(MIN_ROUND_DIAMETER_KM);
  const logMax = Math.log10(MAX_ROUND_DIAMETER_KM);
  const logD = Math.log10(Math.max(diameterKm, MIN_ROUND_DIAMETER_KM));
  return smoothstep01((logD - logMin) / (logMax - logMin));
}

/**
 * Radial displacement (as a fraction of radius) a single feature contributes at normalized
 * distance `x` (0 = feature center, 1 = its nominal angular radius) from its own center.
 *
 * A crater is a parabolic bowl (zero right at and beyond its own radius) plus a raised rim
 * modeled as a Gaussian centered exactly on that radius — so the rim naturally straddles the
 * boundary (sloping down into the bowl on one side, down into the ejecta blanket on the other),
 * the way a real simple crater's rim does. A bump (used for both the macro shape and boulders) is
 * just a plain rounded dome.
 */
function featureDisplacement(feature: SurfaceFeature, x: number): number {
  if (feature.kind === 'bump') {
    if (x >= 1) return 0;
    return feature.height * (1 - x * x);
  }
  if (x >= 1.5) return 0;
  const bowl = -feature.depth * Math.max(0, 1 - x * x);
  const rimHeight = feature.depth * CRATER_RIM_HEIGHT_FACTOR;
  const rimDistance = x - 1;
  const rim = rimHeight * Math.exp(-(rimDistance * rimDistance) * CRATER_RIM_SHARPNESS);
  return bowl + rim;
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
 * 3 size classes (few large basins, more medium, many small) with roughly realistic relative
 * counts — real crater populations follow a steep size-frequency power law, far more small craters
 * than large ones. `densityFactor` scales every class down together (see AsteroidGeometry's
 * exported function for why icy compositions get a much lower value): real icy surfaces
 * (cryovolcanism, viscous relaxation) erase craters over time in a way rocky surfaces don't.
 */
function buildCraterFeatures(random: () => number, densityFactor: number): SurfaceFeature[] {
  const classes: { countRange: [number, number]; radiusRange: [number, number]; depth: number }[] = [
    { countRange: [0, 3], radiusRange: [0.25, 0.45], depth: 0.12 },
    { countRange: [2, 8], radiusRange: [0.1, 0.22], depth: 0.09 },
    { countRange: [6, 20], radiusRange: [0.03, 0.09], depth: 0.06 },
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

function applyFeatures(geometry: THREE.BufferGeometry, features: SurfaceFeature[]): void {
  const positionAttribute = geometry.getAttribute('position') as THREE.BufferAttribute;
  const vertex = new THREE.Vector3();
  for (let i = 0; i < positionAttribute.count; i++) {
    vertex.fromBufferAttribute(positionAttribute, i).normalize();
    let displacement = 0;
    for (const feature of features) {
      const angularDistance = Math.acos(THREE.MathUtils.clamp(vertex.dot(feature.center), -1, 1));
      const x = angularDistance / feature.angularRadius;
      if (x >= 1.5) continue;
      displacement += featureDisplacement(feature, x);
    }
    const radius = Math.max(MIN_RADIUS_FRACTION, 1 + displacement);
    positionAttribute.setXYZ(i, vertex.x * radius, vertex.y * radius, vertex.z * radius);
  }
  positionAttribute.needsUpdate = true;
}

/**
 * Builds a unique, deterministic, irregular asteroid shape from a unit icosphere — the same
 * real-world object always produces the same shape, seeded by `identity` (see
 * data/proceduralSeed.ts; a different salt from proceduralSpectralType.ts's, so the two draws
 * never correlate). Three layers of randomly-placed radial surface features, largest to smallest:
 *
 *  - A handful of large, smooth macro bumps/dents giving the body its overall irregular
 *    silhouette — height tapers to ~0 as `diameterKm` approaches hydrostatic equilibrium (see
 *    MAX_ROUND_DIAMETER_KM's comment for real reference points).
 *  - Craters at 3 size classes (few large basins, more medium, many small), each with a raised
 *    rim — count scaled down sharply for icy compositions (spectral type 'D'/'P' — see
 *    data/proceduralSpectralType.ts), whose surfaces get resurfaced by cryovolcanism/viscous
 *    relaxation rather than staying cratered the way a rocky body's does.
 *  - Boulders: many small rounded bumps, visible only below ~15 km diameter, below which a body's
 *    surface reads as a "rubble pile" of individual rocks rather than one smooth crust.
 *
 * Geometry is unit-radius; callers scale it to the body's real size (see ShapeFactory,
 * SelectedBodySphere) rather than baking scale in here, since neither caller shares this geometry
 * across objects anyway.
 */
export function buildAsteroidGeometry(identity: string, diameterKm: number, spectralType: string): THREE.BufferGeometry {
  const geometry = new THREE.IcosahedronGeometry(1, ICOSPHERE_DETAIL);
  const random = seededRandom(identity, 'shape');
  const isIcy = spectralType === 'D' || spectralType === 'P';

  const features: SurfaceFeature[] = [
    ...buildMacroFeatures(random, roundnessFactor(diameterKm)),
    ...buildCraterFeatures(random, isIcy ? 0.25 : 1),
    ...buildBoulderFeatures(random, diameterKm),
  ];

  applyFeatures(geometry, features);
  geometry.computeVertexNormals();
  // Neither Icosahedron/PolyhedronGeometry's constructor computes one, and displacement can push
  // vertices meaningfully past radius 1 (macro bumps especially) — without this, frustum culling
  // would use a stale/absent bounds check rather than this shape's actual extent.
  geometry.computeBoundingSphere();
  return geometry;
}
