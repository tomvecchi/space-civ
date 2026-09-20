export type MinorPlanetCategory = 'neo' | 'mbo' | 'trojan' | 'centaur' | 'kbo' | 'sdo';

const NEO_PERIHELION_MAX_AU = 1.3;
const MAIN_BELT_MAX_SEMI_MAJOR_AU = 4.0;
const TROJAN_MAX_SEMI_MAJOR_AU = 5.5;
const KUIPER_REGION_MIN_SEMI_MAJOR_AU = 30.1;
const SCATTERED_PERIHELION_MIN_AU = 30;

/**
 * Coarse dynamical classification from semi-major axis (`a`) and eccentricity (`e`) alone — the
 * dataset has no proper orbital elements to classify by resonance/family membership. Thresholds
 * follow the broad, standard definitions: NEO = perihelion inside Earth's neighborhood, MBO = the
 * asteroid belt, KBO = Kuiper-region objects on stable orbits, SDO = Kuiper-region objects a
 * Neptune encounter has stretched onto a highly eccentric path (perihelion pulled inward while
 * `a` stays large). Everything between the belt and the Kuiper region splits at Jupiter's orbit
 * (~5.2 AU, same boundary JPL SBDB's TJN/CEN orbit classes use): inside it is 'trojan' (where
 * Jupiter Trojans cluster, absent a real 1:1-resonance/libration check), outside it is 'centaur'.
 */
export function classifyMinorPlanet(a: number, e: number): MinorPlanetCategory {
  const perihelionAU = a * (1 - e);
  if (perihelionAU < NEO_PERIHELION_MAX_AU) return 'neo';
  if (a < MAIN_BELT_MAX_SEMI_MAJOR_AU) return 'mbo';
  if (a < TROJAN_MAX_SEMI_MAJOR_AU) return 'trojan';
  if (a < KUIPER_REGION_MIN_SEMI_MAJOR_AU) return 'centaur';
  return perihelionAU >= SCATTERED_PERIHELION_MIN_AU ? 'kbo' : 'sdo';
}

/** Fixed display order — also the order categories appear in the map legend. */
export const MINOR_PLANET_CATEGORY_ORDER: MinorPlanetCategory[] = ['neo', 'mbo', 'trojan', 'centaur', 'kbo', 'sdo'];

/**
 * Dark-surface-validated categorical hues (see the dataviz skill's palette, validated with
 * `validate_palette.js --mode dark`). Listed in distance order, which is also the order they are
 * read in adjacent pairs — the legend, the filter checkboxes, and the statistics page's region
 * chart all run NEO → SDO.
 *
 * Against the statistics page's #0a0c12 surface every slot now clears 3:1 contrast, and the worst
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
  neo: 0xc98500,
  mbo: 0x008300,
  trojan: 0xe66767,
  centaur: 0x1c6f9c,
  kbo: 0x9085e9,
  sdo: 0xd55181,
};

export const MINOR_PLANET_CATEGORY_LABEL: Record<MinorPlanetCategory, string> = {
  neo: 'Near-Earth Object',
  mbo: 'Main-Belt Object',
  trojan: 'Jupiter Trojan',
  centaur: 'Centaur',
  kbo: 'Kuiper Belt Object',
  sdo: 'Scattered Disk Object',
};
