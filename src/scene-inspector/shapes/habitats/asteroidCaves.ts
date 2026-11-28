import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { CavesDesign } from '../../../data/habitatDesign';
import { finishModel, gridSurface, toNonIndexed, type HabitatModel } from './habitatModel';
import { habitatMaterials, type StructuralFinish } from './habitatMaterials';
import { placeholderRock, rockAppearance } from './hostRock';
import { withRockSurface } from '../rockSurface';
import { landMaterial } from './landscape';
import { hash } from './noise';
import { HOST_ROCK_CLEARANCE, separatePowerGear, type PowerSupply } from './powerSource';
import { surfaceStructures, type SurfaceStructureKind } from './surfaceStructures';

/**
 * Asteroid caves — a rubble pile's own voids, sealed, aired and lived in (notes/types.md). From outside
 * it's the host rock as it always was, worked over with the structures that keep the inside going, and
 * a few **window wells** sunk into it, as the Robinson terrarium's portals are: a round shaft bored down
 * through the rock, glazed at the bottom, where it opens into a cavern.
 *
 * Inside, the rock is what a rubble pile is: **boulders**, lumpy and of every size, packed together
 * (`rubblePile`), and the **caverns** are the gaps between them — no cavity dug, just the voids the pile
 * always had. They're found as a surface (`caveSurface`): a field that's positive in the gaps — the
 * distance to the nearest boulder, the boulders blended smoothly where they touch, as rubble settles
 * into a mass, and held inside CAVE_REACH of the rock's own surface so no cavern breaks out — and the
 * cavern walls are where it crosses zero, extracted from a grid by surface nets. The boulders are sized
 * so the gaps take the design's share of the rock (`cavernVolumeM3`).
 *
 * The walls are **terraformed**: land (landscape.ts) at the density of the caverns' people over their
 * area, all fields, woods and towns — no water, with no down for it to run or pool toward — laid onto
 * the walls by projecting each triangle onto whichever of the six axis planes it faces most nearly.
 * They're lit by small **artificial suns** floating in the widest of the gaps, as far as each can see.
 *
 * The rock's real shape arrives later (HabitatModel.setHostShape), and the caverns are fitted to it:
 * the boulders stay, but the gaps are cut back to stay inside it, and the wells re-bored. Built at the
 * host's radius = 1 and normalised by finishModel. It doesn't spin.
 *
 * Its **power** (powerSource.ts): stationary wings facing the Sun on an axle out of the rock's underside,
 * past SOLAR_POWER_MAX_AU a fusion plant there instead — never panels on the rock, which hull mounting is
 * kept off: only a hull that turns its side to the Sun (Kalpana, Hempsell, Stanford torus) carries any.
 */
