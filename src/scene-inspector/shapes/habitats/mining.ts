import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { MiningDesign } from '../../../data/habitatDesign';
import { finishModel, type HabitatModel } from './habitatModel';
import { habitatMaterials, type StructuralFinish } from './habitatMaterials';
import { placeholderRock, rockAppearance } from './hostRock';
import { hash } from './noise';
import { surfaceStructures, type FixedStructure, type SurfaceStructureKind } from './surfaceStructures';

/**
 * The mining types, two stages of one process (notes/distribution.md): a body being taken apart, and
 * what's left once it has been.
 *
 *  - **Mining complex** — the host asteroid, its own generated shape (see HabitatModel.setHostShape),
 *    being dug away in great terraced **open-cut pits** — sized together so that what they've taken
 *    out is, roughly, the design's `extractionFraction` of the rock's volume: a fresh complex has a
 *    couple of modest cuts, one nearly through is mostly pit, overlapping into one another round what's
 *    left of its core (see carveMine). On the floor at the middle of each pit stands a **mass driver** —
 *    long rails pointing off into space on guy wires, tall enough to clear the pit's rim — flinging what
 *    comes out of it off for refining, or to build habitats elsewhere. Over what's left of the surface,
 *    and down on the benches, the rest of the plant: ore processing with its radiators glowing red, tank
 *    farms, and the solar arrays and radiator banks that power and cool all of it (surfaceStructures.ts,
 *    as the terrarium's surface is dressed).
 *  - **Mining remains** — the dregs: a dozen or so chunks of rubble the miners left, fallen together
 *    under their own feeble gravity into one loose pile — a rubble-pile asteroid, the commonest kind
 *    there is — turning slowly as one body. The pile is what the catalogue measures, so it fills the
 *    host's radius. Always fully extracted, so it's the same kind of thing on every one.
 *
 * Built at the host's original radius = 1 and normalised by finishModel. Neither spins.
 */
export function buildMiningComplex(design: MiningDesign, hostRadiusKm: number, spectralType: string, seed: number, finish?: StructuralFinish): HabitatModel {
  const materials = habitatMaterials(finish);
  const layout = pitLayout(seed, design.extractionFraction);
  // The stand-in sphere isn't worth digging: it's replaced, and dug, as soon as the real shape arrives.
  let mine: { geometry: THREE.BufferGeometry; pits: Pit[] } = { geometry: plainRock(), pits: [] };
  const rock = new THREE.Mesh<THREE.BufferGeometry, THREE.Material>(
    mine.geometry,
    new THREE.MeshStandardMaterial({ ...rockAppearance(spectralType), vertexColors: true }),
  );
  rock.name = 'host rock';
  // Placed on the uncarved rock — a tiny fraction of the triangles to cast rays against — then dropped
  // straight down onto whatever bench or pit floor is cut beneath it (see cutAt), and kept off the walls.
  const structures = surfaceStructures(
    {
      seed,
      count: STRUCTURE_COUNT,
      size: STRUCTURE_SIZE,
      kinds: STRUCTURE_KINDS,
      minimum: STRUCTURE_MINIMUM,
      ground: (point) => {
        const cut = cutAt(mine.pits, point.clone().normalize());
        return cut.nearWall ? null : cut.keep;
      },
      fixed: (shape) => massDriverSites(shape, mine.pits, seed),
    },
    materials,
  );
  const standIn = placeholderRock();
  structures.fitTo(standIn);
  standIn.dispose();

  const content = new THREE.Group();
  content.add(rock, structures.group);
  return finishModel({
    content,
    kmPerUnit: hostRadiusKm,
    sunAlignment: 'azimuth',
    setHostShape(geometry) {
      mine = carveMine(geometry, layout, design.extractionFraction);
      rock.geometry.dispose();
      rock.geometry = mine.geometry;
      structures.fitTo(geometry);
    },
  });
}

