import * as THREE from 'three';
import {
  alongDirection,
  compartments,
  gardenGeometry,
  glassShellMaterial,
  instanced,
  moduleCount,
  pick,
  randomDirection,
  randomInBall,
  seeded,
  subdivide,
  withInterior,
  type Compartment,
  type Layout,
  type LayoutKit,
  type Placement,
} from './zeroGCommon';

/**
 * The ways a zero-g city can be laid out (see zeroGInterior.ts for how one is chosen). With nothing to
 * fall, a city needn't sit on anything: it can foam, swarm, grow, or wrap the inside of its sphere. Each
 * draws the city its people need (LayoutKit.volume, or their density over a surface) — at its real size
 * where that can be seen, at district scale in a giant sphere, where it can't — in a handful of draw
 * calls: instanced modules and towers, windows lit by the shader.
 *
 * - 'froth': a foam of pressurised bubbles, clustered round the middle — homes in their walls.
 * - 'lanternSwarm': free-floating modules holding station in schools that stream round the sphere.
 * - 'insideOut': towers lining the inside of the shell, rising inward — a world seen from within, the
 *   middle open sky.
 * - 'onion': concentric shells of towers, both faces built on, pierced with light wells.
 * - 'reef': city grown inward from the walls in branching coral, lit pods at its tips.
 * - 'spindle': tiers of towers bristling out from a light tube down the axis.
 * - 'web': a few great cables strung across the sphere, city round them, modules beaded along them.
 * - 'savage': Savage's own: thirteen spheres in the sphere, thirteen in each, and thirteen again in those
 *   — the smallest tier the city's buildings, gardens and pools.
 */
export const ZERO_G_LAYOUTS = ['froth', 'lanternSwarm', 'insideOut', 'onion', 'reef', 'spindle', 'web', 'savage'] as const;
export type ZeroGLayout = (typeof ZERO_G_LAYOUTS)[number];

export const ZERO_G_LAYOUT_LABEL: Record<ZeroGLayout, string> = {
  froth: 'Froth',
  lanternSwarm: 'Lantern swarm',
  insideOut: 'Inside-out world',
  onion: 'Onion',
  reef: 'Reef',
  spindle: 'Spindle',
  web: 'Web',
  savage: 'Savage fractal',
};

export const LAYOUT_BUILDERS: Record<ZeroGLayout, (kit: LayoutKit) => Layout> = {
  froth,
  lanternSwarm,
  insideOut,
  onion,
  reef,
  spindle,
  web,
  savage,
};

/** How far in from the shell anything is built, sphere radii. */
const CLEARANCE = 0.94;

function moduleMaterial(kit: LayoutKit, parameters: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
  return withInterior(new THREE.MeshStandardMaterial({ roughness: 0.6, metalness: 0.2, envMap: kit.envMap, envMapIntensity: 0.4, ...parameters }), kit.uniforms, { windows: true });
}

/** A Gaussian sample, from two uniform ones. */
function gaussian(a: number, b: number): number {
  return Math.sqrt(-2 * Math.log(Math.max(a, 1e-9))) * Math.cos(2 * Math.PI * b);
}

// ---------------------------------------------------------------------------
// Froth
// ---------------------------------------------------------------------------

/** A bubble's radius is the drawn size times this, u uniform — many small, a few large: E[k³] = FROTH_SIZE_CUBE. */
const frothSize = (u: number) => 0.5 + 1.5 * u * u;
const FROTH_SIZE_CUBE = 0.125 + 0.375 + 0.675 + 3.375 / 7;
/** How much of the cluster's ball its bubbles fill. */
const FROTH_PACKING = 0.45;

