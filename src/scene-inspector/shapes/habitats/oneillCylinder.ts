import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ROTATING_GEOMETRY } from '../../../data/habitatCatalog';
import type { RotatingDesign } from '../../../data/habitatDesign';
import {
  finishModel,
  gridSurface,
  horizontalRing,
  hullPlating,
  radialCylinder,
  toNonIndexed,
  type HabitatModel,
  type Spinner,
  type SurfacePoint,
} from './habitatModel';
import { habitatMaterials, type HabitatMaterials, type StructuralFinish } from './habitatMaterials';
import { cloudCover, cloudDeck, hasClouds, INTERIOR_CLOUD_HEIGHT_M, landBiome, landLayout, landMaterial, varyLandByHull, type CloudCover, type LandStrip } from './landscape';
import { separatePowerGear, type PowerSupply } from './powerSource';

/**
 * The O'Neill cylinder — "Island Three", after Gerard O'Neill's *The High Frontier* (1976) and the
 * 1977 NASA Ames studies: a long cylinder spun for gravity, its spin axis pointed at the Sun, built in
 * counter-rotating pairs so the complex as a whole carries no net angular momentum and can be
 * turned to track the Sun.
 *
 * Built at R = 1 (the spin radius) and normalised by finishModel. From the design record:
 *  - length L from `lengthM` (the catalogue's 8R);
 *  - `hullCount` hulls — 2, or a 4/6/8-hull complex — laid out as mirror-image pairs side by side;
 *  - land use following population density, on the same landscape as the torus (landscape.ts);
 *  - spin at the design's own rate, each pair's two hulls turning opposite ways.
 *
 * Each hull, around its circumference, alternates three **land** strips with three **window**
 * strips — the catalogue's "half the lateral area is window". Opposite each window, hinged at the
 * hull's far (anti-Sun) end and splayed open like petals, is a long flat **mirror**: sunlight
 * travelling down the axis strikes its inner face and is thrown in through the window onto the land
 * strip across the cylinder. (Closing the mirrors is how Island Three makes night; here they're
 * fixed open at MIRROR_OPEN_ANGLE.) Around the Sun-facing end turns a ring of **agricultural pods**,
 * farmed separately from the residential valleys under their own unfiltered sunlight; the far end
 * carries the heat **radiators**. A stationary frame joins the pair's end bearings.
 *
 * The axis points at the Sun by design: built with the Sun at +Y, and turned to it by `orient`
 * (SunAlignment 'axis').
 *
 * Its **power** (powerSource.ts) can't go on the hulls: their sunward ends carry the agricultural rings
 * and their sides the windows, and down the sunlight a whole hull shows only its end cap. So a stationary
 * annulus of panels square to the Sun hangs off the anti-Sun end of the frame, out past every mirror's
 * reach, where it shades none of their light; past SOLAR_POWER_MAX_AU, a fusion plant there instead.
 */
