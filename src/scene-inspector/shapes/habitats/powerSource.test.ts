import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { asteroidComposition } from '../../../data/asteroidComposition';
import type { HabitatType } from '../../../data/habitatCatalog';
import type { HabitatDesign } from '../../../data/habitatDesign';
import { habitatDesign, powerMounting, type PowerMounting } from '../../../data/habitatSizing';
import { buildHabitatModel } from '../HabitatShape';

/** The power meshes each mounting draws, by name (see powerSource.ts and fusionPlant.ts). */
const MESH_FOR: Record<PowerMounting, string> = {
  hull: 'hull solar band',
  tetherDisk: 'tether solar disk',
  array: '', // filled per alignment below
  fusion: 'fusion reactor',
};
const ARRAY_MESH: Partial<Record<HabitatType, string>> = {
  kalpana: 'solar wings',
  hempsell: 'solar wings',
  stanfordTorus: 'solar wings',
  robinsonTerrarium: 'solar wings',
  oneillClassic: 'solar annulus',
  bernalSphere: 'solar annulus',
  diskworld: 'solar annulus',
  dumbbell: 'solar annulus',
  asteroidCaves: 'solar wings',
  tentedCraters: 'solar wings',
  tentedAsteroid: 'solar wings',
};
const POWER_MESHES = ['hull solar band', 'tether solar disk', 'solar wings', 'solar annulus', 'fusion reactor'];

function meshNames(type: HabitatType, design: HabitatDesign, hostDiameterKm: number): Set<string> {
  const model = buildHabitatModel({ type, design }, hostDiameterKm / 2, `power-model-${type}`)!;
  const names = new Set<string>();
  model.object.traverse((node) => {
    if (node instanceof THREE.Mesh && POWER_MESHES.includes(node.name)) names.add(node.name);
  });
  model.dispose();
  return names;
}

describe('spun and rock-built habitats draw their power source', () => {
  // One per type: building every model a few times over is a lot of geometry for a single test.
  it.each(Object.keys(ARRAY_MESH) as HabitatType[])('draws exactly the one a %s’s design calls for, at every mounting it can have', (type) => {
    const seen = new Set<PowerMounting>();
    for (let index = 0; index < 40 && seen.size < 3; index++) {
      const diameterKm = 0.5 + index * 0.4;
      const composition = asteroidComposition(`power-model-${type}-${index}`, type === 'robinsonTerrarium' ? 'S' : 'C', diameterKm);
      for (const distanceAU of [1.2, 8]) {
        const design = habitatDesign(`power-model-${type}-${index}`, type, composition, distanceAU, distanceAU);
        const mounting = powerMounting(design)!;
        if (seen.has(mounting)) continue;
        seen.add(mounting);
        const expected = mounting === 'array' ? ARRAY_MESH[type]! : MESH_FOR[mounting];
        expect([...meshNames(type, design, diameterKm)], `${type} on ${mounting}`).toEqual([expected]);
      }
    }
    expect(seen.has('fusion'), type).toBe(true);
  });
});

describe('a Diskworld’s solar annulus', () => {
  /** Rings the rim in the disk's own plane, rather than hanging off the far end of the axis, and stays still while the disk turns inside it. */
  it('rings the rim, in its plane, and does not turn with the disk', () => {
    const composition = asteroidComposition('power-model-rim', 'C', 12);
    const design = habitatDesign('power-model-rim', 'diskworld', composition, 1.2, 1.2);
    expect(powerMounting(design)).toBe('array');
    const model = buildHabitatModel({ type: 'diskworld', design }, 6, 'power-model-rim')!;
    model.update(0);
    const panels = model.object.getObjectByName('solar annulus') as THREE.Mesh;
    const position = panels.geometry.getAttribute('position');
    let innermost = Infinity;
    let spread = 0;
    for (let index = 0; index < position.count; index++) {
      innermost = Math.min(innermost, Math.hypot(position.getX(index), position.getZ(index)));
      spread = Math.max(spread, Math.abs(position.getY(index)));
    }
    // Model units are the disk's radius: the panels start just outside the rim, all in the rim's plane.
    expect(innermost).toBeGreaterThan(1);
    expect(innermost).toBeLessThan(1.05);
    expect(spread).toBeLessThan(1e-9);
    // Still while the disk spins: its world placement doesn't change as the model is animated.
    model.object.updateMatrixWorld(true);
    const before = panels.matrixWorld.clone();
    model.update(600);
    model.object.updateMatrixWorld(true);
    expect(panels.matrixWorld.equals(before)).toBe(true);
    model.dispose();
  });
});
