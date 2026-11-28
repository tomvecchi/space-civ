import * as THREE from 'three';
import { NOISE_GLSL } from './landscape';

/**
 * The fine detail of a habitat's outer shell, painted per pixel over its plating (hullPlating's per-quad
 * shades, which are the coarsest level): the greebling that says "built thing" up close.
 *
 * - **Sections** (SECTION_M): the big structural bays, each a shade of its own, with heavy seams.
 * - **Conduits**: pipe runs along each section, with a highlight down their middle and brackets at
 *   intervals.
 * - **Panels** (PANEL_M), staggered row to row, with fine seams and a little tone each.
 * - **Greebles**, one or none to a panel: hatches, vent grilles, and dish and antenna mounts with a
 *   red beacon at the tip.
 * - **Lights**: scattered work lamps, and blinking red and green navigation lights at the corners of
 *   the sections — by their own light, so they show on the shell's night side.
 *
 * **Everything is a fixed size on the ground**, in metres, as the landscapes' features are (see
 * landscape.ts): a small habitat shows its panels from a few kilometres off, a megastructure only from
 * metres. Laid out on `surfaceUV` — distance along the shell's two directions, which gridSurface works
 * out for every plated surface — scaled to metres by setHullDetail.
 *
 * **Level of detail**, likewise: each level is drawn only while its features are a couple of pixels or
 * more across, fading in as they reach that, and a line narrower than a pixel is drawn a pixel wide but
 * proportionally fainter — so the shell refines as the camera closes in, and nothing shimmers.
 */

/** A structural section, m along and across: the coarsest level, and where the conduits and nav lights go. */
const SECTION_M = [240, 120] as const;
/** A panel, m along and across. */
const PANEL_M = [12, 6] as const;
/** The spacing of a conduit's brackets, m. */
const BRACKET_SPACING_M = 8;
/** A navigation light's blink period, s. */
const BLINK_PERIOD_S = 1.6;

const HULL_DETAIL_VERTEX = /* glsl */ `
attribute vec3 surfaceUV;
varying vec3 vHullSurface;
`;