export function buildAsteroidCaves(
  design: CavesDesign,
  hostRadiusKm: number,
  spectralType: string,
  population: number,
  seed: number,
  finish?: StructuralFinish,
  power?: PowerSupply,
): HabitatModel {
  const hostRadiusM = hostRadiusKm * 1000;
  const materials = habitatMaterials(finish);
  const boulders = rubblePile(seed);
  const target = cavernFraction(design, hostRadiusKm);

  const rockMaterial = withRockSurface(buildRockMaterial(spectralType), { radiusKm: hostRadiusKm, kmPerUnit: hostRadiusKm, seed });
  const rockLining = new THREE.MeshStandardMaterial({ ...rockAppearance(spectralType), side: THREE.DoubleSide });
  const rock = new THREE.Mesh<THREE.BufferGeometry, THREE.Material>(placeholderRock(), rockMaterial);
  rock.name = 'host rock';
  const walls = new THREE.Mesh<THREE.BufferGeometry, THREE.Material>(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial());
  walls.name = 'cavern walls';
  const shafts = new THREE.Mesh(new THREE.BufferGeometry(), rockLining);
  shafts.name = 'well shafts';
  const glass = new THREE.Mesh(new THREE.BufferGeometry(), materials.glass);
  glass.name = 'well glazing';
  const frames = new THREE.Mesh(new THREE.BufferGeometry(), materials.frame);
  const suns = new THREE.Group();
  suns.name = 'cave suns';
  let wells: Well[] = [];
  const structures = surfaceStructures(
    { seed, count: STRUCTURE_COUNT, size: STRUCTURE_SIZE, kinds: STRUCTURE_KINDS, avoid: (point) => wells.some((well) => nearWell(well, point, WELL_CLEARANCE)) },
    materials,
  );

  const fit = (host: THREE.BufferGeometry) => {
    const reach = surfaceReach(host);
    const caves = caveSurface(boulders, target, reach.radiusAt, seed);
    wells = caves.wells.map((well) => ({ ...well, rim: reach.rimAlong(well) }));
    reach.dispose();
    for (const mesh of [walls, shafts, glass, frames]) mesh.geometry.dispose();
    walls.geometry = caves.geometry;
    shafts.geometry = buildWellShafts(wells);
    glass.geometry = buildWellGlass(wells);
    frames.geometry = buildWellFrames(wells);
    (rockMaterial.userData.wells as THREE.Vector4[]).forEach((slot, k) => {
      const well = wells[k];
      slot.set(well?.axis.x ?? 0, well?.axis.y ?? 0, well?.axis.z ?? 0, well?.radius ?? 0);
    });
    for (const child of [...suns.children]) disposeSun(child, suns);
    for (const sun of caves.suns) suns.add(buildSun(sun));
    structures.fitTo(host);
  };
  fit(rock.geometry);

  // The land's density: the people over the walls they live on, in km² — from the stand-in's caverns,
  // which the real rock's only trims.
  const wallAreaKm2 = (surfaceArea(walls.geometry) * hostRadiusM ** 2) / 1e6;
  walls.material.dispose();
  walls.material = landMaterial(
    { lengthM: 2 * hostRadiusM, widthM: 2 * hostRadiusM, periodic: false },
    { densityPerKm2: population / Math.max(wallAreaKm2, 1e-9), seed, water: 'none', ground: { color: new THREE.Color(rockAppearance(spectralType).color), blend: GROUND_BLEND } },
  );

  const content = new THREE.Group();
  content.add(rock, walls, shafts, glass, frames, suns, structures.group);
  content.add(
    ...separatePowerGear(
      power,
      { unitM: hostRadiusKm * 1000, anchorY: -HOST_ROCK_CLEARANCE, alignment: 'azimuth', axle: { fromY: 0, radius: POWER_AXLE_RADIUS } },
      materials,
      seed,
    ),
  );
  return finishModel({
    content,
    kmPerUnit: hostRadiusKm,
    animate: () => {
      content.updateMatrixWorld();
      const worldScale = content.matrixWorld.getMaxScaleOnAxis();
      for (const child of suns.children) {
        const light = child.getObjectByProperty('isPointLight', true) as THREE.PointLight | undefined;
        if (light) light.distance = (child.userData.reach as number) * worldScale;
      }
    },
    // Looking down the first well.
    viewDirection: wells[0]?.axis.clone(),
    sunAlignment: 'azimuth',
    setHostShape(geometry) {
      rock.geometry.dispose();
      rock.geometry = geometry.clone();
      fit(rock.geometry);
    },
  });
}

/** How much of the land's colour is the rock it was made on, as on the tented asteroid. */
const GROUND_BLEND = 0.35;
/** Structures scattered over the rock's outside: how many, how big (footprint, in host radii), and of what kinds. */
const STRUCTURE_COUNT = 20;
const STRUCTURE_SIZE = 0.05;
const STRUCTURE_KINDS: Partial<Record<SurfaceStructureKind, number>> = { solarArray: 4, radiatorBank: 3, tankFarm: 2, outpost: 2, antenna: 1, landingPad: 2 };

// ---------------------------------------------------------------------------
// The rubble pile
// ---------------------------------------------------------------------------

/** A boulder in the pile: where, how big (host radii, before the pile is sized), and its lumps — a few ripples over its surface, as wave vectors and phases. */
export interface Boulder {
  centre: THREE.Vector3;
  radius: number;
  lumps: { wave: THREE.Vector3; phase: number }[];
}

/** How many boulders, and how far out their centres lie, host radii. */
const BOULDERS = 36;
const PILE_REACH = 0.72;
/** How lumpy a boulder is, as a fraction of its radius. */
const LUMPINESS = 0.16;

/**
 * The boulders: BOULDERS of them scattered through the rock, a few large and many small — a rubble
 * pile's spread of sizes — each with its own lumps.
 */
export function rubblePile(seed: number): Boulder[] {
  return Array.from({ length: BOULDERS }, (_, k) => {
    const random = (n: number) => hash(seed, 3_301, k, n);
    const z = 2 * random(0) - 1;
    const azimuth = random(1) * 2 * Math.PI;
    const across = Math.sqrt(1 - z * z);
    const centre = new THREE.Vector3(across * Math.cos(azimuth), z, across * Math.sin(azimuth)).multiplyScalar(PILE_REACH * Math.cbrt(random(2)));
    const lumps = [0, 1, 2].map((j) => {
      const wave = new THREE.Vector3(random(10 + j) - 0.5, random(20 + j) - 0.5, random(30 + j) - 0.5).normalize().multiplyScalar(2 + 3 * random(40 + j));
      return { wave, phase: random(50 + j) * 2 * Math.PI };
    });
    return { centre, radius: 0.1 + 0.2 * random(3) ** 2, lumps };
  });
}