export function buildOneillCylinder(design: RotatingDesign, seed: number, finish?: StructuralFinish, power?: PowerSupply): HabitatModel {  const R = 1;
  const L = (design.lengthM ?? (ROTATING_GEOMETRY.oneillClassic.lengthCoefficient ?? 8) * design.spinRadiusM) / design.spinRadiusM;
  const materials = habitatMaterials(finish);

  // Clouds, if the land is far enough from the axis — its headroom — for weather of its own.
  const strip = landStrip(R, L, design);
  const clouds = hasClouds(LAND_RADIUS_R * design.spinRadiusM) ? cloudCover(strip, seed, { strips: [0, STRIP_COUNT - 1] }) : undefined;

  // One hull's worth of meshes, shared by every hull in the complex.
  const hullMeshes = buildHull(R, L, design, seed, materials, strip, clouds);

  // Mirror-image pairs, side by side along Z. Each pair's second hull is the first reflected across
  // the pair's midplane (scale.x = −1) and spun the other way, so the two stay mirror images all the
  // way round and their mirrors can never meet as long as the pair is wider than two mirror reaches.
  const spacing = 2 * mirrorReach(R, L) + 0.5 * R;
  const pairCount = Math.max(1, Math.round(design.hullCount / 2));
  const hullsPerPair = design.hullCount === 1 ? 1 : 2;
  const spinners: Spinner[] = [];
  const hullPositions: THREE.Vector3[] = [];
  const content = new THREE.Group();
  for (let pair = 0; pair < pairCount; pair++) {
    const z = (pair - (pairCount - 1) / 2) * spacing;
    for (let member = 0; member < hullsPerPair; member++) {
      const x = hullsPerPair === 1 ? 0 : (member === 0 ? -0.5 : 0.5) * spacing;
      const hull = new THREE.Group();
      for (const mesh of hullMeshes) hull.add(mesh.clone());
      // Its own land: the clones share the first hull's, and each hull rolls its own biome.
      varyLandByHull(hull, pair * hullsPerPair + member);
      hull.position.set(x, 0, z);
      if (member === 1) hull.scale.x = -1;
      content.add(hull);
      spinners.push({ object: hull, direction: member === 0 ? 1 : -1 });
      hullPositions.push(hull.position.clone());
    }
  }
  content.add(new THREE.Mesh(buildComplexFrame(R, L, hullPositions, spacing), materials.frame));
  // Clear of every hull's mirrors and agricultural ring, seen down the axis.
  const sunwardReach = Math.max(mirrorReach(R, L), (AGRICULTURAL_RING_RADIUS_R + 0.1) * R);
  const clearRadius = (Math.max(...hullPositions.map((position) => Math.hypot(position.x, position.z))) + sunwardReach) * 1.05;
  content.add(
    ...separatePowerGear(power, { unitM: design.spinRadiusM / R, anchorY: -(L / 2 + (FRAME_OFFSET_R + 0.45) * R), alignment: 'axis', clearRadius }, materials, seed),
  );

  return finishModel({
    content,
    kmPerUnit: design.spinRadiusM / 1000 / R,
    spinners,
    spinRateRpm: design.spinRateRpm,
    viewDirection: new THREE.Vector3(0.6, 0.35, 1),
    sunAlignment: 'axis',
    animate: clouds ? (elapsedS) => clouds.update(elapsedS) : undefined,
  });
}

// ---------------------------------------------------------------------------
// Layout
// ---------------------------------------------------------------------------

const STRIP_COUNT = 3;
/** Each land strip and each window strip spans this much of the circumference. */
const STRIP_ANGLE = Math.PI / STRIP_COUNT;
/** How far each mirror is swung open from the hull, radians. */
const MIRROR_OPEN_ANGLE = (18 * Math.PI) / 180;
/** Mirror length as a fraction of the hull's — a little short, so the hinge clears the end cap's rim. */
const MIRROR_LENGTH_FRACTION = 0.97;
/** How far the end caps bulge past the cylinder's ends, in R. */
const CAP_BULGE_R = 0.3;
const AGRICULTURAL_RING_RADIUS_R = 1.7;
const AGRICULTURAL_POD_COUNT = 30;
/** Height of the stationary end frame past each cap's rim, in R — past the agricultural ring. */
const FRAME_OFFSET_R = CAP_BULGE_R + 0.95;
/** Radius of the inner land surface, inside the hull's skin. */
const LAND_RADIUS_R = 0.985;

const TAU = 2 * Math.PI;

/** Centre angles of the land strips; the windows sit between them. */
function landStripCentre(k: number): number {
  return k * 2 * STRIP_ANGLE;
}
function windowCentre(k: number): number {
  return landStripCentre(k) + STRIP_ANGLE;
}

/** Window chord, which is what a mirror needs to be wide to fill it. */
function mirrorWidth(R: number): number {
  return 2 * R * Math.sin(STRIP_ANGLE / 2);
}

/** How far from its hull's axis an open mirror's farthest corner reaches. */
function mirrorReach(R: number, L: number): number {
  const length = MIRROR_LENGTH_FRACTION * L;
  const tipRadial = R * 1.03 + length * Math.sin(MIRROR_OPEN_ANGLE);
  return Math.hypot(tipRadial, mirrorWidth(R) / 2);
}

// ---------------------------------------------------------------------------
// One hull
// ---------------------------------------------------------------------------