function froth(kit: LayoutKit): Layout {
  const random = (...n: number[]) => seeded(kit.seed, 501, ...n);
  const { count, size } = moduleCount(kit.volume, (s) => (4 / 3) * Math.PI * s ** 3 * FROTH_SIZE_CUBE, {
    preferred: 40 / kit.radiusM,
    min: 0.012,
    max: 0.06,
    minCount: 80,
    maxCount: 1400,
  });
  const radii = Array.from({ length: count }, (_, k) => size * frothSize(random(k, 0))).sort((a, b) => b - a);
  const filled = radii.reduce((sum, r) => sum + (4 / 3) * Math.PI * r ** 3, 0) / FROTH_PACKING;
  const cluster = THREE.MathUtils.clamp(Math.cbrt((3 * filled) / (4 * Math.PI)), 0.15, 0.85);

  // Dart throwing, largest first, on a grid of cells twice the largest bubble: foam, so neighbours may
  // press into each other a little, but never through.
  const cell = 2 * radii[0];
  const grid = new Map<string, number[]>();
  const keyOf = (p: THREE.Vector3) => [Math.floor(p.x / cell), Math.floor(p.y / cell), Math.floor(p.z / cell)];
  const centres: THREE.Vector3[] = [];
  radii.forEach((r, k) => {
    let best = new THREE.Vector3();
    for (let attempt = 0; attempt < 40; attempt++) {
      const candidate = randomInBall((n) => random(k, 10 + attempt * 4 + n), Math.max(cluster - r, 0));
      best = candidate;
      const [x, y, z] = keyOf(candidate);
      let clear = true;
      for (let dx = -1; dx <= 1 && clear; dx++) {
        for (let dy = -1; dy <= 1 && clear; dy++) {
          for (let dz = -1; dz <= 1 && clear; dz++) {
            for (const other of grid.get(`${x + dx},${y + dy},${z + dz}`) ?? []) {
              if (candidate.distanceTo(centres[other]) < (r + radii[other]) * 0.88) {
                clear = false;
                break;
              }
            }
          }
        }
      }
      if (clear) break;
    }
    centres.push(best);
    const key = keyOf(best).join(',');
    grid.set(key, [...(grid.get(key) ?? []), k]);
  });

  const placements: Placement[] = centres.map((position, k) => ({
    position,
    quaternion: new THREE.Quaternion().setFromEuler(new THREE.Euler(random(k, 1) * 6.28, random(k, 2) * 6.28, 0)),
    scale: radii[k],
    colour: pick(kit.climate.membranes, random(k, 3)),
  }));
  const material = withInterior(
    new THREE.MeshStandardMaterial({ roughness: 0.22, metalness: 0.15, envMap: kit.envMap, envMapIntensity: 1.1 }),
    kit.uniforms,
    { windows: true },
  );
  const group = new THREE.Group();
  group.add(instanced('froth bubbles', new THREE.IcosahedronGeometry(1, 2), material, placements));
  const spots = Array.from({ length: 60 }, (_, k) => randomDirection((n) => random(9_000 + k, n)).multiplyScalar(Math.min(CLEARANCE - 0.05, cluster * (1.15 + 0.4 * random(9_000 + k, 5)))));
  return { group, spots, openCore: false };
}

// ---------------------------------------------------------------------------
// Lantern swarm
// ---------------------------------------------------------------------------

/** A module's proportions: length 1, this wide and deep. */
const LANTERN_WIDTH = 0.45;

