import * as THREE from 'three';
import { ROTATING_DENSITY_MAX_PER_KM2, ROTATING_DENSITY_MIN_PER_KM2 } from '../../../data/habitatCatalog';
import { hash } from './noise';

/**
 * The land painted onto a habitat's floor: fields and woods intermixed, a meandering river, lakes,
 * and towns whose number follows the habitat's population density. Shared by every type with a
 * landscape — the torus's ring-shaped deck, an O'Neill's land strips, a Bernal's equatorial band —
 * which differ only in the strip's shape (see LandStrip).
 *
 * **Everything is a fixed size on the ground**, whatever the habitat's: a cell (a lot, a street, a
 * field strip, a stand of trees) is LAND_CELL_M; towns, woods and lakes come from noise on fixed
 * lattices (TOWN_SPACING_M and the rest). So a small habitat holds a village or two, and a large one
 * hundreds of towns of the same size — the street grid and the town count are what tell you how big
 * the place is. Only the river's meander is proportioned to the strip: it's one river, running its
 * length.
 *
 * **Painted per pixel.** At a fixed 10 m a 45 km torus has ~25 million cells and a megastructure
 * billions — far past what geometry or a texture could hold. So nothing here is baked: the land mesh
 * carries only a (along, across) coordinate, as the `landUV` attribute, and landMaterial's shader
 * works out the cell and its colour for each pixel. The mesh needs only enough triangles to follow
 * the floor's curvature.
 *
 * **Level of detail, mipmap-style.** Where 10 m cells are smaller than a pixel, the shader paints a
 * coarser grid instead — 20 m, 40 m, 80 m… whichever is about a pixel — each coarse cell taking the
 * land at its centre. A distant habitat therefore still reads as a pixelated patchwork of fields, woods
 * and towns rather than a flat average, and zooming in refines it level by level, cross-fading briefly
 * between adjacent levels so nothing pops.
 */

/** Ground size of one land cell — one lot, one street width, one field strip. */
export const LAND_CELL_M = 10;

/** A habitat's land, as the model lays it out: one rectangle of ground, its `landUV` running 0…1 along and across it. */
export interface LandStrip {
  /** Ground length, m — the direction `landUV.x` runs. Around the ring, for a ring. */
  lengthM: number;
  /** Ground width, m — `landUV.y`. */
  widthM: number;
  /** Whether the strip closes on itself along its length (a torus's deck, a sphere's band). Its features then join up seamlessly. */
  periodic: boolean;
}

export interface LandscapeOptions {
  densityPerKm2: number;
  seed: number;
}

/** Lattice spacing of the noise each regional feature comes from, m. A value-noise blob comes out at roughly half its lattice, so a town is a few hundred metres to a kilometre across. */
export const TOWN_SPACING_M = 1_000;
export const WOOD_SPACING_M = 400;
export const LAKE_SPACING_M = 1_500;
/** The river's half-width on the ground, m — or less on a strip too narrow for it, see `riverHalfWidth`. */
const RIVER_HALF_WIDTH_M = 30;
/** Never more of the strip than this (half-width, as a fraction of the half-strip), so a 100 m strip isn't all river. */
const RIVER_MAX_HALF_WIDTH = 0.075;

/** The numbers landMaterial's shader paints with — derived from a strip and its habitat, and kept separate from the shader so they can be checked without a GPU. */
export interface LandscapeParameters {
  /** Cells along and across the strip, at LAND_CELL_M each. Whole along a ring, so the cells meet at the seam. */
  alongCells: number;
  acrossCells: number;
  /** Noise lattice cells along the strip for towns, woods and lakes — whole on a ring, so the noise wraps. */
  featuresAlong: [town: number, wood: number, lake: number];
  /** And across it. */
  featuresAcross: [town: number, wood: number, lake: number];
  periodic: boolean;
  /** The river's two meander frequencies, cycles along the strip, and their phases. */
  riverCycles: [number, number];
  riverPhases: [number, number];
  /** In the shader's across units, −1…1 edge to edge. */
  riverHalfWidth: number;
  urbanFraction: number;
  seed: number;
}

