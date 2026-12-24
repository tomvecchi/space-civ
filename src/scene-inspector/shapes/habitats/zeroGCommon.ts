import * as THREE from 'three';
import type { LandBiome } from './landscape';
import { hash } from './noise';

/**
 * What every part of a zero-g interior shares (zeroGInterior.ts): the uniforms its materials read, the
 * patch that lights them from the interior's own light source and hazes them through its air, and the
 * sizing every layout (zeroGLayouts.ts) draws its city to.
 *
 * Everything is in the sphere's own frame, radius 1.
 */

/** Where an interior's light comes from — which, with nothing to fall toward, is what "up" is. */
export type LightSource = 'core' | 'poles' | 'walls' | 'axis';
export const LIGHT_SOURCES: readonly LightSource[] = ['core', 'poles', 'walls', 'axis'];

/** The uniforms every interior material shares, one set per sphere — updated each frame by the interior. */
export interface ZeroGUniforms {
  /** The camera, in the sphere's frame — what the haze is measured from. */
  uZgCamera: { value: THREE.Vector3 };
  uZgTime: { value: number };
  /** LIGHT_SOURCES' index. */
  uZgLightKind: { value: number };
  uZgLightColour: { value: THREE.Color };
  /** How brightly the interior light lights what faces it, and how much reaches everything regardless. */
  uZgLight: { value: number };
  uZgAmbient: { value: number };
  uZgHazeColour: { value: THREE.Color };
  /** Haze per sphere radius of air looked through: its optical depth. */
  uZgHaze: { value: number };
  uZgWindowColour: { value: THREE.Color };
  /** What fraction of windows are lit. */
  uZgWindowLit: { value: number };
  /** The sphere's radius, m — what windows are sized against. */
  uZgMetresPerUnit: { value: number };
}

/** How far a drifting module wanders, sphere radii. */
const DRIFT = 0.0035;
/** A window cell, m — or a module's size over WINDOW_CELLS_PER_MODULE, if that's bigger, so a city drawn at district scale still reads as windows. */
const WINDOW_CELL_M = 5;
const WINDOW_CELLS_PER_MODULE = 24;
/** How finely a perforated surface's wells are spaced, per unit of direction. */
const WELL_FREQUENCY = 7;

export interface InteriorOptions {
  /** Lit windows over the surface, laid out on its own geometry (instanced modules: their own box or ball). */
  windows?: boolean;
  /** Each instance wanders slowly about its place — a lantern swarm's modules holding station. */
  drift?: boolean;
  /** Cut light wells through the surface, this fraction of it, about. */
  wells?: number;
}

const INTERIOR_VERTEX_DECLARATIONS = /* glsl */ `
uniform float uZgTime;
varying vec3 vZgPosition;
varying vec3 vZgNormal;
varying vec3 vZgLocal;
varying vec3 vZgLocalNormal;
varying float vZgScale;
flat varying float vZgInstance;
`;

