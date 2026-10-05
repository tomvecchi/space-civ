import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { strut, toNonIndexed } from './habitatModel';
import type { HabitatMaterials } from './habitatMaterials';
import { hash } from './noise';

/**
 * Small structures scattered over a host rock's surface — solar arrays, tank farms, outposts, radiator
 * banks, antennas, landing pads — the clutter that says an asteroid has been worked and lived on. For the
 * habitats that *are* their host rock (the Robinson terrarium; later the mining colony, tented craters,
 * asteroid caves), each choosing its own mix of structures and the ground to keep clear.
 *
 * Sites are found by casting rays in at the rock from random directions, so they land on whatever shape
 * the rock actually has — and since that shape arrives asynchronously (see HabitatModel.setHostShape),
 * the structures can be refitted to a new one with `fitTo`. Same seed, same sites on the same rock.
 *
 * Everything is built in the rock's own units (unit radius), each structure in a frame of its own — a
 * footprint about one unit across, standing on y = 0 — then scaled to `size`, turned to stand square to
 * the ground beneath it at a random heading, and merged into one mesh per material.
 */

export type SurfaceStructureKind =
  | 'solarArray'
  | 'tankFarm'
  | 'outpost'
  | 'radiatorBank'
  | 'antenna'
  | 'landingPad'
  | 'massDriver'
  | 'processingPlant'
  | 'quarry';

export interface SurfaceScatterOptions {
  seed: number;
  /** How many structures to place — fewer if the rock runs out of clear, level ground. */
  count: number;
  /** A structure's footprint across, in host radii. Each varies ±30% about it. */
  size: number;
  /** Relative weights of the kinds to draw from. */
  kinds: Partial<Record<SurfaceStructureKind, number>>;
  /** At least this many of a kind, placed first — so a mining complex is never short of mass drivers on an unlucky draw. */
  minimum?: Partial<Record<SurfaceStructureKind, number>>;
  /** Ground to keep clear — a portal, a crater's tent — given a candidate site on the rock. */
  avoid?: (point: THREE.Vector3) => boolean;
  /**
   * For a rock dug into since the shape `fitTo` is given (a mining complex's pits, cut straight in toward
   * its centre): given a site on that shape, how far in toward the centre the ground there now is — the
   * factor to scale the site by, 1 where it's untouched — or null where there's nowhere to stand.
   */
  ground?: (point: THREE.Vector3) => number | null;
  /**
   * Structures that go at particular places rather than wherever there's room — a mining complex's mass
   * drivers, one on the floor of each pit — given the rock `fitTo` is handed. Placed first; the
   * scattered ones keep their distance from them, and don't count them toward `count`.
   */
  fixed?: (rock: THREE.BufferGeometry) => FixedStructure[];
}

/** A structure placed at a given site: where, standing square to what, how big (footprint, in host radii), and anything its kind takes. */
export interface FixedStructure {
  kind: SurfaceStructureKind;
  point: THREE.Vector3;
  normal: THREE.Vector3;
  size: number;
  shape?: StructureShape;
}

/** What a kind can be told about its shape, rather than drawing it: a mass driver's length (in footprints) and lean off the vertical (radians). */
export interface StructureShape {
  length?: number;
  lean?: number;
}

export interface SurfaceStructures {
  /** One mesh per material; add it alongside the rock, in the same frame. */
  group: THREE.Group;
  /** (Re)places the structures on `rock` — unit-radius, as AsteroidShapeGenerator gives it. */
  fitTo(rock: THREE.BufferGeometry): void;
}

type Part = 'frame' | 'tank' | 'solarPanel' | 'radiator' | 'hotRadiator';
type Parts = Record<Part, THREE.BufferGeometry[]>;

const PARTS: Part[] = ['frame', 'tank', 'solarPanel', 'radiator', 'hotRadiator'];

function emptyParts(): Parts {
  return { frame: [], tank: [], solarPanel: [], radiator: [], hotRadiator: [] };
}

