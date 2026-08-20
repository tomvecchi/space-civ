export type MinorPlanetCategory = 'neo' | 'mbo' | 'kbo' | 'sdo' | 'other';

const NEO_PERIHELION_MAX_AU = 1.3;
const MAIN_BELT_MAX_SEMI_MAJOR_AU = 4.0;
const KUIPER_REGION_MIN_SEMI_MAJOR_AU = 30.1;
const SCATTERED_PERIHELION_MIN_AU = 30;

/**
 * Coarse dynamical classification from semi-major axis (`a`) and eccentricity (`e`) alone — the
 * dataset has no proper orbital elements to classify by resonance/family membership. Thresholds
 * follow the broad, standard definitions: NEO = perihelion inside Earth's neighborhood, MBO = the
 * asteroid belt, KBO = Kuiper-region objects on stable orbits, SDO = Kuiper-region objects a
 * Neptune encounter has stretched onto a highly eccentric path (perihelion pulled inward while
 * `a` stays large). Everything between the belt and the Kuiper region (Jupiter Trojans, Centaurs)
 * falls into 'other' rather than a misleading bucket.
 */
export function classifyMinorPlanet(a: number, e: number): MinorPlanetCategory {
  const perihelionAU = a * (1 - e);
  if (perihelionAU < NEO_PERIHELION_MAX_AU) return 'neo';
  if (a < MAIN_BELT_MAX_SEMI_MAJOR_AU) return 'mbo';
  if (a < KUIPER_REGION_MIN_SEMI_MAJOR_AU) return 'other';
  return perihelionAU >= SCATTERED_PERIHELION_MIN_AU ? 'kbo' : 'sdo';
}

/** Fixed display order — also the order categories appear in the map legend. */
export const MINOR_PLANET_CATEGORY_ORDER: MinorPlanetCategory[] = ['neo', 'mbo', 'kbo', 'sdo', 'other'];

/**
 * Dark-surface-validated categorical hues (see dataviz skill palette) — 'other' uses a
 * desaturated neutral instead of a fifth accent hue, since a 5th hue can't clear CVD-safety
 * checks at all-pairs (scatter/map) separation against the other four.
 */
export const MINOR_PLANET_CATEGORY_COLOR: Record<MinorPlanetCategory, number> = {
  neo: 0xc98500,
  mbo: 0x008300,
  kbo: 0x9085e9,
  sdo: 0xd55181,
  other: 0x9fb4d8,
};

export const MINOR_PLANET_CATEGORY_LABEL: Record<MinorPlanetCategory, string> = {
  neo: 'Near-Earth Object',
  mbo: 'Main-Belt Object',
  kbo: 'Kuiper Belt Object',
  sdo: 'Scattered Disk Object',
  other: 'Other (Trojan / Centaur)',
};
