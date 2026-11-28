import colonies2100 from './colonies-2100.json';
import { seededRandom, weightedChoice } from './proceduralSeed';

/**
 * A colony's founding nation and first language, rolled on the fly from its identity. The model is
 * deliberately naive: the solar system of 2900 is Earth's projected 2100 demographics scaled up, so
 * a country with a tenth of the 2100 population founded a tenth of the colonies, and a colony speaks
 * each of its founding nation's languages in proportion to that nation's 2100 first-language shares.
 */
export interface Demographics {
  nationalOrigin: string;
  language: string;
}

interface CountryRecord {
  country: string;
  pop_2100_millions: number;
  languages: Record<string, number>;
}

// The JSON import types each country's languages as a union of every language key in the file
// (absent ones as optional undefined), so it has to be widened to the plain record it really is.
const COUNTRIES = colonies2100.countries as unknown as CountryRecord[];

const COUNTRY_WEIGHTS: Record<string, number> = Object.fromEntries(
  COUNTRIES.map((record) => [record.country, record.pop_2100_millions]),
);

const LANGUAGES_BY_COUNTRY = new Map(COUNTRIES.map((record) => [record.country, record.languages]));

/** Language is drawn conditionally on the origin, so a colony never pairs (say) Brazil with Hindi. */
export function generateDemographics(identity: string): Demographics {
  const nationalOrigin = weightedChoice(COUNTRY_WEIGHTS, seededRandom(identity, 'nationalOrigin'));
  const language = weightedChoice(LANGUAGES_BY_COUNTRY.get(nationalOrigin)!, seededRandom(identity, 'language'));
  return { nationalOrigin, language };
}
