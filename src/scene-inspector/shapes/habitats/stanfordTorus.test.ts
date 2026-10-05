import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { RotatingDesign } from '../../../data/habitatDesign';
import type { LandscapeParameters } from './landscape';
import { buildStanfordTorus } from './stanfordTorus';

function design(overrides: Partial<RotatingDesign> = {}): RotatingDesign {
  return {
    kind: 'rotating',
    hullCount: 1,
    spinRadiusM: 2_000,
    spinRateRpm: 0.67,
    densityPerKm2: 15_000,
    shieldingMassKg: 1,
    structuralMassKg: 1,
    ...overrides,
  };
}

function meshes(root: THREE.Object3D): THREE.Mesh[] {
  const found: THREE.Mesh[] = [];
  root.traverse((node) => {
    if (node instanceof THREE.Mesh) found.push(node);
  });
  return found;
}

describe('buildStanfordTorus', () => {
  it('is normalised to a unit bounding radius, with no degenerate vertices', () => {
    const model = buildStanfordTorus(design(), 1);
    model.object.updateMatrixWorld(true);
    const vertex = new THREE.Vector3();
    let farthest = 0;
    for (const mesh of meshes(model.object)) {
      const positions = mesh.geometry.getAttribute('position');
      for (let index = 0; index < positions.count; index++) {
        vertex.fromBufferAttribute(positions, index).applyMatrix4(mesh.matrixWorld);
        // One assertion at the end, not one per vertex: NaN poisons the max into NaN, which fails it.
        farthest = Number.isFinite(vertex.lengthSq()) ? Math.max(farthest, vertex.length()) : NaN;
      }
    }
    expect(farthest).toBeCloseTo(1, 5);
    model.dispose();
  });

  it('reports its size from the design: the rim plus the mirror overhead, a little past R', () => {
    const model = buildStanfordTorus(design({ spinRadiusM: 2_000 }), 1);
    expect(model.boundingRadiusKm).toBeGreaterThan(2.2); // R + r
    expect(model.boundingRadiusKm).toBeLessThan(3);
    model.dispose();
  });

  it('spins the rim and leaves the primary mirror still', () => {
    const model = buildStanfordTorus(design({ spinRateRpm: 1 }), 1);
    const [rotor, stator] = model.object.children[0].children[0].children;
    model.update(15); // a quarter turn at 1 rpm
    expect(rotor.rotation.y).toBeCloseTo(Math.PI / 2);
    expect(stator.rotation.y).toBe(0);
    model.dispose();
  });

  it('paints its deck at the real size: ten times the radius, ten times the cells across', () => {
    const cellsAcross = (spinRadiusM: number): number => {
      const model = buildStanfordTorus(design({ spinRadiusM }), 3);
      const floor = meshes(model.object).find((mesh) => (mesh.material as THREE.Material).customProgramCacheKey() === 'habitat-land')!;
      const { acrossCells } = (floor.material as THREE.Material).userData.landscape as LandscapeParameters;
      model.dispose();
      return acrossCells;
    };
    // The deck is the tube's width, 0.2R, less a little where the valley's edges curve up into the hull.
    expect(cellsAcross(1_000)).toBeGreaterThan(19);
    expect(cellsAcross(1_000)).toBeLessThan(20);
    expect(cellsAcross(10_000) / cellsAcross(1_000)).toBeCloseTo(10);
  });
});