const TAU = 2 * Math.PI;

/** The river's two meander frequencies, cycles per strip width along the length — it's the one feature that scales with the strip. */
const RIVER_CYCLES_PER_WIDTH = [0.094, 0.22];
const FEATURE_SPACINGS_M = [TOWN_SPACING_M, WOOD_SPACING_M, LAKE_SPACING_M] as const;

export function landscapeParameters(strip: LandStrip, options: LandscapeOptions): LandscapeParameters {
  const { lengthM, widthM, periodic } = strip;
  const aspect = lengthM / widthM;
  const riverCycles = RIVER_CYCLES_PER_WIDTH.map((perWidth) =>
    periodic ? Math.max(1, Math.round(aspect * perWidth)) : Math.max(aspect * perWidth, 0.5),
  ) as [number, number];
  // On a ring, a whole number of lattice cells round, so the noise wraps without a seam.
  const along = FEATURE_SPACINGS_M.map((spacing) =>
    periodic ? Math.max(1, Math.round(lengthM / spacing)) : lengthM / spacing,
  ) as [number, number, number];
  const across = FEATURE_SPACINGS_M.map((spacing) => widthM / spacing) as [number, number, number];
  const alongCells = lengthM / LAND_CELL_M;
  return {
    alongCells: periodic ? Math.max(1, Math.round(alongCells)) : alongCells,
    acrossCells: Math.max(1, widthM / LAND_CELL_M),
    featuresAlong: along,
    featuresAcross: across,
    periodic,
    riverCycles,
    riverPhases: [hash(options.seed, 1) * TAU, hash(options.seed, 2) * TAU],
    riverHalfWidth: Math.min(RIVER_MAX_HALF_WIDTH, RIVER_HALF_WIDTH_M / (widthM / 2)),
    urbanFraction: townFraction(options.densityPerKm2),
    seed: options.seed >>> 0,
  };
}

/** How much of the land is town: none at the emptiest density the catalogue allows, about half at the densest, on a log scale — a "dense city" at ~15,000/km² comes out around 45%. */
export function townFraction(densityPerKm2: number): number {
  const span = Math.log(ROTATING_DENSITY_MAX_PER_KM2 / ROTATING_DENSITY_MIN_PER_KM2);
  const position = Math.log(densityPerKm2 / ROTATING_DENSITY_MIN_PER_KM2) / span;
  return 0.5 * THREE.MathUtils.clamp(position, 0, 1);
}

// ---------------------------------------------------------------------------
// The material
// ---------------------------------------------------------------------------

const palette = (hexes: number[]): THREE.Color[] => hexes.map((hex) => new THREE.Color(hex));
const FIELD_GREENS = palette([0x5d8c3c, 0x6b9a44, 0x4e7d35, 0x82a64e, 0x76973a, 0x5a8a48, 0x93ad5a]);
const FOREST_GREENS = palette([0x2f5a2c, 0x355f2f, 0x2a5030, 0x3d6a35]);
const BLOCK_GREYS = palette([0xa8a397, 0x9c978b, 0xb7ae9c, 0x8f8b84, 0xc2b8a3]);
const STREET = new THREE.Color(0xd2cdc0);
const WATER = new THREE.Color(0x3a6c8e);
const PARK = new THREE.Color(0x64a046);

/** How brightly the land glows in its own colours — the interior is lit by its mirrors and windows, not by whichever way the viewer's key light falls. */
const LAND_GLOW = 0.35;

const LAND_VERTEX_DECLARATIONS = /* glsl */ `
attribute vec3 landUV;
varying vec3 vLand;
`;

/**
 * The land-use painter, per pixel. `landUV` is (along 0…1, across 0…1, strip index): several strips
 * of one habitat — an O'Neill's three — share a material and differ only in seed. The hash is the
 * same integer hash as noise.ts's `hash`, which GLSL ES 3.0's unsigned arithmetic reproduces bit for
 * bit.
 */