const INTERIOR_FRAGMENT_DECLARATIONS = /* glsl */ `
uniform vec3 uZgCamera;
uniform float uZgTime;
uniform int uZgLightKind;
uniform vec3 uZgLightColour;
uniform float uZgLight;
uniform float uZgAmbient;
uniform vec3 uZgHazeColour;
uniform float uZgHaze;
uniform vec3 uZgWindowColour;
uniform float uZgWindowLit;
uniform float uZgMetresPerUnit;
varying vec3 vZgPosition;
varying vec3 vZgNormal;
varying vec3 vZgLocal;
varying vec3 vZgLocalNormal;
varying float vZgScale;
flat varying float vZgInstance;

uint zgMix(uint h, uint value) {
  h = (h ^ value) * 0x01000193u;
  h ^= h >> 15u;
  h *= 0x2c1b3c6du;
  h ^= h >> 12u;
  return h;
}
float zgHash(vec3 cell, uint salt) {
  uvec3 c = uvec3(ivec3(floor(cell)) + 1048576);
  return float(zgMix(zgMix(zgMix(zgMix(0x811c9dc5u, c.x), c.y), c.z), salt)) / 4294967296.0;
}
float zgNoise(vec3 q, uint salt) {
  vec3 i = floor(q);
  vec3 f = q - i;
  f = f * f * (3.0 - 2.0 * f);
  float x00 = mix(zgHash(i, salt), zgHash(i + vec3(1, 0, 0), salt), f.x);
  float x10 = mix(zgHash(i + vec3(0, 1, 0), salt), zgHash(i + vec3(1, 1, 0), salt), f.x);
  float x01 = mix(zgHash(i + vec3(0, 0, 1), salt), zgHash(i + vec3(1, 0, 1), salt), f.x);
  float x11 = mix(zgHash(i + vec3(0, 1, 1), salt), zgHash(i + vec3(1, 1, 1), salt), f.x);
  return mix(mix(x00, x10, f.y), mix(x01, x11, f.y), f.z);
}

/** Toward the interior's light from 'p', and how bright it is there. */
vec4 zgLight(vec3 p) {
  float r = length(p);
  if (uZgLightKind == 0) return vec4(r > 1.0e-5 ? -p / r : vec3(0.0, 1.0, 0.0), 1.0 / (0.5 + 2.0 * r * r));
  if (uZgLightKind == 1) return vec4(0.0, p.y >= 0.0 ? 1.0 : -1.0, 0.0, 0.6 + 0.6 * abs(p.y));
  if (uZgLightKind == 2) return vec4(r > 1.0e-5 ? p / r : vec3(0.0, 1.0, 0.0), 0.5 + 0.7 * r);
  vec2 across = p.xz;
  float d = length(across);
  return vec4(d > 1.0e-5 ? vec3(-across.x, 0.0, -across.y) / d : vec3(1.0, 0.0, 0.0), 1.0 / (0.6 + 1.5 * d * d));
}
`;

/**
 * Gives 'material' its part in a zero-g interior: lit by the interior's light source as well as the Sun
 * through the shell — brightest on what faces it, so the light reads as "up" — hazed by the air between
 * it and the camera, and, as asked, lit windows, drift, or light wells. Runs after the material's own
 * patch, if it has one (a landscape's), so composes with it. Materials with the same options share one
 * program. For MeshStandardMaterial and its kin: it needs their vertex normal and emissive term.
 */
