import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { gridSurface, strut, toNonIndexed } from './habitatModel';

/**
 * Hollows dug or found in a host rock, and the tents roofed over them — shared by the mining complex
 * (open-cut pits on a solid body, enclosed workings on a rubble pile) and the tented craters.
 *
 * Every cut is **radial**: a point on the rock is pulled straight in toward its centre, to `keep` of
 * where it was (or pushed out, for a crater's raised rim). Two things follow. A cut is a function of
 * direction alone, so anything placed on the undug rock can be dropped onto the ground beneath it
 * (see `cutAt`); and a triangle's volume against the centre scales by the product of its corners'
 * `keep`s, so the volume a set of hollows takes out can be had without moving anything (see
 * `carveRock`'s `target`).
 */

/**
 * The shape of a hollow, across it from its centre (0) to its rim (1):
 *  - 'terraced': an open-cut pit in solid rock — the old surface for an outer ring, then flat benches
 *    stepping down by steep walls to a flat floor.
 *  - 'bowl': an excavation in rubble, which won't hold a bench — a smooth bowl, deepest in its middle,
 *    meeting the old surface level at its rim.
 *  - 'crater': a natural impact crater — a bowl below the old surface, ringed by a raised rim that
 *    falls away outside it (to CRATER_RIM_REACH of its radius).
 */
export type HollowProfile = 'terraced' | 'bowl' | 'crater';

export interface Hollow {
  /** Where on the rock: a unit vector from its centre. */
  centre: THREE.Vector3;
  /** How wide, radians across the rock from its centre to its rim. */
  radius: number;
  /** How deep at the middle, as a fraction of the rock's radius there. */
  depth: number;
  profile: HollowProfile;
  /** For 'terraced': benches, counting the untouched outer ring and the floor. */
  terraces: number;
}

/** What hollows have made of the ground in one direction: how much of the radius is left (`keep`), its shade (a multiplier on the rock's colour), and whether a structure could stand there. */
export interface Cut {
  keep: number;
  shade: number;
  footing: boolean;
}

/** How far out a crater's raised rim reaches, in crater radii, and how high it stands, as a fraction of the crater's depth. */
export const CRATER_RIM_REACH = 1.6;
const CRATER_RIM_WIDTH = 0.2;
const CRATER_RIM_HEIGHT = 0.18;
/** What fraction of each terrace is the wall down to the next, and how near a wall a structure may stand, as a fraction of a terrace. */
const TERRACE_WALL_FRACTION = 0.3;
const TERRACE_WALL_MARGIN = 0.12;
/** In a bowl, where the floor is level enough to stand on (in radii from its middle), and how far outside its rim the slope goes on. */
const BOWL_FLOOR = 0.45;
const BOWL_RIM_MARGIN = 1.04;
/** Tints of freshly cut rock, lighter than the space-weathered surface: benches, floors, walls, and a bowl's floor at its deepest. */
const BENCH_SHADE = 1.22;
const FLOOR_SHADE = 1.32;
const WALL_SHADE = 0.78;
const BOWL_SHADE = 1.18;

/** How far a hollow reaches from its centre, radians — past its rim, for a crater's raised one. */
export function hollowReach(hollow: Hollow): number {
  return hollow.radius * (hollow.profile === 'crater' ? CRATER_RIM_REACH : 1);
}

/** One hollow's `keep` at `angle` radians from its centre — 1 where it doesn't reach. */
export function hollowKeep(hollow: Hollow, angle: number): number {
  const across = angle / hollow.radius;
  switch (hollow.profile) {
    case 'terraced': {
      if (across >= 1) return 1;
      const step = (1 - across) * hollow.terraces;
      const bench = Math.min(Math.floor(step), hollow.terraces - 1);
      const wall = bench === hollow.terraces - 1 ? 0 : THREE.MathUtils.smoothstep(step - bench, 1 - TERRACE_WALL_FRACTION, 1);
      return 1 - (hollow.depth * (bench + wall)) / (hollow.terraces - 1);
    }
    case 'bowl':
      return across >= 1 ? 1 : 1 - hollow.depth * (1 - across * across) ** 2;
    case 'crater': {
      if (across >= CRATER_RIM_REACH) return 1;
      const bowl = across < 1 ? hollow.depth * (across * across - 1) : 0;
      return 1 + bowl + hollow.depth * CRATER_RIM_HEIGHT * Math.exp(-(((across - 1) / CRATER_RIM_WIDTH) ** 2));
    }
  }
}

