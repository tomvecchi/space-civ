import type { MinorPlanetCategory } from './minorPlanetClassification';
import type { HabitatColorGroup } from './minorPlanetColorModes';

/**
 * Every data colour the app shows — the map's point cloud and legend, and the statistics page's
 * charts — in one place. Shades that two views share are defined once and referred to by name, so the
 * same thing keeps the same colour wherever it's drawn.
 *
 * All of them are slots of the dataviz reference palette's dark steps, validated against the app's
 * dark surfaces (the map's #05060a, the charts' #0a0c12). The notes on each say what was measured and
 * what was traded; read them before changing a value, and re-validate any pair that ends up adjacent.
 *
 * Numbers (0xrrggbb) where three.js reads them, strings where CSS does.
 */

// ---------------------------------------------------------------------------------------------------
// Shared slots
// ---------------------------------------------------------------------------------------------------

/** The palette's neutral. Carries the groups that hold no residents, and anything with no hue of its own. */
export const NEUTRAL_COLOR = '#5b6170';

/**
 * The atmospheric worlds' colour, in every chart they appear in — region, family, type table and the
 * urbanisation bar — so the one category that is split out of all of them reads as the same thing
 * throughout. Gas-giant rust: the banded warm cast of the thing itself.
 */
export const ATMOSPHERIC_COLOR = '#b3472f';

// ---------------------------------------------------------------------------------------------------
// Map: 'category' (region) mode
// ---------------------------------------------------------------------------------------------------

/**
 * Dynamical classes. Listed in distance order, which is also the order they are read in adjacent
 * pairs — the legend, the filter checkboxes, and the statistics page's region chart all run NEO → SDO.
 *
 * Against the statistics page's #0a0c12 surface every slot clears 3:1 contrast, and the worst
 * adjacent CVD pair is mbo↔neo at ΔE 6.9 (protan). That sits in the 6–8 band, which is legal only
 * with secondary encoding, so **every surface using these must label by text as well as colour**:
 * the filter list has checkbox labels, the statistics charts direct-label every slice.
 *
 * Trojan was 0xa83232 until the statistics page put all six in one graphic. That red collided with
 * mbo's green at ΔE 3.4 under deuteranopia — a hard fail, not a warn — and was itself under 3:1 on
 * the dark surface. Slot 8 of the reference palette fixes both without moving Trojans off red.
 *
 * Six simultaneous hues remain past the palette's documented all-pairs ceiling, so these are safe
 * for adjacent comparison (legend rows, neighbouring pie slices) rather than for picking any two
 * out of six by colour alone at a distance.
 */
export const MINOR_PLANET_CATEGORY_COLOR: Record<MinorPlanetCategory, number> = {
  neo: 0xfb4943,
  trojan: 0x9eb100,
  centaur: 0xecc100,
  mbo: 0x7aacac,
  kbo: 0xdd95b4,
  sdo: 0x8fb66d,
};

/**
 * The synthetic bodies' own colours, in place of the dynamical class of whatever orbit they sit in:
 * they aren't minor planets, and painted as ones they vanished among the catalogue. The statistics
 * page's "Synthetic bodies" and "Megastructures" regions use the same two (see REGION_COLOR).
 *
 * Blue for synthetic: the one remaining slot that clears the floors next to the neighbours it gets in
 * the region chart. Orange is the obvious other candidate and fails — ΔE 10.6 against the NEO yellow
 * it would sit beside, under the 15 normal-vision floor. Magenta for megastructures: the one genuinely
 * unoccupied region of this hue space, which suits the one genuinely exotic category.
 */
export const SYNTHETIC_COLOR = 0xe6d2b5;
export const MEGASTRUCTURE_COLOR = 0x777777;

// ---------------------------------------------------------------------------------------------------
// Map: 'habitat' mode
// ---------------------------------------------------------------------------------------------------

/**
 * The four chromatic hues validate against the map's #05060a background: worst adjacent CVD ΔE 16.0,
 * worst normal-vision ΔE 19.7, all clear of 3:1 contrast.
 *
 * Industrial takes violet rather than the palette's yellow, which is the obvious next slot and
 * fails outright beside orange — ΔE 4.8 under deuteranopia, the pair the palette's own notes warn
 * about. Unsettled takes the neutral rather than a fifth hue, deliberately: it is the absence of a
 * habitat, not another kind of one, and it should recede.
 */
export const HABITAT_GROUP_COLOR: Record<HabitatColorGroup, number> = {
  rotating: 0x3987e5,
  zeroG: 0xd95926,
  industrial: 0x9085e9,
  mining: 0xd55181,
  undeveloped: 0x5b6170,
};

// ---------------------------------------------------------------------------------------------------
// Map: 'size' and 'population' modes
// ---------------------------------------------------------------------------------------------------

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

// ---------------------------------------------------------------------------------------------------
// Statistics page
// ---------------------------------------------------------------------------------------------------

/**
 * Habitat families, in the order the family chart draws them. Validated as a four-hue set against
 * the chart surface: worst adjacent CVD ΔE 9.4, worst normal-vision ΔE 24.6, all four clear of 3:1.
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
 * The region chart's four regions that aren't one of the dynamical classes (those reuse
 * MINOR_PLANET_CATEGORY_COLOR, so a reader moving between the map and the chart keeps the same
 * associations). "Planets & moons" takes the aqua, an otherwise unused slot.
 *
 * **Ten slices is past what this palette comfortably holds**, and it is worth writing down what that
 * cost. The dark-mode lightness band is only L 0.48–0.67, which rules out lighter steps of an existing
 * hue entirely (a lighter teal or blue lands at L 0.70+ and fails the band), and darker steps fail the
 * *normal-vision* floor — two steps of one blue came out at ΔE 8.9, well under the 15 the skill treats
 * as a hard gate that secondary encoding cannot excuse. So the new categories had to take genuinely
 * new hues, and only two gaps existed: warm rust and magenta.
 *
 * Measured on the adjacent pairlist, which is the right one for pie slices, the full ten-slot set
 * passes every check, and the new colours are nowhere near the limiting factor: the worst CVD pair is
 * still MBO↔NEO at ΔE 6.9, and the worst normal-vision pair still KBO↔Centaur at 18.9.
 *
 * Two *non-adjacent* pairs do sit under 15 and are a real readability caveat rather than a gated
 * failure: atmospheric↔Trojan salmon at ΔE 13.4 and megastructure↔SDO pink at 14.4. They are never
 * drawn side by side, and every slice carries its name and value in the legend. Magenta was chosen
 * over the nearer crimson #a52f64 precisely on this: crimson sat at 12.4 against the same pink, where
 * magenta reaches 21.9 against the KBO purple.
 */
export const REGION_COLOR: Record<string, string> = {
  planetary: '#199e70',
  atmospheric: ATMOSPHERIC_COLOR,
  synthetic: hexString(SYNTHETIC_COLOR),
  megastructure: hexString(MEGASTRUCTURE_COLOR),
};

/** Blue sequential ramp for settlement sizes, dark-surface steps, lightness ascending with size. */
export const SETTLEMENT_COLOR = ['#1c5cab', '#3987e5', '#6da7ec', '#9ec5f4', '#cde2fb'];

/** A 0xrrggbb colour as CSS's #rrggbb. */
export function hexString(color: number): string {
  return `#${color.toString(16).padStart(6, '0')}`;
}
