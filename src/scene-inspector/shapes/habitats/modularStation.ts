import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { ModularDesign } from '../../../data/habitatDesign';
import { POWER_PER_RESIDENT_W } from '../../../data/habitatCatalog';
import { buildFusionPlant } from './fusionPlant';
import { finishModel, gridSurface, strut, toNonIndexed, type HabitatModel } from './habitatModel';
import { habitatMaterials, type HabitatMaterials, type StructuralFinish } from './habitatMaterials';
import { hash } from './noise';
import { tileTint } from './solarCollectors';

/**
 * The modular station — the smallest hosts' habitat, after the ISS: pressurised modules docked together
 * through spherical nodes, a truss across the top of them, radiators off the truss and solar wings at
 * its ends (notes/types.md).
 *
 *  - **Modules** (`moduleLayout`) lie on a cubic lattice, each joining two neighbouring lattice points,
 *    grown out from a root node one at a time as a branching tree — mostly along X, the main stack, less
 *    along Z, and a little downward, never up — so no two ever cross. Where two or more meet there's a
 *    node, with a docking tunnel to each; a module with nothing beyond it ends in a domed cap. A few are
 *    greenhouses.
 *  - The **truss** runs along Z above the modules, on a pylon from the root node: a square lattice girder.
 *  - **Radiators** stand out from it to either side, flat sheets level with it — edge-on to the Sun, as
 *    every radiator is — as many and as long as the design's `radiatorAreaM2`.
 *  - **Solar wings** hang above and below it at its ends, outboard of the modules, each two blankets
 *    on a mast and facing the Sun, as many and as long as `solarArrayAreaM2`. A station past
 *    SOLAR_POWER_MAX_AU has none, and runs on a **fusion plant** (fusionPlant.ts), to scale for its
 *    people's power, on a boom off one end of the truss.
 *
 * Built in metres. It doesn't spin; it turns about Y (SunAlignment 'azimuth') to put +X, the side its
 * wings face, toward the Sun.
 */
