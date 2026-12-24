import * as THREE from 'three';
import { NOISE_GLSL } from './habitats/landscape';

/**
 * An asteroid's surface, painted per pixel onto whatever material its rock already wears: the cratered,
 * boulder-strewn regolith of a small body rather than a flat colour. Three things, all in the rock's own
 * frame so they turn with it:
 *
 * - **Craters**, at every scale from a fraction of the body down to a few pixels across, in octaves
 *   each half the size of the last. Each octave puts the same chance of a crater in each of its cells,
 *   and there are four times the cells each time down, which is the size–frequency distribution real
 *   cratered surfaces settle to (N(>D) ∝ D⁻²): many small craters, few large. Each is a dark floor
 *   inside a bright rim; a few are fresh, ringed by a bright halo of ejecta.
 * - **Boulders**, likewise in octaves but small ones only: specks a shade lighter or darker than the
 *   regolith round them. Thick on a small rubble pile — Bennu, Itokawa, Ryugu — and thinning out on
 *   larger bodies, whose gravity and older surfaces bury them.
 * - **Mottling**: patches of more and less space-weathered regolith.
 *
 * In the inspector the craters and boulders are **relief**: a height field — bowls, rims, domes — that
 * bends the lit normal (bump mapping, from the height's screen-space derivatives), so they cast sharp
 * shading as the mesh's own large craters do. On the map, drawn in AU, they're **colour** alone — dark
 * floors inside bright rims, specks for boulders — since its view-space positions are too coarse to take
 * a slope from heights of metres (see RockSurfaceOptions.relief). One program does both, switched by a
 * uniform.
 *
 * **Level of detail**: an octave is drawn only while its features are a few pixels or more across,
 * fading in as they reach that, so zooming in brings ever smaller craters into view, and none shimmer
 * below a pixel. Features are placed on a 3D lattice, and seen where the surface passes through them —
 * so a crater cut off-centre by the surface shows smaller, which is the variety of sizes a real surface
 * has anyway.
 */

export interface RockSurfaceOptions {
  /** The body's mean radius, km — what the features are proportioned to. */
  radiusKm: number;
  /** How many km one unit of the mesh's local position is: 1 for a mesh built in km, the radius for one built at unit radius. */
  kmPerUnit: number;
  seed: number;
  /**
   * Whether the craters and boulders are relief — a height field bending the lit normal, so they cast
   * sharp shading — or colour alone. Default true: the inspector's. The map's view of a body is drawn in
   * AU, where heights of metres are too fine for its 32-bit view-space positions, so it paints them only
   * (see setRockRelief).
   */
  relief?: boolean;
}

/** The largest crater octave's lattice cell, as a fraction of the body's radius. */
const LARGEST_CRATER_CELL = 0.5;
/** Crater octaves at most — the smallest a 2⁻¹¹ of the body: a few metres on a ten-kilometre rock. */
const CRATER_OCTAVES = 12;
/** The largest boulder octave's cell, km — boulders tens of metres across, the size of Bennu's biggest. */
const LARGEST_BOULDER_CELL_KM = 0.08;
const BOULDER_OCTAVES = 5;
/** A body this size or smaller (diameter, km) is boulders all over; by BOULDER_SPARSE_DIAMETER_KM they're down to a sprinkling. */
const BOULDER_DENSE_DIAMETER_KM = 5;
const BOULDER_SPARSE_DIAMETER_KM = 60;

