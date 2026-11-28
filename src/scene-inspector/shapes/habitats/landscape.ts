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
  /**
   * 'pastoral' (the default): fields, woods, towns, a river — the countryside of an ordinary habitat.
   * 'continental': for the megastructures, a thousand kilometres round, where that would average out
   * to one green blur — oceans, continents, mountain ranges, deserts and forests and cities, with the
   * pastoral landscape as the fine detail inside its farmland. See CONTINENT_SPACING_M.
   * 'zeroG': all town — street grid and blocks, its parks the only green — and no water: a city
   * built round a weightless habitat's cables (a Millennial Sphere's), where nothing would flow or
   * pool, and there's no floor to farm.
   */
  style?: 'pastoral' | 'continental' | 'zeroG';
  /**
   * Its water. 'natural' (the default): a meandering river and scattered lakes. 'equatorial': no lakes
   * and one straight river down the strip's centre line — for land that isn't level under its own
   * gravity, a Bernal sphere's band, where standing water would just run downhill and pool along the
   * equator anyway. 'none': no river and no lakes — for land with no down for water to run or pool
   * toward, an asteroid cave's weightless walls.
   */
  water?: 'natural' | 'equatorial' | 'none';
  /**
   * For 'equatorial' water: the radius the land curves at across the strip (a Bernal sphere's), m. The
   * river is the water pooled in the bottom of that curve, so this — with EQUATORIAL_RIVER_DEPTH_M — is
   * what sets how wide it is.
   */
  curvatureRadiusM?: number;
  /**
   * How much of the strip is level, as a fraction of its half-width out from the centre line — for land
   * that curves up at its edges (a torus's valley). Lakes only form there, thinning out toward its edge
   * rather than stopping at a straight shoreline, and the river's meander is held inside it. Default 1:
   * all level.
   */
  flatHalfWidth?: number;
  /** A cloud deck over this land (see cloudCover), whose shadows it should show. */
  clouds?: CloudCover;
  /**
   * The ground the land was made on, showing through: its colour, and how much of the land's colour it
   * takes, 0–1. For land terraformed onto a natural surface (a tented asteroid's) rather than laid on
   * an engineered deck — the fields are soil on that rock, and take its tone.
   */
  ground?: { color: THREE.Color; blend: number };
  /** How town and country are arranged (see LandLayout). Default 'scattered'. */
  layout?: LandLayout;
  /** The land's climate — the tones of its fields, woods and water, and how wooded and watery it is (see LandBiome). Default 'temperate'. */
  biome?: LandBiome;
}

/**
 * How a habitat's town and country are arranged — rolled per habitat for the spun types (see
 * landLayout), so two Stanford tori needn't look alike. Only the arrangement is rolled: how much of the
 * land is town is still townFraction's, from the density, whichever layout it takes. The woods and the
 * water follow the plan too; and a planned city has no lakes inside it — only the unplanned scatter
 * grows round whatever water was there. So do the country roads linking the towns: in the scatter, a
 * winding network through every town; in the plans, straight roads laid out to suit them.
 *
 * - 'scattered': towns wherever the noise puts them, among woods, fields and lakes — the unplanned default.
 * - 'banded': long bands of city and countryside alternating across the land, running its length; a
 *   belt of woodland along each city's edge, open fields beyond, and a chain of lakes down the middle
 *   of each country band.
 * - 'sectors': the same turned crosswise — city and countryside in alternating blocks along it.
 * - 'twinCities': a city at each pole — the two ends of an open strip, opposite sides of a ring —
 *   thinning out through satellite towns and farmland into a wild, wooded lake district between.
 * - 'patchwork': the land surveyed into large rectangular parcels, each wholly city, wood, reservoir
 *   or one crop, bounded by streets and hedgerows; the river straightened into a canal.
 * - 'riverside': one linear city lining both banks of a broad river the whole way along, a park on
 *   its embankments, farmland out to wooded slopes along the walls.
 * - 'gardenCities': hexagonal planned towns on a hexagonal lattice, each ringed by its road, a pond
 *   in its central park, and a belt of woodland round it in open fields; parkways to its six neighbours.
 */
export const LAND_LAYOUTS = ['scattered', 'banded', 'sectors', 'twinCities', 'patchwork', 'riverside', 'gardenCities'] as const;
export type LandLayout = (typeof LAND_LAYOUTS)[number];

export const LAND_LAYOUT_LABEL: Record<LandLayout, string> = {
  scattered: 'Scattered towns',
  banded: 'Banded',
  sectors: 'Sectors',
  twinCities: 'Twin cities',
  patchwork: 'Patchwork',
  riverside: 'Riverside city',
  gardenCities: 'Garden cities',
};

/** How often each layout is rolled, relative to the others: the unplanned scatter a little more than any one plan. */
const LAND_LAYOUT_WEIGHT: Record<LandLayout, number> = {
  scattered: 2,
  banded: 1.2,
  sectors: 1,
  twinCities: 1.2,
  patchwork: 1.5,
  riverside: 1.2,
  gardenCities: 1.2,
};

/** The layout a habitat's land takes, rolled from its seed. */
export function landLayout(seed: number): LandLayout {
  const total = LAND_LAYOUTS.reduce((sum, layout) => sum + LAND_LAYOUT_WEIGHT[layout], 0);
  let roll = hash(seed, 61) * total;
  for (const layout of LAND_LAYOUTS) {
    roll -= LAND_LAYOUT_WEIGHT[layout];
    if (roll < 0) return layout;
  }
  return 'scattered';
}

/**
 * What a habitat's land is like to look at — its fields' and woods' tones, its water's, and how much
 * woodland and how many lakes it has — rolled per hull for the spun types (see landBiome), since each
 * hull's climate is its own to set. Like the layout, a biome doesn't change how much of the land is town.
 *
 * - 'temperate': mid-green fields and broadleaf woods — the default, and the megastructures' farmland.
 * - 'mediterranean': olive, straw and ochre, woods of holm oak, thinner; turquoise water.
 * - 'boreal': cool pale meadows, dense blue-green conifer forest, and a lake country.
 * - 'tropical': vivid greens, deep rainforest, teal water.
 * - 'prairie': gold wheat and pale grass, few woods.
 * - 'autumnal': stubble and harvest browns, woods in rust, orange and gold.
 * - 'savanna': yellow-brown grassland, sparse olive acacia stands.
 * - 'paddy': bright, wet rice-paddy greens, and more standing water.
 * - 'archipelago' and 'skerries': the water biomes — a shallow sea over most of the countryside, a
 *   few islands in it, and the cities kept dry. Warm turquoise water, white sand and palms; or cold
 *   dark water, grey shingle and heath and conifers on the rocks. On land that isn't level enough to
 *   hold a sea (a Bernal sphere's band), the equatorial river is deepened into one instead.
 *
 * Every biome's lakes and broad rivers have beaches (BEACH_M): sand, shingle or mud to suit it.
 */
export const LAND_BIOMES = ['temperate', 'mediterranean', 'boreal', 'tropical', 'prairie', 'autumnal', 'savanna', 'paddy', 'archipelago', 'skerries'] as const;
export type LandBiome = (typeof LAND_BIOMES)[number];

export const LAND_BIOME_LABEL: Record<LandBiome, string> = {
  temperate: 'Temperate',
  mediterranean: 'Mediterranean',
  boreal: 'Boreal',
  tropical: 'Tropical',
  prairie: 'Prairie',
  autumnal: 'Autumnal',
  savanna: 'Savanna',
  paddy: 'Paddy fields',
  archipelago: 'Archipelago',
  skerries: 'Skerries',
};

/** How often each biome is rolled, relative to the others: the temperate default twice as often as any one of the rest. */
const LAND_BIOME_WEIGHT: Record<LandBiome, number> = {
  temperate: 2,
  mediterranean: 1,
  boreal: 1,
  tropical: 1,
  prairie: 1,
  autumnal: 1,
  savanna: 1,
  paddy: 1,
  archipelago: 0.7,
  skerries: 0.7,
};

/** The biome of hull 'hull' of a habitat, rolled from its seed — each hull of a complex its own. */
export function landBiome(seed: number, hull = 0): LandBiome {
  const total = LAND_BIOMES.reduce((sum, biome) => sum + LAND_BIOME_WEIGHT[biome], 0);
  let roll = hash(seed, 101, hull) * total;
  for (const biome of LAND_BIOMES) {
    roll -= LAND_BIOME_WEIGHT[biome];
    if (roll < 0) return biome;
  }
  return 'temperate';
}

/**
 * A 'banded' layout's spacing across the land, m: one band of city and one of countryside. Fewer, wider
 * bands where the land is narrower — one pair at the least — and on land wide enough for more than
 * MAX_CITY_BANDS, that many, wider apart.
 */