export function buildModularStation(design: ModularDesign, population: number, seed: number, finish?: StructuralFinish): HabitatModel {
  const materials = habitatMaterials(finish);
  const r = design.moduleRadiusM;
  const spacing = design.moduleLengthM + 2 * nodeRadius(r);
  const layout = moduleLayout(design.moduleCount, seed);

  const content = new THREE.Group();
  content.add(...buildModules(layout, design, seed, materials));

  // The truss sits clear above the top of the root node; everything else hangs off it.
  const trussY = nodeRadius(r) + TRUSS_CLEARANCE_M + TRUSS_SIDE_M / 2;
  const clusterHalfZ = Math.max(...layout.points.map((point) => Math.abs(point[2]))) * spacing + nodeRadius(r);
  const radiators = radiatorWings(design.radiatorAreaM2);
  const solar = design.solarArrayAreaM2 !== undefined ? solarWings(design.solarArrayAreaM2) : undefined;
  const radiatorHalfZ = (radiators.pairs * RADIATOR_PITCH_M) / 2;
  const solarStart = Math.max(clusterHalfZ, radiatorHalfZ) + SOLAR_PITCH_M / 2 + WING_GAP_M;
  const solarStations = solar ? Array.from({ length: solar.pairs }, (_, k) => (k % 2 === 0 ? 1 : -1) * (solarStart + Math.floor(k / 2) * SOLAR_PITCH_M)) : [];
  const trussHalfZ = Math.max(radiatorHalfZ, clusterHalfZ, ...solarStations.map((z) => Math.abs(z) + SOLAR_PITCH_M / 2)) + TRUSS_SIDE_M;

  const frame: THREE.BufferGeometry[] = [...trussGeometry(trussY, trussHalfZ)];
  frame.push(strut(new THREE.Vector3(0, nodeRadius(r) * 0.9, 0), new THREE.Vector3(0, trussY - TRUSS_SIDE_M / 2, 0), PYLON_RADIUS_M, 8));

  const radiatorPanels: THREE.BufferGeometry[] = [];
  for (let k = 0; k < radiators.pairs; k++) {
    const z = (k - (radiators.pairs - 1) / 2) * RADIATOR_PITCH_M;
    for (const side of [1, -1]) {
      const wing = radiatorWing(side, z, trussY, radiators.length, seed + k * 2 + (side > 0 ? 0 : 1));
      radiatorPanels.push(wing.panel);
      frame.push(...wing.frame);
    }
  }

  const solarPanels: THREE.BufferGeometry[] = [];
  if (solar) {
    solarStations.forEach((z, k) => {
      for (const side of [1, -1]) {
        const wing = solarWing(side, z, trussY, solar.length, seed + 97 + k * 2 + (side > 0 ? 0 : 1));
        solarPanels.push(...wing.panels);
        frame.push(...wing.frame);
      }
    });
  } else {
    // Out along +Z from the end of the truss, its fins turned level — X stays in their plane, edge-on to the Sun.
    for (const mesh of buildFusionPlant(population * POWER_PER_RESIDENT_W, 2 * r, materials)) {
      mesh.geometry.rotateX(Math.PI / 2).translate(0, trussY, trussHalfZ);
      content.add(mesh);
    }
  }

  const radiatorMaterial = materials.radiator.clone();
  radiatorMaterial.vertexColors = true;
  const solarMaterial = materials.solarPanel.clone();
  solarMaterial.vertexColors = true;
  const named = (mesh: THREE.Mesh, name: string) => {
    mesh.name = name;
    return mesh;
  };
  content.add(
    named(new THREE.Mesh(mergeGeometries(frame.map(toNonIndexed)), materials.frame), 'truss'),
    named(new THREE.Mesh(mergeGeometries(radiatorPanels), radiatorMaterial), 'radiators'),
  );
  if (solarPanels.length > 0) content.add(named(new THREE.Mesh(mergeGeometries(solarPanels), solarMaterial), 'solar wings'));

  return finishModel({
    content,
    kmPerUnit: 1 / 1000,
    // From the sunward side, above and off to one end: the wings' faces, the radiators edge-on, the modules under the truss.
    viewDirection: new THREE.Vector3(0.85, 0.5, 0.7),
    sunAlignment: 'azimuth',
  });
}

// ---------------------------------------------------------------------------
// The modules
// ---------------------------------------------------------------------------

/** A node's radius, for modules of radius `r`: wide enough that two modules at right angles off it stay clear of each other. */
function nodeRadius(r: number): number {
  return r * 1.3;
}

/** A point of the lattice, in lattice steps. */
export type LatticePoint = [number, number, number];

export interface ModuleLayout {
  /** Every point a module reaches, the root (0, 0, 0) first. */
  points: LatticePoint[];
  /** Each module, as the indices of the two points it joins — the one it was grown from first. */
  modules: [number, number][];
}

/** How strongly the station grows along each axis: X, the main stack, most; Z, across under the truss, less; downward a little. Never up, where the truss is. */
const GROWTH: { direction: LatticePoint; weight: number }[] = [
  { direction: [1, 0, 0], weight: 3 },
  { direction: [-1, 0, 0], weight: 3 },
  { direction: [0, 0, 1], weight: 1 },
  { direction: [0, 0, -1], weight: 1 },
  { direction: [0, -1, 0], weight: 0.35 },
];
/** How many lattice steps below the root the station may reach. */
const MAX_DEPTH = 2;

/**
 * The modules: a tree grown out from the root one module at a time, each from a point already on the
 * station to a free neighbouring one — weighted by GROWTH, toward points with fewer modules already off
 * them, and toward the middle, so the station stays compact rather than straggling. Every point it
 * reaches is new, so the modules form a tree, and since each joins neighbouring lattice points no two
 * can cross.
 */