const HULL_DETAIL_GLSL = /* glsl */ `
varying vec3 vHullSurface;
uniform float uHullMetresPerUnit;
uniform float uHullTime;

${NOISE_GLSL}

float hullHash(vec2 cell, uint salt) {
  uvec2 c = uvec2(ivec2(cell) + 1048576);
  return landHash(c.x, c.y, salt);
}

/** How much of a feature 'sizeM' across to draw, at 'metresPerPixel': none below a couple of pixels. */
float hullFade(float sizeM, float metresPerPixel) {
  return smoothstep(1.5, 4.0, sizeM / metresPerPixel);
}

/**
 * How much of a line 'halfWidthM' either side of its centre covers a point 'distanceM' from it:
 * antialiased over a pixel, and, below a pixel wide, drawn a pixel wide but that much fainter.
 */
float hullLine(float distanceM, float halfWidthM, float metresPerPixel) {
  float halfPixel = 0.5 * metresPerPixel;
  float w = max(halfWidthM, halfPixel);
  float cover = 1.0 - smoothstep(w - halfPixel, w + halfPixel, distanceM);
  return cover * min(1.0, halfWidthM / halfPixel);
}

/** Distance, m, from 'x' to the nearest multiple of 'periodM'. */
float hullGrid(float x, float periodM) {
  return abs(fract(x / periodM + 0.5) - 0.5) * periodM;
}

/** Inside a 'halfSize' rectangle about the origin, softened over a pixel. */
float hullBox(vec2 p, vec2 halfSize, float metresPerPixel) {
  vec2 outside = abs(p) - halfSize;
  return 1.0 - smoothstep(-0.5 * metresPerPixel, 0.5 * metresPerPixel, max(outside.x, outside.y));
}

/** The shell's detail at 'm', metres along and across it: how much lighter or darker than its plating it is ('tone'), and any light of its own ('glow'). */
void hullDetail(vec2 m, float mpp, out float tone, out vec3 glow) {
  tone = 1.0;
  glow = vec3(0.0);
  float blink = step(0.8, fract(uHullTime / ${BLINK_PERIOD_S.toFixed(1)}));

  // Sections: a shade each, and heavy seams.
  vec2 sectionM = vec2(${SECTION_M[0].toFixed(1)}, ${SECTION_M[1].toFixed(1)});
  vec2 section = floor(m / sectionM);
  vec2 inSection = m - section * sectionM;
  float sections = hullFade(sectionM.y, mpp);
  tone *= mix(1.0, 0.93 + 0.14 * hullHash(section, 1u), sections);
  float toEdge = min(min(inSection.x, sectionM.x - inSection.x), min(inSection.y, sectionM.y - inSection.y));
  tone *= 1.0 - 0.3 * hullLine(toEdge, 0.8, mpp);
  // Navigation lights at each section's corner, red and green alternately along the shell.
  vec3 nav = mod(section.x, 2.0) < 0.5 ? vec3(1.0, 0.12, 0.08) : vec3(0.1, 1.0, 0.25);
  float phase = hullHash(section, 2u) < 0.5 ? blink : step(0.8, fract(uHullTime / ${BLINK_PERIOD_S.toFixed(1)} + 0.5));
  glow += 2.5 * nav * phase * hullLine(length(inSection - vec2(3.0)), 0.5, mpp) * hullFade(4.0, mpp);

  // Conduits along each section: up to three, each lighter down its middle, darker at its edges.
  for (int k = 0; k < 3; k++) {
    uint salt = 11u + uint(k) * 3u;
    if (hullHash(section, salt) > 0.55) continue;
    float y = (0.1 + 0.8 * hullHash(section, salt + 1u)) * sectionM.y;
    float halfWidthM = 0.4 + 0.5 * hullHash(section, salt + 2u);
    float d = abs(inSection.y - y);
    float pipe = hullLine(d, halfWidthM, mpp);
    if (pipe <= 0.0) continue;
    float highlight = hullLine(d, 0.3 * halfWidthM, mpp);
    float bracket = hullLine(hullGrid(m.x, ${BRACKET_SPACING_M.toFixed(1)}), 0.25, mpp);
    tone *= 1.0 - 0.28 * pipe + 0.3 * highlight - 0.35 * pipe * bracket;
  }

  // Panels, staggered row to row: a little tone each, and fine seams.
  float panels = hullFade(${PANEL_M[1].toFixed(1)}, mpp);
  if (panels <= 0.0) return;
  vec2 panelM = vec2(${PANEL_M[0].toFixed(1)}, ${PANEL_M[1].toFixed(1)});
  float row = floor(m.y / panelM.y);
  float x = m.x + mod(row, 2.0) * 0.5 * panelM.x;
  vec2 panel = vec2(floor(x / panelM.x), row);
  vec2 local = vec2(x, m.y) - panel * panelM - 0.5 * panelM;
  tone *= mix(1.0, 0.95 + 0.1 * hullHash(panel, 3u), panels);
  tone *= 1.0 - 0.2 * hullLine(min(hullGrid(x, panelM.x), hullGrid(m.y, panelM.y)), 0.12, mpp);

  // Greebles, one or none to a panel.
  float greebles = hullFade(2.0, mpp);
  float kind = hullHash(panel, 4u);
  vec2 offset = (vec2(hullHash(panel, 5u), hullHash(panel, 6u)) - 0.5) * vec2(4.0, 1.5);
  if (kind < 0.16) {
    // A hatch: an inset rectangle, darker, with a lighter frame.
    vec2 halfSize = vec2(1.5 + 1.5 * hullHash(panel, 7u), 1.0 + 0.8 * hullHash(panel, 8u));
    float inside = hullBox(local - offset, halfSize, mpp);
    float frame = inside - hullBox(local - offset, halfSize - 0.2, mpp);
    tone *= 1.0 + greebles * (-0.22 * inside + 0.35 * frame);
  } else if (kind < 0.28) {
    // A vent grille: slats across a dark rectangle.
    float inside = hullBox(local - offset, vec2(2.0, 1.0), mpp);
    float slats = hullLine(hullGrid(local.x - offset.x, 0.45), 0.1, mpp);
    tone *= 1.0 - greebles * inside * (0.15 + 0.35 * slats);
  } else if (kind < 0.34) {
    // A dish or antenna mount: a bright disc, a dark ring round it, and a beacon at its centre.
    float r = length(local - offset);
    float disc = 1.0 - smoothstep(1.2 - 0.5 * mpp, 1.2 + 0.5 * mpp, r);
    float ring = hullLine(abs(r - 1.3), 0.12, mpp);
    tone *= 1.0 + greebles * (0.25 * disc - 0.4 * ring);
    glow += 2.0 * vec3(1.0, 0.1, 0.06) * blink * hullLine(r, 0.18, mpp) * greebles;
  }
  // Work lamps, a few panels in twenty: warm points by their own light.
  if (hullHash(panel, 9u) < 0.05) {
    vec2 lamp = (vec2(hullHash(panel, 10u), hullHash(panel, 11u)) - 0.5) * (panelM - 1.0);
    glow += 1.6 * vec3(1.0, 0.82, 0.55) * hullLine(length(local - lamp), 0.3, mpp) * hullFade(1.0, mpp);
  }
}
`;