/**
 * A mass driver on the floor at the middle of each pit: found on the undug `rock` straight out from the
 * rock's centre through the pit's, then dropped to the floor (the cut is radial, so the floor there is the
 * surface it was, pulled in), standing square to it. Each long enough to clear the rim with room to
 * spare, MASS_DRIVER_CLEARANCE times the pit's depth, and leaning less than a surface driver would, so it
 * rises out through the pit's mouth rather than into its wall.
 */
export function massDriverSites(rock: THREE.BufferGeometry, pits: Pit[], seed: number): FixedStructure[] {
  if (pits.length === 0) return [];
  const probe = new THREE.Mesh(rock, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  const raycaster = new THREE.Raycaster();
  rock.computeBoundingSphere();
  const outside = rock.boundingSphere!.center.length() + rock.boundingSphere!.radius + 1;
  const sites: FixedStructure[] = [];
  pits.forEach((pit, k) => {
    raycaster.set(pit.centre.clone().multiplyScalar(outside), pit.centre.clone().negate());
    const hit = raycaster.intersectObject(probe)[0];
    if (!hit?.face) return;
    const normal = hit.face.normal.clone().normalize();
    if (normal.dot(pit.centre) < 0) normal.negate();
    const depth = pit.depth * hit.point.length();
    sites.push({
      kind: 'massDriver',
      point: hit.point.clone().multiplyScalar(1 - pit.depth),
      normal,
      size: STRUCTURE_SIZE,
      shape: {
        length: Math.max(MIN_MASS_DRIVER_LENGTH, (depth * MASS_DRIVER_CLEARANCE) / STRUCTURE_SIZE),
        lean: THREE.MathUtils.lerp(MASS_DRIVER_LEAN_RAD[0], MASS_DRIVER_LEAN_RAD[1], hash(seed, 9_100, k)),
      },
    });
  });
  probe.material.dispose();
  return sites;
}

/** The stand-in rock, undug — white vertex colours, as the carved rock's material expects. */
function plainRock(): THREE.BufferGeometry {
  const geometry = placeholderRock();
  geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(geometry.getAttribute('position').count * 3).fill(1), 3));
  return geometry;
}

/** Where a complex's pits are, and how big each is against the others — before they're sized to the extraction. */
export interface PitSite {
  centre: THREE.Vector3;
  /** Relative size, 0.6–1: the pits all grow together, but not all alike. */
  size: number;
}

/** One open-cut pit, sized: where on the rock, how wide (radians across the rock, centre to rim), how deep (a fraction of the rock's radius there), and in how many terraces. */
export interface Pit {
  centre: THREE.Vector3;
  radius: number;
  depth: number;
  terraces: number;
}

/** Where a complex's pits are dug: more of them the further through the rock it has got, spread apart. */
export function pitLayout(seed: number, extractionFraction: number): PitSite[] {
  const random = (...values: number[]) => hash(seed, 7_001, ...values);
  const count = PIT_COUNT[0] + Math.round(extractionFraction * (PIT_COUNT[1] - PIT_COUNT[0]));
  const sites: PitSite[] = [];
  for (let attempt = 0; attempt < count * 30 && sites.length < count; attempt++) {
    const z = 2 * random(attempt, 0) - 1;
    const azimuth = random(attempt, 1) * 2 * Math.PI;
    const centre = new THREE.Vector3(Math.sqrt(1 - z * z) * Math.cos(azimuth), z, Math.sqrt(1 - z * z) * Math.sin(azimuth));
    if (sites.some((site) => site.centre.angleTo(centre) < PIT_SEPARATION_RAD)) continue;
    sites.push({ centre, size: 0.6 + 0.4 * random(attempt, 2) });
  }
  return sites;
}

/** The pits at `scale` — each wider and deeper with it, up to the caps — with terraces enough to keep their benches about one height. */
function sizePits(sites: PitSite[], scale: number): Pit[] {
  return sites.map(({ centre, size }) => {
    const depth = Math.min(PIT_DEPTH_PER_SCALE * size * scale, MAX_PIT_DEPTH);
    return {
      centre,
      radius: Math.min(PIT_RADIUS_PER_SCALE * size * scale, MAX_PIT_RADIUS_RAD),
      depth,
      terraces: THREE.MathUtils.clamp(Math.round(depth / BENCH_HEIGHT) + 1, PIT_TERRACES[0], PIT_TERRACES[1]),
    };
  });
}