function lanternSwarm(kit: LayoutKit): Layout {
  const random = (...n: number[]) => seeded(kit.seed, 502, ...n);
  const { count, size } = moduleCount(kit.volume, (s) => s ** 3 * LANTERN_WIDTH ** 2, {
    preferred: 80 / kit.radiusM,
    min: 0.012,
    max: 0.1,
    minCount: 400,
    maxCount: 5000,
  });
  const schools = 5 + Math.floor(random(0) * 10);
  const placements: Placement[] = [];
  const spots: THREE.Vector3[] = [];
  for (let s = 0; s < schools; s++) {
    const r = (...n: number[]) => random(1 + s, ...n);
    // Each school streams along an arc round the middle, in a loose band about it.
    const centre = randomDirection((n) => r(n)).multiplyScalar(0.35 + 0.4 * r(3));
    const axis = randomDirection((n) => r(10 + n)).cross(centre).normalize();
    const sweep = 0.6 + r(20) * 1.2;
    const spread = 0.04 + 0.06 * r(21);
    const share = Math.round(count / schools);
    for (let k = 0; k < share; k++) {
      const q = (n: number) => r(100 + k, n);
      const along = (q(0) - 0.5) * sweep;
      const onArc = centre.clone().applyAxisAngle(axis, along);
      const tangent = axis.clone().cross(onArc).normalize();
      const position = onArc.add(new THREE.Vector3(gaussian(q(1), q(2)), gaussian(q(3), q(4)), gaussian(q(5), q(6))).multiplyScalar(spread));
      if (position.length() > CLEARANCE - size) position.setLength(CLEARANCE - size);
      // Schooling: lined up along the stream, each rolled its own way about it.
      const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), tangent).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), q(7) * 6.28));
      placements.push({ position, quaternion: turn, scale: size * (0.7 + 0.6 * q(8)), colour: pick(kit.climate.modules, q(9)) });
    }
    for (let k = 0; k < 6; k++) spots.push(centre.clone().applyAxisAngle(axis, (r(200 + k) - 0.5) * sweep).addScaledVector(randomDirection((n) => r(300 + k, n)), spread * 3));
  }
  const group = new THREE.Group();
  const geometry = new THREE.BoxGeometry(1, LANTERN_WIDTH, LANTERN_WIDTH);
  group.add(instanced('lantern modules', geometry, withInterior(new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: 0.15, envMap: kit.envMap, envMapIntensity: 0.4 }), kit.uniforms, { windows: true, drift: true }), placements));
  return { group, spots: spots.filter((spot) => spot.length() < CLEARANCE - 0.05), openCore: true };
}

// ---------------------------------------------------------------------------
// Towers: inside-out, onion, spindle
// ---------------------------------------------------------------------------

/** A tower: a box standing on its base at the origin, rising up +Y — its height set per instance. */
function towerGeometry(): THREE.BufferGeometry {
  return new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
}

/** A tower's height over its width, u uniform: most mid-rise, a few slender towers. Its mean is TOWER_HEIGHT_MEAN. */
const towerHeight = (u: number) => 1.5 + 6 * u * u;
const TOWER_HEIGHT_MEAN = 3.5;

/** How many towers hold the city, and how wide: 30 m across at their real size. */
function towerStock(kit: LayoutKit): { count: number; size: number } {
  return moduleCount(kit.volume, (s) => s ** 3 * TOWER_HEIGHT_MEAN, { preferred: 30 / kit.radiusM, min: 0.006, max: 0.05, minCount: 300, maxCount: 6000 });
}

/**
 * Where a tower stands on a sphere of directions: most in districts — clusters about a centre, tallest
 * at the middle, thinning out — and a sprinkling between them. `centrality` is 1 at a district's heart.
 */
function districtSite(random: (n: number) => number, centres: THREE.Vector3[], spread: number): { direction: THREE.Vector3; centrality: number } {
  if (random(0) < 0.2) return { direction: randomDirection(random, 1), centrality: 0 };
  const centre = pick(centres, random(4));
  const angle = Math.abs(gaussian(random(5), random(6))) * spread;
  const side = randomDirection(random, 7).cross(centre).normalize();
  return { direction: centre.clone().applyAxisAngle(side, angle), centrality: Math.exp(-(angle * angle) / (2 * spread * spread)) };
}

/** A tower standing at `base`, rising along `up` to `height`, `width` across, turned about its own axis by `twist` (0–1). */
function tower(base: THREE.Vector3, up: THREE.Vector3, width: number, height: number, twist: number, colour: number): Placement {
  const quaternion = alongDirection(up).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), twist * Math.PI));
  return { position: base, quaternion, scale: new THREE.Vector3(width, height, width), colour };
}

function towerMesh(name: string, kit: LayoutKit, placements: Placement[]): THREE.InstancedMesh {
  return instanced(name, towerGeometry(), moduleMaterial(kit, { roughness: 0.5 }), placements);
}

/** Where the inside-out city's towers stand, just inside the shell, and how near the middle the tallest may reach. */
const WALL_CITY_RADIUS = 0.975;
const WALL_CITY_TOP = 0.45;