/** How far boulders blend into each other where they touch, host radii. */
const BLEND = 0.04;
/** How far in from the rock's own surface the caverns stop, as a fraction of its radius in that direction. */
export const CAVE_REACH = 0.75;

/**
 * The cave field: positive in a cavern, by about the distance to its wall; negative in rock. The
 * boulders scaled by `scale`; the caverns cut back to CAVE_REACH of `radiusAt` (the rock's surface
 * radius, in a direction); and any `wells`' shafts added, as capped cylinders from the cavern out.
 */
export function caveField(boulders: Boulder[], scale: number, radiusAt: (direction: THREE.Vector3) => number, wells: WellBore[] = []) {
  const direction = new THREE.Vector3();
  return (x: number, y: number, z: number): number => {
    const length = Math.sqrt(x * x + y * y + z * z);
    direction.set(x, y, z);
    if (length < 1e-9) direction.set(0, 1, 0);
    else direction.divideScalar(length);
    const limit = CAVE_REACH * radiusAt(direction) - length;
    return Math.max(limit < -FAR_OUTSIDE ? limit : Math.min(boulderDistance(boulders, scale, x, y, z), limit), wellsAt(wells, x, y, z, length));
  };
}

/** Past this far outside the caverns' limit, host radii, the boulders can't matter — the limit alone is the field, close enough. */
const FAR_OUTSIDE = 0.06;

/** The distance to the nearest boulder (negative inside one), the boulders blended where they touch. */
function boulderDistance(boulders: Boulder[], scale: number, x: number, y: number, z: number): number {
  let rock = Infinity;
  for (const boulder of boulders) {
    const dx = x - boulder.centre.x;
    const dy = y - boulder.centre.y;
    const dz = z - boulder.centre.z;
    const distance = Math.sqrt(dx * dx + dy * dy + dz * dz);
    const radius = boulder.radius * scale;
    // Too far out to matter, lumps and blending and all.
    if (distance - radius * (1 + LUMPINESS) > rock + BLEND) continue;
    let lump = 0;
    if (distance > 1e-9) {
      for (const { wave, phase } of boulder.lumps) lump += Math.sin((dx * wave.x + dy * wave.y + dz * wave.z) / distance + phase);
    }
    rock = smoothMin(rock, distance - radius * (1 + (LUMPINESS / 3) * lump), BLEND);
  }
  return rock;
}

/** The wells' bores, as a field: positive inside one, as capped cylinders. −∞ with none. */
function wellsAt(wells: WellBore[], x: number, y: number, z: number, length: number): number {
  let value = -Infinity;
  for (const well of wells) {
    const along = x * well.axis.x + y * well.axis.y + z * well.axis.z;
    const off = Math.sqrt(Math.max(0, length * length - along * along));
    value = Math.max(value, Math.min(well.radius - off, along - well.from, well.to - along));
  }
  return value;
}

/** The polynomial smooth minimum: `min(a, b)`, rounded off where they're within `k` of each other. */
function smoothMin(a: number, b: number, k: number): number {
  if (a === Infinity) return b;
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - (h * h * k) / 4;
}

/** The caverns' share of the rock's volume, from the design — held to what a pile can plausibly leave open. */
export function cavernFraction(design: CavesDesign, hostRadiusKm: number): number {
  const hostVolumeM3 = (4 / 3) * Math.PI * (hostRadiusKm * 1000) ** 3;
  return THREE.MathUtils.clamp(design.cavernVolumeM3 / hostVolumeM3, 0.02, 0.3);
}

// ---------------------------------------------------------------------------
// The caverns, as a surface
// ---------------------------------------------------------------------------

/** Grid cells across the rock (−1…1 each way) the cavern walls are found on; and a coarser one, for sizing the boulders. */
const GRID = 56;
const SIZING_GRID = 20;
const SIZING_STEPS = 10;

/** A well's bore through the rock: along `axis` from the cavern at `from` out to its glazing at `to`, host radii; `radius` across. */
export interface WellBore {
  axis: THREE.Vector3;
  radius: number;
  from: number;
  to: number;
}

/** A well, with how far out the rock's surface is at each of WELL_SEGMENTS points round its rim — where its shaft comes out. */
interface Well extends WellBore {
  rim: number[];
}