export function moduleLayout(count: number, seed: number): ModuleLayout {
  const points: LatticePoint[] = [[0, 0, 0]];
  const taken = new Map<string, number>([['0,0,0', 0]]);
  const degree = [0];
  const modules: [number, number][] = [];
  const scale = Math.max(2, Math.sqrt(count));
  for (let n = 0; n < count; n++) {
    const options: { from: number; to: LatticePoint; weight: number }[] = [];
    points.forEach((point, from) => {
      for (const { direction, weight } of GROWTH) {
        const to: LatticePoint = [point[0] + direction[0], point[1] + direction[1], point[2] + direction[2]];
        if (to[1] < -MAX_DEPTH || taken.has(to.join(','))) continue;
        const reach = Math.hypot(to[0] / 1.6, to[1], to[2]);
        options.push({ from, to, weight: (weight / (1 + degree[from]) ** 1.5) * Math.exp(-reach / scale) });
      }
    });
    const total = options.reduce((sum, option) => sum + option.weight, 0);
    let pick = hash(seed, 5_101, n) * total;
    const chosen = options.find((option) => (pick -= option.weight) <= 0) ?? options[options.length - 1];
    taken.set(chosen.to.join(','), points.length);
    points.push(chosen.to);
    degree.push(1);
    degree[chosen.from]++;
    modules.push([chosen.from, points.length - 1]);
  }
  return { points, modules };
}

/** Rib rings round a module, besides the bands at its ends; and the share of modules that are greenhouses. */
const MODULE_RIBS = 3;
const GREENHOUSE_SHARE = 0.15;

/**
 * The modules and nodes: each module a cylinder between its two lattice points, banded at its ends and
 * ribbed along its length; a node — a sphere, with a docking tunnel out to each module — wherever two or
 * more meet, and at the root; and a domed cap on the far end of a module with nothing beyond it.
 */
function buildModules(layout: ModuleLayout, design: ModularDesign, seed: number, materials: HabitatMaterials): THREE.Mesh[] {
  const r = design.moduleRadiusM;
  const node = nodeRadius(r);
  const spacing = design.moduleLengthM + 2 * node;
  const at = (index: number) => new THREE.Vector3(...layout.points[index]).multiplyScalar(spacing);
  const degree = layout.points.map(() => 0);
  for (const [from, to] of layout.modules) {
    degree[from]++;
    degree[to]++;
  }
  const isNode = (index: number) => index === 0 || degree[index] >= 2;

  const hulls: THREE.BufferGeometry[] = [];
  const greenhouses: THREE.BufferGeometry[] = [];
  const bands: THREE.BufferGeometry[] = [];
  const up = new THREE.Vector3(0, 1, 0);
  layout.modules.forEach(([from, to], k) => {
    const start = at(from);
    const end = at(to);
    const axis = end.clone().sub(start).normalize();
    const turn = new THREE.Quaternion().setFromUnitVectors(up, axis);
    const place = (geometry: THREE.BufferGeometry, along: number) => {
      const centre = start.clone().addScaledVector(axis, along);
      return geometry.applyQuaternion(turn).translate(centre.x, centre.y, centre.z);
    };
    const greenhouse = hash(seed, 7_331, k) < GREENHOUSE_SHARE;
    (greenhouse ? greenhouses : hulls).push(place(new THREE.CylinderGeometry(r, r, design.moduleLengthM, 32, 1, true), spacing / 2));
    // End bands, and ribs between them.
    for (let rib = 0; rib <= MODULE_RIBS + 1; rib++) {
      const along = node + (design.moduleLengthM * rib) / (MODULE_RIBS + 1);
      const band = new THREE.TorusGeometry(r * 1.01, rib === 0 || rib === MODULE_RIBS + 1 ? r * 0.06 : r * 0.025, 4, 32).rotateX(Math.PI / 2);
      bands.push(place(band, along));
    }
    // The near end always meets a node; the far end does if anything's beyond it, and is capped if not.
    hulls.push(place(new THREE.CircleGeometry(r, 32).rotateX(Math.PI / 2), node));
    if (isNode(to)) {
      hulls.push(place(new THREE.CircleGeometry(r, 32).rotateX(-Math.PI / 2), spacing - node));
    } else {
      const dome = new THREE.SphereGeometry(r, 32, 8, 0, 2 * Math.PI, 0, Math.PI / 2).scale(1, 0.45, 1);
      hulls.push(place(dome, spacing - node));
    }
    // Docking tunnels into the nodes at either end.
    for (const [end, from0, to0] of [[from, node * 0.7, node], [to, spacing - node, spacing - node * 0.7]] as const) {
      if (!isNode(end)) continue;
      hulls.push(place(new THREE.CylinderGeometry(r * 0.5, r * 0.5, to0 - from0, 16, 1, true), (from0 + to0) / 2));
    }
  });
  layout.points.forEach((_, index) => {
    if (!isNode(index)) return;
    const centre = at(index);
    hulls.push(new THREE.SphereGeometry(node * 0.85, 24, 16).translate(centre.x, centre.y, centre.z));
  });

  const meshes = [
    new THREE.Mesh(mergeGeometries(hulls.map(toNonIndexed)), materials.tank),
    new THREE.Mesh(mergeGeometries(bands.map(toNonIndexed)), materials.frame),
  ];
  meshes[0].name = 'modules';
  if (greenhouses.length > 0) {
    const mesh = new THREE.Mesh(mergeGeometries(greenhouses.map(toNonIndexed)), materials.greenhouse);
    mesh.name = 'greenhouse modules';
    meshes.push(mesh);
  }
  return meshes;
}