function insideOut(kit: LayoutKit): Layout {
  const random = (...n: number[]) => seeded(kit.seed, 503, ...n);
  const { count, size } = towerStock(kit);
  const centres = Array.from({ length: 6 + Math.floor(random(0) * 14) }, (_, d) => randomDirection((n) => random(1, d, n)));
  const placements = Array.from({ length: count }, (_, k) => {
    const r = (n: number) => random(2, k, n);
    const { direction, centrality } = districtSite(r, centres, 0.3);
    const height = Math.min(size * towerHeight(r(10)) * (1 + 1.5 * centrality), WALL_CITY_RADIUS - WALL_CITY_TOP);
    // Rising inward, toward the open middle.
    return tower(direction.clone().multiplyScalar(WALL_CITY_RADIUS), direction.clone().negate(), size, height, r(11), pick(kit.climate.modules, r(12)));
  });
  const group = new THREE.Group();
  group.add(towerMesh('wall city', kit, placements));
  const spots = Array.from({ length: 40 }, (_, k) => randomDirection((n) => random(3, k, n)).multiplyScalar(0.15 + 0.25 * random(3, k, 9)));
  return { group, spots, openCore: true };
}

/** The onion's shells: faint glass, so each layer of city reads as a sphere. */
const ONION_GLASS: readonly [number, number] = [0.04, 0.25];

function onion(kit: LayoutKit): Layout {
  const random = (...n: number[]) => seeded(kit.seed, 504, ...n);
  const shells = 2 + Math.floor(random(0) * 3);
  const radii = Array.from({ length: shells }, (_, k) => 0.3 + (0.85 - 0.3) * ((k + 0.5) / shells) + (random(1, k) - 0.5) * 0.05);
  const gap = (0.85 - 0.3) / shells;
  // Light wells: open patches through every shell, where nothing is built.
  const wells = Array.from({ length: 8 + Math.floor(random(2) * 9) }, (_, w) => ({ direction: randomDirection((n) => random(3, w, n)), angle: 0.12 + 0.18 * random(4, w) }));
  const inWell = (direction: THREE.Vector3) => wells.some((well) => well.direction.angleTo(direction) < well.angle);
  const districts = radii.map((_, k) => Array.from({ length: 4 + Math.floor(random(5, k) * 8) }, (_, d) => randomDirection((n) => random(6, k, d, n))));
  // Shells share the city by their area.
  const areas = radii.map((r) => r * r);
  const total = areas.reduce((sum, area) => sum + area, 0);
  const { count, size } = towerStock(kit);
  const placements: Placement[] = [];
  for (let k = 0; placements.length < count && k < count * 3; k++) {
    const r = (n: number) => random(7, k, n);
    let shell = 0;
    for (let left = r(0) * total; shell < shells - 1 && left > areas[shell]; shell++) left -= areas[shell];
    const { direction, centrality } = districtSite((n) => r(10 + n), districts[shell], 0.35);
    if (inWell(direction)) continue;
    // Both faces built on: outward, or hanging in toward the next shell down — never as far as it.
    const outward = r(20) < 0.5;
    const height = Math.min(size * towerHeight(r(21)) * (1 + centrality), 0.45 * gap);
    const up = outward ? direction.clone() : direction.clone().negate();
    placements.push(tower(direction.clone().multiplyScalar(radii[shell]), up, size, height, r(22), pick(kit.climate.modules, r(23))));
  }
  const glass = instanced(
    'onion shells',
    new THREE.IcosahedronGeometry(1, 4),
    glassShellMaterial(ONION_GLASS[0], ONION_GLASS[1], 0xe2bd62, kit.envMap),
    radii.map((r) => ({ position: new THREE.Vector3(), scale: r })),
  );
  glass.renderOrder = 1;
  const group = new THREE.Group();
  group.add(towerMesh('onion towers', kit, placements), glass);
  // Between the shells, and inside the innermost.
  const gaps = [0.12, ...radii.slice(0, -1).map((r, k) => (r + radii[k + 1]) / 2)];
  const spots = Array.from({ length: 50 }, (_, k) => randomDirection((n) => random(10 + k, n)).multiplyScalar(pick(gaps, random(10 + k, 5))));
  return { group, spots, openCore: true };
}

/** Where the spindle's towers are rooted, just clear of the light tube, sphere radii. */
const SPINDLE_HUB = 0.035;

