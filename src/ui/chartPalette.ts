import { MINOR_PLANET_CATEGORY_COLOR, type MinorPlanetCategory } from '../data/minorPlanetClassification';

/**
 * The statistics page's palette — slots of the dataviz reference palette, dark steps, validated
 * against this app's chart surface (#05060a).
 *
 * Its own module rather than part of StatisticsPage.tsx for two reasons: a .tsx that exports
 * non-components breaks fast refresh (oxlint's react(only-export-components)), and `regionColor`
 * needs to be reachable from a test — see StatisticsPage.test.ts, which walks the shipped
 * statistics.json and checks every bucket in it resolves to a hue.
 */

/** The palette's neutral. Carries the groups that hold no residents, and anything with no hue of its own. */
export const NEUTRAL_COLOR = '#5b6170';

/**
 * Categorical slots in the order the family chart draws them. Validated as a four-hue set against
 * this surface: worst adjacent CVD ΔE 9.4, worst normal-vision ΔE 24.6, all four clear of 3:1.
 */
export const FAMILY_COLOR: Record<string, string> = {
  rotating: '#3987e5',
  zeroG: '#d95926',
  tented: '#199e70',
  planetary: '#9085e9',
  uninhabited: NEUTRAL_COLOR,
};

/**
 * Region colours. The six dynamical classes reuse the map's own hues so a reader moving between the
 * two views keeps the same associations; the two categories that aren't distance bands take palette
 * slots unused there — "Planets & moons" the aqua, "Synthetic bodies" the blue. Validated as an
 * eight-hue set against this surface on the adjacent pairlist (these are pie slices): the only flag
 * is the pre-existing MBO↔NEO pair at ΔE 6.9, which sits in the band that is legal with secondary
 * encoding — and every slice is labelled by name and value in the legend.
 *
 * Blue specifically, for synthetic: it is the one remaining palette slot that clears the floors next
 * to the neighbours it actually gets. The orange slot is the obvious other candidate and fails —
 * ΔE 10.6 against the NEO yellow it would sit beside, under the 15 normal-vision floor.
 */
const PLANETARY_REGION_COLOR = '#199e70';
const SYNTHETIC_REGION_COLOR = '#3987e5';

/** The two regions that aren't one of the dynamical classes, and so aren't in the map's own hue table. */
const NON_DYNAMICAL_REGION_COLOR: Record<string, string> = {
  planetary: PLANETARY_REGION_COLOR,
  synthetic: SYNTHETIC_REGION_COLOR,
};

/** Blue sequential ramp, dark-surface steps, monotone lightness ascending with settlement size. */
export const SETTLEMENT_COLOR = ['#1c5cab', '#3987e5', '#6da7ec', '#9ec5f4', '#cde2fb'];

function hex(color: number): string {
  return `#${color.toString(16).padStart(6, '0')}`;
}

/**
 * Colour for one region bucket.
 *
 * Falls back to the neutral rather than indexing off the end. The keys arrive from a precomputed JSON
 * asset, so a bucket this build has no hue for is a stale-data condition, and it should cost one grey
 * slice rather than throwing and blanking the whole page — which is exactly what happened when the
 * `synthetic` region was added to the pipeline without a hue here, and the page died on
 * `undefined.toString()`. Every slice is named and valued in the legend, so a grey one is readable.
 */
export function regionColor(key: string): string {
  const nonDynamical = NON_DYNAMICAL_REGION_COLOR[key];
  if (nonDynamical !== undefined) return nonDynamical;
  if (key in MINOR_PLANET_CATEGORY_COLOR) return hex(MINOR_PLANET_CATEGORY_COLOR[key as MinorPlanetCategory]);
  return NEUTRAL_COLOR;
}