function buildHull(R: number, L: number, design: RotatingDesign, seed: number, materials: HabitatMaterials, strip: LandStrip, clouds: CloudCover | undefined): THREE.Mesh[] {
  return [
    new THREE.Mesh(buildShell(R, L, seed), materials.hull),
    new THREE.Mesh(buildWindows(R, L), materials.glass),
    buildLand(R, L, strip, design, seed, clouds),
    ...(clouds ? [cloudDeck(buildCloudSheets(R, L, INTERIOR_CLOUD_HEIGHT_M / design.spinRadiusM), clouds)] : []),
    new THREE.Mesh(buildHullFrame(R, L), materials.frame),
    new THREE.Mesh(buildRadiators(R, L), materials.radiator),
    new THREE.Mesh(buildAgriculturalPods(R, L), materials.greenhouse),
    ...buildMirrors(R, L, materials),
  ];
}

function cylinderPoint(radius: number, angle: number, y: number): THREE.Vector3 {
  return new THREE.Vector3(radius * Math.cos(angle), y, radius * Math.sin(angle));
}

function outward(angle: number): THREE.Vector3 {
  return new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle));
}

/** The opaque skin: the hull behind each land strip, plus the two domed end caps. Plated. */
function buildShell(R: number, L: number, seed: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const acrossCells = 12;
  const alongCells = Math.round((acrossCells * L) / (R * STRIP_ANGLE));
  for (let k = 0; k < STRIP_COUNT; k++) {
    const start = landStripCentre(k) - STRIP_ANGLE / 2;
    parts.push(
      gridSurface(
        alongCells,
        acrossCells,
        (u, v) => {
          const angle = start + v * STRIP_ANGLE;
          return { position: cylinderPoint(R, angle, (u - 0.5) * L), normal: outward(angle) };
        },
        hullPlating(seed + k),
      ),
    );
  }
  for (const end of [1, -1]) {
    parts.push(
      gridSurface(
        96,
        14,
        (u, v) => {
          // An ellipsoidal dome: rim at the cylinder's end, pole CAP_BULGE_R beyond.
          const angle = u * TAU;
          const t = v * (Math.PI / 2);
          const height = CAP_BULGE_R * R;
          const position = cylinderPoint(R * Math.cos(t), angle, end * (L / 2 + height * Math.sin(t)));
          const normal = outward(angle)
            .multiplyScalar(Math.cos(t) / R)
            .setY((end * Math.sin(t)) / height)
            .normalize();
          return { position, normal };
        },
        hullPlating(seed + 10 + end),
      ),
    );
  }
  return mergeGeometries(parts);
}

/** The three window strips, full length. */
function buildWindows(R: number, L: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let k = 0; k < STRIP_COUNT; k++) {
    const start = windowCentre(k) - STRIP_ANGLE / 2;
    parts.push(
      gridSurface(48, 8, (u, v) => {
        const angle = start + v * STRIP_ANGLE;
        return { position: cylinderPoint(R, angle, (u - 0.5) * L), normal: outward(angle) };
      }),
    );
  }
  return mergeGeometries(parts);
}

/** The three land strips on the inside of the hull, facing the axis, each its own valley — painted by landMaterial at the habitat's real size, the strip index seeding each one differently. */
function buildLand(R: number, L: number, strip: LandStrip, design: RotatingDesign, seed: number, clouds: CloudCover | undefined): THREE.Mesh {
  const radius = LAND_RADIUS_R * R;
  const parts: THREE.BufferGeometry[] = [];
  for (let k = 0; k < STRIP_COUNT; k++) {
    // Straight along the axis, so a single segment that way; across, enough to follow the curve.
    parts.push(gridSurface(1, 16, stripSurface(L, radius, k, -1)));
  }
  const material = landMaterial(strip, { densityPerKm2: design.densityPerKm2, seed, layout: landLayout(seed), biome: landBiome(seed), clouds });
  return new THREE.Mesh(mergeGeometries(parts), material);
}

/** The ground each land strip covers, at the habitat's real size. */
function landStrip(R: number, L: number, design: RotatingDesign): LandStrip {
  const metresPerUnit = design.spinRadiusM / R;
  return { lengthM: L * metresPerUnit, widthM: LAND_RADIUS_R * R * STRIP_ANGLE * metresPerUnit, periodic: false };
}

/** The cloud deck: a sheet `height` in from each land strip, over the same (along, across). */
function buildCloudSheets(R: number, L: number, height: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let k = 0; k < STRIP_COUNT; k++) parts.push(gridSurface(1, 16, stripSurface(L, LAND_RADIUS_R * R - height, k, -1)));
  return mergeGeometries(parts);
}