function spindle(kit: LayoutKit): Layout {
  const random = (...n: number[]) => seeded(kit.seed, 506, ...n);
  // Tiers of towers along the axis, each reaching out as far as the sphere's width there allows.
  const tiers = 4 + Math.floor(random(0) * 7);
  const levels = Array.from({ length: tiers }, (_, k) => {
    const y = -0.8 + (1.6 * (k + 0.5)) / tiers + (random(1, k) - 0.5) * (0.6 / tiers);
    return { y, reach: Math.sqrt(1 - y * y) * (0.45 + 0.4 * random(2, k)) };
  });
  const { count, size } = towerStock(kit);
  const placements = Array.from({ length: count }, (_, k) => {
    const r = (n: number) => random(3, k, n);
    const { y, reach } = pick(levels, r(0));
    const angle = r(1) * 2 * Math.PI;
    const out = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle));
    // Bristling out from the axis: longest where the tier's middle is, a little spread along the axis.
    const along = gaussian(r(2), r(3)) * (0.35 / tiers);
    const height = Math.min(size * towerHeight(r(4)) * (1 + 2 * Math.exp(-((along * tiers * 3) ** 2))), reach - SPINDLE_HUB);
    return tower(out.clone().multiplyScalar(SPINDLE_HUB).setY(y + along), out, size, height, r(5), pick(kit.climate.modules, r(6)));
  });
  const group = new THREE.Group();
  group.add(towerMesh('spindle towers', kit, placements));
  const spots = Array.from({ length: 40 }, (_, k) => {
    const gapIndex = Math.floor(random(20, k) * (tiers - 1));
    const y = (levels[gapIndex].y + levels[Math.min(gapIndex + 1, tiers - 1)].y) / 2;
    const angle = random(21, k) * 2 * Math.PI;
    const r = 0.12 + 0.35 * random(22, k) * Math.sqrt(1 - y * y);
    return new THREE.Vector3(r * Math.cos(angle), y, r * Math.sin(angle));
  });
  return { group, spots, openCore: false };
}

// ---------------------------------------------------------------------------
// Reef
// ---------------------------------------------------------------------------

interface Branch {
  from: THREE.Vector3;
  to: THREE.Vector3;
  /** Thickness, before the whole reef is scaled to the city's volume. */
  girth: number;
  tip: boolean;
}

/** Branching depth from each root; how near the middle a branch may grow (the open sky it keeps). */
const REEF_DEPTH = 4;
const REEF_OPEN_MIDDLE = 0.2;

