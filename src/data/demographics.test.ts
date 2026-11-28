import { describe, expect, it } from 'vitest';
import colonies2100 from './colonies-2100.json';
import { generateDemographics } from './demographics';

describe('generateDemographics', () => {
  it('is reproducible for the same identity', () => {
    expect(generateDemographics('moon-titan')).toEqual(generateDemographics('moon-titan'));
  });

  it("only ever pairs an origin with one of that country's own languages", () => {
    const languagesByCountry = new Map(colonies2100.countries.map((record) => [record.country, record.languages]));
    for (let i = 0; i < 2000; i++) {
      const { nationalOrigin, language } = generateDemographics(`habitat-${i}`);
      expect(Object.keys(languagesByCountry.get(nationalOrigin) ?? {})).toContain(language);
    }
  });

  it("draws origins roughly in proportion to each country's 2100 population", () => {
    const draws = 20_000;
    let india = 0;
    for (let i = 0; i < draws; i++) if (generateDemographics(`habitat-${i}`).nationalOrigin === 'India') india++;
    const expected = 1505 / colonies2100.world_pop_2100_millions;
    expect(india / draws).toBeGreaterThan(expected - 0.02);
    expect(india / draws).toBeLessThan(expected + 0.02);
  });
});