// ---------------------------------------------------------------------------
// The truss
// ---------------------------------------------------------------------------

/** The truss: its square section's side, its members' radius, and how far its underside clears the root node; the pylon holding it up. */
const TRUSS_SIDE_M = 3;
const TRUSS_MEMBER_M = 0.12;
const TRUSS_CLEARANCE_M = 5;
const PYLON_RADIUS_M = 0.9;

/** A square lattice girder along Z at height `y`, from −halfZ to halfZ: four longerons, a batten frame at every bay and a diagonal across each face. */
function trussGeometry(y: number, halfZ: number): THREE.BufferGeometry[] {
  const half = TRUSS_SIDE_M / 2;
  const corners = [[-half, -half], [half, -half], [half, half], [-half, half]];
  const parts: THREE.BufferGeometry[] = [];
  const point = (corner: number, z: number) => new THREE.Vector3(corners[corner % 4][0], y + corners[corner % 4][1], z);
  for (let c = 0; c < 4; c++) parts.push(strut(point(c, -halfZ), point(c, halfZ), TRUSS_MEMBER_M * 1.5, 4));
  const bays = Math.max(1, Math.round((2 * halfZ) / TRUSS_SIDE_M));
  for (let bay = 0; bay <= bays; bay++) {
    const z = -halfZ + (2 * halfZ * bay) / bays;
    for (let c = 0; c < 4; c++) {
      parts.push(strut(point(c, z), point(c + 1, z), TRUSS_MEMBER_M, 3));
      if (bay < bays) parts.push(strut(point(c, z), point(c + 1, z + (2 * halfZ) / bays), TRUSS_MEMBER_M, 3));
    }
  }
  return parts;
}

// ---------------------------------------------------------------------------
// Radiators
// ---------------------------------------------------------------------------

/** A radiator wing's width (along the truss), the space between neighbouring wings, the longest a wing grows before another pair is added, and the most pairs. */
const RADIATOR_WIDTH_M = 8;
const RADIATOR_PITCH_M = RADIATOR_WIDTH_M * 1.3;
const RADIATOR_MAX_LENGTH_M = 28;
const RADIATOR_MAX_PAIRS = 12;
/** How far out from the truss a wing starts. */
const WING_GAP_M = 1.5;

/** How many pairs of radiator wings, and how long each, m, to make `areaM2` (one face). */
export function radiatorWings(areaM2: number): { pairs: number; length: number } {
  const pairs = THREE.MathUtils.clamp(Math.ceil(areaM2 / (2 * RADIATOR_WIDTH_M * RADIATOR_MAX_LENGTH_M)), 1, RADIATOR_MAX_PAIRS);
  return { pairs, length: areaM2 / (2 * pairs * RADIATOR_WIDTH_M) };
}