function reef(kit: LayoutKit): Layout {
  const random = (...n: number[]) => seeded(kit.seed, 505, ...n);
  const roots = 18 + Math.floor(random(0) * 30);
  const branches: Branch[] = [];
  let salt = 0;
  const grow = (from: THREE.Vector3, direction: THREE.Vector3, length: number, girth: number, depth: number) => {
    const to = from.clone().addScaledVector(direction, length);
    if (to.length() < REEF_OPEN_MIDDLE || to.length() > CLEARANCE) {
      if (branches.length > 0 && branches[branches.length - 1].to.equals(from)) branches[branches.length - 1].tip = true;
      return;
    }
    const children = depth >= REEF_DEPTH ? 0 : random(1, salt++) < 0.7 ? 2 : 3;
    branches.push({ from, to, girth, tip: children === 0 });
    for (let c = 0; c < children; c++) {
      const s = salt++;
      const side = randomDirection((n) => random(2, s, n)).cross(direction).normalize();
      const bent = direction.clone().applyAxisAngle(side, 0.35 + 0.4 * random(3, s)).normalize();
      grow(to, bent, length * (0.65 + 0.15 * random(4, s)), girth * 0.7, depth + 1);
    }
  };
  for (let k = 0; k < roots; k++) {
    const out = randomDirection((n) => random(10, k, n));
    const inward = out.clone().negate().applyAxisAngle(randomDirection((n) => random(11, k, n)).cross(out).normalize(), (random(12, k) - 0.5) * 0.8);
    grow(out.clone().multiplyScalar(CLEARANCE), inward.normalize(), 0.14 + 0.08 * random(13, k), 1, 0);
  }

  // Scaled so the reef holds the city: branch volume π·t²·L, plus its tips' pods.
  const unit = branches.reduce((sum, { from, to, girth }) => sum + Math.PI * girth ** 2 * from.distanceTo(to), 0);
  const scale = THREE.MathUtils.clamp(Math.sqrt(kit.volume / Math.max(unit, 1e-9)), 0.004, 0.03);

  const cylinders: Placement[] = [];
  const joints: Placement[] = [];
  const pods: Placement[] = [];
  const spots: THREE.Vector3[] = [];
  branches.forEach(({ from, to, girth, tip }, k) => {
    const t = girth * scale;
    const direction = to.clone().sub(from);
    const colour = pick(kit.climate.modules, random(20, k));
    cylinders.push({ position: from.clone().add(to).multiplyScalar(0.5), quaternion: alongDirection(direction), scale: new THREE.Vector3(t, direction.length(), t), colour });
    joints.push({ position: from, scale: t, colour });
    if (tip) {
      pods.push({ position: to, scale: t * 2.4, colour: pick(kit.climate.membranes, random(21, k)) });
      spots.push(to.clone().addScaledVector(direction.normalize(), t * 6 + 0.03));
    }
  });
  const material = moduleMaterial(kit, { roughness: 0.75 });
  const group = new THREE.Group();
  group.add(
    instanced('reef branches', new THREE.CylinderGeometry(1, 1, 1, 8, 1, true), material, cylinders),
    instanced('reef joints', new THREE.IcosahedronGeometry(1, 1), material, joints),
    instanced('reef pods', new THREE.IcosahedronGeometry(1, 1), moduleMaterial(kit, { roughness: 0.3 }), pods),
  );
  for (let k = 0; k < 12; k++) spots.push(randomInBall((n) => random(30, k, n), REEF_OPEN_MIDDLE * 0.8));
  return { group, spots: spots.filter((spot) => spot.length() < CLEARANCE - 0.04), openCore: true };
}

// ---------------------------------------------------------------------------
// Web
// ---------------------------------------------------------------------------

function web(kit: LayoutKit): Layout {
  const random = (...n: number[]) => seeded(kit.seed, 507, ...n);
  const cables = 6 + Math.floor(random(0) * 12);
  const chords = Array.from({ length: cables }, (_, k) => {
    // Through a point near the middle, along a random direction, shell to shell.
    const through = randomInBall((n) => random(1, k, n), 0.3);
    const direction = randomDirection((n) => random(2, k, n));
    const b = through.dot(direction);
    const reach = Math.sqrt(b * b - (through.lengthSq() - CLEARANCE ** 2));
    return { from: through.clone().addScaledVector(direction, -b - reach), to: through.clone().addScaledVector(direction, -b + reach), direction };
  });
  const length = chords.reduce((sum, { from, to }) => sum + from.distanceTo(to), 0);
  // Half the city round the cables, half in the modules beaded along them.
  const radius = THREE.MathUtils.clamp(Math.sqrt((kit.volume / 2) / (Math.PI * length)), 0.005, 0.04);
  const colour = (k: number) => pick(kit.climate.modules, random(3, k));
  const cylinders: Placement[] = chords.map(({ from, to, direction }, k) => ({
    position: from.clone().add(to).multiplyScalar(0.5),
    quaternion: alongDirection(direction),
    scale: new THREE.Vector3(radius, from.distanceTo(to), radius),
    colour: colour(k),
  }));
  const { count, size } = moduleCount(kit.volume / 2, (s) => s ** 3 * LANTERN_WIDTH ** 2, { preferred: 60 / kit.radiusM, min: 0.01, max: 0.07, minCount: 150, maxCount: 3000 });
  const beads: Placement[] = Array.from({ length: count }, (_, k) => {
    const chord = chords[Math.floor(random(4, k) * cables)];
    const along = chord.from.clone().lerp(chord.to, 0.05 + 0.9 * random(5, k));
    const out = randomDirection((n) => random(6, k, n)).cross(chord.direction).normalize();
    // Lying along the cable, on its surface.
    const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), chord.direction);
    return { position: along.addScaledVector(out, radius + size * LANTERN_WIDTH * 0.5), quaternion: turn, scale: size * (0.6 + 0.8 * random(7, k)), colour: colour(1000 + k) };
  });
  const group = new THREE.Group();
  group.add(
    instanced('web cables', new THREE.CylinderGeometry(1, 1, 1, 12, 1, true), moduleMaterial(kit), cylinders),
    instanced('web modules', new THREE.BoxGeometry(1, LANTERN_WIDTH, LANTERN_WIDTH), moduleMaterial(kit), beads),
  );
  const spots = Array.from({ length: 50 }, (_, k) => randomDirection((n) => random(20, k, n)).multiplyScalar(0.2 + 0.6 * random(21, k)));
  return { group, spots, openCore: false };
}

