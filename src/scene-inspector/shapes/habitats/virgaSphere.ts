import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { MillennialSphereDesign } from '../../../data/habitatDesign';
import { finishModel, toNonIndexed, type HabitatModel } from './habitatModel';
import { habitatMaterials, type StructuralFinish } from './habitatMaterials';
import { glassShellMaterial, octahedralAxes } from './millennialSphere';
import { hash } from './noise';

/**
 * The Virga sphere — after Karl Schroeder's *Virga* books: a nanotube balloon 5,000 km across, full of
 * air and weightless, lit from inside by its own fusion suns. It shares the Millennial Sphere's geometry
 * (see notes/types.md) but not its insides: there are no compartments, just one open sky.
 *
 * Its light comes from **artificial suns** floating free inside it — a great central one, Candesce, and
 * LESSER_SUNS smaller ones scattered through the volume (`sunLayout`) — and its people live in **web
 * cities** clustered round the lesser suns (`cityLayout`): open lattices of cable, three orb-webs at
 * right angles round a hub, hung with buildings, every one the same fixed geometry CITY_ACROSS_M
 * across, turned at random. At this scale a city's street grid could never show, so unlike the
 * Millennial Sphere's strands they carry no city-block texture. There's one per CITY_POPULATION of its
 * people — thousands in all — none near Candesce, whose neighbourhood is too hot to live in.
 *
 * Suns and cities alike are far too small to see from outside it, so each also draws as a **beacon**,
 * a dot held at a few pixels however far off it is (`beacons`): a sun's a soft glow, a city's a speck
 * of its colour that gives way to its model once that is CITY_MIN_PX across. A cluster's city models
 * are only shown while the camera is near enough for any of them to be.
 *
 * The skin is opaque in fact, but drawn as a faint glass shell, tinted the sky-blue of the air it
 * holds, so the inside shows. Built at the sphere's radius = 1 and normalised by finishModel. It
 * doesn't spin.
 */
export function buildVirgaSphere(design: MillennialSphereDesign, population: number, seed: number, finish?: StructuralFinish): HabitatModel {
  const materials = habitatMaterials(finish);
  const suns = sunLayout(seed);
  const cities = cityLayout(population, suns, seed);
  // A city is its fixed size, whatever the sphere's.
  const cityRadius = CITY_ACROSS_M / 2 / design.radiusM;
  const content = new THREE.Group();

  const shell = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 5), glassShellMaterial(SHELL_OPACITY, SHELL_RIM, SKY_BLUE, materials.frame.envMap));
  shell.name = 'outer shell';
  shell.renderOrder = 2;
  content.add(shell);

  const sunParts = buildSuns(suns);
  const clusters = cityClusters(cities, suns, cityRadius, seed);
  const sunBeacons = beacons(
    suns.map((sun) => ({ position: sun.position, size: sun.radius * GLOW_OF_SUN, colour: SUN_COLOUR })),
    { glow: true, minPx: SUN_GLOW_MIN_PX },
  );
  sunBeacons.mesh.name = 'sun glows';
  // After the shell, so the suns shine through it undimmed.
  sunBeacons.mesh.renderOrder = 3;
  const cityBeacons = beacons(
    cities.map((city) => ({ position: city.position, size: cityRadius * 2, colour: CITY_BEACON_COLOUR })),
    { glow: false, minPx: CITY_BEACON_MIN_PX, maxPx: CITY_MIN_PX },
  );
  cityBeacons.mesh.name = 'city beacons';
  content.add(sunParts.group, clusters.group, sunBeacons.mesh, cityBeacons.mesh);

  return finishModel({
    content,
    kmPerUnit: design.radiusM / 1000,
    animate: (_elapsedS, view) => {
      content.updateMatrixWorld();
      const worldScale = content.matrixWorld.getMaxScaleOnAxis();
      sunParts.update(worldScale);
      if (!view) return;
      const camera = content.worldToLocal(view.camera.getWorldPosition(new THREE.Vector3()));
      // Where a city is CITY_MIN_PX across: out to this far from the camera, in sphere radii.
      const pxPerRadian = view.heightPx / (2 * Math.tan(THREE.MathUtils.degToRad(view.camera.fov) / 2));
      clusters.update(camera, (2 * cityRadius * pxPerRadian) / CITY_MIN_PX);
      sunBeacons.update(view, worldScale);
      cityBeacons.update(view, worldScale);
    },
    // Obliquely, so the clusters stand apart rather than lining up behind Candesce.
    viewDirection: new THREE.Vector3(0.45, 0.35, 1),
    sunAlignment: 'azimuth',
  });
}

