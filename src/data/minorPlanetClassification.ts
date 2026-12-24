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

export const MINOR_PLANET_CATEGORY_LABEL: Record<MinorPlanetCategory, string> = {
  neo: 'Near-Earth Object',
  mbo: 'Main-Belt Object',
  trojan: 'Jupiter Trojan',
  centaur: 'Centaur',
  kbo: 'Kuiper Belt Object',
  sdo: 'Scattered Disk Object',
};
