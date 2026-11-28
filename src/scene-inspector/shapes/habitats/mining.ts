import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { MiningDesign } from '../../../data/habitatDesign';
import { carveRock, cutAt, surfaceProbe, tentOver, type Hollow, type HollowProfile } from './excavation';
import { finishModel, type HabitatModel } from './habitatModel';
import { habitatMaterials, type StructuralFinish } from './habitatMaterials';
import { placeholderRock, rockAppearance } from './hostRock';
import { withRockSurface } from '../rockSurface';
import { hash } from './noise';
import { surfaceStructures, type FixedStructure, type SurfaceStructureKind } from './surfaceStructures';

/**
 * The mining types, two stages of one process (notes/distribution.md): a body being taken apart, and
 * what's left once it has been.
 *
 *  - **Mining complex** — the host asteroid, its own generated shape (see HabitatModel.setHostShape),
 *    being dug away in great excavations sized together so that what they've taken out is, roughly, the
 *    design's `extractionFraction` of the rock's volume: a fresh complex has a couple of modest cuts,
 *    one nearly through is mostly hollow, its workings overlapping round what's left of its core (see
 *    carveMine). How they're dug depends on the rock (MiningStyle):
 *     - a **solid** body is worked in terraced **open-cut pits**, benches stepping down to a floor;
 *     - a **rubble pile** — nearly all of them — won't hold a bench, and every scoop would throw loose
 *       regolith off into space, so its workings are smooth bowls **enclosed** under tents, the
 *       membrane holding the dust in. (The literature's alternative to pits for bodies like these.)
 *    On the floor at the middle of each stands a **mass driver** — long rails pointing off into space
 *    on guy wires, tall enough to clear the rim (and the tent's crown, through a collar) — flinging what
 *    comes out of it off for refining, or to build habitats elsewhere. Over what's left of the surface,
 *    and down on the benches and floors, the rest of the plant: ore processing with its radiators
 *    glowing red, tank farms, and the solar arrays and radiator banks that power and cool all of it
 *    (surfaceStructures.ts, as the terrarium's surface is dressed).
 *  - **Mining remains** — the dregs: a dozen or so chunks of rubble the miners left, fallen together
 *    under their own feeble gravity into one loose pile — a rubble-pile asteroid, the commonest kind
 *    there is — turning slowly as one body. The pile is what the catalogue measures, so it fills the
 *    host's radius. Always fully extracted, so it's the same kind of thing on every one.
 *
 * Built at the host's original radius = 1 and normalised by finishModel. Neither spins.
 */

/** How a complex digs: open-cut terraced pits in a solid body, tented bowls in a rubble pile. */
export type MiningStyle = 'openCut' | 'enclosed';

export function buildMiningComplex(
  design: MiningDesign,
  hostRadiusKm: number,
  spectralType: string,
  seed: number,
  style: MiningStyle = 'openCut',
  finish?: StructuralFinish,
): HabitatModel {
  const materials = habitatMaterials(finish);
  const layout = pitLayout(seed, design.extractionFraction);
  const profile = style === 'openCut' ? 'terraced' : 'bowl';
  const rise = (pit: Pit) => (style === 'enclosed' ? pit.radius * TENT_RISE_PER_RADIUS : 0);
  // The stand-in sphere isn't worth digging: it's replaced, and dug, as soon as the real shape arrives.
  let mine: { geometry: THREE.BufferGeometry; pits: Pit[] } = { geometry: plainRock(), pits: [] };
  const rock = new THREE.Mesh<THREE.BufferGeometry, THREE.Material>(
    mine.geometry,
    withRockSurface(new THREE.MeshStandardMaterial({ ...rockAppearance(spectralType), vertexColors: true }), { radiusKm: hostRadiusKm, kmPerUnit: hostRadiusKm, seed }),
  );
  rock.name = 'host rock';
  const membrane = new THREE.Mesh(new THREE.BufferGeometry(), materials.glass);
  const cables = new THREE.Mesh(new THREE.BufferGeometry(), materials.frame);
  membrane.name = 'tent membranes';
  cables.name = 'tent cables';
  // Placed on the uncarved rock — a tiny fraction of the triangles to cast rays against — then dropped
  // straight down onto whatever bench or floor is cut beneath it (see cutAt), and kept off the walls.
  const structures = surfaceStructures(
    {
      seed,
      count: STRUCTURE_COUNT,
      size: STRUCTURE_SIZE,
      kinds: STRUCTURE_KINDS,
      minimum: STRUCTURE_MINIMUM,
      ground: (point) => {
        const cut = cutAt(mine.pits, point.clone().normalize());
        return cut.footing ? cut.keep : null;
      },
      fixed: (shape) => massDriverSites(shape, mine.pits, seed, rise),
    },
    materials,
  );
  const standIn = placeholderRock();
  structures.fitTo(standIn);
  standIn.dispose();

  const content = new THREE.Group();
  content.add(rock, membrane, cables, structures.group);
  return finishModel({
    content,
    kmPerUnit: hostRadiusKm,
    sunAlignment: 'azimuth',
    setHostShape(geometry) {
      mine = carveMine(geometry, layout, design.extractionFraction, profile);
      rock.geometry.dispose();
      rock.geometry = mine.geometry;
      if (style === 'enclosed') {
        const probe = surfaceProbe(geometry);
        const tents = mine.pits.map((pit) => tentOver(pit, probe, rise(pit), { collar: true }));
        probe.dispose();
        membrane.geometry.dispose();
        cables.geometry.dispose();
        membrane.geometry = tents.length > 0 ? mergeGeometries(tents.map((tent) => tent.membrane)) : new THREE.BufferGeometry();
        cables.geometry = tents.length > 0 ? mergeGeometries(tents.map((tent) => tent.frame)) : new THREE.BufferGeometry();
      }
      structures.fitTo(geometry);
    },
  });
}