/**
 * What the hollows have made of the ground at `direction` from the rock's centre (a unit vector), or at
 * the given `angles` to each hollow's centre. Where hollows overlap, the deepest cut wins; where none
 * cuts below the old surface, the highest rim does.
 */
export function cutAt(hollows: Hollow[], direction: THREE.Vector3, angles?: ArrayLike<number>): Cut {
  let lowest = 1;
  let highest = 1;
  let shade = 1;
  let footing = true;
  hollows.forEach((hollow, k) => {
    const angle = angles ? angles[k] : direction.angleTo(hollow.centre);
    if (angle >= hollowReach(hollow)) return;
    const across = angle / hollow.radius;
    const keep = hollowKeep(hollow, angle);
    highest = Math.max(highest, keep);
    let hollowShade = 1;
    switch (hollow.profile) {
      case 'terraced': {
        if (across >= 1) break;
        const step = (1 - across) * hollow.terraces;
        const bench = Math.min(Math.floor(step), hollow.terraces - 1);
        const within = step - bench;
        const onWall = bench < hollow.terraces - 1 && within > 1 - TERRACE_WALL_FRACTION;
        if (bench < hollow.terraces - 1 && (within > 1 - TERRACE_WALL_FRACTION - TERRACE_WALL_MARGIN || (bench > 0 && within < TERRACE_WALL_MARGIN))) footing = false;
        if (bench > 0 || onWall) hollowShade = onWall ? WALL_SHADE : bench === hollow.terraces - 1 ? FLOOR_SHADE : BENCH_SHADE;
        break;
      }
      case 'bowl':
        if (across >= BOWL_FLOOR && across < BOWL_RIM_MARGIN) footing = false;
        if (across < 1) hollowShade = 1 + (BOWL_SHADE - 1) * (1 - across * across);
        break;
      case 'crater':
        // Craters are for tenting, not building in: nothing stands inside one or on its rim.
        footing = false;
        break;
    }
    if (keep < lowest) {
      lowest = keep;
      shade = hollowShade;
    }
  });
  return { keep: lowest < 1 ? lowest : highest, shade, footing };
}

/** About how many triangles a carved rock is split into — fine enough to show a pit's terraces. */
const CARVED_TRIANGLES = 80_000;
/** Bisection steps sizing hollows to a target volume — far finer than the ballpark this aims at. */
const CARVE_ITERATIONS = 14;

export interface Carving {
  /** The carved rock: indexed, with vertex colours (the cut rock's shades) and normals. */
  geometry: THREE.BufferGeometry;
  hollows: Hollow[];
}

/**
 * The host's shape with `hollows` cut into it. The generated shape is far too coarse to carve terraces
 * into, so first each of its triangles is split evenly into many (keeping the shape exactly), to about
 * CARVED_TRIANGLES; then every vertex is moved by `cutAt`.
 *
 * Given a `target`, `hollows` is a family — the hollows at a common scale — and it's grown, by bisection
 * on that scale up to `target.maxScale`, until the hollows take out `target.fraction` of the rock's
 * volume (as near as they can: past what their caps allow they stop at their largest). The hollows'
 * centres mustn't change with the scale, since each vertex's angle to them is worked out once.
 */