/** How far each structure is sunk into the ground, in its own units — so its base doesn't float where the ground falls away under it. */
const SINK = 0.03;
/** Steepest ground a structure is put on: the cosine of its slope from level (i.e. from facing straight out from the centre). */
const MIN_LEVELNESS = 0.75;
/** Closest two structures' centres may be, in multiples of `size`. */
const MIN_SEPARATION = 1.6;
/** Candidate sites tried per structure wanted, before giving up on finding clear ground. */
const ATTEMPTS_PER_SITE = 10;

export function surfaceStructures(options: SurfaceScatterOptions, materials: Pick<HabitatMaterials, Part>): SurfaceStructures {
  const group = new THREE.Group();
  const meshes = new Map(PARTS.map((part) => [part, new THREE.Mesh(new THREE.BufferGeometry(), materials[part])]));
  for (const mesh of meshes.values()) group.add(mesh);
  return {
    group,
    fitTo(rock) {
      const parts = scatter(rock, options);
      for (const part of PARTS) {
        const mesh = meshes.get(part)!;
        mesh.geometry.dispose();
        mesh.geometry = parts[part].length > 0 ? mergeGeometries(parts[part]) : new THREE.BufferGeometry();
        for (const geometry of parts[part]) geometry.dispose();
      }
    },
  };
}

// ---------------------------------------------------------------------------
// Placement
// ---------------------------------------------------------------------------

const UP = new THREE.Vector3(0, 1, 0);