/** One of a complex's excavations — see excavation.ts. */
export type Pit = Hollow;

/**
 * A mass driver on the floor at the middle of each pit: found on the undug `rock` straight out from the
 * rock's centre through the pit's, then dropped to the floor (the cut is radial, so the floor there is the
 * surface it was, pulled in), standing square to it. Each long enough to clear the rim — and a tent's
 * crown, `rise` above it — with room to spare, MASS_DRIVER_CLEARANCE times the climb, and leaning less
 * than a surface driver would, so it rises out through the pit's mouth rather than into its wall.
 */
export function massDriverSites(rock: THREE.BufferGeometry, pits: Pit[], seed: number, rise: (pit: Pit) => number = () => 0): FixedStructure[] {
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
    const climb = pit.depth * hit.point.length() + rise(pit);
    sites.push({
      kind: 'massDriver',
      point: hit.point.clone().multiplyScalar(1 - pit.depth),
      normal,
      size: STRUCTURE_SIZE,
      shape: {
        length: Math.max(MIN_MASS_DRIVER_LENGTH, (climb * MASS_DRIVER_CLEARANCE) / STRUCTURE_SIZE),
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

/** The pits at `scale` — each wider and deeper with it, up to the caps — terraced ones with terraces enough to keep their benches about one height. */
function sizePits(sites: PitSite[], scale: number, profile: HollowProfile): Pit[] {
  return sites.map(({ centre, size }) => {
    const depth = Math.min(PIT_DEPTH_PER_SCALE * size * scale, MAX_PIT_DEPTH);
    return {
      centre,
      radius: Math.min(PIT_RADIUS_PER_SCALE * size * scale, MAX_PIT_RADIUS_RAD),
      depth,
      profile,
      terraces: THREE.MathUtils.clamp(Math.round(depth / BENCH_HEIGHT) + 1, PIT_TERRACES[0], PIT_TERRACES[1]),
    };
  });
}

/**
 * The host's shape with its pits dug into it, sized so that what they take out is — roughly —
 * `extractionFraction` of its volume (see carveRock), in the given profile: terraced pits, or a rubble
 * pile's bowls.
 */
export function carveMine(host: THREE.BufferGeometry, sites: PitSite[], extractionFraction: number, profile: HollowProfile = 'terraced'): { geometry: THREE.BufferGeometry; pits: Pit[] } {
  const maxScale = Math.max(MAX_PIT_RADIUS_RAD / PIT_RADIUS_PER_SCALE, MAX_PIT_DEPTH / PIT_DEPTH_PER_SCALE) / 0.6;
  const { geometry, hollows } = carveRock(host, (scale) => sizePits(sites, scale, profile), { fraction: extractionFraction, maxScale });
  return { geometry, pits: hollows };
}

/** The mining remains — see buildMiningComplex. */
export function buildMiningRemains(hostRadiusKm: number, spectralType: string, seed: number): HabitatModel {
  const random = (...values: number[]) => hash(seed, ...values);
  const chunks = settleRubble(seed);
  const shapes = Array.from({ length: CHUNK_SHAPES }, (_, k) => chunkShape(seed + k));
  const material = withRockSurface(new THREE.MeshStandardMaterial({ ...rockAppearance(spectralType), flatShading: true }), {
    radiusKm: hostRadiusKm,
    kmPerUnit: hostRadiusKm,
    seed,
  });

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
 * The pits. How many (fewer on a fresh complex, more on one nearly through), and how far apart their
 * centres at least, radians. How wide and how deep each grows per unit of the common scale the
 * extraction sets (see carveMine), and how far it can — wide enough for a few to cover the rock between
 * them, deep enough to leave a core. A terraced pit's terraces, enough to keep each bench about
 * BENCH_HEIGHT of the radius, within a range. And how high a tent rises over an enclosed one, for its
 * width — enough to roof the plant down in it.
 */
const PIT_COUNT: readonly [number, number] = [2, 6];
const PIT_SEPARATION_RAD = 0.7;
const PIT_RADIUS_PER_SCALE = 1;
const PIT_DEPTH_PER_SCALE = 0.5;
const MAX_PIT_RADIUS_RAD = 1.45;
const MAX_PIT_DEPTH = 0.9;
const BENCH_HEIGHT = 0.06;
const PIT_TERRACES: readonly [number, number] = [3, 14];
const TENT_RISE_PER_RADIUS = 0.3;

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
