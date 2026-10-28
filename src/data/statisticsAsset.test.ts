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
    // Settlement buckets only hold the *inhabited* objects, so they sum to the population but not the count.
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

  /**
   * The charts plot the estimated figures — catalogued plus uncatalogued — so those have to be
   * partitions too, and of the headline: a chart that sums to something other than the population the
   * page leads with is a chart that disagrees with the page.
   */
  it('partitions the estimated population across every breakdown, summing to the headline', () => {
    const headline = statistics.completeness.estimatedPopulation;
    for (const breakdown of [statistics.byRegion, statistics.byFamily, statistics.bySettlementSize, statistics.byType]) {
      const sum = breakdown.reduce((total, bucket) => total + bucket.estimatedPopulation, 0);
      expect(sum / headline).toBeCloseTo(1, 9);
    }
    const regionObjects = statistics.byRegion.reduce((total, bucket) => total + bucket.estimatedObjects, 0);
    for (const breakdown of [statistics.byFamily, statistics.byType]) {
      expect(breakdown.reduce((total, bucket) => total + bucket.estimatedObjects, 0) / regionObjects).toBeCloseTo(1, 9);
    }
    expect(
      statistics.bySettlementSize.reduce((total, bucket) => total + bucket.estimatedObjects, 0) /
        statistics.estimatedInhabitedObjects,
    ).toBeCloseTo(1, 9);
  });

  it('never estimates fewer of anything than the catalogue holds', () => {
    for (const breakdown of [statistics.byRegion, statistics.byFamily, statistics.bySettlementSize, statistics.byType]) {
      for (const bucket of breakdown) {
        expect(bucket.estimatedObjects, bucket.key).toBeGreaterThanOrEqual(bucket.objects * (1 - 1e-9));
        expect(bucket.estimatedPopulation, bucket.key).toBeGreaterThanOrEqual(bucket.population * (1 - 1e-9));
      }
    }
    expect(statistics.estimatedInhabitedObjects).toBeGreaterThan(statistics.inhabitedObjects);
  });

  /** Authored bodies are complete by construction: nothing is missing from them to estimate. */
  it('adds nothing to the authored regions', () => {
    for (const key of ['planetary', 'atmospheric', 'synthetic', 'megastructure']) {
      const bucket = statistics.byRegion.find((candidate) => candidate.key === key)!;
      expect(bucket.estimatedObjects, key).toBe(bucket.objects);
      expect(bucket.estimatedPopulation / bucket.population, key).toBeCloseTo(1, 9);
    }
  });

  /**
   * The giants are split out of every breakdown, not just the regions — the same four worlds, the same
   * residents, under the same key in each — and out of the settlement bands: Saturn is millions of
   * bubbles, not one settlement of a trillion.
   */
  it('keeps the atmospheric giants apart in every breakdown', () => {
    const region = statistics.byRegion.find((bucket) => bucket.key === 'atmospheric')!;
    for (const breakdown of [statistics.byFamily, statistics.byType, statistics.bySettlementSize]) {
      const bucket = breakdown.find((candidate) => candidate.key === 'atmospheric');
      expect(bucket, 'atmospheric bucket').toBeDefined();
      expect(bucket!.population / region.population).toBeCloseTo(1, 9);
    }
    const planetaryFamily = statistics.byFamily.find((bucket) => bucket.key === 'planetary')!;
    expect(planetaryFamily.population).toBeLessThan(region.population);
    // The giant with no residents is still one of the four worlds, but not an inhabited one.
    expect(statistics.byFamily.find((bucket) => bucket.key === 'atmospheric')!.objects).toBe(4);
    expect(statistics.bySettlementSize.find((bucket) => bucket.key === 'atmospheric')!.objects).toBe(3);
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