export const BAND_SPACING_M = 2_500;
/** A 'sectors' layout's spacing along the land, m: one block of city and one of countryside — never fewer than three of each, nor more than MAX_CITY_BANDS. */
export const SECTOR_SPACING_M = 3_000;
/** The most city bands or sectors a habitat has: past that, a bigger one has the same number, each proportionally bigger, rather than ever more. */
export const MAX_CITY_BANDS = 10;
/** A 'patchwork' parcel, m, along and across. */
export const PARCEL_ALONG_M = 800;
export const PARCEL_ACROSS_M = 500;
/** Spacing between neighbouring 'gardenCities' towns, m — less on a strip too narrow for a row of them. */
export const GARDEN_SPACING_M = 2_200;
/** How far a planned edge — a band's, a city's — wanders either side of its line, m, so it isn't ruled straight. */
const PLANNED_EDGE_JITTER_M = 150;
/** The park along a 'riverside' city's embankments, m wide. */
const RIVERBANK_PARK_M = 30;
/** How much broader a 'riverside' city's river is than a natural one — and, for an equatorial river, how much deeper its pool. */
const RIVERSIDE_RIVER_SCALE = 3;
/** Never more of the strip than this (half-width, of the half-strip) for a 'riverside' river, so the city still has banks to line. */
const RIVERSIDE_RIVER_MAX_HALF_WIDTH = 0.2;
/** The belt of woodland along a 'banded' or 'sectors' city's edge, m deep. */
const CITY_WOODLAND_BELT_M = 120;
/** A 'gardenCities' town's woodland belt, out from its ring road — as a fraction of its radius. */
const GARDEN_BELT = 0.45;
/**
 * A country road's half-width, m. Drawn a cell wide at full detail, and kept — a coarse cell wide — for
 * the first two coarser levels, past where the town streets have dropped out, so the network linking
 * the towns still reads from a little further off.
 */
const ROAD_HALF_WIDTH_M = 6;
/** How wide a lake's beach is, m, or a broad river's — drawn, like the roads, a coarse cell wide out to ROAD_MAX_LEVEL. */
export const BEACH_M = 25;
/** A river with a beach is at least this wide, m (half-width) — a riverside city's, or a sphere's equatorial river, not a natural stream. */
const BEACH_RIVER_HALF_WIDTH_M = 60;
/** The step the lake noise's slope is taken over, m, for the distance to a shore. */
const SHORE_STEP_M = 20;
/** How much deeper a water biome makes an equatorial river, where the land can't hold a sea of its own. */
const SEA_RIVER_DEPTH_SCALE = 12;
/** The coarsest level of detail a country road is drawn at — 40 m cells. */
const ROAD_MAX_LEVEL = 2;
/** Spacing of the planned layouts' straight country roads, m, between parallel roads. */
const ROAD_SPACING_M = 1_600;

/**
 * Lattice spacing of the continental elevation field, m: the scale of a continent or an ocean, the
 * coarsest of its octaves. Finer octaves, down to ~20 km, make coastlines, ranges and islands.
 */
export const CONTINENT_SPACING_M = 600_000;
/** How wide a continental coast's beach is, m — the sand between the waterline and whatever's inland of it. */
export const BEACH_WIDTH_M = 200;
/** Lattice spacing of the continental city field, m — a city every hundred kilometres or so, tens of kilometres across. */
export const CITY_SPACING_M = 40_000;

/** A field in the countryside, cells along and across — 200 × 120 m — and the width of the strips it's sown in, cells. */
const FIELD_CELLS = [20, 12] as const;
const STRIPE_CELLS = 3;

/** Lattice spacing of the noise each regional feature comes from, m. A value-noise blob comes out at roughly half its lattice, so a town is a few hundred metres to a kilometre across. */
export const TOWN_SPACING_M = 1_000;
export const WOOD_SPACING_M = 400;
export const LAKE_SPACING_M = 1_500;
/** The river's half-width on the ground, m — or less on a strip too narrow for it, see `riverHalfWidth`. */
const RIVER_HALF_WIDTH_M = 30;
/** Never more of the strip than this (half-width, as a fraction of the half-strip), so a 100 m strip isn't all river. */
const RIVER_MAX_HALF_WIDTH = 0.075;
/**
 * How deep an equatorial river is at its centre, m. Its surface is level under spin gravity — a
 * constant distance from the spin axis — so it meets the curved valley floor where R·cos(lat) = R − depth:
 * a half-width of R·acos(1 − depth/R), about √(2·depth·R). Wider on a larger sphere, as the square root
 * of its size: ~0.2 km across at 0.5 km radius, ~0.6 km at 4 km, ~1.9 km at 45 km.
 */
export const EQUATORIAL_RIVER_DEPTH_M = 10;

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
  /** How far the river winds: 1 for the natural meander, 0 for a straight river down the centre line. */
  riverMeander: number;
  /** Whether there are lakes. */
  lakes: boolean;
  /** How far out from the centre line, −1…1 across units, the land is level enough for lakes — see LandscapeOptions.flatHalfWidth. */
  lakeBand: number;
  urbanFraction: number;
  layout: LandLayout;
  biome: LandBiome;
  seed: number;
  /** Set for the 'continental' style: the strip's size in metres, and its continent and city lattices — whole along a ring, so the fields wrap. */
  continental?: {
    stripM: [length: number, width: number];
    continentLattice: [along: number, across: number];
    cityLattice: [along: number, across: number];
  };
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
    riverHalfWidth: options.style === 'zeroG' || options.water === 'none' ? 0 : riverHalfWidth(widthM, options),
    riverMeander: riverMeander(widthM, options),
    lakes: (options.water ?? 'natural') === 'natural' && options.style !== 'zeroG',
    lakeBand: options.flatHalfWidth ?? 1,
    urbanFraction: options.style === 'zeroG' ? 1 : townFraction(options.densityPerKm2),
    layout: options.layout ?? 'scattered',
    biome: options.biome ?? 'temperate',
    seed: options.seed >>> 0,
    continental:
      options.style === 'continental'
        ? {
            stripM: [lengthM, widthM],
            continentLattice: [lattice(lengthM, CONTINENT_SPACING_M), widthM / CONTINENT_SPACING_M],
            cityLattice: [lattice(lengthM, CITY_SPACING_M), widthM / CITY_SPACING_M],
          }
        : undefined,
  };

  /** Lattice cells along the strip at this spacing — a whole number on a ring, so the noise wraps without a seam. */
  function lattice(length: number, spacing: number): number {
    return periodic ? Math.max(1, Math.round(length / spacing)) : length / spacing;
  }
}

/**
 * The river's half-width, as a fraction of the half-strip — see RIVER_HALF_WIDTH_M and
 * EQUATORIAL_RIVER_DEPTH_M. A 'riverside' city's is RIVERSIDE_RIVER_SCALE times broader (or deeper,
 * for an equatorial river, whose width follows from its depth); a water biome's equatorial river,
 * SEA_RIVER_DEPTH_SCALE times deeper still — the sea its land is too sloped to hold.
 */
function riverHalfWidth(widthM: number, options: LandscapeOptions): number {
  const scale = options.layout === 'riverside' ? RIVERSIDE_RIVER_SCALE : 1;
  if (options.water === 'equatorial' && options.curvatureRadiusM !== undefined) {
    const radiusM = options.curvatureRadiusM;
    const sea = BIOME_PALETTE[options.biome ?? 'temperate'].sea ? SEA_RIVER_DEPTH_SCALE : 1;
    const halfWidthM = radiusM * Math.acos(Math.max(-1, 1 - (scale * sea * EQUATORIAL_RIVER_DEPTH_M) / radiusM));
    return Math.min(1, halfWidthM / (widthM / 2));
  }
  const cap = options.layout === 'riverside' ? RIVERSIDE_RIVER_MAX_HALF_WIDTH : RIVER_MAX_HALF_WIDTH;
  return Math.min(cap, (scale * RIVER_HALF_WIDTH_M) / (widthM / 2));
}

/** The river's natural meander reaches this far out from the centre line, in −1…1 across units — the 0.42 + 0.18 of its two sine terms. */
const RIVER_MEANDER_REACH = 0.6;

/**
 * How far the river winds, 0…1: straight for 'equatorial' water, and for a 'patchwork' layout's
 * canal, cut straight through its survey; and on land that's only level in the middle, no further than
 * keeps it — banks and all — on the level part.
 */