export function withInterior<M extends THREE.Material>(material: M, uniforms: ZeroGUniforms, options: InteriorOptions = {}): M {
  const previous = material.onBeforeCompile;
  const previousKey = material.customProgramCacheKey();
  const { windows = false, drift = false, wells = 0 } = options;
  material.onBeforeCompile = (shader, renderer) => {
    previous.call(material, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    const drifting = drift
      ? `#ifdef USE_INSTANCING
\tfloat zgPhase = float(gl_InstanceID) * 2.399;
\ttransformed += vec3(sin(uZgTime * 0.11 + zgPhase), sin(uZgTime * 0.07 + zgPhase * 1.7), sin(uZgTime * 0.09 + zgPhase * 2.3)) * (${DRIFT} / length(instanceMatrix[0].xyz));
#endif`
      : '';
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\n${INTERIOR_VERTEX_DECLARATIONS}`).replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
${drifting}
\tvec4 zgPosition = vec4(transformed, 1.0);
\tvec3 zgNormal = objectNormal;
\tvZgScale = 1.0;
\tvZgInstance = 0.0;
#ifdef USE_INSTANCING
\tzgPosition = instanceMatrix * zgPosition;
\tzgNormal = mat3(instanceMatrix) * zgNormal;
\tvZgScale = length(instanceMatrix[0].xyz);
\tvZgInstance = float(gl_InstanceID);
#endif
\tvZgPosition = zgPosition.xyz;
\tvZgNormal = zgNormal;
\tvZgLocal = transformed;
\tvZgLocalNormal = objectNormal;`,
    );
    const windowsGlsl = windows
      ? `\t{
\t\tvec3 zgAxis = abs(vZgLocalNormal);
\t\tfloat zgModuleM = vZgScale * uZgMetresPerUnit;
\t\tvec2 zgFace = zgAxis.x > zgAxis.y && zgAxis.x > zgAxis.z ? vZgLocal.zy : (zgAxis.y > zgAxis.z ? vZgLocal.xz : vZgLocal.xy);
\t\tfloat zgFaceIndex = zgAxis.x > zgAxis.y && zgAxis.x > zgAxis.z ? 0.0 : (zgAxis.y > zgAxis.z ? 1.0 : 2.0);
\t\tvec2 zgM = zgFace * zgModuleM;
\t\tfloat zgCell = max(${WINDOW_CELL_M.toFixed(1)}, zgModuleM / ${WINDOW_CELLS_PER_MODULE.toFixed(1)});
\t\tvec2 zgGrid = zgM / vec2(zgCell, 0.8 * zgCell);
\t\tvec2 zgIn = fract(zgGrid);
\t\tfloat zgPane = step(0.2, zgIn.x) * step(zgIn.x, 0.8) * step(0.25, zgIn.y) * step(zgIn.y, 0.75);
\t\tfloat zgOn = step(zgHash(vec3(floor(zgGrid), zgFaceIndex + 3.0 * vZgInstance), 7u), uZgWindowLit);
\t\tvec2 zgFootprint = fwidth(zgGrid);
\t\tfloat zgDetail = 1.0 - smoothstep(0.25, 0.6, max(zgFootprint.x, zgFootprint.y));
\t\tzgGlow = uZgWindowColour * 1.3 * mix(0.36 * uZgWindowLit, zgPane * zgOn, zgDetail);
\t}`
      : '';
    const wellsGlsl =
      wells > 0
        ? `\tif (zgNoise(normalize(vZgPosition) * ${WELL_FREQUENCY.toFixed(1)} + vec3(length(vZgPosition) * 31.0), 13u) > ${(1 - wells * 0.55).toFixed(3)}) discard;`
        : '';
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${INTERIOR_FRAGMENT_DECLARATIONS}`)
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>\n${wellsGlsl}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n\tvec3 zgGlow = vec3(0.0);\n${windowsGlsl}`)
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
\t{
\t\tvec4 zgToLight = zgLight(vZgPosition);
\t\tvec3 zgN = normalize(vZgNormal) * (gl_FrontFacing ? 1.0 : -1.0);
\t\tfloat zgLit = max(dot(zgN, zgToLight.xyz), 0.0) * zgToLight.w;
\t\ttotalEmissiveRadiance += diffuseColor.rgb * uZgLightColour * (uZgAmbient + uZgLight * zgLit) + zgGlow;
\t}`,
      )
      .replace(
        '#include <fog_fragment>',
        `\t{
\t\t// The air looked through: the stretch of the line from the camera to here that's inside the sphere.
\t\tvec3 zgRay = vZgPosition - uZgCamera;
\t\tfloat zgLength = length(zgRay);
\t\tvec3 zgDirection = zgRay / max(zgLength, 1.0e-9);
\t\tfloat zgB = dot(uZgCamera, zgDirection);
\t\tfloat zgC = dot(uZgCamera, uZgCamera) - 1.0;
\t\tfloat zgDisc = zgB * zgB - zgC;
\t\tfloat zgInside = 0.0;
\t\tif (zgDisc > 0.0) zgInside = max(min(-zgB + sqrt(zgDisc), zgLength) - max(-zgB - sqrt(zgDisc), 0.0), 0.0);
\t\tgl_FragColor.rgb = mix(gl_FragColor.rgb, uZgHazeColour, 1.0 - exp(-uZgHaze * zgInside));
\t}
#include <fog_fragment>`,
      );
  };
  material.customProgramCacheKey = () => `${previousKey}|zero-g|${windows ? 'w' : ''}${drift ? 'd' : ''}${wells > 0 ? `p${wells}` : ''}`;
  return material;
}

// ---------------------------------------------------------------------------
// Sizing
// ---------------------------------------------------------------------------

/** How densely a zero-g city is built, residents per km² of floor — a dense city's, Manhattan's, about. */
export const URBAN_DENSITY_PER_KM2 = 30_000;
/** Floor to floor inside a module, m: what turns the floor its people need into the volume they fill. */
export const FLOOR_HEIGHT_M = 4;

/** The volume a sphere's city fills, sphere radii³: its people's floor at URBAN_DENSITY_PER_KM2, FLOOR_HEIGHT_M deep. */
export function builtVolume(population: number, radiusM: number): number {
  return ((population / URBAN_DENSITY_PER_KM2) * 1e6 * FLOOR_HEIGHT_M) / radiusM ** 3;
}

