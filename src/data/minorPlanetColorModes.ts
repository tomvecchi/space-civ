import { HABITAT_FAMILY, HABITAT_TYPE_ORDER, HABITAT_VOCATION, type HabitatType } from './habitatCatalog';

/**
 * What the map's point cloud encodes with colour.
 *
 * Two of these are **categorical** (identity: which class is this?) and two are **sequential**
 * (magnitude: how much?). That distinction decides the palette, not taste — a size ramp painted in
 * categorical hues would claim that a 2 km body and a 20 km body are unrelated kinds of thing, and
 * a category list painted in one ramp would claim the Kuiper belt is "more" than the main belt.
 */
export type MinorPlanetColorMode = 'category' | 'habitat' | 'size' | 'population';

export const COLOR_MODE_ORDER: MinorPlanetColorMode[] = ['category', 'habitat', 'size', 'population'];

export const COLOR_MODE_LABEL: Record<MinorPlanetColorMode, string> = {
  category: 'Region',
  habitat: 'Habitat',
  size: 'Diameter',
  population: 'Population',
};

/**
 * Habitat colouring groups the 19 types into 5 families rather than giving each its own hue.
 *
 * Nineteen simultaneous hues is far past the point where any two are distinguishable — the
 * validated palette tops out at eight, and only three survive an all-pairs test. These are the same
 * five groups HABITAT_GROUPS uses in the filter list, so the colour and the checkboxes agree.
 */
export type HabitatColorGroup = 'rotating' | 'zeroG' | 'industrial' | 'mining' | 'undeveloped';

export const HABITAT_GROUP_ORDER: HabitatColorGroup[] = [
  'rotating',
  'zeroG',
  'industrial',
  'mining',
  'undeveloped',
];

export const HABITAT_GROUP_LABEL: Record<HabitatColorGroup, string> = {
  rotating: 'Rotating',
  zeroG: 'Zero-g',
  industrial: 'Industrial',
  mining: 'Mining',
  undeveloped: 'Unsettled',
};

/**
 * Categorical slots of the dataviz reference palette, dark steps, in draw order. The four chromatic
 * hues validate against the map's #05060a background: worst adjacent CVD ΔE 16.0, worst
 * normal-vision ΔE 19.7, all clear of 3:1 contrast.
 *
 * Industrial takes violet rather than the palette's yellow, which is the obvious next slot and
 * fails outright beside orange — ΔE 4.8 under deuteranopia, the pair the palette's own notes warn
 * about. Unsettled takes the de-emphasis grey rather than a fifth hue, deliberately: it is the
 * absence of a habitat, not another kind of one, and it should recede.
 */
export const HABITAT_GROUP_COLOR: Record<HabitatColorGroup, number> = {
  rotating: 0x3987e5,
  zeroG: 0xd95926,
  industrial: 0x9085e9,
  mining: 0xd55181,
  undeveloped: 0x5b6170,
};

export function habitatColorGroup(type: HabitatType): HabitatColorGroup {
  if (type === 'undeveloped') return 'undeveloped';
  const vocation = HABITAT_VOCATION[type];
  if (vocation === 'industrial') return 'industrial';
  if (vocation === 'mining') return 'mining';
  return HABITAT_FAMILY[type] === 'rotating' ? 'rotating' : 'zeroG';
}

/** Habitat group per HABITAT_TYPE_ORDER index, so the renderer can map a stored byte straight to a colour. */
export const HABITAT_GROUP_BY_TYPE_INDEX: HabitatColorGroup[] = HABITAT_TYPE_ORDER.map(habitatColorGroup);

/**
 * Sequential ramps, least to most: **viridis** for diameter, **magma** for population.
 *
 * These are matplotlib's perceptually uniform colormaps rather than the single-hue ramp a
 * sequential scale normally takes, and that is a deliberate departure. A one-hue ramp encodes
 * magnitude in lightness alone, which gives about five or six steps anyone can actually tell
 * apart — fine for reading "darker here than there", useless for reading a value off a legend,
 * which is exactly what a dense scatter of 1.5M points needs. Varying hue *and* lightness together
 * roughly doubles the number of discriminable steps.
 *
 * This is not the "never a rainbow" case the rule is guarding against. Rainbow maps (jet, hsv) are
 * banned because they are perceptually non-uniform and reverse in luminance, inventing edges where
 * the data is smooth. Viridis and magma were built to fix precisely that: both are monotone in
 * lightness (asserted in the tests) and designed to survive colour-vision deficiency.
 *
 * **Both are truncated to their brighter ~60%.** Their dark ends are near-black by design, which is
 * invisible against this map's #05060a background — full magma starts at 1.52:1 contrast. Starting
 * at 33% along viridis and 44% along magma puts every step over 3:1 while keeping the hue travel
 * that makes them readable: teal → green → yellow, and magenta → orange → cream.
 *
 * Eight steps rather than six, since the extra discriminability is the whole point of the change.
 */
export const SIZE_RAMP = ['#31688e', '#287f8e', '#21968b', '#2bac80', '#4cc06c', '#80d24d', '#bedf2b', '#fde725'];
export const POPULATION_RAMP = ['#9e2f7f', '#c03b75', '#dc4d69', '#f3685f', '#fb8e67', '#feb47d', '#fdd99c', '#fcfdbf'];

/**
 * Bodies nobody lives on, in the population ramp. Grey, not a dark step of the ramp: "no residents"
 * is a different statement from "few residents", and the ramp's own dark end has to stay available
 * for the latter. A desaturated blue-grey also sits well clear of magma's magenta–cream travel, so
 * it never reads as a ramp value.
 */
export const POPULATION_EMPTY_COLOR = '#3a4152';

/**
 * Diameter is spread over five orders of magnitude and is heavily bottom-weighted, so the ramp is
 * positioned on log diameter between these bounds. Linear would paint 99% of the dataset with the
 * single darkest step.
 */
export const SIZE_RAMP_LOG_MIN = Math.log10(0.2);
export const SIZE_RAMP_LOG_MAX = Math.log10(200);

/** Samples a ramp at `fraction` (0–1), returning `[r, g, b]` in 0–1. Nearest-step, not interpolated: the steps are the validated values, and blending between them lands on shades nothing was checked against. */
export function sampleRamp(ramp: string[], fraction: number): [number, number, number] {
  const index = Math.min(Math.max(Math.round(fraction * (ramp.length - 1)), 0), ramp.length - 1);
  const hex = ramp[index];
  return [
    parseInt(hex.slice(1, 3), 16) / 255,
    parseInt(hex.slice(3, 5), 16) / 255,
    parseInt(hex.slice(5, 7), 16) / 255,
  ];
}