export interface Caves {
  geometry: THREE.BufferGeometry;
  /** The cavern share the boulders were sized to leave, as measured; and what they were scaled by to leave it. */
  fraction: number;
  scale: number;
  suns: CaveSun[];
  wells: WellBore[];
}

/**
 * The caverns: the boulders sized (by bisection, on a coarse grid) to leave `target` of the rock's
 * volume open; then the suns and wells placed in what's left; then the walls, wells and all, as a
 * surface — facing into the caverns, each triangle carrying the land's `landUV`.
 */
export function caveSurface(boulders: Boulder[], target: number, radiusAt: (direction: THREE.Vector3) => number, seed: number): Caves {
  let low = 0.2;
  let high = 2.5;
  let fraction = 0;
  for (let step = 0; step < SIZING_STEPS; step++) {
    const scale = (low + high) / 2;
    fraction = openFraction(caveField(boulders, scale, radiusAt), SIZING_GRID);
    if (fraction > target) low = scale;
    else high = scale;
  }
  const scale = (low + high) / 2;
  const plain = caveField(boulders, scale, radiusAt);
  const samples = sampleGrid(plain, GRID);
  const suns = placeSuns(samples);
  const wells = placeWells(samples, radiusAt, seed);
  const field = caveField(boulders, scale, radiusAt, wells);
  // The wells, added to the samples already taken rather than taking them all again.
  const n = GRID + 1;
  for (let k = 0; k < n; k++) {
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const [x, y, z] = [gridAt(i, GRID), gridAt(j, GRID), gridAt(k, GRID)];
        const index = i + n * (j + n * k);
        samples.values[index] = Math.max(samples.values[index], wellsAt(wells, x, y, z, Math.sqrt(x * x + y * y + z * z)));
      }
    }
  }
  const geometry = surfaceNets(samples, field, wells);
  return { geometry, fraction, scale, suns, wells };
}

/** Grid samples of a field over −1…1 each way: `cells` across, so `cells + 1` points along each axis. */
interface Samples {
  cells: number;
  values: Float32Array;
}

function sampleGrid(field: (x: number, y: number, z: number) => number, cells: number): Samples {
  const n = cells + 1;
  const values = new Float32Array(n * n * n);
  for (let k = 0; k < n; k++) {
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) values[i + n * (j + n * k)] = field(gridAt(i, cells), gridAt(j, cells), gridAt(k, cells));
    }
  }
  return { cells, values };
}

function gridAt(i: number, cells: number): number {
  return -1 + (2 * i) / cells;
}

/** How much of the unit sphere's volume a field is open (positive) in, by cell centres on a `cells` grid. */
function openFraction(field: (x: number, y: number, z: number) => number, cells: number): number {
  const step = 2 / cells;
  let open = 0;
  for (let k = 0; k < cells; k++) {
    for (let j = 0; j < cells; j++) {
      for (let i = 0; i < cells; i++) if (field(-1 + (i + 0.5) * step, -1 + (j + 0.5) * step, -1 + (k + 0.5) * step) > 0) open++;
    }
  }
  return (open * step ** 3) / ((4 / 3) * Math.PI);
}

/**
 * Surface nets: a vertex in each grid cell the surface passes through, at the mean of where it crosses
 * the cell's edges, and a quad across every grid edge it crosses, joining the four cells round it. Each
 * vertex's normal is the field's gradient, pointing into the cavern, and each triangle wound to face
 * that way. Any triangle across a well's bore beyond its glazing is dropped — that's the cap the field
 * closes the bore with, which would hide the cavern from the window.
 */