function riverMeander(widthM: number, options: LandscapeOptions): number {
  if (options.water === 'equatorial' || options.layout === 'patchwork') return 0;
  const flat = options.flatHalfWidth ?? 1;
  return Math.min(1, Math.max(0, (flat - riverHalfWidth(widthM, options)) / RIVER_MEANDER_REACH));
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

/**
 * A biome's palette: FIELD_TONES field tones and WOOD_TONES woodland ones (the shader's arrays are
 * fixed at those sizes), its parks, water and beaches; how much more readily than temperate land its
 * woods and lakes form — added to the layout's own wood and lake bias; and whether it's a water biome,
 * whose lakes are a sea over the countryside (see LandBiome).
 */
interface BiomePalette {
  fields: THREE.Color[];
  woods: THREE.Color[];
  park: THREE.Color;
  water: THREE.Color;
  sand: THREE.Color;
  woodBias: number;
  lakeBias: number;
  sea: boolean;
}
const FIELD_TONES = 7;
const WOOD_TONES = 4;

const biome = (
  fields: number[],
  woods: number[],
  tones: { park: number; water: number; sand: number },
  { woodBias = 0, lakeBias = 0, sea = false } = {},
): BiomePalette => ({
  fields: palette(fields),
  woods: palette(woods),
  park: new THREE.Color(tones.park),
  water: new THREE.Color(tones.water),
  sand: new THREE.Color(tones.sand),
  woodBias,
  lakeBias,
  sea,
});

const TEMPERATE_WOODS = [0x2f5a2c, 0x355f2f, 0x2a5030, 0x3d6a35];

const BIOME_PALETTE: Record<LandBiome, BiomePalette> = {
  temperate: biome([0x5d8c3c, 0x6b9a44, 0x4e7d35, 0x82a64e, 0x76973a, 0x5a8a48, 0x93ad5a], TEMPERATE_WOODS, { park: 0x64a046, water: 0x3a6c8e, sand: 0xd8cba0 }),
  mediterranean: biome(
    [0xb5a560, 0x9c9a55, 0xc2ad6a, 0x8f9550, 0xa88f52, 0x7f8a4a, 0xc9b878],
    [0x4a5a2e, 0x55633a, 0x3f512c, 0x5d6b3c],
    { park: 0x7f9a4c, water: 0x2f7f9a, sand: 0xe6d6a8 },
    { woodBias: -0.05, lakeBias: -0.03 },
  ),
  boreal: biome(
    [0x6f8f5a, 0x7d9a62, 0x8aa36e, 0x667f4e, 0x93a77a, 0x5f7a52, 0xa3ad84],
    [0x1f3d2e, 0x234434, 0x1b3628, 0x2a4a38],
    { park: 0x5c8a55, water: 0x2c4f6a, sand: 0xb8ae96 },
    { woodBias: 0.15, lakeBias: 0.04 },
  ),
  tropical: biome(
    [0x4f9a35, 0x5fae3c, 0x3f8a2e, 0x72b848, 0x58a03a, 0x8cc251, 0x469432],
    [0x1d4f22, 0x174519, 0x225a26, 0x13401c],
    { park: 0x4fae3e, water: 0x2b8a8a, sand: 0xeee2c0 },
    { woodBias: 0.1 },
  ),
  prairie: biome(
    [0xc8b26a, 0xd4bf78, 0xb9a35c, 0xa9a65e, 0xe0cc8a, 0x9d9a58, 0xbfae6e],
    [0x4b6a33, 0x557438, 0x43602e, 0x5d7a3e],
    { park: 0x7aa04e, water: 0x3d6f8a, sand: 0xd8c898 },
    { woodBias: -0.15, lakeBias: -0.02 },
  ),
  autumnal: biome(
    [0x9a8a4a, 0x8c7a3e, 0xa69455, 0x7d8a45, 0xb39a5a, 0x6f7f40, 0xa08350],
    [0xb5562a, 0xc77d2c, 0x9c3f24, 0xd4a03a],
    { park: 0x8a9a4a, water: 0x3a6280, sand: 0xcdbf98 },
    { woodBias: 0.05 },
  ),
  savanna: biome(
    [0xbfa45a, 0xc9ae62, 0xb39654, 0xa89a58, 0xd0b46c, 0x9a8a4e, 0xc0a866],
    [0x5f6e34, 0x6a7638, 0x56652f, 0x737d40],
    { park: 0x8a9a4a, water: 0x3f7388, sand: 0xd9c58e },
    { woodBias: -0.1 },
  ),
  paddy: biome(
    [0x7fbf4a, 0x8fcc55, 0x6fb040, 0x9ed562, 0x5f9e7a, 0x6aa88a, 0x86c45e],
    TEMPERATE_WOODS,
    { park: 0x64a046, water: 0x3f7f8a, sand: 0xc9bc94 },
    { lakeBias: 0.06 },
  ),
  archipelago: biome(
    [0x6fae4a, 0x7dba52, 0x5f9e40, 0x8cc45e, 0x9cc66a, 0x68a85a, 0xa6c878],
    [0x2f6a2a, 0x3a7a30, 0x285e26, 0x44843a],
    { park: 0x5fae46, water: 0x1f8fa6, sand: 0xeee3c4 },
    { woodBias: 0.05, lakeBias: 0.5, sea: true },
  ),
  skerries: biome(
    [0x7f8f6a, 0x8a9a72, 0x76866a, 0x93a07e, 0x9a9a86, 0x6f805e, 0xa5a890],
    [0x23402f, 0x284636, 0x1f3a2b, 0x30503c],
    { park: 0x6a8a5a, water: 0x2a4a66, sand: 0x9e978a },
    { woodBias: 0.05, lakeBias: 0.45, sea: true },
  ),
};

const BLOCK_GREYS = palette([0xa8a397, 0x9c978b, 0xb7ae9c, 0x8f8b84, 0xc2b8a3]);
const STREET = new THREE.Color(0xd2cdc0);
/** A country road: a little darker than a town street, so it reads against pale fields. */
const ROAD = new THREE.Color(0xb3ab9b);

/**
 * The continental palette, indexed by the BIOME_* constants in the shader. Tones chosen to read as a
 * planet from orbit: deep blue oceans, tan and ochre deserts, olive steppe, mid-green grassland,
 * dark forest, grey-brown rock and white snow.
 */
const BIOMES = palette([
  0x1b3a5e, // 0 deep ocean
  0x2c6a8f, // 1 shallow sea
  0xd6c79a, // 2 beach
  0xd9bd84, // 3 desert, light
  0xc49a62, // 4 desert, dark
  0xa9a35e, // 5 steppe
  0x86a44e, // 6 grassland
  0x2f5a2c, // 7 forest
  0x22512a, // 8 rainforest
  0x8c8275, // 9 rock, light
  0x6a6258, // 10 rock, dark
  0xeef1f4, // 11 snow
  0x8e977a, // 12 tundra
  0x9b968b, // 13 city, from afar
]);

/** The mean of a palette — what a patch drawn from it averages out to, seen from too far to resolve. */
function average(colours: THREE.Color[]): THREE.Color {
  const sum = new THREE.Color(0, 0, 0);
  for (const colour of colours) sum.add(colour);
  return sum.multiplyScalar(1 / colours.length);
}

/**
 * What continental farmland — the pastoral landscape — averages out to from afar, where the continental
 * painter stops drawing its fields (see continentLand): mostly fields, some woods, a few towns.
 */
function farmAverage(biome: BiomePalette): THREE.Color {
  return average(biome.fields)
    .multiplyScalar(0.8)
    .add(average(biome.woods).multiplyScalar(0.15))
    .add(average(BLOCK_GREYS).multiplyScalar(0.05));
}

/** How much of the light a thick cloud keeps off the land below it. */
const CLOUD_SHADOW = 0.45;

/** How brightly the land glows in its own colours — the interior is lit by its mirrors and windows, not by whichever way the viewer's key light falls. */
const LAND_GLOW = 0.35;

/**
 * `landInstance` is for an InstancedMesh of land rings (a Diskworld's levels): per instance, (scale,
 * level) — the ring's length as a fraction of the strip's, and its index, which seeds it. A mesh
 * without the attribute reads (0, 0), taken as an ordinary, unscaled strip.
 */
const LAND_VERTEX_DECLARATIONS = /* glsl */ `
attribute vec3 landUV;
attribute vec2 landInstance;
varying vec3 vLand;
flat varying float vLandScale;
`;

/**
 * The integer hash (the same as noise.ts's `hash`, which GLSL ES 3.0's unsigned arithmetic reproduces
 * bit for bit), value noise periodic in x so it wraps round a ring, and fractal noise built on it —
 * shared by the land and cloud shaders.
 */
export const NOISE_GLSL = /* glsl */ `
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
/** Fractal value noise: 'octaves' layers, each twice the frequency and half the weight of the last. Periodic in x with whole-number 'period' at the base frequency — which stays whole at every octave. */
float landFbm(vec2 q, float period, uint seed, int octaves) {
  float sum = 0.0;
  float weight = 0.5;
  float total = 0.0;
  float frequency = 1.0;
  for (int octave = 0; octave < 6; octave++) {
    if (octave >= octaves) break;
    sum += weight * landNoise(q.x * frequency, q.y * frequency, period * frequency, seed + uint(octave) * 31u);
    total += weight;
    weight *= 0.5;
    frequency *= 2.0;
  }
  return sum / total;
}

`;

/** The cloud deck — see cloudCover. Shared by the clouds themselves and the land, which takes their shadows. */
const CLOUD_GLSL = /* glsl */ `
uniform vec2 uCloudLattice;
uniform float uCloudPeriodic;
uniform float uCloudTime;
uniform float uCloudCover;
uniform uint uCloudSeed;

/**
 * Cloud density, 0 (clear sky) to 1, at (along 0…1, across 0…1) on land strip 'strip': domain-warped
 * fractal noise, drifting along the strip with time. Each strip of a habitat (an O'Neill-style
 * cylinder's three) has its own weather.
 */
float cloudDensity(vec2 p, float strip) {
  uint seed = uCloudSeed + uint(strip + 0.5) * 101u;
  float period = uCloudPeriodic > 0.5 ? uCloudLattice.x : 1.0e7;
  vec2 q = p * uCloudLattice + vec2(uCloudTime, 0.0);
  vec2 warp = vec2(landFbm(q + vec2(1.7, 9.2), period, seed + 3u, 3), landFbm(q + vec2(8.3, 2.8), period, seed + 5u, 3)) - 0.5;
  float n = landFbm(q + warp * 1.6, period, seed, 5);
  return smoothstep(1.0 - uCloudCover, 1.0 - uCloudCover + 0.12, n);
}
`;

/**
 * The land-use painter, per pixel. `landUV` is (along 0…1, across 0…1, strip index): several strips
 * of one habitat — an O'Neill's three — share a material and differ only in seed.
 */
const LAND_FRAGMENT_DECLARATIONS = /* glsl */ `
varying vec3 vLand;
flat varying float vLandScale;
uniform vec2 uLandCells;
uniform vec3 uFeaturesAlong;
uniform vec3 uFeaturesAcross;
uniform float uPeriodic;
uniform vec2 uRiverCycles;
uniform vec2 uRiverPhases;
uniform float uRiverHalfWidth;
uniform float uRiverMeander;
uniform float uLakes;
uniform float uLakeBand;
uniform float uUrbanFraction;
uniform int uLandLayout;
uniform uint uLandSeed;
uniform vec3 uFieldGreens[${FIELD_TONES}];
uniform vec3 uForestGreens[${WOOD_TONES}];
uniform float uBiomeWoodBias;
uniform float uBiomeLakeBias;
uniform float uBiomeSea;
uniform vec3 uSand;
uniform vec3 uBlockGreys[${BLOCK_GREYS.length}];
uniform vec3 uStreet;
uniform vec3 uWater;
uniform vec3 uPark;
uniform vec3 uRoad;
uniform float uContinental;
uniform vec2 uStripM;
uniform vec2 uContinentLattice;
uniform vec2 uCityLattice;
uniform vec3 uBiomes[${BIOMES.length}];
uniform vec3 uFarmAverage;
uniform vec3 uForestAverage;
uniform float uCloudShadow;
uniform vec3 uGroundTint;
uniform float uGroundBlend;

${NOISE_GLSL}
${CLOUD_GLSL}
/** One feature's noise at a point given as (along 0…1, across 0…1). Off a ring, the period is just never reached. */
float landFeature(vec2 p, float along, float across, uint seed) {
  float period = uPeriodic > 0.5 ? along : 1.0e7;
  return landNoise(p.x * along, p.y * across, period, seed);
}

/** A town at a level of detail: at full detail its street grid, blocks and parks; coarser, a mosaic of lot greys with the street tone mixed in — sampling the street grid itself at a stride would alias into stripes. */
vec3 townLevel(uint level, uint i, uint j, uint seed) {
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

/** Woods: stands of trees two cells across. */
vec3 woodLevel(uint i, uint j, uint seed) {
  return uForestGreens[int(landHash(i >> 1u, j >> 1u, seed, 3u) * ${WOOD_TONES}.0)];
}

/**
 * A field, keyed by its (column, row): sown in strips of two tones, STRIPE_CELLS wide, along it or
 * across it — or one tone, when both picks agree.
 *
 * At a coarser level the strips widen to stay at least one of its cells across, as the woods' stands
 * do, so a field still reads as striped from afar. Drawn true to width instead, they'd be sampled at a
 * stride wider than themselves — and a regular pattern sampled that way doesn't coarsen, it aliases
 * into moiré bands.
 */
vec3 stripedField(uint column, uint row, uint i, uint j, uint seed, uint level) {
  vec3 first = uFieldGreens[int(landHash(column, row, seed, 59u) * ${FIELD_TONES}.0)];
  vec3 second = uFieldGreens[int(landHash(column, row, seed, 61u) * ${FIELD_TONES}.0)];
  uint width = max(1u, ${STRIPE_CELLS}u >> level);
  uint stripe = ((landHash(column, row, seed, 67u) < 0.5 ? i : j) >> level) / width;
  return (stripe & 1u) == 0u ? first : second;
}

/** Countryside: woods where their noise rises — more readily by 'woodBias', from the layout — fields elsewhere. */
vec3 countryLevel(uint level, vec2 p, uint i, uint j, uint seed, vec3 featuresAlong, float woodBias) {
  if (landFeature(p, featuresAlong.y, uFeaturesAcross.y, seed + 23u) > 0.6 - woodBias - uBiomeWoodBias) return woodLevel(i, j, seed);
  // Fields: FIELD_CELLS blocks, offset row to row so their boundaries don't line up into a grid.
  uint fieldRow = j / ${FIELD_CELLS[1]}u;
  uint fieldColumn = (i + uint(landHash(fieldRow, seed, 6u) * ${FIELD_CELLS[0]}.0)) / ${FIELD_CELLS[0]}u;
  return stripedField(fieldColumn, fieldRow, i, j, seed, level);
}

// The layouts — LAND_LAYOUTS' order.
${LAND_LAYOUTS.map((layout, index) => `#define LAYOUT_${layout.replace(/[A-Z]/g, (c) => `_${c}`).toUpperCase()} ${index}`).join('\n')}

// What landUse says a point is.
#define USE_COUNTRY 0
#define USE_TOWN 1
#define USE_STREET 2
#define USE_PARK 3
#define USE_HEDGE 4
#define USE_WOOD 5
#define USE_CROP 6
#define USE_WATER 7

/**
 * How far 'p' is from the shore of the nearest lake, m — negative inside one. A lake is where the lake
 * noise clears its bar — lowered by 'lakeBias', from the layout, and the biome's, and raised out of reach
 * on land that isn't level. Near a shore, the distance is the noise's height under the bar over its
 * slope, as the continental coast's is; further off, it's just "far".
 */
float lakeShoreM(vec2 p, float b, vec3 featuresAlong, uint seed, float lakeBias, vec2 stripM) {
  if (uLakes < 0.5) return 1.0e9;
  // Lakes need level ground: past the level band the bar rises out of reach, starting a quarter of the way
  // in from its edge so shorelines curve away from the slope rather than stopping dead along it.
  float lakeBar = 0.86 + 0.2 * smoothstep(0.75 * uLakeBand, uLakeBand, abs(b)) - lakeBias - uBiomeLakeBias;
  float n = landFeature(p, featuresAlong.z, uFeaturesAcross.z, seed + 17u);
  if (n > lakeBar) return -1.0;
  if (n < lakeBar - 0.1) return 1.0e9;
  vec2 stepP = ${SHORE_STEP_M.toFixed(1)} / stripM;
  float east = landFeature(p + vec2(stepP.x, 0.0), featuresAlong.z, uFeaturesAcross.z, seed + 17u) - n;
  float north = landFeature(p + vec2(0.0, stepP.y), featuresAlong.z, uFeaturesAcross.z, seed + 17u) - n;
  float slope = length(vec2(east, north)) / ${SHORE_STEP_M.toFixed(1)};
  return (lakeBar - n) / max(slope, 1.0e-7);
}

/** Whole periods of 'spacingM' in 'lengthM', and at least 'least' — whole so that a band or a lattice closes round a ring. */
float periods(float lengthM, float spacingM, float least) {
  return max(least, floor(lengthM / spacingM + 0.5));
}

/** Distance, m, to the nearest of a family of parallel roads every 'spacingM', the first half a spacing in. */
float parallelRoadsM(float xM, float spacingM) {
  return abs(fract(xM / spacingM) - 0.5) * spacingM;
}

/**
 * Whether the town lattice's edge from node (x, y) — along it for 'across' 0, across it for 1 — is a
 * road: most edges that touch a town (a lattice node whose town noise is high, since value noise peaks
 * at its nodes, and that's where a town's centre is), and a sparser scatter of lanes besides.
 */
bool latticeRoad(float x, float y, uint across, float period, uint seed, float f) {
  uint x0 = uint(int(mod(x, period)));
  uint y0 = uint(int(y));
  uint x1 = across == 1u ? x0 : uint(int(mod(x + 1.0, period)));
  uint y1 = across == 1u ? y0 + 1u : y0;
  float node = max(landHash(x0, y0, seed + 5u), landHash(x1, y1, seed + 5u));
  float pick = landHash(x0, y0, seed + 79u, across);
  return pick < (node > 0.9 - f ? 0.8 : 0.3);
}

/**
 * The unplanned scatter's roads, m to the nearest: along the edges of the town lattice — so through
 * every town's centre — each winding gently, and pinned at the nodes so neighbouring edges meet.
 */
float latticeRoadsM(vec2 p, vec2 stripM, vec3 featuresAlong, uint seed, float f) {
  vec2 lattice = vec2(featuresAlong.x, uFeaturesAcross.x);
  float period = uPeriodic > 0.5 ? featuresAlong.x : 1.0e7;
  vec2 q = p * lattice;
  vec2 q0 = floor(q);
  vec2 t = q - q0;
  vec2 unitM = stripM / lattice;
  float best = 1.0e9;
  // The four edges round this lattice cell: the two along it, below and above, and the two across, either side.
  for (int e = 0; e < 2; e++) {
    float y = q0.y + float(e);
    if (latticeRoad(q0.x, y, 0u, period, seed, f)) {
      float bend = 0.08 * sin(PI * t.x) * (2.0 * landHash(uint(int(mod(q0.x, period))), uint(int(y)), seed + 83u) - 1.0);
      best = min(best, abs(q.y - y - bend) * unitM.y);
    }
    float x = q0.x + float(e);
    if (latticeRoad(x, q0.y, 1u, period, seed, f)) {
      float bend = 0.08 * sin(PI * t.y) * (2.0 * landHash(uint(int(mod(x, period))), uint(int(q0.y)), seed + 89u) - 1.0);
      best = min(best, abs(q.x - x - bend) * unitM.x);
    }
  }
  return best;
}

/**
 * What the land at 'p' is used for, under the habitat's layout (see LandLayout): the town noise for
 * 'scattered'; for the planned layouts, a shape drawn to the strip in metres, sized so that town covers
 * uUrbanFraction of it. 'b' is across in −1…1, 'river' the river's centre line there. A patchwork parcel
 * sown with a crop returns its colour in 'crop'. For the countryside, 'lakeBias' and 'woodBias' say how
 * much more (or, negative, less) readily lakes and woods form there than in the unplanned scatter, and
 * 'roadM' how far it is to the nearest country road — the roads linking the towns, laid out to suit
 * the plan.
 */
int landUse(uint level, uint i, uint j, vec2 p, float b, float river, uint seed, vec2 cells, vec3 featuresAlong,
    out vec3 crop, out float lakeBias, out float woodBias, out float roadM) {
  crop = vec3(0.0);
  lakeBias = 0.0;
  woodBias = 0.0;
  roadM = 1.0e9;
  float f = uUrbanFraction;
  float town = landFeature(p, featuresAlong.x, uFeaturesAcross.x, seed + 5u);
  vec2 stripM = cells * ${LAND_CELL_M.toFixed(1)};
  vec2 m = p * stripM;
  if (uLandLayout == LAYOUT_SCATTERED || f >= 1.0) {
    if (level <= ${ROAD_MAX_LEVEL}u) roadM = latticeRoadsM(p, stripM, featuresAlong, seed, f);
    return town > 1.0 - f ? USE_TOWN : USE_COUNTRY;
  }
  bool fine = level == 0u;
  // −1…1, on the town lattice: a planned edge wanders a block or so either side of its line.
  float jitter = 2.0 * landFeature(p, featuresAlong.x, uFeaturesAcross.x, seed + 29u) - 1.0;

  if (uLandLayout == LAYOUT_BANDED || uLandLayout == LAYOUT_SECTORS) {
    // Bands across the land (running its length), or sectors along it: in each period, a band of
    // city f of it wide — centred in the period, or straddling its ends, so a single band sits either
    // down the middle or along both sides.
    bool banded = uLandLayout == LAYOUT_BANDED;
    float spanM = banded ? stripM.y : stripM.x;
    float n = min(${MAX_CITY_BANDS}.0, banded ? periods(spanM, ${BAND_SPACING_M.toFixed(1)}, 1.0) : periods(spanM, ${SECTOR_SPACING_M.toFixed(1)}, 3.0));
    float periodM = spanM / n;
    float phase = landHash(seed, 37u, 1u) < 0.5 ? 0.0 : 0.5;
    float wander = jitter * min(${PLANNED_EDGE_JITTER_M.toFixed(1)}, 0.2 * f * periodM);
    float t = fract(((banded ? m.y : m.x) + wander) / periodM + phase);
    // How far out of the city, in metres, and as a fraction of the way to the middle of the countryside.
    float outside = abs(t - 0.5) - 0.5 * f;
    if (outside < 0.0) return USE_TOWN;
    float outsideM = outside * periodM;
    float middle = outside / max(0.5 - 0.5 * f, 1.0e-6);
    // A woodland belt along the city's edge, fields beyond; lakes strung down the middle.
    woodBias = mix(0.45, -0.08, smoothstep(0.6, 1.0, outsideM / ${CITY_WOODLAND_BELT_M.toFixed(1)}));
    lakeBias = 0.1 * smoothstep(0.3, 1.0, middle) - 0.06;
    // Roads straight across the countryside from city to city, every ROAD_SPACING_M, and one down its middle.
    float crossM = parallelRoadsM(banded ? m.x : m.y, ${ROAD_SPACING_M.toFixed(1)});
    roadM = min(crossM, min(t, 1.0 - t) * periodM);
    return USE_COUNTRY;
  }

  if (uLandLayout == LAYOUT_TWIN_CITIES) {
    // Distance to the nearer pole, as a fraction of the span between them: the two ends of an open
    // strip, or two opposite points round a ring. Each city reaches f/2 of the way out, on average
    // across the land — further down its middle than at its sides, so it comes out rounded.
    bool ring = uPeriodic > 0.5;
    float spanM = ring ? 0.5 * stripM.x : stripM.x;
    float u = ring ? fract(2.0 * p.x + landHash(seed, 37u, 2u)) : p.x;
    float reach = 0.45 * f * (1.15 - 0.45 * b * b);
    float d = min(u, 1.0 - u) + jitter * min(${PLANNED_EDGE_JITTER_M.toFixed(1)} / spanM, 0.25 * reach);
    if (d < reach) return USE_TOWN;
    // Farmland round the cities, growing wilder toward the midpoint: woods closing in, then lakes.
    float wild = clamp((d - reach) / max(0.5 - reach, 1.0e-6), 0.0, 1.0);
    woodBias = 0.38 * smoothstep(0.3, 1.0, wild) - 0.12;
    lakeBias = 0.1 * smoothstep(0.45, 1.0, wild) - 0.05;
    // Highways from pole to pole, winding a little — one down the land, or more on wider land.
    float bend = 0.04 * stripM.y * sin(2.0 * PI * (2.0 * u + landHash(seed, 37u, 3u)));
    roadM = parallelRoadsM(m.y + bend, stripM.y / periods(stripM.y, ${ROAD_SPACING_M.toFixed(1)}, 1.0));
    // Past the edge, satellite towns, thinning out to open country.
    float fringe = (d - reach) / (0.6 * reach);
    return fringe < 1.0 && town > 0.68 + 0.32 * fringe ? USE_TOWN : USE_COUNTRY;
  }

  if (uLandLayout == LAYOUT_PATCHWORK) {
    // Parcels in courses across the land, each course offset like brickwork.
    float rows = periods(stripM.y, ${PARCEL_ACROSS_M.toFixed(1)}, 1.0);
    float rowM = stripM.y / rows;
    float row = min(floor(m.y / rowM), rows - 1.0);
    float columns = periods(stripM.x, ${PARCEL_ALONG_M.toFixed(1)}, 1.0);
    float columnM = stripM.x / columns;
    float x = m.x / columnM + landHash(uint(row), seed, 43u);
    uint column = uint(mod(floor(x), columns));
    uint course = uint(row);
    // No natural lakes in surveyed land: its water is in parcels of its own.
    lakeBias = -1.0;
    // Roads on every third course boundary out from the middle — not the walls — and straight across
    // every ROAD_SPACING_M and a half, cutting through the parcels.
    float middleRow = floor(0.5 * rows);
    float nearestRoad = middleRow + 3.0 * floor((m.y / rowM - middleRow) / 3.0 + 0.5);
    float alongM = nearestRoad > 0.0 && nearestRoad < rows ? abs(m.y - nearestRoad * rowM) : 1.0e9;
    roadM = min(alongM, parallelRoadsM(m.x, ${(1.5 * ROAD_SPACING_M).toFixed(1)}));
    // Each parcel's leading cells, along and across, are its boundary: a street round a city parcel, a hedgerow round a farm's.
    bool boundary = fine && (fract(x) * columnM < ${LAND_CELL_M.toFixed(1)} || m.y - row * rowM < ${LAND_CELL_M.toFixed(1)});
    if (landHash(column, course, seed, 47u) < f) return boundary ? USE_STREET : USE_TOWN;
    // A reservoir — only on level ground, where lakes could form at all. Under a water biome, the other
    // way about: most of the parcels are sea, the farms polders among them, its roads running on dikes.
    float parcelB = ((row + 0.5) * rowM / stripM.y) * 2.0 - 1.0;
    bool levelGround = uLakes > 0.5 && abs(parcelB) < 0.75 * uLakeBand;
    float flood = landHash(column, course, seed, 73u);
    if (levelGround && uBiomeSea > 0.5 && flood > 0.25) return USE_WATER;
    if (boundary) return USE_HEDGE;
    if (levelGround && flood < 0.07) return USE_WATER;
    if (landHash(column, course, seed, 53u) < 0.22 + uBiomeWoodBias) return USE_WOOD;
    // One crop to a parcel — a single field the size of it.
    crop = stripedField(column, course, i, j, seed, level);
    return USE_CROP;
  }

  if (uLandLayout == LAYOUT_RIVERSIDE) {
    // Out from the river's banks, in metres; the city reaches f of the half-strip out on each side.
    float halfWidthM = 0.5 * stripM.y;
    float fromBankM = (abs(b - river) - uRiverHalfWidth) * halfWidthM;
    if (level <= 1u && fromBankM < ${RIVERBANK_PARK_M.toFixed(1)}) return USE_PARK;
    float reachM = f * halfWidthM + jitter * min(${PLANNED_EDGE_JITTER_M.toFixed(1)}, 0.3 * f * halfWidthM);
    if (fromBankM < reachM) return USE_TOWN;
    // Farmland out from the city, wooded where it meets the walls.
    woodBias = 0.4 * smoothstep(0.75, 0.95, abs(b)) - 0.05;
    // A highway either side, parallel to the city a third of the way out to the walls, and lanes out to them.
    float highwayM = abs(fromBankM - (f + 0.35 * (1.0 - f)) * halfWidthM);
    roadM = min(highwayM, parallelRoadsM(m.x, ${ROAD_SPACING_M.toFixed(1)}));
    return USE_COUNTRY;
  }

  if (uLandLayout == LAYOUT_GARDEN_CITIES) {
    // A hexagonal lattice of hexagonal towns, every other row offset half a spacing, each with a flat
    // side square-on to each of its six neighbours; each town's area its cell's share f, give or take a
    // little town to town.
    float rows = periods(stripM.y, ${GARDEN_SPACING_M.toFixed(1)} * 0.8660254, 1.0);
    float rowM = stripM.y / rows;
    float columns = periods(stripM.x, rowM / 0.8660254, 1.0);
    float columnM = stripM.x / columns;
    // The hexagon's apothem — centre to the middle of a side — for an area of 2√3·apothem².
    float radiusM = sqrt(f * columnM * rowM / (2.0 * 1.7320508));
    // Its sides face the neighbours: along the row, and the two diagonals to the rows either side —
    // the lattice's own, so the towns still tile when rounding to whole rows squashes it a little.
    vec2 diagonalUp = normalize(vec2(0.5 * columnM, rowM));
    vec2 diagonalDown = vec2(-diagonalUp.x, diagonalUp.y);
    float row0 = floor(m.y / rowM);
    // The nearest town, by hexagonal distance over its own apothem, and both in metres.
    float nearest = 1.0e9;
    float nearestM = 0.0;
    float nearestRadiusM = 1.0;
    // Parkways along the lattice's three directions, so each town has one to each of its six neighbours.
    float parkwayM = 1.0e9;
    for (int k = -1; k <= 1; k++) {
      float row = row0 + float(k);
      if (row < 0.0 || row >= rows) continue;
      float offset = 0.5 * mod(row, 2.0);
      float column = floor(m.x / columnM - offset);
      vec2 centreM = vec2((column + 0.5 + offset) * columnM, (row + 0.5) * rowM);
      float townRadiusM = radiusM * (0.85 + 0.3 * landHash(uint(mod(column, columns)), uint(row), seed, 71u));
      vec2 offsetM = m - centreM;
      parkwayM = min(parkwayM, min(abs(offsetM.y), min(abs(offsetM.x * diagonalUp.y - offsetM.y * diagonalUp.x),
        abs(offsetM.x * diagonalDown.y - offsetM.y * diagonalDown.x))));
      float distanceM = max(abs(offsetM.x), max(abs(dot(offsetM, diagonalUp)), abs(dot(offsetM, diagonalDown))));
      if (distanceM / townRadiusM < nearest) {
        nearest = distanceM / townRadiusM;
        nearestM = distanceM;
        nearestRadiusM = townRadiusM;
      }
    }
    if (nearest < 1.0) {
      // A pond in a park at the centre, the ring road round the edge.
      if (nearest < 0.14 && uLakes > 0.5) return USE_WATER;
      if (nearest < 0.24) return USE_PARK;
      return fine && nearestM > nearestRadiusM - ${LAND_CELL_M.toFixed(1)} ? USE_STREET : USE_TOWN;
    }
    roadM = parkwayM;
    // The green belt: a hexagonal ring of woodland round each town, open fields beyond.
    woodBias = mix(0.45, -0.1, smoothstep(0.8, 1.0, (nearest - 1.0) / ${GARDEN_BELT.toFixed(2)}));
    return USE_COUNTRY;
  }
  return town > 1.0 - f ? USE_TOWN : USE_COUNTRY;
}

/**
 * The land at a level of detail: a grid of 2^level × 2^level base cells, the cell containing
 * base cell (i0, j0) painted as the land at its centre. Level 0 is the full-detail street grid; above
 * it, the lines a cell wide — streets, hedgerows — drop out, and towns become a mosaic (see townLevel).
 */
vec3 landLevel(uint level, uint i0, uint j0, uint seed, vec2 cells, vec3 featuresAlong) {
  uint size = 1u << level;
  uint i = (i0 >> level) * size + (size >> 1u);
  uint j = (j0 >> level) * size + (size >> 1u);
  vec2 p = (vec2(float(i), float(j)) + 0.5) / cells;
  float b = p.y * 2.0 - 1.0;

  // Phases offset by the strip's own seed, as every other feature is: without it, every deck of a
  // stacked habitat — every level of a Diskworld, every floor of a dumbbell — ran its river down
  // exactly the same course, and seen end-on they lined up.
  float river = uRiverMeander * (
      0.42 * sin(uRiverCycles.x * p.x * 6.2831853 + uRiverPhases.x + 6.2831853 * landHash(seed, 31u, 1u))
    + 0.18 * sin(uRiverCycles.y * p.x * 6.2831853 + uRiverPhases.y + 6.2831853 * landHash(seed, 31u, 2u)));
  vec3 crop;
  float lakeBias;
  float woodBias;
  float roadM;
  int usage = landUse(level, i, j, p, b, river, seed, cells, featuresAlong, crop, lakeBias, woodBias, roadM);
  vec2 stripM = cells * ${LAND_CELL_M.toFixed(1)};
  float cellM = ${LAND_CELL_M.toFixed(1)} * float(size);
  // Lines drawn a cell wide out to ROAD_MAX_LEVEL — roads, beaches — at least their own width up close.
  bool lines = level <= ${ROAD_MAX_LEVEL}u;
  float lineM = 0.5 * cellM;
  // Lakes in the countryside — and, in the unplanned scatter, wherever they are, towns grown up round
  // them. But not a water biome's sea: its cities are kept dry.
  bool lakeLand = usage == USE_COUNTRY || (uLandLayout == LAYOUT_SCATTERED && uBiomeSea < 0.5);
  float shoreM = lakeLand ? lakeShoreM(p, b, featuresAlong, seed, lakeBias, stripM) : 1.0e9;
  // Country roads, over whatever countryside they cross — bridging rivers, on causeways over lakes and
  // reservoirs. Within a town, its own streets take over. Over a water biome's sea, only the planned
  // layouts' roads carry on, on causeways; the scatter's stop at the shore.
  bool countryside = usage == USE_COUNTRY || usage == USE_WOOD || usage == USE_CROP || usage == USE_HEDGE || usage == USE_WATER;
  bool roadAtSea = shoreM < 0.0 && uBiomeSea > 0.5 && uLandLayout == LAYOUT_SCATTERED;
  if (countryside && lines && !roadAtSea && roadM < max(${ROAD_HALF_WIDTH_M.toFixed(1)}, lineM)) return uRoad;
  float fromRiverM = (abs(b - river) - uRiverHalfWidth) * 0.5 * stripM.y;
  if (fromRiverM < 0.0) return uWater;
  if (usage == USE_WATER || shoreM < 0.0) return uWater;
  // Beaches round the lakes, and along a broad river through the countryside.
  float beachM = max(${BEACH_M.toFixed(1)}, lineM);
  bool broadRiver = uRiverHalfWidth * 0.5 * stripM.y >= ${BEACH_RIVER_HALF_WIDTH_M.toFixed(1)};
  if (lines && (shoreM < beachM || (usage == USE_COUNTRY && broadRiver && fromRiverM < beachM))) return uSand;
  if (usage == USE_TOWN) return townLevel(level, i, j, seed);
  if (usage == USE_STREET) return uStreet;
  if (usage == USE_PARK) return uPark;
  if (usage == USE_HEDGE) return uForestGreens[0];
  if (usage == USE_WOOD) return woodLevel(i, j, seed);
  if (usage == USE_CROP) return crop;
  return countryLevel(level, p, i, j, seed, featuresAlong, woodBias);
}

// ---- Continental style ----------------------------------------------------------------------------

/** Sea level, on the elevation scale continentElevation returns. */
#define SEA_LEVEL 0.5
// Set against the field's own spread (it has a long upper tail): about half the ring is sea, a tenth
// mountain, and a few percent snow-capped peaks, varying a good deal ring to ring.
#define ROCK_LINE (SEA_LEVEL + 0.24)
#define SNOW_LINE (SEA_LEVEL + 0.34)

/**
 * Height at a point (along 0…1, across 0…1): a domain-warped fractal field at the continent scale, for
 * coastlines that wander rather than blob; ridged noise raising mountain ranges where the land is
 * already high; and uplift along both rims, so the land climbs to ranges against the walls.
 */
float continentElevation(vec2 p, uint seed) {
  float period = uPeriodic > 0.5 ? uContinentLattice.x : 1.0e7;
  vec2 q = p * uContinentLattice;
  vec2 warp = vec2(landFbm(q + vec2(0.0, 7.3), period, seed + 41u, 3), landFbm(q + vec2(5.1, 0.0), period, seed + 43u, 3)) - 0.5;
  q += warp * 1.4;
  float e = landFbm(q, period, seed + 47u, 6);
  float ridge = 1.0 - abs(2.0 * landFbm(q * 2.0, period * 2.0, seed + 53u, 4) - 1.0);
  e += 0.15 * ridge * ridge * smoothstep(SEA_LEVEL + 0.05, SEA_LEVEL + 0.18, e);
  e += 0.15 * smoothstep(0.88, 1.0, abs(p.y * 2.0 - 1.0));
  return e;
}

float continentMoisture(vec2 p, uint seed) {
  float period = uPeriodic > 0.5 ? uContinentLattice.x * 2.0 : 1.0e7;
  return landFbm(p * uContinentLattice * 2.0 + vec2(13.7, 3.1), period, seed + 59u, 4);
}

/**
 * A continental city at a level of detail, like landLevel: at full detail its street grid; coarser, a
 * mosaic of lot greys with the street tone mixed in.
 */
vec3 cityLevel(uint level, uint i0, uint j0, uint seed) {
  uint size = 1u << level;
  uint i = (i0 >> level) * size + (size >> 1u);
  uint j = (j0 >> level) * size + (size >> 1u);
  if (level == 0u) {
    if (i % 6u == 0u || j % 5u == 0u) return uStreet;
    if (landHash(i / 6u, j / 5u, seed, 9u) < 0.08) return uPark;
    return uBlockGreys[int(landHash(i, j, seed, 4u) * ${BLOCK_GREYS.length}.0)];
  }
  float pick = landHash(i >> level, j >> level, seed + level, 4u);
  return mix(uBlockGreys[int(pick * ${BLOCK_GREYS.length}.0)], uStreet, 0.33);
}

/** Stands of trees, two base cells across, at a level of detail. */
vec3 forestLevel(uint level, uint i0, uint j0, uint seed) {
  uint i = i0 >> max(level, 1u);
  uint j = j0 >> max(level, 1u);
  return uForestGreens[int(landHash(i, j, seed + level, 3u) * ${WOOD_TONES}.0)];
}

/** How far 'x' is past 'edge', 0 to 1 across one pixel's worth of change ('aa') — a hard boundary, antialiased. */
float crossing(float x, float edge, float aa) {
  return smoothstep(edge - aa, edge + aa, x);
}

/**
 * The continental land at one pixel. Unlike the pastoral land, its large-scale fields — elevation,
 * moisture, where the cities are — are evaluated at the pixel itself, as the clouds' are, and every
 * boundary between biomes is smoothed across one pixel's change in the field it follows: coastlines and
 * snowlines come out as smooth curves at any distance, not a stair-step of coarse cells. Variation
 * within a biome is a smooth noise texture, likewise per pixel.
 *
 * The cell-based detail — the pastoral farmland (landLevel), city street grids, stands of trees — comes
 * in only while its cells are fine enough to read: past a few hundred metres a pixel it fades to the
 * average of what it would draw, which is the colour that biome shows from afar.
 */
vec3 continentLand(vec2 p, float e, float coastDistanceM, float metresPerPixel, float lod, uint level, float blend, uint i0, uint j0, uint seed, vec2 cells, vec3 featuresAlong) {
  float m = continentMoisture(p, seed);
  float eAA = max(fwidth(e), 1.0e-4);
  float mAA = max(fwidth(m), 1.0e-4);
  float texturePeriod = uPeriodic > 0.5 ? uContinentLattice.x * 40.0 : 1.0e7;
  float variation = landFbm(p * uContinentLattice * 40.0 + vec2(3.7, 1.9), texturePeriod, seed + 67u, 3);
  float cityNoise = landFeature(p, uCityLattice.x, uCityLattice.y, seed + 71u);
  float cityAA = max(fwidth(cityNoise), 1.0e-4);
  // Cell detail is drawn while base cells are under ~2^3 per pixel, gone by ~2^5 (320 m cells).
  float detail = 1.0 - smoothstep(3.0, 5.0, lod);

  // Moisture bands, dry to wet: desert, steppe, farmland, forest, rainforest.
  vec3 farm = uFarmAverage;
  vec3 forest = uForestAverage;
  vec3 city = mix(uBiomes[13], uBlockGreys[int(variation * ${BLOCK_GREYS.length}.0)], 0.5);
  if (detail > 0.0) {
    vec3 pastoral = landLevel(level, i0, j0, seed, cells, featuresAlong);
    vec3 stands = forestLevel(level, i0, j0, seed);
    vec3 streets = cityLevel(level, i0, j0, seed);
    if (blend > 0.0) {
      pastoral = mix(pastoral, landLevel(level + 1u, i0, j0, seed, cells, featuresAlong), blend);
      stands = mix(stands, forestLevel(level + 1u, i0, j0, seed), blend);
      streets = mix(streets, cityLevel(level + 1u, i0, j0, seed), blend);
    }
    farm = mix(farm, pastoral, detail);
    forest = mix(forest, stands, detail);
    city = mix(city, streets, detail);
  }
  vec3 colour = mix(uBiomes[3], uBiomes[4], smoothstep(0.42, 0.58, variation));
  colour = mix(colour, uBiomes[5] * (0.94 + 0.12 * variation), crossing(m, 0.38, mAA));
  colour = mix(colour, farm, crossing(m, 0.44, mAA));
  colour = mix(colour, forest, crossing(m, 0.58, mAA));
  colour = mix(colour, uBiomes[8] * (0.92 + 0.16 * variation), crossing(m, 0.66, mAA));

  // With height: tundra below the rock line, then bare rock, then snow.
  colour = mix(colour, uBiomes[12], crossing(e, ROCK_LINE - 0.05, eAA));
  colour = mix(colour, mix(uBiomes[9], uBiomes[10], smoothstep(0.4, 0.6, variation)), crossing(e, ROCK_LINE, eAA));
  colour = mix(colour, uBiomes[11], crossing(e, SNOW_LINE, eAA));

  // Cities, on the lowlands.
  float citySite = crossing(cityNoise, 1.0 - uUrbanFraction * 0.45, cityAA) * (1.0 - crossing(e, SEA_LEVEL + 0.12, eAA));
  colour = mix(colour, city, citySite);

  // The coast: a beach BEACH_WIDTH_M wide on the ground — narrower than a pixel from afar, where it
  // thins to a faint line rather than a band kilometres across — then the sea, shallow to deep.
  colour = mix(uBiomes[2], colour, crossing(coastDistanceM, ${BEACH_WIDTH_M.toFixed(1)}, max(metresPerPixel, 1.0)));
  vec3 sea = mix(uBiomes[0], uBiomes[1], smoothstep(SEA_LEVEL - 0.08, SEA_LEVEL, e)) * (0.97 + 0.06 * variation);
  return mix(sea, colour, crossing(e, SEA_LEVEL, eAA));
}

/**
 * The elevation field's slope at 'p' ('e' is its value there), per metre along and across — taken over
 * at least 2 km, or a few pixels, so it follows the terrain's shape rather than its finest octave.
 */
vec2 continentSlope(vec2 p, float e, float metresPerPixel, uint seed) {
  float stepM = max(2000.0, 3.0 * metresPerPixel);
  vec2 offset = stepM / uStripM;
  float east = continentElevation(p + vec2(offset.x, 0.0), seed) - e;
  float north = continentElevation(p + vec2(0.0, offset.y), seed) - e;
  return vec2(east, north) / stepM;
}

/** Relief shading from the slope, lit from the −along, −across quarter, over land only — fading out at the coast. */
float continentShade(vec2 slope, float e) {
  // Slope in elevation units per 100 km.
  float lit = -(slope.x + slope.y) * 100000.0;
  return mix(1.0, clamp(1.0 + 0.6 * lit, 0.6, 1.35), smoothstep(SEA_LEVEL, SEA_LEVEL + 0.01, e));
}

/**
 * The shadow of the cloud deck, if the habitat has one. The light it blocks comes from the spin axis
 * (a Bishop ring's sun at its hub), so every cloud's shadow falls straight below it — at the same
 * (along, across) — and seen from an angle the two separate by the cloud deck's height.
 */
float cloudShade(vec3 land) {
  if (uCloudShadow < 0.5) return 1.0;
  return 1.0 - ${CLOUD_SHADOW.toFixed(2)} * cloudDensity(land.xy, land.z);
}

vec3 habitatLand(vec3 land, float scale) {
  // Rounded, not truncated: the strip index is the same at every vertex, but interpolation can still
  // hand a pixel 0.9999999 for 1.0, and truncating that flickers it to another strip's seed.
  uint seed = uLandSeed + uint(land.z + 0.5) * 100u;
  // An instanced ring drawn at 'scale' times the strip's length (see landInstance) keeps its cells and
  // features their usual size on the ground by having proportionally fewer of them along — still whole
  // numbers, so each ring closes on itself.
  vec2 cells = vec2(max(1.0, floor(uLandCells.x * scale + 0.5)), uLandCells.y);
  vec3 featuresAlong = max(vec3(1.0), floor(uFeaturesAlong * scale + 0.5));
  if (uPeriodic < 0.5) featuresAlong = uFeaturesAlong * scale;
  vec2 cellCoord = land.xy * cells;
  // Base cells per pixel decides the level: the finest grid whose cells are still about a pixel
  // wide. Between two levels, a short cross-fade rather than a pop.
  vec2 footprint = fwidth(cellCoord);
  float lod = clamp(log2(max(max(footprint.x, footprint.y) * 1.25, 1.0)), 0.0, 20.0);
  uint level = uint(lod);
  float blend = smoothstep(0.35, 0.65, fract(lod));

  uint i0 = uint(mod(floor(cellCoord.x), cells.x));
  uint j0 = uint(min(floor(cellCoord.y), ceil(cells.y) - 1.0));
  if (uContinental > 0.5) {
    float e = continentElevation(land.xy, seed);
    float metresPerPixel = max(footprint.x * uStripM.x / cells.x, footprint.y * uStripM.y / cells.y);
    vec2 slope = continentSlope(land.xy, e, metresPerPixel, seed);
    // How far inland this is, m: its height above the sea over the slope down to it.
    float coastDistanceM = (e - SEA_LEVEL) / max(length(slope), 1.0e-12);
    vec3 continent = continentLand(land.xy, e, coastDistanceM, metresPerPixel, lod, level, blend, i0, j0, seed, cells, featuresAlong);
    return continent * continentShade(slope, e) * cloudShade(land);
  }
  vec3 colour = landLevel(level, i0, j0, seed, cells, featuresAlong);
  if (blend > 0.0) colour = mix(colour, landLevel(level + 1u, i0, j0, seed, cells, featuresAlong), blend);
  return colour * cloudShade(land);
}
`;

/**
 * The land's material: a matte MeshStandardMaterial whose colour comes from the painter above, and
 * which glows faintly in that colour (LAND_GLOW). Every land material shares one compiled program —
 * all that differs between habitats is uniforms.
 */
export function landMaterial(strip: LandStrip, options: LandscapeOptions): THREE.MeshStandardMaterial {
  const parameters = landscapeParameters(strip, options);
  const biome = BIOME_PALETTE[parameters.biome];
  const uniforms = {
    uLandCells: { value: new THREE.Vector2(parameters.alongCells, parameters.acrossCells) },
    uFeaturesAlong: { value: new THREE.Vector3(...parameters.featuresAlong) },
    uFeaturesAcross: { value: new THREE.Vector3(...parameters.featuresAcross) },
    uPeriodic: { value: parameters.periodic ? 1 : 0 },
    uRiverCycles: { value: new THREE.Vector2(...parameters.riverCycles) },
    uRiverPhases: { value: new THREE.Vector2(...parameters.riverPhases) },
    uRiverHalfWidth: { value: parameters.riverHalfWidth },
    uRiverMeander: { value: parameters.riverMeander },
    uLakes: { value: parameters.lakes ? 1 : 0 },
    uLakeBand: { value: parameters.lakeBand },
    uUrbanFraction: { value: parameters.urbanFraction },
    uLandLayout: { value: LAND_LAYOUTS.indexOf(parameters.layout) },
    uLandSeed: { value: parameters.seed },
    uFieldGreens: { value: biome.fields },
    uForestGreens: { value: biome.woods },
    uBiomeWoodBias: { value: biome.woodBias },
    uBiomeLakeBias: { value: biome.lakeBias },
    uBiomeSea: { value: biome.sea ? 1 : 0 },
    uSand: { value: biome.sand },
    uBlockGreys: { value: BLOCK_GREYS },
    uStreet: { value: STREET },
    uWater: { value: biome.water },
    uPark: { value: biome.park },
    uRoad: { value: ROAD },
    uContinental: { value: parameters.continental ? 1 : 0 },
    uStripM: { value: new THREE.Vector2(...(parameters.continental?.stripM ?? [1, 1])) },
    uContinentLattice: { value: new THREE.Vector2(...(parameters.continental?.continentLattice ?? [1, 1])) },
    uCityLattice: { value: new THREE.Vector2(...(parameters.continental?.cityLattice ?? [1, 1])) },
    uBiomes: { value: BIOMES },
    uFarmAverage: { value: farmAverage(biome) },
    uForestAverage: { value: average(biome.woods) },
    // Shared with the cloud material by reference, so the two drift in step.
    ...(options.clouds?.uniforms ?? noClouds()),
    uCloudShadow: { value: options.clouds ? 1 : 0 },
    uGroundTint: { value: options.ground?.color ?? new THREE.Color(0, 0, 0) },
    uGroundBlend: { value: options.ground?.blend ?? 0 },
  };
  const material = new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0 });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${LAND_VERTEX_DECLARATIONS}`)
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\n\tvLand = landUV + vec3(0.0, 0.0, landInstance.y);\n\tvLandScale = landInstance.x > 0.0 ? landInstance.x : 1.0;',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${LAND_FRAGMENT_DECLARATIONS}`)
      .replace('#include <color_fragment>', '#include <color_fragment>\n\tvec3 landRGB = mix(habitatLand(vLand, vLandScale), uGroundTint, uGroundBlend);\n\tdiffuseColor.rgb *= landRGB;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n\ttotalEmissiveRadiance += landRGB * ${LAND_GLOW.toFixed(3)};`);
  };
  material.customProgramCacheKey = () => 'habitat-land';
  material.userData.landscape = parameters;
  LAND_SOURCES.set(material, { strip, options });
  return material;
}

