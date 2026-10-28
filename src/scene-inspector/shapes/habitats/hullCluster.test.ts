import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { RotatingDesign } from '../../../data/habitatDesign';
import { buildStanfordTorus } from './stanfordTorus';
import { hullCluster, MAX_DRAWN_HULLS } from './hullCluster';

const TORUS: RotatingDesign = {
  kind: 'rotating',
  hullCount: 1,
  spinRadiusM: 900,
  spinRateRpm: 1,
  densityPerKm2: 8_000,
  shieldingMassKg: 1,
  structuralMassKg: 1,
};

function hullsIn(model: { object: THREE.Object3D }): THREE.Object3D[] {
  return model.object.children[0].children;
}

describe('hullCluster', () => {
  it('draws one copy per hull, up to the cap, square to the sunlight, inside the unit bound', () => {
    for (const [count, alignment] of [[4, 'azimuth'], [9, 'axis'], [500, 'azimuth']] as const) {
      const model = hullCluster(buildStanfordTorus(TORUS, 1), count, alignment);
      const hulls = hullsIn(model);
      expect(hulls).toHaveLength(Math.min(count, MAX_DRAWN_HULLS));
      // Every hull's centre lies in the plane square to the Sun: x = 0 for 'azimuth' (Sun on +X), y = 0 for 'axis'.
      for (const hull of hulls) expect(alignment === 'azimuth' ? hull.position.x : hull.position.y).toBe(0);
      // Normalised like any model: no hull centre (plus its own unit radius) outside the bound.
      const scale = model.object.children[0].scale.x;
      for (const hull of hulls) expect((hull.position.length() + 1) * scale).toBeLessThanOrEqual(1 + 1e-9);
      model.dispose();
    }
  });

  it('turns every copy with the original', () => {
    const model = hullCluster(buildStanfordTorus(TORUS, 1), 4, 'azimuth');
    model.update(7);
    const quaternions = hullsIn(model).map((hull) => {
      const turned: number[] = [];
      hull.traverse((node) => turned.push(node.quaternion.y));
      return turned;
    });
    expect(quaternions[0].some((y) => y !== 0)).toBe(true);
    for (const turned of quaternions.slice(1)) expect(turned.slice(1)).toEqual(quaternions[0].slice(1));
    model.dispose();
  });

  it('leaves a single hull exactly as it was', () => {
    const hull = buildStanfordTorus(TORUS, 1);
    expect(hullCluster(hull, 1, 'azimuth')).toBe(hull);
    hull.dispose();
  });
});