function surfaceNets(samples: Samples, field: (x: number, y: number, z: number) => number, wells: WellBore[]): THREE.BufferGeometry {
  const { cells, values } = samples;
  const n = cells + 1;
  const at = (i: number, j: number, k: number) => values[i + n * (j + n * k)];
  const cellVertex = new Int32Array(cells * cells * cells).fill(-1);
  const vertices: number[] = [];
  const corners = [
    [0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1],
  ];
  const edges = [
    [0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7],
  ];
  const corner = new Float32Array(8);
  for (let k = 0; k < cells; k++) {
    for (let j = 0; j < cells; j++) {
      for (let i = 0; i < cells; i++) {
        let mask = 0;
        for (let c = 0; c < 8; c++) {
          corner[c] = at(i + corners[c][0], j + corners[c][1], k + corners[c][2]);
          if (corner[c] > 0) mask |= 1 << c;
        }
        if (mask === 0 || mask === 255) continue;
        let x = 0;
        let y = 0;
        let z = 0;
        let crossings = 0;
        for (const [a, b] of edges) {
          if (corner[a] > 0 === corner[b] > 0) continue;
          const t = corner[a] / (corner[a] - corner[b]);
          x += corners[a][0] + t * (corners[b][0] - corners[a][0]);
          y += corners[a][1] + t * (corners[b][1] - corners[a][1]);
          z += corners[a][2] + t * (corners[b][2] - corners[a][2]);
          crossings++;
        }
        cellVertex[i + cells * (j + cells * k)] = vertices.length / 3;
        vertices.push(gridAt(i + x / crossings, cells), gridAt(j + y / crossings, cells), gridAt(k + z / crossings, cells));
      }
    }
  }

  // Normals: the field's gradient, by central differences half a cell wide.
  const normals = new Float32Array(vertices.length);
  const h = 1 / cells;
  for (let v = 0; v < vertices.length; v += 3) {
    const [x, y, z] = [vertices[v], vertices[v + 1], vertices[v + 2]];
    const gradient = new THREE.Vector3(field(x + h, y, z) - field(x - h, y, z), field(x, y + h, z) - field(x, y - h, z), field(x, y, z + h) - field(x, y, z - h)).normalize();
    normals.set([gradient.x, gradient.y, gradient.z], v);
  }

  const triangles: number[] = [];
  const vertexOf = (i: number, j: number, k: number) => cellVertex[i + cells * (j + cells * k)];
  const quad = (a: number, b: number, c: number, d: number) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    triangles.push(a, b, c, a, c, d);
  };
  for (let k = 0; k < n; k++) {
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const here = at(i, j, k) > 0;
        if (i < cells && j > 0 && k > 0 && j < cells && k < cells && here !== at(i + 1, j, k) > 0) {
          quad(vertexOf(i, j - 1, k - 1), vertexOf(i, j, k - 1), vertexOf(i, j, k), vertexOf(i, j - 1, k));
        }
        if (j < cells && i > 0 && k > 0 && i < cells && k < cells && here !== at(i, j + 1, k) > 0) {
          quad(vertexOf(i - 1, j, k - 1), vertexOf(i, j, k - 1), vertexOf(i, j, k), vertexOf(i - 1, j, k));
        }
        if (k < cells && i > 0 && j > 0 && i < cells && j < cells && here !== at(i, j, k + 1) > 0) {
          quad(vertexOf(i - 1, j - 1, k), vertexOf(i, j - 1, k), vertexOf(i, j, k), vertexOf(i - 1, j, k));
        }
      }
    }
  }

  const positions: number[] = [];
  const outNormals: number[] = [];
  const landUV: number[] = [];
  const [a, b, c, centre, faceNormal, mean] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  for (let t = 0; t < triangles.length; t += 3) {
    const ia = triangles[t];
    let [ib, ic] = [triangles[t + 1], triangles[t + 2]];
    a.fromArray(vertices, ia * 3);
    b.fromArray(vertices, ib * 3);
    c.fromArray(vertices, ic * 3);
    centre.copy(a).add(b).add(c).divideScalar(3);
    if (wells.some((well) => pastGlazing(well, centre))) continue;
    mean.fromArray(normals, ia * 3).add(new THREE.Vector3().fromArray(normals, ib * 3)).add(new THREE.Vector3().fromArray(normals, ic * 3));
    faceNormal.subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a));
    if (faceNormal.dot(mean) < 0) [ib, ic] = [ic, ib];
    // The land's plane: whichever axis the triangle faces most nearly along, and which way.
    const magnitudes = [Math.abs(mean.x), Math.abs(mean.y), Math.abs(mean.z)];
    const axis = magnitudes.indexOf(Math.max(...magnitudes));
    const plane = axis + (mean.getComponent(axis) < 0 ? 3 : 0);
    const [first, second] = [(axis + 1) % 3, (axis + 2) % 3];
    for (const index of [ia, ib, ic]) {
      positions.push(vertices[index * 3], vertices[index * 3 + 1], vertices[index * 3 + 2]);
      outNormals.push(normals[index * 3], normals[index * 3 + 1], normals[index * 3 + 2]);
      landUV.push(0.5 + 0.5 * vertices[index * 3 + first], 0.5 + 0.5 * vertices[index * 3 + second], plane);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(outNormals, 3));
  geometry.setAttribute('landUV', new THREE.Float32BufferAttribute(landUV, 3));
  return geometry;
}

/** Whether a point is in a well's bore, beyond its glazing. */
function pastGlazing(well: WellBore, point: THREE.Vector3): boolean {
  const along = point.dot(well.axis);
  return along > well.to - 1e-6 && Math.sqrt(Math.max(0, point.lengthSq() - along * along)) < well.radius * 1.3;
}