/** One radiator wing, out along ±X (`side`) from the truss at `z`: a level sheet of panels, framed, on an arm from the truss. */
function radiatorWing(side: number, z: number, y: number, length: number, seed: number) {
  const inner = TRUSS_SIDE_M / 2 + WING_GAP_M;
  const columns = Math.max(1, Math.round(length / 2));
  const panel = gridSurface(
    columns,
    4,
    (u, v) => ({ position: new THREE.Vector3(side * (inner + u * length), y, z + (v - 0.5) * RADIATOR_WIDTH_M), normal: new THREE.Vector3(0, 1, 0) }),
    tileTint(seed, 4, 0.12),
  );
  const corner = (u: number, v: number) => new THREE.Vector3(side * (inner + u * length), y, z + (v - 0.5) * RADIATOR_WIDTH_M);
  const member = 0.1;
  const frame = [
    strut(corner(0, 0), corner(1, 0), member, 3),
    strut(corner(0, 1), corner(1, 1), member, 3),
    strut(corner(1, 0), corner(1, 1), member, 3),
    strut(corner(0, 0), corner(0, 1), member * 2, 4),
    strut(new THREE.Vector3(side * TRUSS_SIDE_M * 0.5, y, z), corner(0, 0.5), member * 3, 4),
  ];
  return { panel, frame };
}

// ---------------------------------------------------------------------------
// Solar wings
// ---------------------------------------------------------------------------

/** A solar wing's two blankets, each this wide, either side of its mast; the space between neighbouring wing pairs along the truss; the longest a wing grows before another pair is added, and the most pairs. */
const BLANKET_WIDTH_M = 5.5;
const MAST_GAP_M = 0.5;
const SOLAR_WING_WIDTH_M = 2 * BLANKET_WIDTH_M;
const SOLAR_PITCH_M = (SOLAR_WING_WIDTH_M + 2 * MAST_GAP_M) * 1.25;
const SOLAR_MAX_LENGTH_M = 36;
const SOLAR_MAX_PAIRS = 8;

/** How many pairs of solar wings, and how long each, m, to make `areaM2`. */
export function solarWings(areaM2: number): { pairs: number; length: number } {
  const pairs = THREE.MathUtils.clamp(Math.ceil(areaM2 / (2 * SOLAR_WING_WIDTH_M * SOLAR_MAX_LENGTH_M)), 1, SOLAR_MAX_PAIRS);
  return { pairs, length: areaM2 / (2 * pairs * SOLAR_WING_WIDTH_M) };
}

/** One solar wing, up or down (`side`) from the truss at `z`: a mast, and a blanket either side of it facing +X, toward the Sun, on a gimbal at the root. */
function solarWing(side: number, z: number, y: number, length: number, seed: number) {
  const inner = TRUSS_SIDE_M / 2 + WING_GAP_M;
  const rows = Math.max(1, Math.round(length / 1.5));
  const panels = [1, -1].map((across) =>
    gridSurface(
      rows,
      6,
      (u, v) => ({
        position: new THREE.Vector3(0, y + side * (inner + u * length), z + across * (MAST_GAP_M + v * BLANKET_WIDTH_M)),
        normal: new THREE.Vector3(1, 0, 0),
      }),
      tileTint(seed + across, 6, 0.1),
    ),
  );
  const tip = new THREE.Vector3(0, y + side * (inner + length), z);
  const root = new THREE.Vector3(0, y + side * TRUSS_SIDE_M * 0.5, z);
  const frame = [
    strut(root, tip, 0.18, 4),
    new THREE.BoxGeometry(0.5, 0.3, SOLAR_WING_WIDTH_M + 2 * MAST_GAP_M).translate(tip.x, tip.y, tip.z),
    new THREE.BoxGeometry(1.2, inner - TRUSS_SIDE_M * 0.5, 1.2).translate(0, y + side * (TRUSS_SIDE_M * 0.5 + (inner - TRUSS_SIDE_M * 0.5) / 2), z),
  ];
  return { panels, frame };
}