/** The shell: how opaque face-on and toward its outline (see glassShellMaterial), and its tint — the sky inside. */
const SHELL_OPACITY = 0.14;
const SHELL_RIM = 0.5;
const SKY_BLUE = 0x8fb8e8;

// ---------------------------------------------------------------------------
// The suns
// ---------------------------------------------------------------------------

/** How many lesser suns, besides Candesce. */
export const LESSER_SUNS = 12;
/** Candesce's radius and a lesser sun's, sphere radii — 10 km and 4 km, at 2,500 km. */
const CANDESCE_RADIUS = 0.004;
const LESSER_SUN_RADIUS = 0.0016;
/** The lesser suns lie within this of the middle, at least SUN_SPACING apart, and from Candesce. */
const SUN_REACH = 0.78;
export const SUN_SPACING = 0.32;

export interface Sun {
  position: THREE.Vector3;
  radius: number;
  /** Candesce, at the middle — with no cities of its own. */
  central: boolean;
}

/**
 * Candesce at the middle, and LESSER_SUNS more scattered through the sphere at random (from the seed) —
 * well inside its skin, and kept SUN_SPACING apart, so that each lights a stretch of sky of its own.
 */
export function sunLayout(seed: number): Sun[] {
  const suns: Sun[] = [{ position: new THREE.Vector3(), radius: CANDESCE_RADIUS, central: true }];
  for (let attempt = 0; suns.length <= LESSER_SUNS && attempt < 10_000; attempt++) {
    const point = pointInBall((n) => hash(seed, 9_311, attempt, n)).multiplyScalar(SUN_REACH);
    if (suns.some((sun) => sun.position.distanceTo(point) < SUN_SPACING)) continue;
    suns.push({ position: point, radius: LESSER_SUN_RADIUS, central: false });
  }
  return suns;
}

/** A uniformly random point in the unit ball, from three random numbers in [0, 1). */
function pointInBall(random: (n: number) => number): THREE.Vector3 {
  return randomDirection(random).multiplyScalar(Math.cbrt(random(2)));
}

/** A uniformly random direction, from random(0) and random(1). */
function randomDirection(random: (n: number) => number): THREE.Vector3 {
  const z = 2 * random(0) - 1;
  const azimuth = random(1) * 2 * Math.PI;
  const across = Math.sqrt(1 - z * z);
  return new THREE.Vector3(across * Math.cos(azimuth), z, across * Math.sin(azimuth));
}

const SUN_COLOUR = new THREE.Color(0xfff3dc);
/** How bright a sun's light: Candesce lights the whole sphere, a lesser sun its own cluster, out to LIGHT_REACH. */
const CANDESCE_INTENSITY = 0.8;
const LESSER_SUN_INTENSITY = 1.8;
const LIGHT_REACH = 0.3;
/** A sun's glow, as a multiple of its radius across; and the fewest pixels it's drawn. */
const GLOW_OF_SUN = 14;
const SUN_GLOW_MIN_PX = 9;

/**
 * The suns: glowing balls, a point light at each. Candesce's light reaches everywhere; a lesser sun's
 * only as far as LIGHT_REACH, so a cluster is lit by its own sun. That reach is in world units, which
 * the model's scale changes, so `update` sets it from the scale.
 */
function buildSuns(suns: Sun[]) {
  const group = new THREE.Group();
  group.name = 'suns';
  const balls = mergeGeometries(
    suns.map((sun) => toNonIndexed(new THREE.IcosahedronGeometry(sun.radius, 2)).translate(sun.position.x, sun.position.y, sun.position.z)),
  );
  group.add(new THREE.Mesh(balls, new THREE.MeshBasicMaterial({ color: SUN_COLOUR, toneMapped: false })));
  const lights = suns.map((sun) => {
    // No falloff within its reach: this is a light, not a physics model.
    const light = new THREE.PointLight(SUN_COLOUR, sun.central ? CANDESCE_INTENSITY : LESSER_SUN_INTENSITY, 0, 0);
    light.position.copy(sun.position);
    group.add(light);
    return { light, central: sun.central };
  });
  return {
    group,
    update(worldScale: number) {
      for (const { light, central } of lights) if (!central) light.distance = LIGHT_REACH * worldScale;
    },
  };
}

