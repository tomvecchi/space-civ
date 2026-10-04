import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { RotatingDesign } from '../../../data/habitatDesign';
import { buildBernalSphere } from './bernalSphere';

function design(overrides: Partial<RotatingDesign> = {}): RotatingDesign {
  return {
    kind: 'rotating',
    hullCount: 1,
    spinRadiusM: 900,
    spinRateRpm: 1,
    densityPerKm2: 8_000,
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

describe('buildBernalSphere', () => {
  it('is normalised to a unit bounding radius, with no degenerate vertices', () => {
    const model = buildBernalSphere(design(), 1);
    model.object.updateMatrixWorld(true);
    const vertex = new THREE.Vector3();
    let farthest = 0;
    for (const mesh of meshes(model.object)) {
      const positions = mesh.geometry.getAttribute('position');
      for (let index = 0; index < positions.count; index++) {
        vertex.fromBufferAttribute(positions, index).applyMatrix4(mesh.matrixWorld);
        farthest = Number.isFinite(vertex.lengthSq()) ? Math.max(farthest, vertex.length()) : NaN;
      }
    }
    expect(farthest).toBeLessThanOrEqual(1 + 1e-6);
    expect(farthest).toBeGreaterThan(0.99);
    model.dispose();
  });

  it('reports its size from the design: the sphere plus its lampshade, a couple of radii', () => {
    const model = buildBernalSphere(design({ spinRadiusM: 900 }), 1);
    expect(model.boundingRadiusKm).toBeGreaterThan(1.8);
    expect(model.boundingRadiusKm).toBeLessThan(3);
    model.dispose();
  });

  it('keeps its land within the ±20° equatorial band, inside the hull', () => {
    const model = buildBernalSphere(design(), 1);
    const content = model.object.children[0].children[0];
    const floor = meshes(content).find((mesh) => (mesh.material as THREE.Material).customProgramCacheKey() === 'habitat-land')!;
    const positions = floor.geometry.getAttribute('position');
    const vertex = new THREE.Vector3();
    let maxLatitude = 0;
    let maxRadius = 0;
    for (let index = 0; index < positions.count; index++) {
      vertex.fromBufferAttribute(positions, index);
      maxLatitude = Math.max(maxLatitude, Math.abs(Math.asin(vertex.y / vertex.length())));
      maxRadius = Math.max(maxRadius, vertex.length());
    }
    expect(maxLatitude).toBeCloseTo((20 * Math.PI) / 180, 5);
    expect(maxRadius).toBeLessThan(1);
    model.dispose();
  });

  it('spins the sphere and leaves the docking module still', () => {
    const model = buildBernalSphere(design({ spinRateRpm: 2 }), 1);
    const [rotor, stator] = model.object.children[0].children[0].children;
    model.update(7.5); // a quarter turn at 2 rpm
    expect(rotor.rotation.y).toBeCloseTo(Math.PI / 2);
    expect(stator.rotation.y).toBe(0);
    model.dispose();
  });
});
