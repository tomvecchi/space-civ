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
 * Diameter is spread over five orders of magnitude and is heavily bottom-weighted, so the ramp is
 * positioned on log diameter between these bounds. Linear would paint 99% of the dataset with the
 * single darkest step.
 */
export const SIZE_RAMP_LOG_MIN = Math.log10(0.2);
export const SIZE_RAMP_LOG_MAX = Math.log10(200);

/** Samples a ramp (palette.ts's SIZE_RAMP or POPULATION_RAMP) at `fraction` (0–1), returning `[r, g, b]` in 0–1. Nearest-step, not interpolated: the steps are the validated values, and blending between them lands on shades nothing was checked against. */
export function sampleRamp(ramp: string[], fraction: number): [number, number, number] {
  const index = Math.min(Math.max(Math.round(fraction * (ramp.length - 1)), 0), ramp.length - 1);
  const hex = ramp[index];
  return [
    parseInt(hex.slice(1, 3), 16) / 255,
    parseInt(hex.slice(3, 5), 16) / 255,
    parseInt(hex.slice(5, 7), 16) / 255,
  ];
}