export function carveRock(
  host: THREE.BufferGeometry,
  hollows: Hollow[] | ((scale: number) => Hollow[]),
  target?: { fraction: number; maxScale: number },
): Carving {
  // Positions only, merged, and indexed, so the split can share the points along each edge between its
  // two triangles. Merged even when it comes indexed: a generated shape starts from an icosphere whose
  // texture seam splits its vertices, and split vertices would carve a lighting seam down the rock.
  const bare = new THREE.BufferGeometry().setAttribute('position', host.getAttribute('position'));
  bare.setIndex(host.index);
  const source = mergeVertices(bare.index ? bare.toNonIndexed() : bare);
  const triangles = source.index!.count / 3;
  const fine = subdivide(source, Math.max(1, Math.round(Math.sqrt(CARVED_TRIANGLES / triangles))));
  source.dispose();

  const family = typeof hollows === 'function' ? hollows : () => hollows;
  const centres = family(1).map((hollow) => hollow.centre);
  const positions = fine.getAttribute('position');
  // Each vertex's angle to each hollow's centre, fixed whatever their size.
  const point = new THREE.Vector3();
  const angles = new Float64Array(positions.count * centres.length);
  for (let vertex = 0; vertex < positions.count; vertex++) {
    point.fromBufferAttribute(positions, vertex).normalize();
    centres.forEach((centre, k) => {
      angles[vertex * centres.length + k] = Math.acos(Math.min(1, Math.max(-1, point.x * centre.x + point.y * centre.y + point.z * centre.z)));
    });
  }

  let scale = 1;
  if (target) scale = sizeToVolume(fine, angles, family, target);
  const chosen = family(scale);

  const colours = new Float32Array(positions.count * 3);
  for (let vertex = 0; vertex < positions.count; vertex++) {
    const { keep, shade } = cutAt(chosen, point, angles.subarray(vertex * centres.length, (vertex + 1) * centres.length));
    point.fromBufferAttribute(positions, vertex).multiplyScalar(keep);
    positions.setXYZ(vertex, point.x, point.y, point.z);
    colours.fill(shade, vertex * 3, vertex * 3 + 3);
  }
  fine.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  fine.computeVertexNormals();
  return { geometry: fine, hollows: chosen };
}