const LAND_FRAGMENT_DECLARATIONS = /* glsl */ `
varying vec3 vLand;
uniform vec2 uLandCells;
uniform vec3 uFeaturesAlong;
uniform vec3 uFeaturesAcross;
uniform float uPeriodic;
uniform vec2 uRiverCycles;
uniform vec2 uRiverPhases;
uniform float uRiverHalfWidth;
uniform float uUrbanFraction;
uniform uint uLandSeed;
uniform vec3 uFieldGreens[${FIELD_GREENS.length}];
uniform vec3 uForestGreens[${FOREST_GREENS.length}];
uniform vec3 uBlockGreys[${BLOCK_GREYS.length}];
uniform vec3 uStreet;
uniform vec3 uWater;
uniform vec3 uPark;

uint landMix(uint h, uint value) {
  h = (h ^ value) * 0x01000193u;
  h ^= h >> 15u;
  h *= 0x2c1b3c6du;
  h ^= h >> 12u;
  return h;
}
float landHash(uint a, uint b, uint c) {
  return float(landMix(landMix(landMix(0x811c9dc5u, a), b), c)) / 4294967296.0;
}
float landHash(uint a, uint b, uint c, uint d) {
  return float(landMix(landMix(landMix(landMix(0x811c9dc5u, a), b), c), d)) / 4294967296.0;
}
/** Value noise in [0, 1), periodic in x with whole-number period — wraps seamlessly round a ring. */
float landNoise(float x, float y, float period, uint seed) {
  float xi = floor(x);
  float yi = floor(y);
  vec2 f = vec2(x - xi, y - yi);
  f = f * f * (3.0 - 2.0 * f);
  uint x0 = uint(int(mod(xi, period)));
  uint x1 = uint(int(mod(xi + 1.0, period)));
  uint y0 = uint(int(yi));
  uint y1 = y0 + 1u;
  float bottom = mix(landHash(x0, y0, seed), landHash(x1, y0, seed), f.x);
  float top = mix(landHash(x0, y1, seed), landHash(x1, y1, seed), f.x);
  return mix(bottom, top, f.y);
}
/** One feature's noise at a point given as (along 0…1, across 0…1). Off a ring, the period is just never reached. */
float landFeature(vec2 p, float along, float across, uint seed) {
  float period = uPeriodic > 0.5 ? along : 1.0e7;
  return landNoise(p.x * along, p.y * across, period, seed);
}

/**
 * The land at a level of detail: a grid of 2^level × 2^level base cells, the cell containing
 * base cell (i0, j0) painted as the land at its centre. Level 0 is the full-detail street grid; above
 * it, towns become a mosaic of lot greys with the street tone mixed in — sampling the street grid
 * itself at a stride would alias into stripes.
 */
vec3 landLevel(uint level, uint i0, uint j0, uint seed) {
  uint size = 1u << level;
  uint i = (i0 >> level) * size + (size >> 1u);
  uint j = (j0 >> level) * size + (size >> 1u);
  vec2 p = (vec2(float(i), float(j)) + 0.5) / uLandCells;
  float b = p.y * 2.0 - 1.0;

  float river = 0.42 * sin(uRiverCycles.x * p.x * 6.2831853 + uRiverPhases.x)
              + 0.18 * sin(uRiverCycles.y * p.x * 6.2831853 + uRiverPhases.y);
  if (abs(b - river) < uRiverHalfWidth || landFeature(p, uFeaturesAlong.z, uFeaturesAcross.z, seed + 17u) > 0.86) {
    return uWater;
  }
  if (landFeature(p, uFeaturesAlong.x, uFeaturesAcross.x, seed + 5u) > 1.0 - uUrbanFraction) {
    if (level == 0u) {
      if (i % 6u == 0u || j % 5u == 0u) return uStreet;
      if (landHash(i / 6u, j / 5u, seed, 9u) < 0.12) return uPark;
      return uBlockGreys[int(landHash(i, j, seed, 4u) * ${BLOCK_GREYS.length}.0)];
    }
    float pick = landHash(i >> level, j >> level, seed + level, 4u);
    if (pick < 0.08) return uPark;
    vec3 lot = uBlockGreys[int(fract(pick * 13.0) * ${BLOCK_GREYS.length}.0)];
    return mix(lot, uStreet, 0.33);
  }
  if (landFeature(p, uFeaturesAlong.y, uFeaturesAcross.y, seed + 23u) > 0.6) {
    // Woods: stands of trees two cells across.
    return uForestGreens[int(landHash(i >> 1u, j >> 1u, seed, 3u) * ${FOREST_GREENS.length}.0)];
  }
  // Fields: blocks of cells, offset row to row so their boundaries don't line up into a grid.
  uint fieldRow = j / 4u;
  uint fieldColumn = (i + uint(landHash(fieldRow, seed, 6u) * 7.0)) / 7u;
  return uFieldGreens[int(landHash(fieldColumn, fieldRow, seed, 8u) * ${FIELD_GREENS.length}.0)];
}

vec3 habitatLand(vec3 land) {
  // Rounded, not truncated: the strip index is the same at every vertex, but interpolation can still
  // hand a pixel 0.9999999 for 1.0, and truncating that flickers it to another strip's seed.
  uint seed = uLandSeed + uint(land.z + 0.5) * 100u;
  vec2 cellCoord = land.xy * uLandCells;
  // Base cells per pixel decides the level: the finest grid whose cells are still about a pixel
  // wide. Between two levels, a short cross-fade rather than a pop.
  vec2 footprint = fwidth(cellCoord);
  float lod = clamp(log2(max(max(footprint.x, footprint.y) * 1.25, 1.0)), 0.0, 20.0);
  uint level = uint(lod);
  float blend = smoothstep(0.35, 0.65, fract(lod));

  uint i0 = uint(mod(floor(cellCoord.x), uLandCells.x));
  uint j0 = uint(min(floor(cellCoord.y), ceil(uLandCells.y) - 1.0));
  vec3 colour = landLevel(level, i0, j0, seed);
  if (blend > 0.0) colour = mix(colour, landLevel(level + 1u, i0, j0, seed), blend);
  return colour;
}
`;