/** Land strip `k` as a surface at `radius`, carrying its `landUV`; `facing` −1 toward the axis. */
function stripSurface(L: number, radius: number, k: number, facing: number): (u: number, v: number) => SurfacePoint {
  const start = landStripCentre(k) - STRIP_ANGLE / 2;
  return (u, v) => {
    const angle = start + v * STRIP_ANGLE;
    return { position: cylinderPoint(radius, angle, (u - 0.5) * L), normal: outward(angle).multiplyScalar(facing), land: new THREE.Vector3(u, v, k) };
  };
}

/** Hoops round the hull, window mullions along it, the hinge rail, and both end spindles and bearings. */
function buildHullFrame(R: number, L: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  const hoopCount = Math.round(L * 3) + 1;
  for (let k = 0; k < hoopCount; k++) {
    const y = (k / (hoopCount - 1) - 0.5) * L;
    const end = k === 0 || k === hoopCount - 1;
    parts.push(horizontalRing(R * 1.006, y, R * (end ? 0.03 : 0.011), 128));
  }

  for (let k = 0; k < STRIP_COUNT; k++) {
    for (let step = -2; step <= 2; step++) {
      const angle = windowCentre(k) + (step / 4) * STRIP_ANGLE;
      const edge = Math.abs(step) === 2;
      const mullion = new THREE.CylinderGeometry(R * (edge ? 0.014 : 0.006), R * (edge ? 0.014 : 0.006), L, 6);
      mullion.translate(R * 1.004 * Math.cos(angle), 0, R * 1.004 * Math.sin(angle));
      parts.push(mullion);
    }
  }

  // Spindles out along the axis to the stationary frame, with a bearing at each end.
  const capTip = L / 2 + CAP_BULGE_R * R;
  const frameY = L / 2 + FRAME_OFFSET_R * R;
  for (const end of [1, -1]) {
    const spindle = new THREE.CylinderGeometry(R * 0.09, R * 0.09, frameY - capTip + R * 0.05, 16);
    spindle.translate(0, end * (capTip + frameY) / 2, 0);
    parts.push(spindle);
    const bearing = new THREE.CylinderGeometry(R * 0.2, R * 0.2, R * 0.08, 24);
    bearing.translate(0, end * (frameY - R * 0.06), 0);
    parts.push(bearing);
  }

  // The agricultural ring's structure: a rim through the pods, and spokes back to the spindle.
  const ringY = L / 2 + (CAP_BULGE_R + 0.35) * R;
  parts.push(horizontalRing(AGRICULTURAL_RING_RADIUS_R * R, ringY, R * 0.018, 128));
  for (let k = 0; k < 6; k++) {
    parts.push(radialCylinder((k / 6) * TAU + Math.PI / 6, R * 0.08, AGRICULTURAL_RING_RADIUS_R * R, R * 0.02, 8, ringY));
  }

  // The mirrors' hinge rail, round the anti-Sun end.
  parts.push(horizontalRing(R * 1.03, -L / 2, R * 0.025, 128));

  return mergeGeometries(parts.map(toNonIndexed));
}

/** Greenhouse pods round the Sun-facing end, each a short cylinder lying along the ring. */
function buildAgriculturalPods(R: number, L: number): THREE.BufferGeometry {
  const ringY = L / 2 + (CAP_BULGE_R + 0.35) * R;
  const pods: THREE.BufferGeometry[] = [];
  const podLength = ((TAU * AGRICULTURAL_RING_RADIUS_R * R) / AGRICULTURAL_POD_COUNT) * 0.7;
  for (let k = 0; k < AGRICULTURAL_POD_COUNT; k++) {
    const theta = (k / AGRICULTURAL_POD_COUNT) * TAU;
    const pod = new THREE.CylinderGeometry(R * 0.09, R * 0.09, podLength, 16);
    pod.rotateX(Math.PI / 2); // along +Z, the ring's tangent at θ = 0
    pod.translate(AGRICULTURAL_RING_RADIUS_R * R, ringY, 0);
    pod.rotateY(-theta);
    pods.push(pod);
  }
  return mergeGeometries(pods.map(toNonIndexed));
}