const ROCK_SURFACE_GLSL = /* glsl */ `
varying vec3 vRegolithPosition;
varying float vRegolithScale;
uniform float uRegolithRelief;
uniform float uRegolithRadiusKm;
uniform float uRegolithKmPerUnit;
uniform float uRegolithBoulders;
uniform uint uRegolithSeed;

${NOISE_GLSL}

/** A hash of a lattice cell, which may be negative — offset into the unsigned range first. */
float regolithHash(vec3 cell, uint salt) {
  uvec3 c = uvec3(ivec3(cell) + 65536);
  return landHash(c.x, c.y, c.z, salt);
}

/** 3D value noise, in [0, 1). */
float regolithNoise(vec3 q, uint salt) {
  vec3 i = floor(q);
  vec3 f = q - i;
  f = f * f * (3.0 - 2.0 * f);
  float x00 = mix(regolithHash(i, salt), regolithHash(i + vec3(1, 0, 0), salt), f.x);
  float x10 = mix(regolithHash(i + vec3(0, 1, 0), salt), regolithHash(i + vec3(1, 1, 0), salt), f.x);
  float x01 = mix(regolithHash(i + vec3(0, 0, 1), salt), regolithHash(i + vec3(1, 0, 1), salt), f.x);
  float x11 = mix(regolithHash(i + vec3(0, 1, 1), salt), regolithHash(i + vec3(1, 1, 1), salt), f.x);
  return mix(mix(x00, x10, f.y), mix(x01, x11, f.y), f.z);
}

/**
 * How much of an octave whose features are 'featureKm' across to draw, at 'kmPerPixel' — none below a
 * couple of pixels, or a few in relief, where a feature has to be big enough to shade.
 */
float regolithDetail(float featureKm, float kmPerPixel) {
  return smoothstep(mix(2.0, 3.0, uRegolithRelief), mix(6.0, 8.0, uRegolithRelief), featureKm / kmPerPixel);
}

/**
 * The regolith at 'posKm': its height, km, above the mesh's surface (relief only), and how much lighter
 * or darker than the rock's own colour it is there.
 *
 * Each octave's features sit one to a lattice cell, jittered about its middle and never reaching more
 * than half a cell from it — so the eight cells round the nearest lattice corner are all that can touch
 * a point.
 */
vec2 regolithSurface(vec3 posKm, float kmPerPixel) {
  uint seed = uRegolithSeed;
  float relief = uRegolithRelief;
  float height = 0.0;

  // Mottling: weathered and fresher patches, at a third and a tenth of the body.
  vec3 q = posKm / uRegolithRadiusKm;
  float albedo = mix(0.86, 0.88, relief) + mix(0.18, 0.16, relief) * regolithNoise(q * 3.0, seed + 1u) + mix(0.1, 0.08, relief) * regolithNoise(q * 10.0, seed + 2u);

  float cellKm = ${LARGEST_CRATER_CELL} * uRegolithRadiusKm;
  for (int octave = 0; octave < ${CRATER_OCTAVES}; octave++) {
    // Craters 0.24–0.5 of a cell across: the octave fades in on its typical one.
    float detail = regolithDetail(0.37 * cellKm, kmPerPixel);
    if (detail <= 0.0) break;
    uint salt = seed + 101u + uint(octave) * 7u;
    vec3 corner = floor(posKm / cellKm - 0.5);
    for (int k = 0; k < 8; k++) {
      vec3 cell = corner + vec3(float(k & 1), float((k >> 1) & 1), float((k >> 2) & 1));
      float presence = regolithHash(cell, salt);
      if (presence > 0.75) continue;
      vec3 jitter = vec3(regolithHash(cell, salt + 1u), regolithHash(cell, salt + 2u), regolithHash(cell, salt + 3u)) - 0.5;
      vec3 centreKm = (cell + 0.5 + 0.3 * jitter) * cellKm;
      // Reaching out 1.4 radii (its rim's foot, a fresh crater's halo): within half a cell of the centre's own jitter room (see above).
      float radiusKm = cellKm * (0.12 + 0.13 * regolithHash(cell, salt + 4u));
      float s = length(posKm - centreKm) / radiusKm;
      if (s > 1.4) continue;
      float fresh = presence < 0.06 ? 1.0 : 0.0;
      float fromRim = (s - 1.0) / 0.12;
      float rim = exp(-fromRim * fromRim);
      // In relief: a bowl a fifth as deep as it is wide in radius, and a raised rim round it, shaded by
      // the light; its colour only a weathered floor, or a fresh one's bright ejecta.
      float bowl = s < 1.0 ? 0.2 * radiusKm * (s * s - 1.0) : 0.0;
      float rimFromCrest = (s - 1.0) / 0.22;
      height += detail * (bowl + 0.06 * radiusKm * exp(-rimFromCrest * rimFromCrest));
      float shaded = fresh * 0.22 * (1.0 - smoothstep(0.7, 1.4, s)) - (1.0 - fresh) * 0.06 * (1.0 - smoothstep(0.6, 1.0, s));
      // In colour alone: a floor darkened in shadow and weathering, inside a bright rim — or, for a few
      // fresh ones, a floor of exposed bright rock and a halo of ejecta round it.
      float floorShade = 1.0 - smoothstep(0.75, 0.95, s);
      float halo = 1.0 - smoothstep(1.0, 1.4, s);
      float painted = mix(0.12 * rim - 0.14 * floorShade, 0.18 * floorShade + 0.2 * halo, fresh);
      albedo *= 1.0 + detail * mix(painted, shaded, relief);
    }
    cellKm *= 0.5;
  }

  cellKm = min(${LARGEST_BOULDER_CELL_KM}, 0.05 * uRegolithRadiusKm);
  for (int octave = 0; octave < ${BOULDER_OCTAVES}; octave++) {
    float detail = regolithDetail(0.4 * cellKm, kmPerPixel) * uRegolithBoulders;
    if (detail <= 0.0) break;
    uint salt = seed + 211u + uint(octave) * 7u;
    vec3 corner = floor(posKm / cellKm - 0.5);
    for (int k = 0; k < 8; k++) {
      vec3 cell = corner + vec3(float(k & 1), float((k >> 1) & 1), float((k >> 2) & 1));
      float presence = regolithHash(cell, salt);
      if (presence > 0.55) continue;
      vec3 jitter = vec3(regolithHash(cell, salt + 1u), regolithHash(cell, salt + 2u), regolithHash(cell, salt + 3u)) - 0.5;
      vec3 centreKm = (cell + 0.5 + 0.4 * jitter) * cellKm;
      float radiusKm = cellKm * (0.12 + 0.18 * regolithHash(cell, salt + 4u));
      float s = length(posKm - centreKm) / radiusKm;
      if (s > 1.0) continue;
      // A dome in relief, or a speck with a softened edge in colour — either a shade lighter or darker than the ground.
      height += detail * 0.7 * radiusKm * sqrt(1.0 - s * s);
      float tint = regolithHash(cell, salt + 5u) - 0.5;
      albedo *= 1.0 + detail * mix(0.4 * tint * (1.0 - smoothstep(0.7, 1.0, s)), 0.3 * tint, relief);
    }
    cellKm *= 0.5;
  }
  return vec2(relief * height, albedo);
}

/** The normal bent by a height field's screen-space slope — three.js's bump mapping, for a height given per pixel rather than read from a texture. */
vec3 regolithNormal(vec3 surfacePosition, vec3 surfaceNormal, vec2 dHdxy, float faceDirection) {
  vec3 sigmaX = dFdx(surfacePosition);
  vec3 sigmaY = dFdy(surfacePosition);
  vec3 r1 = cross(sigmaY, surfaceNormal);
  vec3 r2 = cross(surfaceNormal, sigmaX);
  float determinant = dot(sigmaX, r1) * faceDirection;
  vec3 gradient = sign(determinant) * (dHdxy.x * r1 + dHdxy.y * r2);
  return normalize(abs(determinant) * surfaceNormal - gradient);
}
`;