interface HullDetailUniforms {
  uHullMetresPerUnit: { value: number };
  uHullTime: { value: number };
}

const DETAIL_UNIFORMS = new WeakMap<THREE.Material, HullDetailUniforms>();

/**
 * Gives a hull material its shell detail, on top of its plating. Its scale starts at a metre a unit;
 * the model sets the real one with setHullDetail once it knows it (finishModel does, for every model).
 * A mesh without `surfaceUV` — a hull part that isn't a gridSurface — just shows its plating.
 */
export function withHullDetail<M extends THREE.MeshStandardMaterial>(material: M): M {
  const uniforms: HullDetailUniforms = { uHullMetresPerUnit: { value: 1 }, uHullTime: { value: 0 } };
  DETAIL_UNIFORMS.set(material, uniforms);
  const previous = material.onBeforeCompile;
  const previousKey = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, renderer) => {
    previous.call(material, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${HULL_DETAIL_VERTEX}`)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvHullSurface = surfaceUV;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${HULL_DETAIL_GLSL}`)
      .replace(
        '#include <color_fragment>',
        [
          '#include <color_fragment>',
          '\tvec3 hullGlow = vec3(0.0);',
          '\tif (vHullSurface.z > 0.5) {',
          '\t\tvec2 hullM = vHullSurface.xy * uHullMetresPerUnit;',
          '\t\tvec2 hullFootprint = fwidth(hullM);',
          '\t\tfloat hullTone;',
          '\t\thullDetail(hullM, max(max(hullFootprint.x, hullFootprint.y), 1.0e-6), hullTone, hullGlow);',
          '\t\tdiffuseColor.rgb *= hullTone;',
          '\t}',
        ].join('\n'),
      )
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n\ttotalEmissiveRadiance += hullGlow;');
  };
  material.customProgramCacheKey = () => `${previousKey}|hull-detail`;
  return material;
}

/** Sets a hull-detailed material's scale — metres per unit of its mesh's `surfaceUV` — and the time its lights blink by. Does nothing to any other material. */
export function setHullDetail(material: THREE.Material, settings: { metresPerUnit?: number; elapsedS?: number }): void {
  const uniforms = DETAIL_UNIFORMS.get(material);
  if (!uniforms) return;
  if (settings.metresPerUnit !== undefined) uniforms.uHullMetresPerUnit.value = settings.metresPerUnit;
  if (settings.elapsedS !== undefined) uniforms.uHullTime.value = settings.elapsedS;
}

// ---------------------------------------------------------------------------
// Artificial sky
// ---------------------------------------------------------------------------

/** Lattice spacing of the sky's clouds, m: cumulus a few hundred metres across, broken up by its finer octaves. */
const SKY_CLOUD_SPACING_M = 600;
/** How fast the clouds drift across the sky, m/s — a light breeze. */
const SKY_CLOUD_DRIFT_M_PER_S = 6;