function surfaceArea(geometry: THREE.BufferGeometry): number {
  const positions = geometry.getAttribute('position');
  if (!positions) return 0;
  const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  let area = 0;
  for (let index = 0; index < positions.count; index += 3) {
    a.fromBufferAttribute(positions, index);
    b.fromBufferAttribute(positions, index + 1);
    c.fromBufferAttribute(positions, index + 2);
    area += b.sub(a).cross(c.sub(a)).length() / 2;
  }
  return area;
}

// ---------------------------------------------------------------------------
// The suns
// ---------------------------------------------------------------------------

/** A sun in a cavern: where, and how much room it has — the distance to the nearest wall, about. */
export interface CaveSun {
  position: THREE.Vector3;
  clearance: number;
}

/** At most this many suns; none closer together than SUN_SPACING (host radii), nor in a gap narrower than SUN_MIN_CLEARANCE. */
const MAX_SUNS = 10;
const SUN_SPACING = 0.22;
const SUN_MIN_CLEARANCE = 0.03;

/** The suns: in the widest of the gaps, widest first, each kept clear of the others. */
function placeSuns(samples: Samples): CaveSun[] {
  const candidates = openPoints(samples, SUN_MIN_CLEARANCE).sort((a, b) => b.clearance - a.clearance);
  const suns: CaveSun[] = [];
  for (const candidate of candidates) {
    if (suns.length >= MAX_SUNS) break;
    if (suns.some((sun) => sun.position.distanceTo(candidate.position) < SUN_SPACING)) continue;
    suns.push(candidate);
  }
  return suns;
}

/** The grid points at least `clearance` into a cavern. */
function openPoints(samples: Samples, clearance: number): CaveSun[] {
  const { cells, values } = samples;
  const n = cells + 1;
  const points: CaveSun[] = [];
  for (let k = 0; k < n; k++) {
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const value = values[i + n * (j + n * k)];
        if (value >= clearance) points.push({ position: new THREE.Vector3(gridAt(i, cells), gridAt(j, cells), gridAt(k, cells)), clearance: value });
      }
    }
  }
  return points;
}

/** A sun's radius, as a fraction of its clearance (and never more than SUN_MAX_RADIUS); how far its light reaches, in clearances; and how bright. */
const SUN_OF_CLEARANCE = 0.12;
const SUN_MAX_RADIUS = 0.012;
const SUN_REACH = 4;
const SUN_COLOUR = new THREE.Color(0xfff3dc);
const SUN_INTENSITY = 1.6;

/**
 * A sun: a glowing ball with a point light in it, reaching SUN_REACH of its clearance — about across
 * its cavern — so it lights its own walls. The reach is in world units, which the model's scale changes,
 * so the model's `animate` sets it from `userData.reach`.
 */
function buildSun(sun: CaveSun): THREE.Group {
  const group = new THREE.Group();
  group.position.copy(sun.position);
  group.add(new THREE.Mesh(new THREE.IcosahedronGeometry(Math.min(SUN_MAX_RADIUS, sun.clearance * SUN_OF_CLEARANCE), 2), new THREE.MeshBasicMaterial({ color: SUN_COLOUR, toneMapped: false })));
  // No falloff within its reach: a light, not a physics model.
  group.add(new THREE.PointLight(SUN_COLOUR, SUN_INTENSITY, 0, 0));
  group.userData.reach = sun.clearance * SUN_REACH;
  return group;
}

function disposeSun(sun: THREE.Object3D, parent: THREE.Group): void {
  parent.remove(sun);
  sun.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    node.geometry.dispose();
    (node.material as THREE.Material).dispose();
  });
}

// ---------------------------------------------------------------------------
// The window wells
// ---------------------------------------------------------------------------

/** How many wells, at most; how wide (host radii); how far apart (the cosine of the least angle between them); and how deep the glazing sits, as a fraction of the way to the surface. */
const WELLS = 4;
const WELL_RADIUS = 0.055;
const WELL_SEPARATION_COS = Math.cos(THREE.MathUtils.degToRad(55));
const WELL_GLAZING_DEPTH = 0.9;
/** Ground kept clear of structures round a well, in well radii. */
const WELL_CLEARANCE = 2.5;
/** Points round a well's rim at which the rock's surface is found. */
const WELL_SEGMENTS = 48;

/**
 * The wells: down to the caverns nearest the rock's surface — the open points closest to their limit,
 * wide enough for a well to open into — spread round the rock. Each is bored straight in toward the
 * centre, from a little way into its cavern out to its glazing, WELL_GLAZING_DEPTH of the way to the
 * surface there; one with no rock to speak of between cavern and glazing isn't bored.
 */