/** How strewn with boulders a body this size is, 0–1 — see BOULDER_DENSE_DIAMETER_KM. */
export function boulderCover(radiusKm: number): number {
  const diameterKm = 2 * radiusKm;
  const t = THREE.MathUtils.clamp(
    Math.log(diameterKm / BOULDER_DENSE_DIAMETER_KM) / Math.log(BOULDER_SPARSE_DIAMETER_KM / BOULDER_DENSE_DIAMETER_KM),
    0,
    1,
  );
  return 1 - 0.85 * t;
}

interface RockSurfaceUniforms {
  uRegolithRelief: { value: number };
  uRegolithRadiusKm: { value: number };
  uRegolithKmPerUnit: { value: number };
  uRegolithBoulders: { value: number };
  uRegolithSeed: { value: number };
}

/** Each patched material's uniforms, so setRockSurface can point it at another body. */
const SURFACE_UNIFORMS = new WeakMap<THREE.Material, RockSurfaceUniforms>();

/**
 * Gives 'material' — a rock's MeshStandardMaterial — the regolith colouring, on top of whatever it
 * already does (a terrarium's portals, a cave system's wells): its own onBeforeCompile runs first.
 * Every rock sharing the original's patches shares one compiled program; only the uniforms differ.
 */
export function withRockSurface<M extends THREE.MeshStandardMaterial>(material: M, options: RockSurfaceOptions): M {
  const uniforms: RockSurfaceUniforms = {
    uRegolithRelief: { value: 1 },
    uRegolithRadiusKm: { value: 1 },
    uRegolithKmPerUnit: { value: 1 },
    uRegolithBoulders: { value: 1 },
    uRegolithSeed: { value: 0 },
  };
  SURFACE_UNIFORMS.set(material, uniforms);
  setRockSurface(material, options);
  const previous = material.onBeforeCompile;
  const previousKey = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, renderer) => {
    previous.call(material, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRegolithPosition;\nvarying float vRegolithScale;')
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\n\tvRegolithPosition = position;\n\tvRegolithScale = length((modelMatrix * vec4(1.0, 0.0, 0.0, 0.0)).xyz);',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${ROCK_SURFACE_GLSL}`)
      .replace(
        '#include <color_fragment>',
        [
          '#include <color_fragment>',
          '\tvec3 regolithKm = vRegolithPosition * uRegolithKmPerUnit;',
          '\tfloat regolithKmPerPixel = max(max(length(dFdx(regolithKm)), length(dFdy(regolithKm))), 1.0e-9);',
          '\tvec2 regolith = regolithSurface(regolithKm, regolithKmPerPixel);',
          '\tdiffuseColor.rgb *= regolith.y;',
          // The height, in the scene's units — what the view-space position is measured in.
          '\tfloat regolithHeight = regolith.x / uRegolithKmPerUnit * vRegolithScale;',
        ].join('\n'),
      )
      .replace(
        '#include <normal_fragment_maps>',
        [
          '#include <normal_fragment_maps>',
          '\tvec3 regolithBent = regolithNormal(-vViewPosition, normal, vec2(dFdx(regolithHeight), dFdy(regolithHeight)), faceDirection);',
          '\tif (uRegolithRelief > 0.5) normal = regolithBent;',
        ].join('\n'),
      );
  };
  material.customProgramCacheKey = () => `${previousKey}|rock-surface`;
  return material;
}

/** Points a material withRockSurface patched at another body — for one material reused from body to body, as the map's selected body is. */
export function setRockSurface(material: THREE.Material, options: RockSurfaceOptions): void {
  const uniforms = SURFACE_UNIFORMS.get(material);
  if (!uniforms) return;
  uniforms.uRegolithRelief.value = options.relief === false ? 0 : 1;
  uniforms.uRegolithRadiusKm.value = options.radiusKm;
  uniforms.uRegolithKmPerUnit.value = options.kmPerUnit;
  uniforms.uRegolithBoulders.value = boulderCover(options.radiusKm);
  uniforms.uRegolithSeed.value = options.seed >>> 0;
}

/** Turns relief (see RockSurfaceOptions.relief) on or off for every rock surface under 'root' — a habitat model's host rock, drawn on the map. */
export function setRockRelief(root: THREE.Object3D, relief: boolean): void {
  root.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
      const uniforms = SURFACE_UNIFORMS.get(material);
      if (uniforms) uniforms.uRegolithRelief.value = relief ? 1 : 0;
    }
  });
}

/** The seed a natural body's regolith takes, from its id — the same in every view of it. */
export function regolithSeed(id: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 0x01000193);
  return h >>> 0;
}