const SKY_VERTEX = /* glsl */ `
varying vec3 vSkyPosition;
`;

const SKY_GLSL = /* glsl */ `
varying vec3 vSkyPosition;
uniform float uHullMetresPerUnit;
uniform float uHullTime;

${NOISE_GLSL}

float skyHash(vec3 cell, uint salt) {
  uvec3 c = uvec3(ivec3(cell) + 1048576);
  return landHash(c.x, c.y, c.z, salt);
}

float skyNoise(vec3 q, uint salt) {
  vec3 i = floor(q);
  vec3 f = q - i;
  f = f * f * (3.0 - 2.0 * f);
  float x00 = mix(skyHash(i, salt), skyHash(i + vec3(1, 0, 0), salt), f.x);
  float x10 = mix(skyHash(i + vec3(0, 1, 0), salt), skyHash(i + vec3(1, 1, 0), salt), f.x);
  float x01 = mix(skyHash(i + vec3(0, 0, 1), salt), skyHash(i + vec3(1, 0, 1), salt), f.x);
  float x11 = mix(skyHash(i + vec3(0, 1, 1), salt), skyHash(i + vec3(1, 1, 1), salt), f.x);
  return mix(mix(x00, x10, f.y), mix(x01, x11, f.y), f.z);
}

/**
 * Cloud cover at 'm' (metres, in the sky's own frame), 0 clear to 1 thick: fractal noise, its octaves
 * each drawn only while its lattice is a few pixels or more across — finer ones fade out to their mean
 * rather than shimmer — then thresholded into fair-weather cumulus over about a third of the sky.
 */
float skyCloud(vec3 m, float metresPerPixel) {
  vec3 q = (m + vec3(uHullTime * ${SKY_CLOUD_DRIFT_M_PER_S.toFixed(1)}, 0.0, 0.0)) / ${SKY_CLOUD_SPACING_M.toFixed(1)};
  float sum = 0.0;
  float total = 0.0;
  float weight = 0.5;
  float frequency = 1.0;
  for (int octave = 0; octave < 5; octave++) {
    float shown = smoothstep(2.0, 6.0, ${SKY_CLOUD_SPACING_M.toFixed(1)} / frequency / metresPerPixel);
    sum += weight * mix(0.5, skyNoise(q * frequency, uint(octave) * 37u + 5u), shown);
    total += weight;
    weight *= 0.5;
    frequency *= 2.0;
  }
  return smoothstep(0.52, 0.64, sum / total);
}
`;

/**
 * Gives an artificial sky — a lit ceiling, a habitat's inner end caps — fair-weather clouds drifting
 * across it, for a sense of depth and scale: a fixed size in metres, as everything on the hull is, so a
 * small habitat's sky holds a few, a big one's many. Scaled and timed by setHullDetail, as the hull is.
 */
export function withSkyClouds<M extends THREE.MeshStandardMaterial>(material: M): M {
  const uniforms: HullDetailUniforms = { uHullMetresPerUnit: { value: 1 }, uHullTime: { value: 0 } };
  DETAIL_UNIFORMS.set(material, uniforms);
  const previous = material.onBeforeCompile;
  const previousKey = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, renderer) => {
    previous.call(material, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${SKY_VERTEX}`)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvSkyPosition = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${SKY_GLSL}`)
      .replace(
        '#include <color_fragment>',
        [
          '#include <color_fragment>',
          '\tvec3 skyM = vSkyPosition * uHullMetresPerUnit;',
          '\tfloat skyMetresPerPixel = max(max(length(dFdx(skyM)), length(dFdy(skyM))), 1.0e-6);',
          '\tfloat skyCover = skyCloud(skyM, skyMetresPerPixel);',
          // White tops, a little grey where they're thickest — the shading that gives them body.
          '\tdiffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0) * (1.0 - 0.12 * smoothstep(0.6, 1.0, skyCover)), skyCover);',
        ].join('\n'),
      )
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n\ttotalEmissiveRadiance = mix(totalEmissiveRadiance, vec3(0.62), skyCover);');
  };
  material.customProgramCacheKey = () => `${previousKey}|sky-clouds`;
  return material;
}
