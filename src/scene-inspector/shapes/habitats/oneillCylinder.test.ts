import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { RotatingDesign } from '../../../data/habitatDesign';
import { buildOneillCylinder } from './oneillCylinder';

function design(overrides: Partial<RotatingDesign> = {}): RotatingDesign {
  return {
    kind: 'rotating',
    hullCount: 2,
    spinRadiusM: 3_000,
    lengthM: 24_000,
    spinRateRpm: 0.55,
    densityPerKm2: 3_000,
    shieldingMassKg: 1,
    structuralMassKg: 1,
    ...overrides,
  };
}

/** The farthest any vertex sits from the model's origin, in the model's normalised units, at the moment `update` last left it. */
function farthestVertex(object: THREE.Object3D): number {
  object.updateMatrixWorld(true);
  const vertex = new THREE.Vector3();
  let farthest = 0;
  object.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    const positions = node.geometry.getAttribute('position');
    for (let index = 0; index < positions.count; index++) {
      vertex.fromBufferAttribute(positions, index).applyMatrix4(node.matrixWorld);
      // NaN poisons the max into NaN, which then fails the caller's bound check.
      farthest = Number.isFinite(vertex.lengthSq()) ? Math.max(farthest, vertex.length()) : NaN;
    }
  });
  return farthest;
}

/** The hulls: the groups finishModel spins, i.e. everything under the content group but the stationary frame. */
function hulls(model: ReturnType<typeof buildOneillCylinder>): THREE.Object3D[] {
  const content = model.object.children[0].children[0];
  return content.children.filter((child) => child instanceof THREE.Group);
}

describe('buildOneillCylinder', () => {
  it('stays inside its unit bound at every point in its spin, pair and all', () => {
    const model = buildOneillCylinder(design(), 1);
    const periodS = 60 / 0.55;
    for (let step = 0; step < 8; step++) {
      model.update((step / 8) * periodS);
      expect(farthestVertex(model.object)).toBeLessThanOrEqual(1 + 1e-6);
    }
    model.dispose();
  });

  it('counter-rotates the two hulls of a pair', () => {
    const model = buildOneillCylinder(design(), 1);
    model.update(10);
    const [first, second] = hulls(model);
    expect(first.rotation.y).toBeCloseTo(-second.rotation.y);
    expect(first.rotation.y).not.toBe(0);
    model.dispose();
  });

  it('builds as many hulls as the design calls for, and a bigger complex for more', () => {
    const pair = buildOneillCylinder(design({ hullCount: 2 }), 1);
    const complex = buildOneillCylinder(design({ hullCount: 6 }), 1);
    expect(hulls(pair)).toHaveLength(2);
    expect(hulls(complex)).toHaveLength(6);
    expect(complex.boundingRadiusKm).toBeGreaterThan(pair.boundingRadiusKm);
    pair.dispose();
    complex.dispose();
  });

  it('is at least as big as one hull: half its length, from the design', () => {
    const model = buildOneillCylinder(design({ spinRadiusM: 3_000, lengthM: 24_000 }), 1);
    expect(model.boundingRadiusKm).toBeGreaterThan(12);
    model.dispose();
  });
});