function placeWells(samples: Samples, radiusAt: (direction: THREE.Vector3) => number, seed: number): WellBore[] {
  const candidates = openPoints(samples, WELL_RADIUS * 1.2)
    .map((point) => ({ ...point, depth: point.position.length() / radiusAt(point.position.clone().normalize()), tie: hash(seed, 71, ...point.position.toArray().map((value) => Math.round(value * 1000))) }))
    .filter((point) => point.position.lengthSq() > 1e-6)
    .sort((a, b) => b.depth - a.depth || a.tie - b.tie);
  const wells: WellBore[] = [];
  for (const candidate of candidates) {
    if (wells.length >= WELLS) break;
    const axis = candidate.position.clone().normalize();
    if (wells.some((well) => well.axis.dot(axis) > WELL_SEPARATION_COS)) continue;
    const from = candidate.position.length();
    const to = WELL_GLAZING_DEPTH * radiusAt(axis);
    if (to - from < 2 * WELL_RADIUS) continue;
    wells.push({ axis, radius: WELL_RADIUS, from, to });
  }
  return wells;
}

/** Whether `point` (on the rock's surface) is within `clearance` well radii of a well's axis, on its side of the rock. */
function nearWell(well: WellBore, point: THREE.Vector3, clearance: number): boolean {
  const along = point.dot(well.axis);
  return along > 0 && Math.sqrt(Math.max(0, point.lengthSq() - along * along)) < well.radius * clearance;
}

/** Two unit vectors square to `axis` and each other. */
function basis(axis: THREE.Vector3): [THREE.Vector3, THREE.Vector3] {
  const u = new THREE.Vector3(1, 0, 0).cross(axis);
  if (u.lengthSq() < 1e-6) u.set(0, 1, 0).cross(axis);
  u.normalize();
  return [u, axis.clone().cross(u)];
}

/** A point on a well's wall: `angle` round it, `along` its axis. */
function wellPoint(well: WellBore, angle: number, along: number): THREE.Vector3 {
  const [u, v] = basis(well.axis);
  return well.axis.clone().multiplyScalar(along).addScaledVector(u, well.radius * Math.cos(angle)).addScaledVector(v, well.radius * Math.sin(angle));
}

/**
 * Where the rock's surface is: straight out from its centre in any direction (`radiusAt`, read off a
 * table the cave field asks at every grid point), and round a well's rim (`rimAlong`, a ray cast down
 * the well's wall from outside — a few hundred, where the table would take a thousand).
 *
 * The table is filled from the rock's vertices, not by casting rays: each cell of latitude and
 * longitude takes the *lowest* vertex that falls in it — the surface can only be as far out as that
 * there, so the caverns err on the side of staying inside — and a cell no vertex falls in takes its
 * neighbours'.
 */
function surfaceReach(rock: THREE.BufferGeometry) {
  const columns = REACH_ROWS * 2;
  const table = new Float32Array(REACH_ROWS * columns).fill(Infinity);
  const cellOf = (direction: THREE.Vector3) => {
    const row = Math.min(REACH_ROWS - 1, Math.floor((Math.acos(THREE.MathUtils.clamp(direction.y, -1, 1)) / Math.PI) * REACH_ROWS));
    const column = Math.min(columns - 1, Math.floor((((Math.atan2(direction.z, direction.x) / (2 * Math.PI)) + 1) % 1) * columns));
    return row * columns + column;
  };
  const positions = rock.getAttribute('position');
  const vertex = new THREE.Vector3();
  for (let index = 0; index < positions.count; index++) {
    vertex.fromBufferAttribute(positions, index);
    const length = vertex.length();
    if (length < 1e-9) continue;
    const cell = cellOf(vertex.divideScalar(length));
    table[cell] = Math.min(table[cell], length);
  }
  // Empty cells, from their filled neighbours — round in longitude, clamped at the poles — until none are left.
  for (let pass = 0; pass < REACH_ROWS && table.includes(Infinity); pass++) {
    const previous = table.slice();
    for (let row = 0; row < REACH_ROWS; row++) {
      for (let column = 0; column < columns; column++) {
        if (previous[row * columns + column] !== Infinity) continue;
        let nearest = Infinity;
        for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
          const r = row + dr;
          if (r < 0 || r >= REACH_ROWS) continue;
          nearest = Math.min(nearest, previous[r * columns + ((column + dc + columns) % columns)]);
        }
        table[row * columns + column] = nearest;
      }
    }
  }

  const probe = new THREE.Mesh(rock, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  const raycaster = new THREE.Raycaster();
  rock.computeBoundingSphere();
  const outside = rock.boundingSphere!.center.length() + rock.boundingSphere!.radius + 1;
  return {
    radiusAt(direction: THREE.Vector3): number {
      const radius = table[cellOf(direction)];
      return radius === Infinity ? 1 : radius;
    },
    rimAlong(well: WellBore): number[] {
      return Array.from({ length: WELL_SEGMENTS }, (_, k) => {
        raycaster.set(wellPoint(well, (k / WELL_SEGMENTS) * 2 * Math.PI, outside), well.axis.clone().negate());
        const hit = raycaster.intersectObject(probe)[0]?.point;
        return Math.max(hit ? hit.dot(well.axis) : well.to, well.to);
      });
    },
    dispose: () => probe.material.dispose(),
  };
}