/**
 * What the pits have cut at `direction` from the rock's centre (a unit vector), given its angle to each
 * pit's centre: how much of the radius is left there (`keep`, 1 untouched), its shade, and whether it's on
 * or beside a wall — no place to stand a structure. Where pits overlap, the deeper cut wins.
 *
 * Each pit steps in from its rim: the outermost ring is still the old surface; then each wall drops to
 * the next bench, down to a flat floor across its middle.
 */
function cutAt(pits: Pit[], direction: THREE.Vector3, angles?: ArrayLike<number>): { keep: number; shade: number; nearWall: boolean } {
  let keep = 1;
  let shade = 1;
  let nearWall = false;
  pits.forEach((pit, k) => {
    const across = (angles ? angles[k] : direction.angleTo(pit.centre)) / pit.radius;
    if (across >= 1) return;
    const step = (1 - across) * pit.terraces;
    const bench = Math.min(Math.floor(step), pit.terraces - 1);
    const within = step - bench;
    const wall = bench === pit.terraces - 1 ? 0 : THREE.MathUtils.smoothstep(within, 1 - PIT_WALL_FRACTION, 1);
    if (bench < pit.terraces - 1 && (within > 1 - PIT_WALL_FRACTION - WALL_MARGIN || (bench > 0 && within < WALL_MARGIN))) nearWall = true;
    const level = bench + wall;
    if (level === 0) return;
    const cut = 1 - (pit.depth * level) / (pit.terraces - 1);
    if (cut < keep) {
      keep = cut;
      shade = wall > 0 ? PIT_WALL_SHADE : bench === pit.terraces - 1 ? PIT_FLOOR_SHADE : PIT_BENCH_SHADE;
    }
  });
  return { keep, shade, nearWall };
}

/**
 * The host's shape with its pits dug into it, sized so that what they take out is — roughly —
 * `extractionFraction` of its volume.
 *
 * The generated shape is far too coarse to carve terraces into, so first each of its triangles is split
 * evenly into many (keeping the shape exactly), to about CARVED_TRIANGLES. Every cut is radial — a point
 * is pulled in toward the rock's centre, to `keep` of where it was — so a triangle's volume against the
 * centre scales by the product of its corners' `keep`s, and the carved volume can be had for a few
 * multiplications a triangle without moving anything. The pits are grown together, by bisection on
 * their common scale, until that volume is what's left; then the rock is cut once, for real. Past what
 * the capped pits can reach (MAX_PIT_DEPTH, MAX_PIT_RADIUS_RAD) they stop at their largest.
 *
 * Freshly cut rock is lighter than the surface, which space weathering has darkened, so benches and
 * floors are tinted lighter and the walls darker — vertex colours, a multiplier on the rock's own.
 */