/** What each land material was made from, so another hull's can be made from the same (see varyLandByHull). */
const LAND_SOURCES = new WeakMap<THREE.Material, { strip: LandStrip; options: LandscapeOptions }>();

/**
 * Gives the copy of a hull at index 'hull' of a complex (hull 0 being the original) land of its own:
 * every land material under 'root' swapped for one with its own seed — its own towns, woods and river
 * course, under the same layout — and, where the original's biome was rolled, its own roll of that.
 * Copies made by cloning share the original's materials, so without this every hull of an O'Neill pair
 * or a cluster would be the same land, field for field. Returns the materials it made, for the caller to
 * dispose of if they aren't otherwise in its tree. Every land material shares one compiled program, so
 * each costs only its uniforms.
 */
export function varyLandByHull(root: THREE.Object3D, hull: number): THREE.Material[] {
  if (hull === 0) return [];
  const made = new Map<THREE.Material, THREE.Material>();
  root.traverse((node) => {
    if (!(node instanceof THREE.Mesh) || Array.isArray(node.material)) return;
    const source = LAND_SOURCES.get(node.material);
    if (!source) return;
    let variant = made.get(node.material);
    if (!variant) {
      const { options } = source;
      variant = landMaterial(source.strip, {
        ...options,
        seed: options.seed + hull * 7919,
        biome: options.biome === undefined ? undefined : landBiome(options.seed, hull),
      });
      made.set(node.material, variant);
    }
    node.material = variant;
  });
  return [...made.values()];
}