// ---------------------------------------------------------------------------
// Savage fractal
// ---------------------------------------------------------------------------

/** The fractal's glass tiers: how opaque face-on, and at the rim. */
const SAVAGE_GLASS = [
  [0.1, 0.4],
  [0.06, 0.3],
] as const;

function savage(kit: LayoutKit): Layout {
  const random = (...n: number[]) => seeded(kit.seed, 508, ...n);
  const first = compartments();
  const second = first.flatMap(subdivide);
  const third = second.flatMap(subdivide);
  const glass = (tier: Compartment[], [opacity, rim]: readonly [number, number], name: string) =>
    instanced(name, new THREE.IcosahedronGeometry(1, 3), glassShellMaterial(opacity, rim, 0xe2bd62, kit.envMap), tier.map(({ centre, radius }) => ({ position: centre, scale: radius })));
  const outer = glass(first, SAVAGE_GLASS[0], 'compartment shells');
  const inner = glass(second, SAVAGE_GLASS[1], 'sub-compartment shells');
  outer.renderOrder = 1;
  inner.renderOrder = 1;

  // The smallest tier is the city: as many cells built as its volume needs (a quarter, at least, so the
  // fractal shows), a share gardens, a share pools in a watery climate, the rest open air.
  const cellVolume = (4 / 3) * Math.PI * third[0].radius ** 3;
  const built = THREE.MathUtils.clamp(kit.volume / (third.length * cellVolume), 0.25, 1);
  const gardens = Math.min(0.5, 0.12 * kit.climate.gardens);
  const pools = 0.08 * kit.climate.water;
  const city: Placement[] = [];
  const green: Placement[] = [];
  const water: Placement[] = [];
  third.forEach(({ centre, radius }, k) => {
    const roll = random(k);
    const scale = radius * 0.92;
    if (roll < built) city.push({ position: centre, scale, colour: pick(kit.climate.modules, random(1, k)) });
    else if (roll < built + gardens) green.push({ position: centre, quaternion: new THREE.Quaternion().setFromEuler(new THREE.Euler(random(2, k) * 6.28, random(3, k) * 6.28, 0)), scale, colour: pick(GARDEN_GREENS, random(4, k)) });
    else if (roll < built + gardens + pools) water.push({ position: centre, scale });
  });
  const group = new THREE.Group();
  group.add(outer, inner, instanced('fractal city', new THREE.IcosahedronGeometry(1, 2), moduleMaterial(kit, { roughness: 0.45 }), city));
  if (green.length > 0) group.add(instanced('fractal gardens', gardenGeometry(kit.seed), withInterior(new THREE.MeshStandardMaterial({ roughness: 0.9, flatShading: true }), kit.uniforms), green));
  if (water.length > 0) group.add(instanced('fractal pools', new THREE.IcosahedronGeometry(1, 3), waterMaterial(kit), water));
  return { group, spots: [], openCore: false };
}

export const GARDEN_GREENS = [0x4f8f3f, 0x5c9b45, 0x3f7a36, 0x6aa64e, 0x467f3b] as const;

/** Floating water: a globe of it, clear and blue. */
export function waterMaterial(kit: Pick<LayoutKit, 'uniforms' | 'envMap'>): THREE.MeshStandardMaterial {
  return withInterior(
    new THREE.MeshStandardMaterial({ color: 0x2f86b0, roughness: 0.06, metalness: 0.1, transparent: true, opacity: 0.78, envMap: kit.envMap, envMapIntensity: 1.6 }),
    kit.uniforms,
  );
}