export function carveMine(host: THREE.BufferGeometry, sites: PitSite[], extractionFraction: number): { geometry: THREE.BufferGeometry; pits: Pit[] } {
  // Positions only, merged, and indexed, so the split can share the points along each edge between its
  // two triangles. Merged even when it comes indexed: a generated shape starts from an icosphere whose
  // texture seam splits its vertices, and split vertices would carve a lighting seam down the rock.
  const bare = new THREE.BufferGeometry().setAttribute('position', host.getAttribute('position'));
  bare.setIndex(host.index);
  const source = mergeVertices(bare.index ? bare.toNonIndexed() : bare);
  const triangles = source.index!.count / 3;
  const divisions = Math.max(1, Math.round(Math.sqrt(CARVED_TRIANGLES / triangles)));
  const fine = subdivide(source, divisions);
  source.dispose();

  const positions = fine.getAttribute('position');
  const index = fine.index!;
  // Each vertex's angle to each pit's centre (fixed, whatever the pits' size), and each triangle's
  // volume against the rock's centre.
  const point = new THREE.Vector3();
  const flatAngles = new Float64Array(positions.count * sites.length);
  for (let vertex = 0; vertex < positions.count; vertex++) {
    point.fromBufferAttribute(positions, vertex).normalize();
    for (let k = 0; k < sites.length; k++) {
      const { centre } = sites[k];
      flatAngles[vertex * sites.length + k] = Math.acos(Math.min(1, Math.max(-1, point.x * centre.x + point.y * centre.y + point.z * centre.z)));
    }
  }
  const corners = index.array;
  const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const tetrahedra = new Float64Array(index.count / 3);
  let whole = 0;
  for (let triangle = 0; triangle < tetrahedra.length; triangle++) {
    a.fromBufferAttribute(positions, index.getX(triangle * 3));
    b.fromBufferAttribute(positions, index.getX(triangle * 3 + 1));
    c.fromBufferAttribute(positions, index.getX(triangle * 3 + 2));
    tetrahedra[triangle] = a.dot(b.cross(c)) / 6;
    whole += tetrahedra[triangle];
  }

  // How much is dug out by these pits — cutAt's `keep`, unrolled over flat arrays, since the search
  // asks it a dozen and more times.
  const keeps = new Float64Array(positions.count);
  const carvedFraction = (pits: Pit[]) => {
    const count = pits.length;
    for (let vertex = 0; vertex < positions.count; vertex++) {
      let keep = 1;
      for (let k = 0; k < count; k++) {
        const pit = pits[k];
        const across = flatAngles[vertex * count + k] / pit.radius;
        if (across >= 1) continue;
        const step = (1 - across) * pit.terraces;
        const bench = Math.min(Math.floor(step), pit.terraces - 1);
        const wall = bench === pit.terraces - 1 ? 0 : THREE.MathUtils.smoothstep(step - bench, 1 - PIT_WALL_FRACTION, 1);
        keep = Math.min(keep, 1 - (pit.depth * (bench + wall)) / (pit.terraces - 1));
      }
      keeps[vertex] = keep;
    }
    let volume = 0;
    for (let triangle = 0; triangle < tetrahedra.length; triangle++) {
      volume += tetrahedra[triangle] * keeps[corners[triangle * 3]] * keeps[corners[triangle * 3 + 1]] * keeps[corners[triangle * 3 + 2]];
    }
    return 1 - volume / whole;
  };

  // Grow the pits together until they've taken the extraction out. Large enough a scale caps them all.
  let low = 0;
  let high = Math.max(MAX_PIT_RADIUS_RAD / PIT_RADIUS_PER_SCALE, MAX_PIT_DEPTH / PIT_DEPTH_PER_SCALE) / 0.6;
  if (sites.length === 0 || extractionFraction <= 0) high = 0;
  else if (carvedFraction(sizePits(sites, high)) <= extractionFraction) low = high;
  for (let iteration = 0; iteration < CARVE_ITERATIONS && high > low; iteration++) {
    const middle = (low + high) / 2;
    if (carvedFraction(sizePits(sites, middle)) < extractionFraction) low = middle;
    else high = middle;
  }
  const pits = sizePits(sites, low === high ? low : (low + high) / 2);

  const colours = new Float32Array(positions.count * 3);
  for (let vertex = 0; vertex < positions.count; vertex++) {
    const { keep, shade } = cutAt(pits, point, flatAngles.subarray(vertex * sites.length, (vertex + 1) * sites.length));
    point.fromBufferAttribute(positions, vertex).multiplyScalar(keep);
    positions.setXYZ(vertex, point.x, point.y, point.z);
    colours.fill(shade, vertex * 3, vertex * 3 + 3);
  }
  fine.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  fine.computeVertexNormals();
  return { geometry: fine, pits };
}