/** Radial fins off the anti-Sun spindle — the side that never sees the Sun, so the coldest place to dump heat. */
function buildRadiators(R: number, L: number): THREE.BufferGeometry {
  const fins: THREE.BufferGeometry[] = [];
  const y = -(L / 2 + (CAP_BULGE_R + 0.42) * R);
  for (let k = 0; k < 8; k++) {
    const fin = new THREE.BoxGeometry(R * 0.6, R * 0.55, R * 0.012);
    fin.translate(R * 0.42, y, 0);
    fin.rotateY(-(k / 8) * TAU);
    fins.push(fin);
  }
  return mergeGeometries(fins.map(toNonIndexed));
}

/**
 * The three long mirrors, one opposite each window, hinged on the rail round the anti-Sun end and
 * swung out by MIRROR_OPEN_ANGLE. Sunlight coming down the axis (−Y) meets each mirror's inner face,
 * whose normal tilts toward both the hull and the Sun, and is thrown inward through the window.
 * Separate meshes rather than merged: each face of the panel takes a different material.
 */
function buildMirrors(R: number, L: number, materials: HabitatMaterials): THREE.Mesh[] {
  const length = MIRROR_LENGTH_FRACTION * L;
  const width = mirrorWidth(R);
  const panel = new THREE.BoxGeometry(R * 0.015, length, width);
  panel.translate(0, length / 2, 0); // hinge at the origin
  panel.rotateZ(-MIRROR_OPEN_ANGLE); // free end swings outward (+X)
  panel.translate(R * 1.03, -L / 2, 0);
  // BoxGeometry's groups: +X (outer face, the back), −X (inner face, the mirror), then ±Y, ±Z (edges).
  const faces = [materials.mirrorBack, materials.mirror, materials.frame, materials.frame, materials.frame, materials.frame];
  const meshes: THREE.Mesh[] = [];
  for (let k = 0; k < STRIP_COUNT; k++) {
    const mesh = new THREE.Mesh(panel, faces);
    mesh.rotation.y = -windowCentre(k);
    meshes.push(mesh);
  }
  // A truss down each mirror's back, so it reads as a structure rather than a sheet.
  const truss = new THREE.BoxGeometry(R * 0.04, length, R * 0.05);
  truss.translate(R * 0.03, length / 2, 0);
  truss.rotateZ(-MIRROR_OPEN_ANGLE);
  truss.translate(R * 1.03, -L / 2, 0);
  const trusses = [0, 1, 2].map((k) => truss.clone().rotateY(-windowCentre(k)));
  truss.dispose();
  meshes.push(new THREE.Mesh(mergeGeometries(trusses.map(toNonIndexed)), materials.frame));
  return meshes;
}

// ---------------------------------------------------------------------------
// The stationary frame
// ---------------------------------------------------------------------------

/**
 * Beams joining every hull's end bearings, at both ends: across each pair, and along the rows of
 * pairs in a larger complex. Doesn't turn — it's what the hulls turn against.
 */
function buildComplexFrame(R: number, L: number, hulls: THREE.Vector3[], spacing: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const frameY = L / 2 + FRAME_OFFSET_R * R;
  const beam = R * 0.1;
  const xs = [...new Set(hulls.map((hull) => hull.x))];
  const zs = [...new Set(hulls.map((hull) => hull.z))];
  for (const end of [1, -1]) {
    const y = end * frameY;
    if (xs.length > 1) {
      for (const z of zs) parts.push(new THREE.BoxGeometry(spacing, beam, beam).translate(0, y, z));
    }
    if (zs.length > 1) {
      const span = Math.max(...zs) - Math.min(...zs);
      for (const x of xs) parts.push(new THREE.BoxGeometry(beam, beam, span).translate(x, y, 0));
    }
    // A housing over each hull's bearing.
    for (const hull of hulls) {
      parts.push(new THREE.CylinderGeometry(R * 0.16, R * 0.16, R * 0.16, 20).translate(hull.x, y + end * R * 0.05, hull.z));
    }
    // A docking hub at the middle of each pair's cross beam, outboard of the frame at both ends — on
    // the beam itself, not the complex's centre, which with an even number of pairs falls between
    // two beams with nothing there to mount on. (A lone hull's "beam" is its own bearing housing.)
    for (const z of zs) {
      parts.push(new THREE.SphereGeometry(R * 0.22, 24, 12).translate(0, y + end * R * 0.2, z));
    }
  }
  return mergeGeometries(parts.map(toNonIndexed));
}