/**
 * How many modules of one kind a layout draws, and how big (as a size the caller's unit volume scales
 * with the cube of): as many at their real size (`preferred`, sphere radii) as fill `volume`, but never
 * smaller than `min` (a city of specks in a giant sphere is drawn at district scale instead), never more
 * than `maxCount` — past that, bigger, up to `max` — and never fewer than `minCount`, so even a sparse
 * sphere shows its city.
 */
export function moduleCount(
  volume: number,
  unitVolume: (size: number) => number,
  limits: { preferred: number; min: number; max: number; minCount: number; maxCount: number },
): { count: number; size: number } {
  let size = THREE.MathUtils.clamp(limits.preferred, limits.min, limits.max);
  let count = volume / unitVolume(size);
  if (count > limits.maxCount) {
    size = Math.min(limits.max, size * Math.cbrt(count / limits.maxCount));
    count = Math.min(limits.maxCount, volume / unitVolume(size));
  }
  return { count: Math.max(limits.minCount, Math.round(count)), size };
}

/** A seeded random in [0, 1), from the sphere's seed and a purpose's numbers. */
export function seeded(seed: number, ...values: number[]): number {
  return hash(seed, ...values);
}

/** A uniformly random direction. */
export function randomDirection(random: (n: number) => number, salt = 0): THREE.Vector3 {
  const z = 2 * random(salt) - 1;
  const azimuth = random(salt + 1) * 2 * Math.PI;
  const r = Math.sqrt(Math.max(0, 1 - z * z));
  return new THREE.Vector3(r * Math.cos(azimuth), z, r * Math.sin(azimuth));
}

/** A random point in a ball of `radius` about `centre`. */
export function randomInBall(random: (n: number) => number, radius: number, salt = 0, centre = new THREE.Vector3()): THREE.Vector3 {
  return randomDirection(random, salt).multiplyScalar(radius * Math.cbrt(random(salt + 2))).add(centre);
}

/** A palette's colour, picked by `t` in [0, 1). */
export function pick<T>(items: readonly T[], t: number): T {
  return items[Math.min(items.length - 1, Math.floor(t * items.length))];
}

// ---------------------------------------------------------------------------
// What a layout is given, and gives back
// ---------------------------------------------------------------------------

/** The parts of a climate (see zeroGInterior.ts's CLIMATES) a layout builds with. */
export interface ClimateLook {
  /** Module and structure colours. */
  modules: readonly number[];
  /** Bubble membranes'. */
  membranes: readonly number[];
  /** The land painted on any surface a layout lays city over. */
  biome: LandBiome;
  /** How much aquatic a climate is: water cells and globes. 0–1. */
  water: number;
  /** How much green: 0–1-ish, and above for a jungle. */
  gardens: number;
}

export interface LayoutKit {
  seed: number;
  radiusM: number;
  population: number;
  /** builtVolume: what the city fills, sphere radii³. */
  volume: number;
  uniforms: ZeroGUniforms;
  climate: ClimateLook;
  light: LightSource;
  frame: THREE.MeshStandardMaterial;
  envMap: THREE.Texture | null;
}

export interface Layout {
  group: THREE.Group;
  /** Free places in the air for the interior's floating gardens and water globes. */
  spots: THREE.Vector3[];
  /** Whether its middle is open — for a centrepiece, if the light isn't there already. */
  openCore: boolean;
}

/** One instance of an InstancedMesh: where, which way, how big, what colour. */
export interface Placement {
  position: THREE.Vector3;
  quaternion?: THREE.Quaternion;
  scale: THREE.Vector3 | number;
  colour?: THREE.ColorRepresentation;
}

/** An InstancedMesh of `geometry` at each placement. */
export function instanced(name: string, geometry: THREE.BufferGeometry, material: THREE.Material, placements: Placement[]): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geometry, material, Math.max(placements.length, 1));
  mesh.count = placements.length;
  mesh.name = name;
  const matrix = new THREE.Matrix4();
  const colour = new THREE.Color();
  const identity = new THREE.Quaternion();
  placements.forEach((placement, index) => {
    const scale = typeof placement.scale === 'number' ? new THREE.Vector3().setScalar(placement.scale) : placement.scale;
    mesh.setMatrixAt(index, matrix.compose(placement.position, placement.quaternion ?? identity, scale));
    if (placement.colour !== undefined) mesh.setColorAt(index, colour.set(placement.colour));
  });
  mesh.computeBoundingSphere();
  return mesh;
}