/**
 * Each triangle of an indexed geometry split into `n`² smaller ones, flat on the original — so the shape
 * doesn't change, only how finely it can now be bent. Indexed throughout: the points along each original
 * edge are made once and shared by the two triangles either side of it, so the result stays one
 * connected surface with no seams to merge.
 */
function subdivide(geometry: THREE.BufferGeometry, n: number): THREE.BufferGeometry {
  const source = geometry.getAttribute('position');
  const index = geometry.index!;
  const positions: number[] = [];
  for (let vertex = 0; vertex < source.count; vertex++) positions.push(source.getX(vertex), source.getY(vertex), source.getZ(vertex));
  const lerp = (from: number, to: number, t: number) => {
    for (let axis = 0; axis < 3; axis++) positions.push(positions[from * 3 + axis] + (positions[to * 3 + axis] - positions[from * 3 + axis]) * t);
    return positions.length / 3 - 1;
  };
  // The n − 1 points along each edge, lower vertex index to higher, made the first time it's met.
  const edges = new Map<number, number>();
  const edgePoint = (from: number, to: number, k: number): number => {
    const [low, high] = from < to ? [from, to] : [to, from];
    const key = low * source.count + high;
    let start = edges.get(key);
    if (start === undefined) {
      start = positions.length / 3;
      for (let step = 1; step < n; step++) lerp(low, high, step / n);
      edges.set(key, start);
    }
    return start + (from < to ? k - 1 : n - k - 1);
  };

  const indices: number[] = [];
  const lattice: number[] = [];
  for (let triangle = 0; triangle < index.count; triangle += 3) {
    const [a, b, c] = [index.getX(triangle), index.getX(triangle + 1), index.getX(triangle + 2)];
    // Point (i, j) is a + (i/n)(b − a) + (j/n)(c − a); `lattice` holds its vertex, row by row.
    lattice.length = 0;
    const at = (i: number, j: number) => lattice[i * (n + 1) + j];
    for (let i = 0; i <= n; i++) {
      for (let j = 0; j <= n - i; j++) {
        let vertex: number;
        if (i === 0 && j === 0) vertex = a;
        else if (i === n) vertex = b;
        else if (j === n) vertex = c;
        else if (j === 0) vertex = edgePoint(a, b, i);
        else if (i === 0) vertex = edgePoint(a, c, j);
        else if (i + j === n) vertex = edgePoint(b, c, j);
        else {
          // Inside the triangle: its own point, made here.
          positions.push(0, 0, 0);
          vertex = positions.length / 3 - 1;
          for (let axis = 0; axis < 3; axis++) {
            const origin = positions[a * 3 + axis];
            positions[vertex * 3 + axis] = origin + ((positions[b * 3 + axis] - origin) * i) / n + ((positions[c * 3 + axis] - origin) * j) / n;
          }
        }
        lattice[i * (n + 1) + j] = vertex;
      }
    }
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n - i; j++) {
        indices.push(at(i, j), at(i + 1, j), at(i, j + 1));
        if (j < n - i - 1) indices.push(at(i + 1, j), at(i + 1, j + 1), at(i, j + 1));
      }
    }
  }
  const fine = new THREE.BufferGeometry();
  fine.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  fine.setIndex(indices);
  return fine;
}