// ---------------------------------------------------------------------------
// Clouds
// ---------------------------------------------------------------------------

/** Lattice spacing of the cloud field, m: weather systems a few hundred kilometres across, broken into banks and streets by its finer octaves. */
export const CLOUD_SPACING_M = 250_000;
/** How much of the sky is cloud: the threshold the field must clear, as a fraction from the top. About a third of the sky, in practice. */
const CLOUD_COVER = 0.45;
/** Drift, in cloud lattice cells per second — a weather system's width every forty minutes, about 100 m/s: jet-stream fast, so it can be seen moving. */
const CLOUD_DRIFT_PER_S = 1 / 2400;
/** How opaque the thickest cloud is. */
const CLOUD_OPACITY = 0.85;

/**
 * A habitat's cloud deck: the uniforms its clouds and its land's cloud shadows share, and `update` to
 * drift them. Laid out on the same (along, across) strip as the land beneath, so a cloud and its shadow
 * share coordinates.
 */
export interface CloudCover {
  uniforms: {
    uCloudLattice: { value: THREE.Vector2 };
    uCloudPeriodic: { value: number };
    uCloudTime: { value: number };
    uCloudCover: { value: number };
    uCloudSeed: { value: number };
  };
  update(elapsedS: number): void;
}

export function cloudCover(strip: LandStrip, seed: number): CloudCover {
  const along = strip.periodic ? Math.max(1, Math.round(strip.lengthM / CLOUD_SPACING_M)) : strip.lengthM / CLOUD_SPACING_M;
  const uniforms = {
    uCloudLattice: { value: new THREE.Vector2(along, strip.widthM / CLOUD_SPACING_M) },
    uCloudPeriodic: { value: strip.periodic ? 1 : 0 },
    uCloudTime: { value: 0 },
    uCloudCover: { value: CLOUD_COVER },
    uCloudSeed: { value: (seed + 977) >>> 0 },
  };
  return {
    uniforms,
    update(elapsedS) {
      uniforms.uCloudTime.value = elapsedS * CLOUD_DRIFT_PER_S;
    },
  };
}