/** The turn carrying +Y onto `direction`. */
export function alongDirection(direction: THREE.Vector3): THREE.Quaternion {
  return new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.clone().normalize());
}

/** A lumpy ball of foliage, faceted, unit radius at most. */
export function gardenGeometry(seed: number): THREE.BufferGeometry {
  const geometry = new THREE.IcosahedronGeometry(1, 1);
  const positions = geometry.getAttribute('position');
  const point = new THREE.Vector3();
  for (let index = 0; index < positions.count; index++) {
    point.fromBufferAttribute(positions, index);
    const bump = 0.75 + 0.25 * hash(seed, 77, Math.round(point.x * 1000), Math.round(point.y * 1000), Math.round(point.z * 1000));
    point.multiplyScalar(bump);
    positions.setXYZ(index, point.x, point.y, point.z);
  }
  geometry.deleteAttribute('uv');
  geometry.computeVertexNormals();
  return geometry;
}

// ---------------------------------------------------------------------------
// Glass, and Savage's packing
// ---------------------------------------------------------------------------

/**
 * A glass shell's material: `colour`-tinted, `opacity` face-on, and up to `rim` more toward its outline —
 * a fresnel rim, as a glass globe shows its edges, which is what makes a shell read as a sphere through
 * whatever is in or behind it. The Millennial Sphere's own shell, its fractal compartments, and the
 * Virga sphere's.
 */
export function glassShellMaterial(opacity: number, rim: number, colour: THREE.ColorRepresentation, envMap: THREE.Texture | null): THREE.MeshStandardMaterial {
  const shell = new THREE.MeshStandardMaterial({
    color: colour,
    emissive: colour,
    emissiveIntensity: 0.08,
    metalness: 0.55,
    roughness: 0.15,
    transparent: true,
    opacity,
    depthWrite: false,
    envMap,
    envMapIntensity: 1.5,
  });
  const tint = new THREE.Color(colour);
  shell.onBeforeCompile = (shader) => {
    shader.uniforms.uShellRim = { value: rim };
    shader.uniforms.uShellTint = { value: tint };
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uShellRim;\nuniform vec3 uShellTint;')
      .replace(
        '#include <dithering_fragment>',
        `#include <dithering_fragment>
\t// Toward the outline the eye looks through more glass, at a grazing angle: more opaque, and brighter.
\tfloat shellRim = pow(1.0 - abs(dot(normalize(normal), normalize(vViewPosition))), 3.0);
\tgl_FragColor.rgb += uShellTint * shellRim * uShellRim * 0.6;
\tgl_FragColor.a = min(1.0, gl_FragColor.a + shellRim * uShellRim);`,
      );
  };
  shell.customProgramCacheKey = () => 'glass-shell';
  return shell;
}

export interface Compartment {
  centre: THREE.Vector3;
  radius: number;
}

/**
 * The 13 places of cuboctahedral packing in a unit sphere — the middle, and the twelve corners of a
 * cuboctahedron at two thirds of the radius — for spheres a third of its radius, each touching its
 * neighbours and the outer wall. Savage's division of the Millennial Sphere, and, applied again inside
 * each, its fractal.
 */
export function compartments(): Compartment[] {
  const corners: THREE.Vector3[] = [];
  for (const a of [-1, 1]) {
    for (const b of [-1, 1]) corners.push(new THREE.Vector3(a, b, 0), new THREE.Vector3(a, 0, b), new THREE.Vector3(0, a, b));
  }
  return [new THREE.Vector3(), ...corners.map((corner) => corner.normalize().multiplyScalar(2 / 3))].map((centre) => ({ centre, radius: 1 / 3 }));
}

/** The 13 compartments packed inside `parent` — compartments(), scaled and moved into it. */
export function subdivide(parent: Compartment): Compartment[] {
  return compartments().map(({ centre, radius }) => ({ centre: centre.multiplyScalar(parent.radius).add(parent.centre), radius: radius * parent.radius }));
}