/** The mining remains — see buildMiningComplex. */
export function buildMiningRemains(hostRadiusKm: number, spectralType: string, seed: number): HabitatModel {
  const random = (...values: number[]) => hash(seed, ...values);
  const chunks = settleRubble(seed);
  const shapes = Array.from({ length: CHUNK_SHAPES }, (_, k) => chunkShape(seed + k));
  const material = new THREE.MeshStandardMaterial({ ...rockAppearance(spectralType), flatShading: true });

  const pile = new THREE.Group();
  const matrix = new THREE.Matrix4();
  const turn = new THREE.Quaternion();
  for (let shape = 0; shape < CHUNK_SHAPES; shape++) {
    const mine = chunks.filter((_, k) => k % CHUNK_SHAPES === shape);
    const mesh = new THREE.InstancedMesh(shapes[shape], material, Math.max(mine.length, 1));
    mesh.count = mine.length;
    mine.forEach((chunk, index) => {
      const k = shape + index * CHUNK_SHAPES;
      turn.setFromAxisAngle(new THREE.Vector3(random(k, 6) - 0.5, random(k, 7) - 0.5, random(k, 8) - 0.5).normalize(), random(k, 9) * 2 * Math.PI);
      mesh.setMatrixAt(index, matrix.compose(chunk.position, turn, new THREE.Vector3().setScalar(chunk.radius)));
    });
    pile.add(mesh);
  }

  const content = new THREE.Group();
  content.add(pile);
  return finishModel({
    content,
    kmPerUnit: hostRadiusKm,
    spinners: [{ object: pile, direction: 1 }],
    spinRateRpm: 1 / PILE_ROTATION_MINUTES,
    sunAlignment: 'azimuth',
  });
}

/**
 * Where a rubble pile's chunks come to rest: the biggest at the middle, then each of the rest, largest
 * first, falling in toward it along a random line until it meets what's already there — as loose rubble
 * gathers under its own gravity, nesting a little into the hollows (CHUNK_NESTING) since none of it is
 * round. Then the whole pile scaled so its farthest reach is 1, the body's radius.
 */
function settleRubble(seed: number): { position: THREE.Vector3; radius: number }[] {
  const random = (...values: number[]) => hash(seed, ...values);
  const count = CHUNK_COUNT[0] + Math.floor(random(0) * (CHUNK_COUNT[1] - CHUNK_COUNT[0] + 1));
  const radii = Array.from({ length: count }, (_, k) => (0.3 + random(k, 1)) ** CHUNK_SIZE_EXPONENT).sort((a, b) => b - a);
  const placed: { position: THREE.Vector3; radius: number }[] = [];
  for (let k = 0; k < count; k++) {
    const radius = radii[k];
    const direction = new THREE.Vector3(random(k, 2) * 2 - 1, random(k, 3) * 2 - 1, random(k, 4) * 2 - 1);
    if (direction.lengthSq() < 1e-6) direction.set(1, 0, 0);
    direction.normalize();
    // Falling in along `direction`, it stops at the outermost point where it touches any chunk already
    // there: for each, the larger root of |t·d − c| = r + r', and the largest of those.
    let stop = 0;
    for (const other of placed) {
      const contact = (radius + other.radius) * CHUNK_NESTING;
      const along = direction.dot(other.position);
      const discriminant = along * along - other.position.lengthSq() + contact * contact;
      if (discriminant >= 0) stop = Math.max(stop, along + Math.sqrt(discriminant));
    }
    placed.push({ position: direction.multiplyScalar(stop), radius });
  }
  // Centred on its centre of mass, and sized to the body.
  const centre = new THREE.Vector3();
  let mass = 0;
  for (const chunk of placed) {
    centre.addScaledVector(chunk.position, chunk.radius ** 3);
    mass += chunk.radius ** 3;
  }
  centre.divideScalar(mass);
  for (const chunk of placed) chunk.position.sub(centre);
  const reach = Math.max(...placed.map((chunk) => chunk.position.length() + chunk.radius));
  for (const chunk of placed) {
    chunk.position.divideScalar(reach);
    chunk.radius /= reach;
  }
  return placed;
}

// ---------------------------------------------------------------------------
// Layout
// ---------------------------------------------------------------------------