/** The uniforms a land material without clouds still needs, since every land material shares one program. */
function noClouds(): CloudCover['uniforms'] {
  return {
    uCloudLattice: { value: new THREE.Vector2(1, 1) },
    uCloudPeriodic: { value: 0 },
    uCloudTime: { value: 0 },
    uCloudCover: { value: 0 },
    uCloudSeed: { value: 0 },
  };
}

/**
 * The clouds themselves: white, lit like anything else, and as opaque as cloudDensity says — clear sky
 * is fully transparent. For a sheet carrying `landUV` (along, across, strip) over the land it shades. Built on
 * a stock material, with only its colour and opacity worked out per pixel, so its vertices take the same
 * precise transform as everything else in the scene.
 */
export function cloudMaterial(cover: CloudCover): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 1,
    metalness: 0,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, cover.uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 landUV;\nvarying vec3 vCloud;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvCloud = landUV;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vCloud;\n${NOISE_GLSL}\n${CLOUD_GLSL}`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>\n\tfloat cloud = cloudDensity(vCloud.xy, vCloud.z);\n\tdiffuseColor.a *= cloud * ${CLOUD_OPACITY.toFixed(2)};`,
      )
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n\ttotalEmissiveRadiance += vec3(0.12) * cloud;');
  };
  material.customProgramCacheKey = () => 'habitat-clouds';
  return material;
}