// ---------------------------------------------------------------------------
// Where the cities are
// ---------------------------------------------------------------------------

/** People per city, and so how many cities; at most MAX_CITIES, however many people. */
export const CITY_POPULATION = 50_000_000;
export const MAX_CITIES = 6_000;
/** A city's size, m — fixed, whatever the sphere's. */
export const CITY_ACROSS_M = 20_000;
/** A city lies between these distances of its sun, sphere radii — clear of its heat, inside its light; and inside this much of the skin. */
export const CLUSTER_INNER = 0.025;
export const CLUSTER_OUTER = 0.15;
const CITY_REACH = 0.96;

export interface City {
  position: THREE.Vector3;
  turn: THREE.Quaternion;
  /** Which sun it clusters round, as an index into the sun layout. */
  sun: number;
}

/**
 * One city per CITY_POPULATION people (at least one per lesser sun, at most MAX_CITIES), shared among
 * the lesser suns unevenly, some clusters twice the size of others; each placed at random about its
 * sun, CLUSTER_INNER to CLUSTER_OUTER from it and thicker toward the inside, and turned at random.
 */
export function cityLayout(population: number, suns: Sun[], seed: number): City[] {
  const lesser = suns.flatMap((sun, index) => (sun.central ? [] : [index]));
  if (lesser.length === 0) return [];
  const count = Math.min(MAX_CITIES, Math.max(lesser.length, Math.round(population / CITY_POPULATION)));
  const weights = lesser.map((sun) => 0.5 + hash(seed, 6_007, sun));
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  const cities: City[] = [];
  lesser.forEach((sun, k) => {
    const share = Math.max(1, Math.round((count * weights[k]) / total));
    const centre = suns[sun].position;
    for (let n = 0, attempt = 0; n < share && attempt < share * 20; attempt++) {
      const random = (m: number) => hash(seed, 2_713, sun, attempt, m);
      const distance = CLUSTER_INNER + (CLUSTER_OUTER - CLUSTER_INNER) * random(2) ** 1.5;
      const position = randomDirection(random).multiplyScalar(distance).add(centre);
      if (position.length() > CITY_REACH) continue;
      const turn = new THREE.Quaternion().setFromEuler(new THREE.Euler(random(3) * 2 * Math.PI, random(4) * 2 * Math.PI, random(5) * 2 * Math.PI));
      cities.push({ position, turn, sun });
      n++;
    }
  });
  return cities;
}

// ---------------------------------------------------------------------------
// The cities, close up
// ---------------------------------------------------------------------------

/** A city's models are shown from this many pixels across; smaller, it's a beacon. */
const CITY_MIN_PX = 6;

/**
 * Every city, as its model, one instanced mesh per cluster — shown while the cluster's nearest point is
 * within `reach` of the camera, which is where a city in it would be CITY_MIN_PX across.
 */
function cityClusters(cities: City[], suns: Sun[], cityRadius: number, seed: number) {
  const group = new THREE.Group();
  group.name = 'city clusters';
  const geometry = webCityGeometry(seed);
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, metalness: 0.2 });
  const scale = new THREE.Vector3().setScalar(cityRadius);
  const matrix = new THREE.Matrix4();
  const clusters: { mesh: THREE.InstancedMesh; centre: THREE.Vector3 }[] = [];
  suns.forEach((sun, index) => {
    const mine = cities.filter((city) => city.sun === index);
    if (mine.length === 0) return;
    const mesh = new THREE.InstancedMesh(geometry, material, mine.length);
    mine.forEach((city, k) => mesh.setMatrixAt(k, matrix.compose(city.position, city.turn, scale)));
    mesh.visible = false;
    group.add(mesh);
    clusters.push({ mesh, centre: sun.position });
  });
  return {
    group,
    /** Shows the clusters whose nearest city could be within `reach` of the camera (sphere radii, the model's own frame). */
    update(camera: THREE.Vector3, reach: number) {
      for (const { mesh, centre } of clusters) mesh.visible = camera.distanceTo(centre) - CLUSTER_OUTER - cityRadius < reach;
    },
  };
}