/**
 * The land's material: a matte MeshStandardMaterial whose colour comes from the painter above, and
 * which glows faintly in that colour (LAND_GLOW). Every land material shares one compiled program —
 * all that differs between habitats is uniforms.
 */
export function landMaterial(strip: LandStrip, options: LandscapeOptions): THREE.MeshStandardMaterial {
  const parameters = landscapeParameters(strip, options);
  const uniforms = {
    uLandCells: { value: new THREE.Vector2(parameters.alongCells, parameters.acrossCells) },
    uFeaturesAlong: { value: new THREE.Vector3(...parameters.featuresAlong) },
    uFeaturesAcross: { value: new THREE.Vector3(...parameters.featuresAcross) },
    uPeriodic: { value: parameters.periodic ? 1 : 0 },
    uRiverCycles: { value: new THREE.Vector2(...parameters.riverCycles) },
    uRiverPhases: { value: new THREE.Vector2(...parameters.riverPhases) },
    uRiverHalfWidth: { value: parameters.riverHalfWidth },
    uUrbanFraction: { value: parameters.urbanFraction },
    uLandSeed: { value: parameters.seed },
    uFieldGreens: { value: FIELD_GREENS },
    uForestGreens: { value: FOREST_GREENS },
    uBlockGreys: { value: BLOCK_GREYS },
    uStreet: { value: STREET },
    uWater: { value: WATER },
    uPark: { value: PARK },
  };
  const material = new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0 });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${LAND_VERTEX_DECLARATIONS}`)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvLand = landUV;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${LAND_FRAGMENT_DECLARATIONS}`)
      .replace('#include <color_fragment>', '#include <color_fragment>\n\tvec3 landRGB = habitatLand(vLand);\n\tdiffuseColor.rgb *= landRGB;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n\ttotalEmissiveRadiance += landRGB * ${LAND_GLOW.toFixed(3)};`);
  };
  material.customProgramCacheKey = () => 'habitat-land';
  material.userData.landscape = parameters;
  return material;
}
