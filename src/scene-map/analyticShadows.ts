import * as THREE from 'three';
import { AU_KM } from '../orbital-mechanics/coordinates';

/**
 * The shadows between a ringed planet and its rings — the planet's across the rings, the rings' across
 * the planet — worked out **per pixel** in each material's shader. They used to be baked into vertex
 * colours, each vertex either in shadow or out, which drew every shadow's edge as a sawtooth along the
 * triangles.
 *
 * The Sun is far enough off for its rays to be parallel, so both are exact geometry: the planet's shadow
 * is a cylinder of its radius, a ring's a slab of annulus swept along the Sun's direction. Each is worked
 * in its own mesh's frame and measured in planet radii, so the numbers stay small and precise whatever
 * the scene's scale (the map's is AU). An edge is softened over the real penumbra — the Sun's angular
 * radius times how far the shadow has travelled from what casts it — and never less than a pixel, so
 * it's smooth at any zoom. Only ever set up once per material: the app's epoch, and so every shadow, is
 * fixed.
 */

/**
 * How much a fully shadowed point is darkened — a multiplier on its colour — not fully black, since a
 * real ring/planet shadow isn't perfectly opaque either (some light scatters in), and a hard black
 * patch reads as a rendering glitch rather than a shadow. A ring's own shadow is scaled by how opaque
 * the ring is.
 */
export const SHADOW_DARKEN_FACTOR = 0.2;

/** The Sun's radius, AU — its angular radius from a body `a` AU out is this over `a`, which sets how soft a shadow's edge is. */
const SUN_RADIUS_AU = 696_000 / AU_KM;

/** The Sun's angular radius, radians, from `distanceAU` out. */
export function sunAngularRadius(distanceAU: number): number {
  return SUN_RADIUS_AU / distanceAU;
}

/**
 * The planet's shadow across its ring, added to the ring's material. `sunLocal` is toward the Sun in the
 * ring mesh's own frame — where the planet is at the origin — and `planetRadius` is in that frame's
 * units. A point is in it if it lies on the far side from the Sun and within one radius of the axis
 * through the planet's centre.
 */
export function addPlanetShadow(material: THREE.MeshStandardMaterial, sunLocal: THREE.Vector3, planetRadius: number, sunAngle: number): void {
  const uniforms = {
    uShadowSun: { value: sunLocal.clone().normalize() },
    uShadowPlanetRadius: { value: planetRadius },
    uShadowSunAngle: { value: sunAngle },
  };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vShadowLocal;\nuniform float uShadowPlanetRadius;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvShadowLocal = position / uShadowPlanetRadius;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vShadowLocal;\nuniform vec3 uShadowSun;\nuniform float uShadowSunAngle;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
\t{
\t\tfloat along = dot(vShadowLocal, uShadowSun);
\t\t// From the shadow's axis, in planet radii.
\t\tfloat off = sqrt(max(dot(vShadowLocal, vShadowLocal) - along * along, 0.0));
\t\tfloat soft = max(-along * uShadowSunAngle, fwidth(off));
\t\tfloat shadow = along < 0.0 ? 1.0 - smoothstep(1.0 - soft, 1.0 + soft, off) : 0.0;
\t\tdiffuseColor.rgb *= mix(1.0, ${SHADOW_DARKEN_FACTOR.toFixed(2)}, shadow);
\t}`,
      );
  };
  material.customProgramCacheKey = () => 'ring-planet-shadow';
}

/** A ring, as its shadow needs it: inner and outer radius, in planet radii, and how opaque it is. */
export interface RingShadowCaster {
  inner: number;
  outer: number;
  opacity: number;
}

/** At most this many rings cast on one planet. */
export const MAX_RING_SHADOWS = 4;

/**
 * The rings' shadow across their planet, added to the planet's material. The planet's mesh is a unit
 * sphere, so its own frame is already in planet radii; `sunLocal` and `ringNormalLocal` are in it. A
 * point on the surface is in a ring's shadow if the ray from it toward the Sun crosses the ring plane
 * between the ring's inner and outer radius — darkened as far as that ring is opaque, the darkest ring
 * winning where two would overlap.
 */
export function addRingShadow(
  material: THREE.MeshStandardMaterial,
  rings: RingShadowCaster[],
  sunLocal: THREE.Vector3,
  ringNormalLocal: THREE.Vector3,
  sunAngle: number,
): void {
  const casters = rings.slice(0, MAX_RING_SHADOWS);
  const uniforms = {
    uRingSun: { value: sunLocal.clone().normalize() },
    uRingNormal: { value: ringNormalLocal.clone().normalize() },
    uRingSunAngle: { value: sunAngle },
    uRingCount: { value: casters.length },
    uRings: {
      value: Array.from({ length: MAX_RING_SHADOWS }, (_, k) => {
        const ring = casters[k];
        return ring ? new THREE.Vector3(ring.inner, ring.outer, ring.opacity) : new THREE.Vector3();
      }),
    },
  };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRingShadowLocal;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvRingShadowLocal = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vRingShadowLocal;
uniform vec3 uRingSun;
uniform vec3 uRingNormal;
uniform float uRingSunAngle;
uniform int uRingCount;
uniform vec3 uRings[${MAX_RING_SHADOWS}];`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
\t{
\t\tfloat towardPlane = dot(uRingSun, uRingNormal);
\t\tfloat shadow = 0.0;
\t\tif (abs(towardPlane) > 1.0e-6) {
\t\t\t// How far toward the Sun the ring plane is, in planet radii, and where the ray crosses it.
\t\t\tfloat t = -dot(vRingShadowLocal, uRingNormal) / towardPlane;
\t\t\tfloat r = length(vRingShadowLocal + t * uRingSun);
\t\t\tfloat soft = max(t * uRingSunAngle, fwidth(r));
\t\t\tfor (int k = 0; k < ${MAX_RING_SHADOWS}; k++) {
\t\t\t\tif (k >= uRingCount || t <= 0.0) break;
\t\t\t\tfloat inside = smoothstep(uRings[k].x - soft, uRings[k].x + soft, r) * (1.0 - smoothstep(uRings[k].y - soft, uRings[k].y + soft, r));
\t\t\t\tshadow = max(shadow, inside * uRings[k].z);
\t\t\t}
\t\t}
\t\tdiffuseColor.rgb *= mix(1.0, ${SHADOW_DARKEN_FACTOR.toFixed(2)}, shadow);
\t}`,
      );
  };
  material.customProgramCacheKey = () => `planet-ring-shadow`;
}
