import { describe, expect, it } from 'vitest';
import statistics from '../../public/data/statistics.json';

/**
 * Invariants of the shipped public/data/statistics.json (written by data-pipeline/build-statistics.ts).
 *
 * The regions are a *partition*: every object and every resident belongs to exactly one. That is easy
 * to break and invisible once broken — the page renders a perfectly plausible donut either way. It
 * nearly did break when the four giants were split out of "Planets & moons" into their own category
 * and the megastructures out of "Synthetic bodies": both are subdivisions of an existing bucket, so
 * leaving the parent's count alone would have double-counted them in the totals.
 *
 * Summed in a different order than the pipeline sums them, so the comparison is relative rather than
 * exact — these are 10^12-scale float accumulations and the orders disagree in the last bit or two.
 */
describe('statistics asset', () => {
  const regionObjects = statistics.byRegion.reduce((total, bucket) => total + bucket.objects, 0);
  const regionPopulation = statistics.byRegion.reduce((total, bucket) => total + bucket.population, 0);

  it('partitions every object across the regions', () => {
    expect(regionObjects).toBe(statistics.totalObjects);
  });

  it('partitions every resident across the regions', () => {
    expect(regionPopulation / statistics.totalPopulation).toBeCloseTo(1, 9);
  });

  it('partitions every resident across the families and the settlement bands too', () => {
    const family = statistics.byFamily.reduce((total, bucket) => total + bucket.population, 0);
    expect(family / statistics.totalPopulation).toBeCloseTo(1, 9);
    // Settlement bands only hold the *inhabited* objects, so they sum to the population but not the count.
    const bands = statistics.bySettlementSize.reduce((total, bucket) => total + bucket.population, 0);
    expect(bands / statistics.totalPopulation).toBeCloseTo(1, 9);
    expect(statistics.bySettlementSize.reduce((total, bucket) => total + bucket.objects, 0)).toBe(
      statistics.inhabitedObjects,
    );
  });

  /**
   * The split that prompted all this: Saturn alone outweighs every rocky planet and major moon put
   * together, so reporting them in one bucket made "Planets & moons" a number about Saturn.
   */
  it('keeps the atmospheric giants out of the rocky-world total', () => {
    const atmospheric = statistics.byRegion.find((bucket) => bucket.key === 'atmospheric');
    const planetary = statistics.byRegion.find((bucket) => bucket.key === 'planetary');
    expect(atmospheric, 'atmospheric region bucket').toBeDefined();
    expect(planetary, 'planetary region bucket').toBeDefined();
    expect(atmospheric!.objects).toBe(4);
    expect(atmospheric!.population).toBeGreaterThan(planetary!.population * 5);
  });

  /** And the one that prompted the other half: four objects outweighing the whole authored fleet. */
  it('keeps the megastructures out of the ordinary synthetic total', () => {
    const megastructure = statistics.byRegion.find((bucket) => bucket.key === 'megastructure');
    const synthetic = statistics.byRegion.find((bucket) => bucket.key === 'synthetic');
    expect(megastructure, 'megastructure region bucket').toBeDefined();
    expect(synthetic, 'synthetic region bucket').toBeDefined();
    expect(megastructure!.objects).toBeLessThan(synthetic!.objects);
    expect(megastructure!.population).toBeGreaterThan(synthetic!.population);
  });

  /** Each region is also a completeness row, and the two have to agree about how many objects it holds. */
  it('agrees with the completeness table on every region', () => {
    const completeness = new Map(statistics.completeness.buckets.map((bucket) => [bucket.key, bucket]));
    for (const region of statistics.byRegion) {
      const bucket = completeness.get(region.key);
      expect(bucket, `completeness row for ${region.key}`).toBeDefined();
      // The small-body classes are debiased upward, so only the authored/known regions match exactly.
      if (bucket!.populationDebiased || bucket!.estimatedObjects !== bucket!.catalogued) continue;
      expect(bucket!.catalogued, region.key).toBe(region.objects);
    }
  });
});