/** Cable and the buildings hung on it. */
const CABLE_COLOUR = new THREE.Color(0x4a4e55);
const BUILDING_COLOURS = [0xd8d4c8, 0xc9c4b6, 0xe6dfcf, 0xb8bcc2, 0xd9c7a3].map((hex) => new THREE.Color(hex));
/** A web's rings, in its radius; and how many buildings hang on each spoke. */
const WEB_RINGS = [0.3, 0.55, 0.8];
const BUILDINGS_PER_SPOKE = 4;

/**
 * A web city, radius 1: a hub, eighteen spokes out from it — along the cube's axes and edge directions,
 * so they lie eight to a plane in three planes at right angles — and in each plane, rings of cable
 * strung spoke to spoke round the hub, an orb-web's spiral. Buildings hang along the spokes, thickest
 * toward the hub. The same for every city, and every city of every sphere.
 */
export function webCityGeometry(seed: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const add = (geometry: THREE.BufferGeometry, colour: THREE.Color) => parts.push(painted(geometry, colour));
  add(new THREE.IcosahedronGeometry(0.08, 1), BUILDING_COLOURS[0]);

  const spokes = octahedralAxes(9).flatMap((axis) => [axis, axis.clone().negate()]);
  const reach = spokes.map((_, k) => 0.85 + 0.15 * hash(seed, 401, k));
  spokes.forEach((spoke, k) => add(cable(new THREE.Vector3(), spoke.clone().multiplyScalar(reach[k]), 0.008, 4), CABLE_COLOUR));

  // Each plane's spokes, in order round it: those square to its normal.
  for (const normal of [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)]) {
    const u = new THREE.Vector3(normal.y, normal.z, normal.x);
    const v = normal.clone().cross(u);
    const round = spokes.filter((spoke) => Math.abs(spoke.dot(normal)) < 1e-6).sort((a, b) => Math.atan2(a.dot(v), a.dot(u)) - Math.atan2(b.dot(v), b.dot(u)));
    for (const ring of WEB_RINGS) {
      round.forEach((spoke, k) => {
        const next = round[(k + 1) % round.length];
        add(cable(spoke.clone().multiplyScalar(ring), next.clone().multiplyScalar(ring), 0.004, 3), CABLE_COLOUR);
      });
    }
  }

  spokes.forEach((spoke, k) => {
    const side = new THREE.Vector3(spoke.y, spoke.z, spoke.x).cross(spoke).normalize();
    for (let b = 0; b < BUILDINGS_PER_SPOKE; b++) {
      const random = (n: number) => hash(seed, 887, k, b, n);
      const along = 0.14 + (reach[k] - 0.2) * random(0) ** 1.4;
      const length = 0.05 + 0.08 * random(1);
      const width = 0.025 + 0.03 * random(2);
      const box = new THREE.BoxGeometry(width, length, width);
      // Along the spoke, turned about it at random, clinging to one side of the cable.
      box.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), spoke));
      box.applyQuaternion(new THREE.Quaternion().setFromAxisAngle(spoke, random(3) * 2 * Math.PI));
      const offset = side.clone().applyAxisAngle(spoke, random(4) * 2 * Math.PI).multiplyScalar(width * 0.6);
      box.translate(spoke.x * along + offset.x, spoke.y * along + offset.y, spoke.z * along + offset.z);
      add(box, BUILDING_COLOURS[Math.floor(random(5) * BUILDING_COLOURS.length)]);
    }
  });
  const city = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  return city;
}

/**
 * A cable from `from` to `to`: a strut without its end caps, which nothing could see and which would
 * double its triangles — and there are thousands of cities' worth.
 */
function cable(from: THREE.Vector3, to: THREE.Vector3, radius: number, segments: number): THREE.BufferGeometry {
  const span = new THREE.Vector3().subVectors(to, from);
  const cylinder = new THREE.CylinderGeometry(radius, radius, span.length(), segments, 1, true);
  cylinder.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), span.normalize()));
  cylinder.translate((from.x + to.x) / 2, (from.y + to.y) / 2, (from.z + to.z) / 2);
  return cylinder;
}

/** `geometry`, non-indexed and without uvs, all one vertex colour. */
function painted(geometry: THREE.BufferGeometry, colour: THREE.Color): THREE.BufferGeometry {
  const flat = toNonIndexed(geometry);
  const count = flat.getAttribute('position').count;
  const colours = new Float32Array(count * 3);
  for (let index = 0; index < count; index++) colour.toArray(colours, index * 3);
  flat.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  return flat;
}

// ---------------------------------------------------------------------------
// From afar: beacons
// ---------------------------------------------------------------------------

