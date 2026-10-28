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
 * The atmospheric worlds' colour, in every chart they appear in — region, family, type table and the
 * urbanisation bar — so the one category that is split out of all of them reads as the same thing
 * throughout. Gas-giant rust: the banded warm cast of the thing itself.
 */
export const ATMOSPHERIC_COLOR = '#b3472f';

/**
 * Categorical slots in the order the family chart draws them. Validated as a four-hue set against
 * this surface: worst adjacent CVD ΔE 9.4, worst normal-vision ΔE 24.6, all four clear of 3:1.
 *
 * The atmospheric rust is the closest pair in the set, ΔE 19.3 (CIE76) against zero-g's orange — over
 * the 15 floor, and never adjacent: the donut sorts by size, and the two sit with rotating between them.
 */
export const FAMILY_COLOR: Record<string, string> = {
  rotating: '#3987e5',
  zeroG: '#d95926',
  tented: '#199e70',
  planetary: '#9085e9',
  atmospheric: ATMOSPHERIC_COLOR,
  uninhabited: NEUTRAL_COLOR,
};

/**
 * Region colours. The six dynamical classes reuse the map's own hues so a reader moving between the
 * two views keeps the same associations; the four categories that aren't distance bands take palette
 * slots unused there — "Planets & moons" the aqua, "Synthetic bodies" the blue, and the two added
 * below. See NON_DYNAMICAL_REGION_COLOR for the measurements and what ten slices cost.
 *
 * Blue specifically, for synthetic: it is the one remaining palette slot that clears the floors next
 * to the neighbours it actually gets. The orange slot is the obvious other candidate and fails —
 * ΔE 10.6 against the NEO yellow it would sit beside, under the 15 normal-vision floor.
 */
const PLANETARY_REGION_COLOR = '#199e70';
const SYNTHETIC_REGION_COLOR = '#3987e5';
/** ATMOSPHERIC_COLOR — the only warm slot left that clears its neighbours here. */
const ATMOSPHERIC_REGION_COLOR = ATMOSPHERIC_COLOR;
/** Magenta — the one genuinely unoccupied region of this hue space, which suits the one genuinely exotic category. */
const MEGASTRUCTURE_REGION_COLOR = '#9d2c89';

/**
 * The four regions that aren't one of the dynamical classes, and so aren't in the map's own hue table.
 *
 * **Ten slices is past what this palette comfortably holds**, and it is worth writing down what that
 * cost. The dark-mode lightness band is only L 0.48–0.67, which rules out lighter steps of an existing
 * hue entirely (a lighter teal or blue lands at L 0.70+ and fails the band), and darker steps fail the
 * *normal-vision* floor — two steps of one blue came out at ΔE 8.9, well under the 15 the skill treats
 * as a hard gate that secondary encoding cannot excuse. So both new categories had to take genuinely
 * new hues, and only two gaps existed: warm rust and magenta.
 *
 * Measured on the adjacent pairlist, which is the right one for pie slices, the full ten-slot set
 * passes every check and — the part that matters — **the new colours are nowhere near the limiting
 * factor**: the worst CVD pair is still the pre-existing MBO↔NEO at ΔE 6.9, and the worst
 * normal-vision pair still KBO↔Centaur at 18.9, exactly as before these two were added.
 *
 * Two *non-adjacent* pairs do sit under 15 and are a real readability caveat rather than a gated
 * failure: atmospheric↔Trojan salmon at ΔE 13.4 and megastructure↔SDO pink at 14.4. They are never
 * drawn side by side, and every slice carries its name and value in the legend — the secondary
 * encoding the skill requires. Magenta was chosen over the nearer crimson #a52f64 precisely on this:
 * crimson sat at 12.4 against the same pink, where magenta reaches 21.9 against the KBO purple.
 */
const NON_DYNAMICAL_REGION_COLOR: Record<string, string> = {
  planetary: PLANETARY_REGION_COLOR,
  atmospheric: ATMOSPHERIC_REGION_COLOR,
  synthetic: SYNTHETIC_REGION_COLOR,
  megastructure: MEGASTRUCTURE_REGION_COLOR,
};

/** Blue sequential ramp, dark-surface steps, monotone lightness ascending with settlement size. */
export const SETTLEMENT_COLOR = ['#1c5cab', '#3987e5', '#6da7ec', '#9ec5f4', '#cde2fb'];

/**
 * Colour for one urbanisation bucket: its step of the ramp, or ATMOSPHERIC_COLOR for the atmospheric
 * bucket — which is not a size band, so it takes a hue off the ramp rather than a step on it.
 */
export function settlementColor(key: string, index: number): string {
  if (key === 'atmospheric') return ATMOSPHERIC_COLOR;
  return SETTLEMENT_COLOR[index] ?? SETTLEMENT_COLOR.at(-1)!;
}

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