/** Rows of latitude in the surface table; twice as many columns of longitude. */
const REACH_ROWS = 24;

/** Each well's shaft: a tube lining it from the glazing out to the rock's surface, its rim cut to that surface all the way round. */
function buildWellShafts(wells: Well[]): THREE.BufferGeometry {
  if (wells.length === 0) return new THREE.BufferGeometry();
  return mergeGeometries(
    wells.map((well) =>
      gridSurface(WELL_SEGMENTS, 1, (u, v) => {
        const angle = u * 2 * Math.PI;
        const along = well.to + v * (well.rim[Math.round(u * WELL_SEGMENTS) % WELL_SEGMENTS] - well.to);
        const position = wellPoint(well, angle, along);
        // Facing in, toward the axis.
        const normal = well.axis.clone().multiplyScalar(along).sub(position).normalize();
        return { position, normal };
      }),
    ),
  );
}

/** A glazed disc closing each well where it opens into its cavern. */
function buildWellGlass(wells: WellBore[]): THREE.BufferGeometry {
  if (wells.length === 0) return new THREE.BufferGeometry();
  return mergeGeometries(wells.map((well) => toNonIndexed(disc(well, well.radius, new THREE.CircleGeometry(1, 40)))));
}

/** A frame round each well's glazing, and bars across it. */
function buildWellFrames(wells: WellBore[]): THREE.BufferGeometry {
  if (wells.length === 0) return new THREE.BufferGeometry();
  const parts: THREE.BufferGeometry[] = [];
  for (const well of wells) {
    parts.push(disc(well, 1, new THREE.TorusGeometry(well.radius, well.radius * 0.07, 6, 40)));
    for (let k = 0; k < 3; k++) {
      const bar = new THREE.BoxGeometry(well.radius * 2, well.radius * 0.035, well.radius * 0.035);
      bar.rotateZ((k / 3) * Math.PI);
      parts.push(disc(well, 1, bar));
    }
  }
  return mergeGeometries(parts.map(toNonIndexed));
}

/** `geometry`, built flat in the XY plane facing +Z and scaled by `scale`, laid across a well at its glazing, facing out. */
function disc(well: WellBore, scale: number, geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  geometry.scale(scale, scale, scale);
  geometry.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), well.axis));
  const centre = well.axis.clone().multiplyScalar(well.to);
  return geometry.translate(centre.x, centre.y, centre.z);
}

// ---------------------------------------------------------------------------
// The rock
// ---------------------------------------------------------------------------

/**
 * The rock: coloured by the host's spectral type, like its natural view, with the wells cut out — no
 * fragment drawn within a well's radius of its axis, on its side of the rock. Up to WELLS of them, in
 * `userData.wells` (axis, radius; radius 0 for none), which the model fills in as it fits the rock.
 * Double-sided, so a well's mouth shows the rock's own inside rather than empty space.
 */
function buildRockMaterial(spectralType: string): THREE.MeshStandardMaterial {
  const wells = Array.from({ length: WELLS }, () => new THREE.Vector4());
  const material = new THREE.MeshStandardMaterial({ ...rockAppearance(spectralType), side: THREE.DoubleSide });
  material.userData.wells = wells;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWells = { value: wells };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRockPosition;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvRockPosition = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vRockPosition;\nuniform vec4 uWells[${WELLS}];`)
      .replace(
        '#include <clipping_planes_fragment>',
        `#include <clipping_planes_fragment>
\tfor (int well = 0; well < ${WELLS}; well++) {
\t\tfloat along = dot(vRockPosition, uWells[well].xyz);
\t\tif (along > 0.0 && length(vRockPosition - uWells[well].xyz * along) < uWells[well].w) discard;
\t}`,
      );
  };
  material.customProgramCacheKey = () => 'caves-rock';
  return material;
}

/** The power axle's radius, in host radii. */
const POWER_AXLE_RADIUS = 0.012;