/** The scale at which `family`'s hollows take `target.fraction` of `fine`'s volume out — see carveRock. */
function sizeToVolume(fine: THREE.BufferGeometry, angles: Float64Array, family: (scale: number) => Hollow[], target: { fraction: number; maxScale: number }): number {
  const positions = fine.getAttribute('position');
  const corners = fine.index!.array;
  const count = family(1).length;
  if (count === 0 || target.fraction <= 0) return 0;
  const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const tetrahedra = new Float64Array(corners.length / 3);
  let whole = 0;
  for (let triangle = 0; triangle < tetrahedra.length; triangle++) {
    a.fromBufferAttribute(positions, corners[triangle * 3]);
    b.fromBufferAttribute(positions, corners[triangle * 3 + 1]);
    c.fromBufferAttribute(positions, corners[triangle * 3 + 2]);
    tetrahedra[triangle] = a.dot(b.cross(c)) / 6;
    whole += tetrahedra[triangle];
  }
  const keeps = new Float64Array(positions.count);
  const takenOut = (hollows: Hollow[]) => {
    for (let vertex = 0; vertex < positions.count; vertex++) {
      let keep = 1;
      for (let k = 0; k < count; k++) {
        const angle = angles[vertex * count + k];
        if (angle < hollows[k].radius) keep = Math.min(keep, hollowKeep(hollows[k], angle));
      }
      keeps[vertex] = keep;
    }
    let volume = 0;
    for (let triangle = 0; triangle < tetrahedra.length; triangle++) {
      volume += tetrahedra[triangle] * keeps[corners[triangle * 3]] * keeps[corners[triangle * 3 + 1]] * keeps[corners[triangle * 3 + 2]];
    }
    return 1 - volume / whole;
  };
  let low = 0;
  let high = target.maxScale;
  if (takenOut(family(high)) <= target.fraction) return high;
  for (let iteration = 0; iteration < CARVE_ITERATIONS; iteration++) {
    const middle = (low + high) / 2;
    if (takenOut(family(middle)) < target.fraction) low = middle;
    else high = middle;
  }
  return (low + high) / 2;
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
          vertex = positions.length / 3;
          for (let axis = 0; axis < 3; axis++) {
            const origin = positions[a * 3 + axis];
            positions.push(origin + ((positions[b * 3 + axis] - origin) * i) / n + ((positions[c * 3 + axis] - origin) * j) / n);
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

// ---------------------------------------------------------------------------
// Tents
// ---------------------------------------------------------------------------

/** A tent's membrane: segments round and rings in; meridian cables every few segments; and the cables' and anchor ring's thickness, in rock radii. */
const TENT_SEGMENTS = 64;
const TENT_RINGS = 14;
const TENT_CABLE_EVERY = 4;
const TENT_CABLE_RADIUS = 0.0015;
const TENT_RING_RADIUS = 0.003;

/** Finds where the undug rock's surface is, straight out from its centre in any direction. */
export function surfaceProbe(rock: THREE.BufferGeometry): { radiusAt(direction: THREE.Vector3): number; dispose(): void } {
  const probe = new THREE.Mesh(rock, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  const raycaster = new THREE.Raycaster();
  rock.computeBoundingSphere();
  const outside = rock.boundingSphere!.center.length() + rock.boundingSphere!.radius + 1;
  return {
    radiusAt(direction) {
      raycaster.set(direction.clone().multiplyScalar(outside), direction.clone().negate());
      return raycaster.intersectObject(probe)[0]?.point.length() ?? 1;
    },
    dispose: () => probe.material.dispose(),
  };
}

/** The direction `angle` radians off a hollow's centre, on bearing `bearing` (radians round it). */
function directionOff(centre: THREE.Vector3, angle: number, bearing: number): THREE.Vector3 {
  const east = new THREE.Vector3(0, 1, 0).cross(centre);
  if (east.lengthSq() < 1e-8) east.set(1, 0, 0);
  east.normalize();
  const north = centre.clone().cross(east);
  const axis = east.multiplyScalar(Math.cos(bearing)).addScaledVector(north, Math.sin(bearing)).cross(centre).normalize().negate();
  return centre.clone().applyAxisAngle(axis, angle);
}

/** What else a tent has: see tentOver. */
export interface TentOptions {
  /** A ring at the crown for something to come up through — a mass driver. */
  collar?: boolean;
  /**
   * A ring of tie-down cables inside the tent, from the membrane straight down to anchors on the floor:
   * `count` of them, `ring` of the way out from the middle to the rim, joined along the membrane by a ring
   * cable. They hold the membrane down against the air pushing it up — taking strain off the transparent
   * film, which can be the thinner for it — and pull it down at each one by `dip` of the tent's rise, so
   * it pillows between them.
   */
  tieDowns?: { ring: number; count: number; dip: number };
}

/** How wide the crease a ring of tie-downs pulls into the membrane is, as a fraction of the way from middle to rim. */
const TIE_DOWN_CREASE = 0.15;

/**
 * A tent roofing a hollow: a transparent membrane anchored all round its rim — where the ground is, on
 * the carved rock — and bellied up into a dome over it by the air inside, rising `rise` of the rock's
 * radius at its middle; a net of cables over it from the rim to the crown; and the ring it's anchored
 * to. See TentOptions for a collar and tie-downs.
 */
export function tentOver(
  hollow: Hollow,
  probe: { radiusAt(direction: THREE.Vector3): number },
  rise: number,
  options: TentOptions = {},
): { membrane: THREE.BufferGeometry; frame: THREE.BufferGeometry } {
  const { collar = false, tieDowns } = options;
  // The ground at the rim, all round, and the rim's mean.
  const rimKeep = hollowKeep(hollow, hollow.radius);
  const rim = Array.from({ length: TENT_SEGMENTS }, (_, k) => probe.radiusAt(directionOff(hollow.centre, hollow.radius, (k / TENT_SEGMENTS) * 2 * Math.PI)) * rimKeep);
  const crown = rim.reduce((sum, radius) => sum + radius, 0) / rim.length;
  const at = (t: number, bearing: number, segment: number) => {
    const direction = directionOff(hollow.centre, hollow.radius * t, bearing);
    let radius = t * rim[segment % TENT_SEGMENTS] + (1 - t) * crown + rise * (1 - t * t);
    if (tieDowns) {
      // Pulled down along the tie-down ring, most at each cable.
      const crease = Math.exp(-(((t - tieDowns.ring) / TIE_DOWN_CREASE) ** 2));
      radius -= tieDowns.dip * rise * crease * (0.5 + 0.5 * Math.cos(tieDowns.count * bearing));
    }
    return { direction, position: direction.clone().multiplyScalar(radius) };
  };
  const membrane = gridSurface(TENT_SEGMENTS, TENT_RINGS, (u, v) => {
    const segment = Math.round(u * TENT_SEGMENTS);
    const { direction, position } = at(v, u * 2 * Math.PI, segment);
    return { position, normal: direction };
  });

  const frame: THREE.BufferGeometry[] = [];
  for (let segment = 0; segment < TENT_SEGMENTS; segment++) {
    const bearing = (segment / TENT_SEGMENTS) * 2 * Math.PI;
    const next = ((segment + 1) / TENT_SEGMENTS) * 2 * Math.PI;
    frame.push(strut(at(1, bearing, segment).position, at(1, next, segment + 1).position, TENT_RING_RADIUS, 4));
    if (segment % TENT_CABLE_EVERY !== 0) continue;
    for (let ring = 0; ring < TENT_RINGS; ring++) {
      const outer = 1 - ring / TENT_RINGS;
      const inner = 1 - (ring + 1) / TENT_RINGS;
      if (collar && inner < 0.08) break;
      frame.push(strut(at(outer, bearing, segment).position, at(inner, bearing, segment).position, TENT_CABLE_RADIUS, 3));
    }
  }
  if (collar) {
    for (let segment = 0; segment < TENT_SEGMENTS; segment += 2) {
      const bearing = (segment / TENT_SEGMENTS) * 2 * Math.PI;
      const next = ((segment + 2) / TENT_SEGMENTS) * 2 * Math.PI;
      frame.push(strut(at(0.08, bearing, segment).position, at(0.08, next, segment + 2).position, TENT_RING_RADIUS, 4));
    }
  }
  if (tieDowns) {
    const floorKeep = hollowKeep(hollow, hollow.radius * tieDowns.ring);
    for (let cable = 0; cable < tieDowns.count; cable++) {
      const bearing = (cable / tieDowns.count) * 2 * Math.PI;
      const segment = Math.round((cable / tieDowns.count) * TENT_SEGMENTS);
      const { direction, position } = at(tieDowns.ring, bearing, segment);
      const anchor = direction.clone().multiplyScalar(probe.radiusAt(direction) * floorKeep);
      frame.push(strut(position, anchor, TENT_CABLE_RADIUS * 1.4, 4));
      const nextBearing = ((cable + 1) / tieDowns.count) * 2 * Math.PI;
      const nextSegment = Math.round(((cable + 1) / tieDowns.count) * TENT_SEGMENTS);
      // The ring cable between this tie-down and the next, following the membrane.
      const steps = Math.max(1, Math.round(TENT_SEGMENTS / tieDowns.count));
      for (let step = 0; step < steps; step++) {
        const from = bearing + ((nextBearing - bearing) * step) / steps;
        const to = bearing + ((nextBearing - bearing) * (step + 1)) / steps;
        frame.push(strut(at(tieDowns.ring, from, segment + step).position, at(tieDowns.ring, to, Math.min(segment + step + 1, nextSegment)).position, TENT_CABLE_RADIUS * 1.4, 3));
      }
    }
  }
  return { membrane, frame: mergeGeometries(frame.map(toNonIndexed)) };
}

/** How finely an envelope is paneled — an icosphere's subdivision — and its cables' thickness, in rock radii. */
const ENVELOPE_DETAIL = 3;
const ENVELOPE_CABLE_RADIUS = 0.002;
/**
 * An envelope's tie-down pillars: at the corners of a coarser icosphere (ENVELOPE_PILLAR_DETAIL, 42 of
 * them) — every one of which is a corner of the envelope's own panelling too, so a pillar meets the
 * membrane at a seam junction. Their thickness and footings, in rock radii; how far each pulls the
 * membrane down, as a fraction of its rise; and how wide the dimple it pulls in is, radians.
 */
const ENVELOPE_PILLAR_DETAIL = 1;
const ENVELOPE_PILLAR_RADIUS = 0.006;
const ENVELOPE_FOOTING_RADIUS = 0.016;
const ENVELOPE_PILLAR_DIP = 0.5;
const ENVELOPE_DIMPLE_RAD = 0.22;

/**
 * A tent over the *whole* rock — a tented asteroid's envelope: a closed geodesic membrane of flat panels,
 * standing `rise` of the rock's radius above its ground everywhere, with a cable along every panel edge,
 * and held down by tie-down **pillars** spread evenly round it (ENVELOPE_PILLAR_DETAIL) — columns from
 * footings on the ground up to the membrane, which they pull down into a dimple each, so it quilts
 * between them rather than ballooning.
 *
 * Each panel corner starts at the ground straight below it (`probe`), then takes the highest ground among
 * its neighbours and is smoothed against them — so the membrane spans bumps and hollows rather than
 * following every one, and a panel never cuts into a ridge between its corners — and stands `rise` above
 * that, less any pillar's pull.
 *
 * `detail` is the panelling's icosphere subdivision. A flat panel sags below its corners by about
 * θ²/6 of the radius (θ its edge, in radians), so a low tent needs finer panels or it dips into the
 * ground between them: ENVELOPE_DETAIL's sag is ~1.3%, fine under a 6% rise but not under the Moon's.
 */
export function envelopeOver(
  probe: { radiusAt(direction: THREE.Vector3): number },
  rise: number,
  detail = ENVELOPE_DETAIL,
): { membrane: THREE.BufferGeometry; frame: THREE.BufferGeometry } {
  const shell = new THREE.IcosahedronGeometry(1, detail);
  shell.deleteAttribute('normal');
  shell.deleteAttribute('uv');
  const membrane = mergeVertices(shell);
  shell.dispose();
  const positions = membrane.getAttribute('position');
  const index = membrane.index!;

  const neighbours: Set<number>[] = Array.from({ length: positions.count }, () => new Set<number>());
  const edges: [number, number][] = [];
  for (let triangle = 0; triangle < index.count; triangle += 3) {
    for (let corner = 0; corner < 3; corner++) {
      const [a, b] = [index.getX(triangle + corner), index.getX(triangle + ((corner + 1) % 3))];
      if (!neighbours[a].has(b)) edges.push([a, b]);
      neighbours[a].add(b);
      neighbours[b].add(a);
    }
  }
  const direction = new THREE.Vector3();
  const ground = Array.from({ length: positions.count }, (_, vertex) => probe.radiusAt(direction.fromBufferAttribute(positions, vertex).normalize()));
  let radii = ground.map((radius, vertex) => Math.max(radius, ...[...neighbours[vertex]].map((other) => ground[other])));
  for (let pass = 0; pass < 2; pass++) {
    radii = radii.map((radius, vertex) => [...neighbours[vertex]].reduce((sum, other) => sum + radii[other], radius) / (neighbours[vertex].size + 1));
  }
  const pillarDirections = pillarSites();
  for (let vertex = 0; vertex < positions.count; vertex++) {
    direction.fromBufferAttribute(positions, vertex).normalize();
    const nearest = Math.min(...pillarDirections.map((pillar) => pillar.angleTo(direction)));
    const pull = ENVELOPE_PILLAR_DIP * rise * Math.exp(-((nearest / ENVELOPE_DIMPLE_RAD) ** 2));
    direction.multiplyScalar(Math.max(radii[vertex], ground[vertex]) + rise - pull);
    positions.setXYZ(vertex, direction.x, direction.y, direction.z);
  }
  membrane.computeVertexNormals();

  const at = (vertex: number) => new THREE.Vector3().fromBufferAttribute(positions, vertex);
  const parts = edges.map(([a, b]) => toNonIndexed(strut(at(a), at(b), ENVELOPE_CABLE_RADIUS, 3)));
  for (const pillar of pillarDirections) {
    // The membrane corner it holds: the panel corner in its direction.
    let corner = 0;
    let closest = Infinity;
    for (let vertex = 0; vertex < positions.count; vertex++) {
      const angle = direction.fromBufferAttribute(positions, vertex).normalize().angleTo(pillar);
      if (angle < closest) [closest, corner] = [angle, vertex];
    }
    const top = at(corner);
    const foot = top.clone().normalize().multiplyScalar(probe.radiusAt(top.clone().normalize()));
    parts.push(toNonIndexed(strut(foot, top, ENVELOPE_PILLAR_RADIUS, 8)));
    const footing = new THREE.CylinderGeometry(ENVELOPE_FOOTING_RADIUS * 0.6, ENVELOPE_FOOTING_RADIUS, ENVELOPE_FOOTING_RADIUS * 0.8, 12);
    footing.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), pillar));
    footing.translate(foot.x, foot.y, foot.z);
    parts.push(toNonIndexed(footing));
  }
  return { membrane, frame: mergeGeometries(parts) };
}

/** Where an envelope's pillars stand: the corners of an icosphere of ENVELOPE_PILLAR_DETAIL, as directions. */
function pillarSites(): THREE.Vector3[] {
  const sphere = new THREE.IcosahedronGeometry(1, ENVELOPE_PILLAR_DETAIL);
  sphere.deleteAttribute('normal');
  sphere.deleteAttribute('uv');
  const merged = mergeVertices(sphere);
  sphere.dispose();
  const positions = merged.getAttribute('position');
  const sites = Array.from({ length: positions.count }, (_, vertex) => new THREE.Vector3().fromBufferAttribute(positions, vertex).normalize());
  merged.dispose();
  return sites;
}