/** A city's beacon: its colour from afar, lit windows and sunlit cable together, and the fewest pixels it's drawn. */
const CITY_BEACON_COLOUR = new THREE.Color(0xf2d9a6);
const CITY_BEACON_MIN_PX = 1.5;

/**
 * Dots, each a quad turned to face the camera and `size` across (sphere radii) as the thing it stands
 * for is, but never under `minPx` — so a sun or a city stays a visible point from outside a sphere they'd
 * be far under a pixel in. A glow fades out softly from its middle and adds its light to what's behind;
 * a plain beacon is a solid dot, discarded from `maxPx` across, where the model it stands for takes over.
 */
function beacons(points: { position: THREE.Vector3; size: number; colour: THREE.Color }[], options: { glow: boolean; minPx: number; maxPx?: number }) {
  const positions: number[] = [];
  const corners: number[] = [];
  const sizes: number[] = [];
  const colours: number[] = [];
  const indices: number[] = [];
  points.forEach(({ position, size, colour }, k) => {
    for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      positions.push(position.x, position.y, position.z);
      corners.push(x, y);
      sizes.push(size);
      colours.push(colour.r, colour.g, colour.b);
    }
    indices.push(k * 4, k * 4 + 1, k * 4 + 2, k * 4, k * 4 + 2, k * 4 + 3);
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('beaconCorner', new THREE.Float32BufferAttribute(corners, 2));
  geometry.setAttribute('beaconSize', new THREE.Float32BufferAttribute(sizes, 1));
  geometry.setAttribute('beaconColour', new THREE.Float32BufferAttribute(colours, 3));
  geometry.setIndex(indices);

  const uniforms = {
    uHeightPx: { value: 1 },
    uAspect: { value: 1 },
    uWorldScale: { value: 1 },
    uMinPx: { value: options.minPx },
    uMaxPx: { value: options.maxPx ?? 1e9 },
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: BEACON_VERTEX_GLSL,
    fragmentShader: options.glow ? BEACON_GLOW_GLSL : BEACON_DOT_GLSL,
    transparent: options.glow,
    depthWrite: !options.glow,
    blending: options.glow ? THREE.AdditiveBlending : THREE.NormalBlending,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  return {
    mesh,
    update(view: { camera: THREE.PerspectiveCamera; heightPx: number }, worldScale: number) {
      uniforms.uHeightPx.value = view.heightPx;
      uniforms.uAspect.value = view.camera.aspect;
      uniforms.uWorldScale.value = worldScale;
    },
  };
}

/** The beacon's middle to clip space, then out to its corner on screen: its size in pixels, at least uMinPx. */
const BEACON_VERTEX_GLSL = /* glsl */ `
attribute vec2 beaconCorner;
attribute float beaconSize;
attribute vec3 beaconColour;
uniform float uHeightPx;
uniform float uAspect;
uniform float uWorldScale;
uniform float uMinPx;
varying vec2 vCorner;
varying vec3 vColour;
varying float vPx;
void main() {
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  vec4 clip = projectionMatrix * mvPosition;
  float px = beaconSize * uWorldScale * projectionMatrix[1][1] * uHeightPx * 0.5 / max(-mvPosition.z, 1e-12);
  vPx = px;
  vCorner = beaconCorner;
  vColour = beaconColour;
  vec2 offset = beaconCorner * max(px, uMinPx) / uHeightPx;
  offset.x /= uAspect;
  gl_Position = clip + vec4(offset * clip.w, 0.0, 0.0);
}
`;

const BEACON_GLOW_GLSL = /* glsl */ `
varying vec2 vCorner;
varying vec3 vColour;
varying float vPx;
void main() {
  float r2 = dot(vCorner, vCorner);
  if (r2 > 1.0) discard;
  // A bright core, and a halo falling away from it.
  float glow = exp(-r2 * 6.0) + 0.6 * exp(-r2 * 40.0);
  gl_FragColor = vec4(vColour * glow, 1.0);
  #include <colorspace_fragment>
}
`;

const BEACON_DOT_GLSL = /* glsl */ `
uniform float uMaxPx;
varying vec2 vCorner;
varying vec3 vColour;
varying float vPx;
void main() {
  if (vPx >= uMaxPx || dot(vCorner, vCorner) > 1.0) discard;
  gl_FragColor = vec4(vColour, 1.0);
  #include <colorspace_fragment>
}
`;
