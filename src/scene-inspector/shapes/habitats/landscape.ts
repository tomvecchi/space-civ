import * as THREE from 'three';
import { ROTATING_DENSITY_MAX_PER_KM2, ROTATING_DENSITY_MIN_PER_KM2 } from '../../../data/habitatCatalog';
import { hash, periodicNoise } from './habitatModel';

/**
 * The land use painted onto a habitat's floor, one flat colour per cell (see gridSurface): fields,
 * woods along the edges, a meandering river, lakes, and patches of town whose share follows the
 * habitat's population density. Shared by every type with a landscape — the torus's ring-shaped deck,
 * an O'Neill's land strips — which differ only in the strip's shape, given by `LandscapeLayout`.
 *
 * Everything is in units of the strip's width, so features keep the same size relative to the land
 * whatever the habitat's scale: a river is always about a seventh of the strip across, a field a
 * seventh of it wide.
 */
export interface LandscapeLayout {
  /** Cells along the strip's length — the direction `aspect` is measured along. */
  alongCells: number;
  /** Cells across its width. ~28 keeps fields and streets legible. */
  acrossCells: number;
  /** Length over width. */
  aspect: number;
  /** Whether the strip closes on itself along its length (a torus's ring) — features then join up seamlessly. */
  periodic: boolean;
  /** 0–1 share of land that's town — see townFraction. */
  urbanFraction: number;
  seed: number;
  /** |across| beyond which (−1…1 across the strip) the edges are wooded. Default 0.78. */
  forestEdge?: number;
}

const FIELD_GREENS = [0x5d8c3c, 0x6b9a44, 0x4e7d35, 0x82a64e, 0x76973a, 0x5a8a48, 0x93ad5a].map((hex) => new THREE.Color(hex));
const FOREST_GREENS = [0x2f5a2c, 0x355f2f, 0x2a5030, 0x3d6a35].map((hex) => new THREE.Color(hex));
const BLOCK_GREYS = [0xa8a397, 0x9c978b, 0xb7ae9c, 0x8f8b84, 0xc2b8a3].map((hex) => new THREE.Color(hex));
const STREET = new THREE.Color(0xd2cdc0);
const WATER = new THREE.Color(0x3a6c8e);
const PARK = new THREE.Color(0x64a046);

const TAU = 2 * Math.PI;

/** Town noise features per strip width along the length, and lakes likewise — roughly a town every 1.5 widths, a lake every 2.5. */
const TOWN_FEATURES_PER_WIDTH = 0.65;
const LAKE_FEATURES_PER_WIDTH = 0.39;
/** The river's two meander frequencies, cycles per strip width along the length. */
const RIVER_CYCLES_PER_WIDTH = [0.094, 0.22];

/** Builds the per-cell colour function for gridSurface; `i` runs along the strip, `j` across it. */
export function landUse(layout: LandscapeLayout): (i: number, j: number) => THREE.Color {
  const { alongCells, acrossCells, aspect, periodic, urbanFraction, seed, forestEdge = 0.78 } = layout;
  // On a ring, every along-frequency has to be a whole number of cycles or the features tear at the seam.
  const frequency = (perWidth: number, minimum: number): number =>
    periodic ? Math.max(minimum, Math.round(aspect * perWidth)) : Math.max(aspect * perWidth, 0.5);
  const townPeriod = Math.ceil(frequency(TOWN_FEATURES_PER_WIDTH, 6));
  const lakePeriod = Math.ceil(frequency(LAKE_FEATURES_PER_WIDTH, 4));
  const [riverCycles, riverCycles2] = RIVER_CYCLES_PER_WIDTH.map((perWidth) => frequency(perWidth, 1));
  const riverPhase = hash(seed, 1) * TAU;
  const riverPhase2 = hash(seed, 2) * TAU;

  return (i, j) => {
    const along01 = (i + 0.5) / alongCells;
    const across01 = (j + 0.5) / acrossCells;
    const b = across01 * 2 - 1; // −1 … 1 across the strip

    // Edges: woods.
    if (Math.abs(b) > forestEdge) return FOREST_GREENS[Math.floor(hash(i >> 2, j, seed, 3) * FOREST_GREENS.length)];

    // A river meandering the strip's whole length, and lakes.
    const riverCentre =
      0.42 * Math.sin(riverCycles * along01 * TAU + riverPhase) + 0.18 * Math.sin(riverCycles2 * along01 * TAU + riverPhase2);
    if (Math.abs(b - riverCentre) < 0.075) return WATER;
    if (periodicNoise(along01 * lakePeriod, across01 * 2.2, lakePeriod, seed + 17) > 0.86) return WATER;

    // Town, where the noise clears a threshold set by density.
    const town = periodicNoise(along01 * townPeriod, across01 * 2.5 + 0.3, townPeriod, seed + 5);
    if (town > 1 - urbanFraction) {
      if (i % 6 === 0 || j % 5 === 0) return STREET;
      if (hash(Math.floor(i / 6), Math.floor(j / 5), seed, 9) < 0.12) return PARK;
      return BLOCK_GREYS[Math.floor(hash(i, j, seed, 4) * BLOCK_GREYS.length)];
    }

    // Fields: blocks of cells, offset row to row so the boundaries don't line up into a grid.
    const fieldRow = Math.floor(j / 4);
    const fieldColumn = Math.floor((i + Math.floor(hash(fieldRow, seed, 6) * 7)) / 7);
    return FIELD_GREENS[Math.floor(hash(fieldColumn, fieldRow, seed, 8) * FIELD_GREENS.length)];
  };
}

/** How much of the land is town: none at the emptiest density the catalogue allows, about half at the densest, on a log scale — a "dense city" at ~15,000/km² comes out around 45%. */
export function townFraction(densityPerKm2: number): number {
  const span = Math.log(ROTATING_DENSITY_MAX_PER_KM2 / ROTATING_DENSITY_MIN_PER_KM2);
  const position = Math.log(densityPerKm2 / ROTATING_DENSITY_MIN_PER_KM2) / span;
  return 0.5 * THREE.MathUtils.clamp(position, 0, 1);
}
