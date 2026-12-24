import { describe, expect, it } from 'vitest';
import { decodePopulation, encodePopulationByte } from '../../shared/minor-planet-schema';
import { HABITAT_TYPE_ORDER } from './habitatCatalog';
import { COLOR_MODE_ORDER, HABITAT_GROUP_BY_TYPE_INDEX, HABITAT_GROUP_ORDER, habitatColorGroup, sampleRamp } from './minorPlanetColorModes';
import { HABITAT_GROUP_COLOR, POPULATION_RAMP, SIZE_RAMP } from './palette';

describe('colour modes', () => {
  it('offers one mode per encodable quantity', () => {
    expect(COLOR_MODE_ORDER).toEqual(['category', 'habitat', 'size', 'population']);
  });

  /** The renderer indexes this array with a stored habitat byte, so a drift here silently mispaints the map. */
  it('aligns the habitat group lookup with the stored byte order', () => {
    expect(HABITAT_GROUP_BY_TYPE_INDEX).toHaveLength(HABITAT_TYPE_ORDER.length);
    HABITAT_TYPE_ORDER.forEach((type, index) => {
      expect(HABITAT_GROUP_BY_TYPE_INDEX[index]).toBe(habitatColorGroup(type));
    });
  });

  it('gives every habitat type a group, and every group a colour', () => {
    for (const type of HABITAT_TYPE_ORDER) expect(HABITAT_GROUP_ORDER).toContain(habitatColorGroup(type));
    for (const group of HABITAT_GROUP_ORDER) expect(HABITAT_GROUP_COLOR[group]).toBeGreaterThanOrEqual(0);
  });

  it('sorts the obvious cases into the groups a reader would expect', () => {
    expect(habitatColorGroup('stanfordTorus')).toBe('rotating');
    expect(habitatColorGroup('dumbbell')).toBe('rotating');
    expect(habitatColorGroup('millennialSphere')).toBe('zeroG');
    expect(habitatColorGroup('tentedAsteroid')).toBe('zeroG');
    expect(habitatColorGroup('solarDatacenter')).toBe('industrial');
    expect(habitatColorGroup('miningRemains')).toBe('mining');
    expect(habitatColorGroup('undeveloped')).toBe('undeveloped');
  });
});

describe('sequential ramps', () => {
  /** On a near-black map, brighter has to mean *more* for magnitude to read in the right direction. */
  it.each([
    ['size', SIZE_RAMP],
    ['population', POPULATION_RAMP],
  ])('%s runs dark to light', (_name, ramp) => {
    const luminance = (hex: string) =>
      0.2126 * parseInt(hex.slice(1, 3), 16) +
      0.7152 * parseInt(hex.slice(3, 5), 16) +
      0.0722 * parseInt(hex.slice(5, 7), 16);
    for (let i = 1; i < ramp.length; i++) expect(luminance(ramp[i])).toBeGreaterThan(luminance(ramp[i - 1]));
  });

  /**
   * The reason these are viridis and magma rather than single-hue ramps: a ramp that varies only in
   * lightness gives ~5 discriminable steps, which cannot support reading a value off a legend.
   */
  it('varies hue as well as lightness, so steps stay tellable apart', () => {
    const hue = (hex: string) => {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      if (max === min) return 0;
      const d = max - min;
      const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
      return h * 60;
    };
    for (const ramp of [SIZE_RAMP, POPULATION_RAMP]) {
      const hues = ramp.map(hue);
      expect(Math.max(...hues) - Math.min(...hues)).toBeGreaterThan(40);
    }
  });

  /** Both are truncated to their brighter portion: the full colormaps start near-black, which is invisible on the map's own near-black background. */
  it('keeps every step visible against the map background', () => {
    const relativeLuminance = (hex: string) =>
      [1, 3, 5]
        .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
        .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
        .reduce((sum, v, i) => sum + [0.2126, 0.7152, 0.0722][i] * v, 0);
    // 3:1 against a #05060a background needs a relative luminance of about 0.107.
    for (const ramp of [SIZE_RAMP, POPULATION_RAMP]) {
      expect(relativeLuminance(ramp[0])).toBeGreaterThan(0.107);
    }
  });

  it('clamps out-of-range fractions rather than reading off the end', () => {
    expect(sampleRamp(SIZE_RAMP, -5)).toEqual(sampleRamp(SIZE_RAMP, 0));
    expect(sampleRamp(SIZE_RAMP, 5)).toEqual(sampleRamp(SIZE_RAMP, 1));
    for (const channel of sampleRamp(POPULATION_RAMP, 0.5)) {
      expect(channel).toBeGreaterThanOrEqual(0);
      expect(channel).toBeLessThanOrEqual(1);
    }
  });
});

describe('quantised population', () => {
  /** 0 is reserved: "nobody lives here" is a different statement from "few people do", and the ramp's dark end belongs to the latter. */
  it('reserves zero for the uninhabited', () => {
    expect(encodePopulationByte(0)).toBe(0);
    expect(encodePopulationByte(-1)).toBe(0);
    expect(decodePopulation(0)).toBe(0);
    expect(encodePopulationByte(1)).toBeGreaterThan(0);
  });

  it('round-trips within a step across eight decades', () => {
    for (const population of [1e2, 1e3, 1e5, 1e7, 1e9, 1e10]) {
      const decoded = decodePopulation(encodePopulationByte(population));
      // One byte over eight decades is ~3% per step, so allow a step's worth of error either way.
      expect(Math.abs(Math.log10(decoded / population))).toBeLessThan(0.04);
    }
  });

  it('is monotonic and saturates rather than wrapping', () => {
    let previous = -1;
    for (const population of [1e2, 1e4, 1e6, 1e8, 1e10, 1e15]) {
      const byte = encodePopulationByte(population);
      expect(byte).toBeGreaterThanOrEqual(previous);
      expect(byte).toBeLessThanOrEqual(255);
      previous = byte;
    }
    expect(encodePopulationByte(1e15)).toBe(255);
    // Below the ramp's floor everything pins to the first inhabited step, never to the reserved 0.
    expect(encodePopulationByte(1)).toBe(1);
  });
});
