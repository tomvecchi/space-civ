import { describe, expect, it } from 'vitest';
import { asteroidComposition, maxSpinRadiusM, maxUsefulSpinRadiusM } from './asteroidComposition';
import { DEFAULT_CEILING_HEIGHT_M, ROTATING_GEOMETRY, type RotatingGeometryType } from './habitatCatalog';
import type { RotatingDesign } from './habitatDesign';
import { validateHabitatDesign } from './habitatDesignValidation';
import { habitatDesign, rotatingMassBreakdownKg } from './habitatSizing';

const TYPES: RotatingGeometryType[] = ['stanfordTorus', 'bernalSphere', 'kalpana', 'hempsell', 'diskworld', 'oneillClassic'];

describe('rotating hull count', () => {
  it('builds one hull (or the rolled pair) while the host is under the ceiling, and spends a bigger host on more', () => {
    for (const type of TYPES) {
      const paired = ROTATING_GEOMETRY[type].alwaysPaired === true;
      for (const [spectralType, diameterKm] of [['C', 0.5], ['C', 2], ['M', 6], ['M', 30], ['C', 60]] as const) {
        const identity = `hulls-${type}-${spectralType}-${diameterKm}`;
        const composition = asteroidComposition(identity, spectralType, diameterKm);
        const design = habitatDesign(identity, type, composition, 1.5, 1.4);
        const geometry = design.geometry as RotatingDesign;
        const plan = { ceilingHeightM: geometry.ceilingHeightM ?? DEFAULT_CEILING_HEIGHT_M, stacked: (geometry.levelCount ?? 1) > 1 };
        const usedKg = rotatingMassBreakdownKg(ROTATING_GEOMETRY[type], geometry.spinRadiusM, maxSpinRadiusM(composition.tier), plan).totalKg * geometry.hullCount;
        const ceilingM = maxUsefulSpinRadiusM(composition.tier);
        const label = `${type} on a ${diameterKm} km ${spectralType}`;

        // No hull ever passes the ceiling, and pairs stay pairs.
        expect(geometry.spinRadiusM, label).toBeLessThanOrEqual(ceilingM * (1 + 1e-9));
        if (paired) expect(geometry.hullCount % 2, label).toBe(0);
        // Extra hulls appear only when one (or one pair) at the ceiling couldn't spend the budget — and
        // then the whole budget is spent.
        const rolledMax = paired ? 8 : 1;
        if (geometry.hullCount > rolledMax) expect(usedKg / composition.shieldingMassKg, label).toBeGreaterThan(0.999);
        expect(validateHabitatDesign(design).errors, label).toEqual([]);
      }
    }
  });

  it('turns a host far past the ceiling into many hulls', () => {
    const composition = asteroidComposition('hulls-big-torus', 'M', 30);
    const geometry = habitatDesign('hulls-big-torus', 'stanfordTorus', composition, 1.5, 1.4).geometry as RotatingDesign;
    expect(geometry.hullCount).toBeGreaterThan(50);
  });
});
