import { ATMOSPHERIC_COLOR, hexString, MINOR_PLANET_CATEGORY_COLOR, NEUTRAL_COLOR, REGION_COLOR, SETTLEMENT_COLOR } from '../data/palette';
import type { MinorPlanetCategory } from '../data/minorPlanetClassification';

/**
 * How the statistics page picks a colour for a bucket. The colours themselves are in
 * src/data/palette.ts, with every other data colour in the app.
 *
 * Its own module rather than part of StatisticsPage.tsx for two reasons: a .tsx that exports
 * non-components breaks fast refresh (oxlint's react(only-export-components)), and `regionColor`
 * needs to be reachable from a test — see StatisticsPage.test.ts, which walks the shipped
 * statistics.json and checks every bucket in it resolves to a hue.
 */

/**
 * Colour for one urbanisation bucket: its step of the ramp, or ATMOSPHERIC_COLOR for the atmospheric
 * bucket — which is not a size band, so it takes a hue off the ramp rather than a step on it.
 */
export function settlementColor(key: string, index: number): string {
  if (key === 'atmospheric') return ATMOSPHERIC_COLOR;
  return SETTLEMENT_COLOR[index] ?? SETTLEMENT_COLOR.at(-1)!;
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
  const nonDynamical = REGION_COLOR[key];
  if (nonDynamical !== undefined) return nonDynamical;
  if (key in MINOR_PLANET_CATEGORY_COLOR) return hexString(MINOR_PLANET_CATEGORY_COLOR[key as MinorPlanetCategory]);
  return NEUTRAL_COLOR;
}