/** Structures on a mining complex's rock: how many, how big (footprint, in host radii), of what kinds, and at least how many mass drivers. */
const STRUCTURE_COUNT = 28;
const STRUCTURE_SIZE = 0.04;
const STRUCTURE_KINDS: Partial<Record<SurfaceStructureKind, number>> = {
  quarry: 1,
  processingPlant: 3,
  tankFarm: 2,
  solarArray: 3,
  radiatorBank: 2,
  landingPad: 1,
  outpost: 1,
};
/** At least this many of each — the solar arrays and radiators that power and cool the plant. (Its mass drivers are its pits', one each: see massDriverSites.) */
const STRUCTURE_MINIMUM: Partial<Record<SurfaceStructureKind, number>> = { solarArray: 4, radiatorBank: 2 };
/** A pit's mass driver: how many times the pit's depth it is long, at least how long (footprints), and how far it leans off the vertical, radians. */
const MASS_DRIVER_CLEARANCE = 1.6;
const MIN_MASS_DRIVER_LENGTH = 5;
const MASS_DRIVER_LEAN_RAD: readonly [number, number] = [0.08, 0.28];
/**
 * The open-cut pits. How many (fewer on a fresh complex, more on one nearly through), and how far apart
 * their centres at least, radians. How wide and how deep each grows per unit of the common scale the
 * extraction sets (see carveMine), and how far it can — wide enough for a few to cover the rock between
 * them, deep enough to leave a core. Terraces enough to keep each bench about BENCH_HEIGHT of the
 * radius, within a range; what fraction of each terrace is the wall down to the next; how close to a
 * wall a structure can stand, as a fraction of a terrace; and the tints the cut rock takes.
 */
const PIT_COUNT: readonly [number, number] = [2, 6];
const PIT_SEPARATION_RAD = 0.7;
const PIT_RADIUS_PER_SCALE = 1;
const PIT_DEPTH_PER_SCALE = 0.5;
const MAX_PIT_RADIUS_RAD = 1.45;
const MAX_PIT_DEPTH = 0.9;
const BENCH_HEIGHT = 0.06;
const PIT_TERRACES: readonly [number, number] = [3, 14];
const PIT_WALL_FRACTION = 0.3;
const WALL_MARGIN = 0.12;
const PIT_BENCH_SHADE = 1.22;
const PIT_FLOOR_SHADE = 1.32;
const PIT_WALL_SHADE = 0.78;
/** Bisection steps sizing the pits to the extraction — far finer than the ballpark the model aims at. */
const CARVE_ITERATIONS = 14;
/** About how many triangles the carved rock is split into — fine enough to show a pit's terraces. */
const CARVED_TRIANGLES = 80_000;


/** The remains: how many chunks (a range), in how many distinct shapes, and the power their sizes follow (higher: a wider spread, a few big blocks and more small ones). */
const CHUNK_COUNT: readonly [number, number] = [9, 15];
const CHUNK_SHAPES = 4;
const CHUNK_SIZE_EXPONENT = 1.6;
/** How close two chunks' centres come, as a fraction of their radii summed: lumpy rocks nest into each other's hollows. */
const CHUNK_NESTING = 0.8;
/** How long the pile takes to turn once, minutes — a few hours, as small rubble piles do. */
const PILE_ROTATION_MINUTES = 240;

/** One chunk of rubble: a lumpy, faceted rock, its bounding sphere the unit sphere. */
function chunkShape(seed: number): THREE.BufferGeometry {
  const geometry = new THREE.IcosahedronGeometry(1, 1);
  const positions = geometry.getAttribute('position');
  const point = new THREE.Vector3();
  // IcosahedronGeometry is non-indexed, its shared corners repeated: displace by position, so they move together.
  for (let index = 0; index < positions.count; index++) {
    point.fromBufferAttribute(positions, index);
    const key = point.toArray().map((value) => Math.round(value * 1000));
    const bump = 0.72 + 0.28 * hash(seed, key[0], key[1], key[2]);
    positions.setXYZ(index, point.x * bump, point.y * bump * (0.75 + 0.25 * hash(seed, 99)), point.z * bump);
  }
  geometry.deleteAttribute('uv');
  // Its bounding sphere made exactly the unit sphere, so a chunk's scale is its true reach.
  geometry.computeBoundingSphere();
  const { center, radius } = geometry.boundingSphere!;
  geometry.translate(-center.x, -center.y, -center.z);
  geometry.scale(1 / radius, 1 / radius, 1 / radius);
  geometry.computeBoundingSphere();
  geometry.computeVertexNormals();
  return geometry;
}
