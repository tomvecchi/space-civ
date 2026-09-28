import { describe, expect, it } from 'vitest';
import statistics from '../../public/data/statistics.json';
import { regionColor } from './chartPalette';

/**
 * The statistics page reads a precomputed asset (public/data/statistics.json, written by
 * data-pipeline/build-statistics.ts) and colours each region bucket by its key. Nothing tied the two
 * together, so adding the `synthetic` region to the pipeline shipped a page that threw
 * `Cannot read properties of undefined (reading 'toString')` and rendered nothing at all.
 *
 * These walk the real asset, which is what makes them a guard rather than a restatement: a new bucket
 * in the pipeline fails here.
 */
describe('statistics region colours', () => {
  const HEX = /^#[0-9a-f]{6}$/i;

  it('has a colour for every region in the shipped asset', () => {
    expect(statistics.byRegion.length).toBeGreaterThan(0);
    for (const bucket of statistics.byRegion) {
      expect(regionColor(bucket.key), `${bucket.key} (${bucket.label})`).toMatch(HEX);
    }
  });

  /** The completeness table draws its swatches from the same function, off its own set of keys. */
  it('has a colour for every completeness bucket too', () => {
    expect(statistics.completeness.buckets.length).toBeGreaterThan(0);
    for (const bucket of statistics.completeness.buckets) {
      expect(regionColor(bucket.key), `${bucket.key} (${bucket.label})`).toMatch(HEX);
    }
  });

  /**
   * Distinct hues, not just present ones — two buckets sharing a colour is a chart that can't be
   * read, which a per-key presence check would pass happily.
   */
  it('gives each region in the asset a distinct hue', () => {
    const colors = statistics.byRegion.map((bucket) => regionColor(bucket.key).toLowerCase());
    expect(new Set(colors).size).toBe(colors.length);
  });

  it('falls back to a neutral instead of throwing on a key it has never seen', () => {
    expect(regionColor('a-region-from-a-newer-pipeline')).toMatch(HEX);
  });
});
