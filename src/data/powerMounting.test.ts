import { describe, expect, it } from 'vitest';
import { asteroidComposition } from './asteroidComposition';
import { SOLAR_POWER_MAX_AU, type HabitatType } from './habitatCatalog';
import type { HabitatDesign } from './habitatDesign';
import { validateHabitatDesign } from './habitatDesignValidation';
import { habitatRows } from './habitatRows';
import { habitatDesign, hullSolarCrossSectionM2, powerMounting } from './habitatSizing';

const SPUN: HabitatType[] = [
  'stanfordTorus', 'bernalSphere', 'oneillClassic', 'kalpana', 'hempsell', 'diskworld', 'dumbbell', 'robinsonTerrarium',
  'asteroidCaves', 'tentedCraters', 'tentedAsteroid',
];

/** A spread of the same type over many seeds and two distances — enough to see both sides of every mounting rule. */
function sweep(type: HabitatType, distanceAU: number): HabitatDesign[] {
  return Array.from({ length: 80 }, (_, index) => {
    const identity = `power-${type}-${index}`;
    const composition = asteroidComposition(identity, type === 'robinsonTerrarium' ? 'S' : 'C', 0.4 + index * 0.15);
    return habitatDesign(identity, type, composition, distanceAU, distanceAU * 0.9);
  });
}

const areaOf = (design: HabitatDesign) => (design.geometry as { solarArrayAreaM2?: number }).solarArrayAreaM2;

describe('power mounting', () => {
  it('runs every spun habitat on fusion past the solar limit, and on solar inside it', () => {
    for (const type of SPUN) {
      for (const design of sweep(type, SOLAR_POWER_MAX_AU + 1)) {
        expect(areaOf(design), type).toBeUndefined();
        expect(powerMounting(design), type).toBe('fusion');
      }
      for (const design of sweep(type, 1.2)) expect(areaOf(design), type).toBeGreaterThan(0);
    }
  });

  it('keeps panels off any hull whose sunward face is lit habitat, windows or mirrors — and off every rock', () => {
    for (const type of ['bernalSphere', 'oneillClassic', 'diskworld', 'robinsonTerrarium', 'asteroidCaves', 'tentedCraters', 'tentedAsteroid'] as const) {
      for (const design of sweep(type, 1.2)) expect(powerMounting(design), type).toBe('array');
    }
  });

  it('puts a Kalpana’s, Hempsell’s or torus’s panels on its hull exactly when they fit there', () => {
    for (const type of ['kalpana', 'hempsell', 'stanfordTorus'] as const) {
      const mountings = new Set<string>();
      for (const design of [...sweep(type, 1.2), ...sweep(type, 2.8)]) {
        const fits = areaOf(design)! <= hullSolarCrossSectionM2(design)!;
        expect(powerMounting(design), type).toBe(fits ? 'hull' : 'array');
        mountings.add(powerMounting(design)!);
      }
      // Both sides of the rule actually occur, or this proves nothing.
      expect([...mountings].sort(), type).toEqual(['array', 'hull']);
    }
  });

  it('gives a dumbbell a tether disk only when it fits inside the spheres', () => {
    const mountings = new Set<string>();
    for (const design of [...sweep('dumbbell', 1.2), ...sweep('dumbbell', 3)]) {
      const geometry = design.geometry as { spinRadiusM: number; sphereRadiusM: number };
      const fits = areaOf(design)! <= Math.PI * (geometry.spinRadiusM - 2 * geometry.sphereRadiusM) ** 2;
      expect(powerMounting(design)).toBe(fits ? 'tetherDisk' : 'array');
      mountings.add(powerMounting(design)!);
    }
    expect(mountings.has('tetherDisk')).toBe(true);
  });

  it('passes validation, and says where the panels are in the inspector', () => {
    for (const type of SPUN) {
      for (const design of sweep(type, 1.2).slice(0, 10)) {
        expect(validateHabitatDesign(design).errors, type).toEqual([]);
        const row = habitatRows(design).find((r) => r.label === 'Power source');
        expect(row?.value, type).toMatch(/^(Hull-mounted solar|Solar disk on tethers|Solar arrays), /);
      }
      expect(habitatRows(sweep(type, 10)[0]).find((r) => r.label === 'Power source')?.value, type).toBe('Fusion reactor');
    }
  });
});