function scatter(rock: THREE.BufferGeometry, options: SurfaceScatterOptions): Parts {
  const parts = emptyParts();
  const probe = new THREE.Mesh(rock, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  const raycaster = new THREE.Raycaster();
  rock.computeBoundingSphere();
  const outside = rock.boundingSphere!.center.length() + rock.boundingSphere!.radius + 1;
  const kinds = Object.entries(options.kinds).filter(([, weight]) => weight > 0) as [SurfaceStructureKind, number][];
  const totalWeight = kinds.reduce((sum, [, weight]) => sum + weight, 0);
  const sites: THREE.Vector3[] = [];
  const place = (kind: SurfaceStructureKind, point: THREE.Vector3, normal: THREE.Vector3, scale: number, random: (k: number) => number, shape?: StructureShape) => {
    const local = emptyParts();
    BUILDERS[kind](local, (k) => random(10 + k), shape ?? {});
    const placement = new THREE.Matrix4().compose(
      point,
      new THREE.Quaternion().setFromUnitVectors(UP, normal).multiply(new THREE.Quaternion().setFromAxisAngle(UP, random(4) * 2 * Math.PI)),
      new THREE.Vector3(scale, scale, scale),
    );
    for (const part of PARTS) {
      for (const geometry of local[part]) {
        const flat = toNonIndexed(geometry);
        flat.translate(0, -SINK, 0);
        flat.applyMatrix4(placement);
        parts[part].push(flat);
      }
    }
  };
  (options.fixed?.(rock) ?? []).forEach((fixed, k) => {
    place(fixed.kind, fixed.point, fixed.normal, fixed.size, (n) => hash(options.seed, 50_000 + k, n), fixed.shape);
    sites.push(fixed.point.clone());
  });
  const fixedCount = sites.length;
  const owed = (Object.entries(options.minimum ?? {}) as [SurfaceStructureKind, number][]).flatMap(([kind, count]) => new Array<SurfaceStructureKind>(count).fill(kind));

  for (let attempt = 0; attempt < options.count * ATTEMPTS_PER_SITE && sites.length - fixedCount < options.count && totalWeight > 0; attempt++) {
    const random = (k: number) => hash(options.seed, attempt, k);
    // Uniform over the sphere of directions.
    const z = 2 * random(0) - 1;
    const azimuth = random(1) * 2 * Math.PI;
    const direction = new THREE.Vector3(Math.sqrt(1 - z * z) * Math.cos(azimuth), z, Math.sqrt(1 - z * z) * Math.sin(azimuth));
    raycaster.set(direction.clone().multiplyScalar(outside), direction.clone().negate());
    const hit = raycaster.intersectObject(probe)[0];
    if (!hit?.face) continue;

    const point = hit.point;
    const normal = hit.face.normal.clone().normalize();
    if (normal.dot(direction) < 0) normal.negate();
    const scale = options.size * (0.7 + 0.6 * random(2));
    if (normal.dot(point.clone().normalize()) < MIN_LEVELNESS) continue;
    if (options.avoid?.(point)) continue;
    if (options.ground) {
      const cut = options.ground(point);
      if (cut === null) continue;
      point.multiplyScalar(cut);
    }
    if (sites.some((site) => site.distanceTo(point) < options.size * MIN_SEPARATION)) continue;
    sites.push(point.clone());

    // The minimums first, in order; then drawn by weight.
    let kind = owed.shift();
    if (!kind) {
      let pick = random(3) * totalWeight;
      kind = kinds.find(([, weight]) => (pick -= weight) < 0)?.[0] ?? kinds[kinds.length - 1][0];
    }
    place(kind, point, normal, scale, random);
  }
  probe.material.dispose();
  return parts;
}

// ---------------------------------------------------------------------------
// Structures — each in its own frame: about one unit across, standing on y = 0
// ---------------------------------------------------------------------------

type Builder = (parts: Parts, random: (k: number) => number, shape: StructureShape) => void;

const TAU = 2 * Math.PI;

function box(width: number, height: number, depth: number, x: number, y: number, z: number): THREE.BufferGeometry {
  const geometry = new THREE.BoxGeometry(width, height, depth);
  geometry.translate(x, y, z);
  return geometry;
}

/** Rows of panel tables, tilted a little to one side, on short posts, with an inverter hut at one end. */
const solarArray: Builder = (parts, random) => {
  const rows = 3 + Math.floor(random(0) * 3);
  const pitch = 0.8 / rows;
  for (let i = 0; i < rows; i++) {
    const z = -0.4 + (i + 0.5) * pitch;
    for (const x of [-0.24, 0.24]) {
      const panel = new THREE.BoxGeometry(0.44, 0.012, pitch * 0.72);
      panel.rotateX(-0.45);
      panel.translate(x, 0.08, z);
      parts.solarPanel.push(panel);
      for (const post of [-0.17, 0.17]) parts.frame.push(box(0.012, 0.08, 0.012, x + post, 0.04, z));
    }
  }
  parts.frame.push(box(0.1, 0.06, 0.07, 0, 0.03, 0.5));
};

/** A cluster of propellant or volatiles tanks — upright domed cylinders, or spheres on legs — joined by a manifold. */
const tankFarm: Builder = (parts, random) => {
  const count = 3 + Math.floor(random(0) * 4);
  const spheres = random(1) < 0.4;
  const rowCount = Math.ceil(count / 2);
  for (let k = 0; k < count; k++) {
    const x = ((k % 2) - 0.5) * 0.32;
    const z = (Math.floor(k / 2) - (rowCount - 1) / 2) * 0.3;
    if (spheres) {
      const sphere = new THREE.SphereGeometry(0.12, 20, 12);
      sphere.translate(x, 0.17, z);
      parts.tank.push(sphere);
      for (let leg = 0; leg < 4; leg++) {
        const angle = (leg / 4) * TAU + Math.PI / 4;
        parts.frame.push(box(0.014, 0.12, 0.014, x + 0.085 * Math.cos(angle), 0.06, z + 0.085 * Math.sin(angle)));
      }
    } else {
      const height = 0.2 + random(2 + k) * 0.12;
      const body = new THREE.CylinderGeometry(0.11, 0.11, height, 20, 1, true);
      body.translate(x, height / 2, z);
      const dome = new THREE.SphereGeometry(0.11, 20, 6, 0, TAU, 0, Math.PI / 2);
      dome.scale(1, 0.6, 1);
      dome.translate(x, height, z);
      parts.tank.push(body, dome);
    }
  }
  parts.frame.push(box(0.025, 0.025, rowCount * 0.3, 0, 0.03, 0));
};

/** A small crewed outpost: two to four habitation modules lying side by side, a corridor joining them, and a radiator. */
const outpost: Builder = (parts, random) => {
  const count = 2 + Math.floor(random(0) * 3);
  for (let k = 0; k < count; k++) {
    const module = new THREE.CylinderGeometry(0.07, 0.07, 0.36, 16);
    module.rotateZ(Math.PI / 2);
    module.translate(-0.05, 0.075, (k - (count - 1) / 2) * 0.18);
    parts.tank.push(module);
  }
  parts.frame.push(box(0.045, 0.045, count * 0.18, 0.17, 0.04, 0));
  parts.radiator.push(box(0.005, 0.2, 0.32, 0.3, 0.14, 0));
  parts.frame.push(box(0.03, 0.04, 0.03, 0.3, 0.02, 0));
};

/** A bank of upright radiator panels, edge-on to one another, on a header pipe. */
const radiatorBank: Builder = (parts, random) => {
  const count = 3 + Math.floor(random(0) * 3);
  for (let k = 0; k < count; k++) parts.radiator.push(box(0.006, 0.3, 0.5, (k - (count - 1) / 2) * 0.13, 0.18, 0));
  parts.frame.push(box(count * 0.13, 0.03, 0.04, 0, 0.02, 0));
};

/** A communications dish on a mast, tipped toward the sky, with an equipment hut. */
const antenna: Builder = (parts, random) => {
  const mast = new THREE.CylinderGeometry(0.016, 0.02, 0.32, 8);
  mast.translate(0, 0.16, 0);
  parts.frame.push(mast);
  // A shallow bowl, opening upward, then tipped about its foot on the mast.
  const dish = new THREE.SphereGeometry(0.22, 24, 6, 0, TAU, Math.PI - 0.6, 0.6);
  dish.translate(0, 0.22, 0);
  dish.rotateX(0.3 + random(0) * 0.5);
  dish.translate(0, 0.32, 0);
  parts.tank.push(dish);
  parts.frame.push(box(0.14, 0.07, 0.1, 0.22, 0.035, 0.1));
};

/** A landing pad, ringed with a marking, and a small control tower beside it. */
const landingPad: Builder = (parts) => {
  const pad = new THREE.CylinderGeometry(0.4, 0.43, 0.07, 32);
  pad.translate(0, -0.005, 0);
  parts.frame.push(pad);
  const ring = new THREE.TorusGeometry(0.28, 0.01, 4, 48);
  ring.rotateX(Math.PI / 2);
  ring.translate(0, 0.031, 0);
  parts.tank.push(ring);
  parts.frame.push(box(0.05, 0.2, 0.05, 0.52, 0.1, 0), box(0.09, 0.05, 0.09, 0.52, 0.22, 0));
};

/**
 * A mass driver: a long straight pair of rails pointing off into space, leaning 20–40° off the vertical,
 * ringed with drive coils and braced by guy wires fanned out to the ground — notes/types.md's picture
 * of one. A breech building at its foot loads the buckets. Several times its footprint long.
 */
const massDriver: Builder = (parts, random, shape) => {
  const lean = shape.lean ?? 0.35 + random(0) * 0.35;
  const length = shape.length ?? 5 + random(1) * 3;
  const along = (distance: number) => new THREE.Vector3(0, Math.cos(lean), Math.sin(lean)).multiplyScalar(distance).add(new THREE.Vector3(0, 0.08, 0));
  const lay = (geometry: THREE.BufferGeometry, distance: number, x = 0) => {
    geometry.translate(x, distance, 0);
    geometry.rotateX(lean);
    geometry.translate(0, 0.08, 0);
    return geometry;
  };
  for (const x of [-0.06, 0.06]) parts.frame.push(lay(new THREE.BoxGeometry(0.025, length, 0.025), length / 2, x));
  for (let distance = 0.25; distance < length; distance += 0.5) parts.frame.push(lay(new THREE.BoxGeometry(0.16, 0.015, 0.015), distance));
  for (let distance = 0.5; distance < length; distance += 1) {
    const coil = new THREE.TorusGeometry(0.1, 0.014, 4, 14);
    coil.rotateX(Math.PI / 2);
    parts.tank.push(lay(coil, distance));
  }
  parts.tank.push(box(0.4, 0.16, 0.5, 0, 0.08, -0.15));
  // Guy wires: three heights up the rails, each held from three anchors round the foot.
  for (const fraction of [0.35, 0.65, 0.92]) {
    const top = along(length * fraction);
    const reach = 0.9 + 1.4 * fraction;
    for (let k = 0; k < 3; k++) {
      const angle = (k / 3) * TAU + random(2) * TAU;
      parts.frame.push(strut(top, new THREE.Vector3(reach * Math.cos(angle), 0, top.z + reach * Math.sin(angle)), 0.006, 4));
    }
  }
};

/**
 * An ore-processing plant: refinery columns and storage drums like an oil terminal's, on a common pad,
 * joined by a pipe rack — and a row of radiator panels glowing red with the smelters' heat
 * (MINING_RADIATOR_K).
 */
const processingPlant: Builder = (parts, random) => {
  parts.frame.push(box(0.9, 0.03, 0.7, 0, 0.015, 0));
  const columns = 3 + Math.floor(random(0) * 3);
  for (let k = 0; k < columns; k++) {
    const radius = 0.04 + random(1 + k) * 0.025;
    const height = 0.3 + random(10 + k) * 0.3;
    const column = new THREE.CylinderGeometry(radius, radius, height, 14);
    column.translate(-0.3 + k * 0.15, height / 2 + 0.03, -0.15);
    parts.tank.push(column);
  }
  for (let k = 0; k < 3; k++) {
    const drum = new THREE.CylinderGeometry(0.06, 0.06, 0.28, 14);
    drum.rotateZ(Math.PI / 2);
    drum.translate(-0.15, 0.09, 0.08 + k * 0.13);
    parts.tank.push(drum);
  }
  parts.frame.push(box(0.75, 0.025, 0.025, -0.05, 0.2, -0.02), box(0.025, 0.2, 0.025, -0.4, 0.1, -0.02), box(0.025, 0.2, 0.025, 0.3, 0.1, -0.02));
  const panels = 2 + Math.floor(random(20) * 3);
  for (let k = 0; k < panels; k++) parts.hotRadiator.push(box(0.012, 0.28, 0.4, 0.22 + k * 0.07, 0.17, 0.15));
};

/**
 * An open-pit quarry: a dark, stepped pit where the rock has been dug out, an excavator on its rim with
 * its boom out over it, and a conveyor running away to wherever the ore is processed.
 */
const quarry: Builder = (parts, random) => {
  const floor = new THREE.CylinderGeometry(0.42, 0.34, 0.02, 32);
  floor.translate(0, 0.04, 0);
  parts.radiator.push(floor);
  for (const [radius, y] of [[0.42, 0.052], [0.3, 0.052]] as const) {
    const terrace = new THREE.TorusGeometry(radius, 0.012, 4, 40);
    terrace.rotateX(Math.PI / 2);
    terrace.translate(0, y, 0);
    parts.frame.push(terrace);
  }
  const angle = random(0) * TAU;
  const rim = new THREE.Vector3(0.48 * Math.cos(angle), 0.05, 0.48 * Math.sin(angle));
  const excavator = box(0.09, 0.07, 0.07, rim.x, 0.09, rim.z);
  parts.tank.push(excavator);
  parts.frame.push(strut(new THREE.Vector3(rim.x, 0.12, rim.z), new THREE.Vector3(rim.x * 0.4, 0.18, rim.z * 0.4), 0.012, 5));
  const conveyorAngle = angle + Math.PI * (0.6 + random(1) * 0.8);
  const start = new THREE.Vector3(0.4 * Math.cos(conveyorAngle), 0.06, 0.4 * Math.sin(conveyorAngle));
  parts.frame.push(strut(start, start.clone().multiplyScalar(2.6).setY(0.06), 0.014, 4));
};

const BUILDERS: Record<SurfaceStructureKind, Builder> = {
  solarArray,
  tankFarm,
  outpost,
  radiatorBank,
  antenna,
  landingPad,
  massDriver,
  processingPlant,
  quarry,
};
