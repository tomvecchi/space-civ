import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { RotatingDesign } from '../../../data/habitatDesign';
import { diskworldLevelSpacingM } from '../../../data/habitatSizing';
import { buildDiskworld } from './diskworld';

function design(overrides: Partial<RotatingDesign> = {}): RotatingDesign {
  return {
    kind: 'rotating',
    hullCount: 1,
    spinRadiusM: 1_140,
    spinRateRpm: 0.9,
    densityPerKm2: 3_000,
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

describe('diskworldLevelSpacingM', () => {
  it('is 100 m, or wider on a large disk so there are never more than 100 levels', () => {
    expect(diskworldLevelSpacingM(3_000)).toBe(100);
    expect(diskworldLevelSpacingM(10_000)).toBe(100);
    // A hundred levels across a 45 km disk's rim-to-hub span: nearly 450 m apart.
    expect(diskworldLevelSpacingM(45_310)).toBeGreaterThan(430);
    expect(diskworldLevelSpacingM(45_310)).toBeLessThan(450);
  });
});

describe('buildDiskworld', () => {
  it('is normalised to a unit bounding radius, with no degenerate vertices', () => {
    const model = buildDiskworld(design(), 1);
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

  it('stacks a floor every level spacing from the rim in to the hub, the disk about 1.3 spacings deep', () => {
    const model = buildDiskworld(design({ spinRadiusM: 3_000 }), 1);
    const levels = meshes(model.object).find((mesh) => (mesh.material as THREE.Material).customProgramCacheKey() === 'habitat-land') as THREE.InstancedMesh;
    expect(levels).toBeInstanceOf(THREE.InstancedMesh);
    // 100 m apart from the rim to the 3% hub of a 3 km disk: 29 levels.
    expect(levels.count).toBe(29);

    const radii = Array.from({ length: levels.count }, (_, index) => {
      const matrix = new THREE.Matrix4();
      levels.getMatrixAt(index, matrix);
      return new THREE.Vector3().setFromMatrixScale(matrix).x;
    });
    for (let index = 1; index < radii.length; index++) expect(radii[index - 1] - radii[index]).toBeCloseTo(100 / 3_000, 6);
    // The innermost level still has a full spacing between its floor and the hub, for its reflector.
    expect(radii.at(-1)! - 100 / 3_000).toBeGreaterThanOrEqual(0.03 - 1e-9);

    // 30° reflectors with a quarter of the spacing as headroom: 0.75 / tan 30° ≈ 1.3 spacings deep.
    levels.geometry.computeBoundingBox();
    const box = levels.geometry.boundingBox!;
    expect(box.max.y - box.min.y).toBeCloseTo((0.75 / Math.tan(Math.PI / 6)) * (100 / 3_000), 6);

    // Each ring tells the land shader its length relative to the outermost one, and its own index.
    const instance = levels.geometry.getAttribute('landInstance');
    expect(instance.getX(0)).toBeCloseTo(1);
    expect(instance.getX(levels.count - 1)).toBeCloseTo(radii.at(-1)! / radii[0]);
    expect(instance.getY(levels.count - 1)).toBe(levels.count - 1);
    model.dispose();
  });

  it('roofs every level with a 30° reflector, capped at the glass, leaving headroom above each floor', () => {
    const model = buildDiskworld(design({ spinRadiusM: 3_000 }), 1);
    const spacing = 100 / 3_000;
    const depth = (0.75 / Math.tan(Math.PI / 6)) * spacing;
    const levels = meshes(model.object).find((mesh) => (mesh.material as THREE.Material).customProgramCacheKey() === 'habitat-land') as THREE.InstancedMesh;
    const floors = Array.from({ length: levels.count }, (_, index) => {
      const matrix = new THREE.Matrix4();
      levels.getMatrixAt(index, matrix);
      return new THREE.Vector3().setFromMatrixScale(matrix).x;
    });

    const reflectors = meshes(model.object).find((mesh) => (mesh.material as THREE.MeshStandardMaterial).flatShading)!;
    const positions = reflectors.geometry.getAttribute('position');
    for (let index = 0; index < positions.count; index += 37) {
      const radius = Math.hypot(positions.getX(index), positions.getZ(index));
      const y = positions.getY(index);
      expect(Math.abs(y)).toBeLessThanOrEqual(depth / 2 + 1e-9);
      // Its own level's floor is the nearest one outside it; at the bottom it stops 15% of the spacing short.
      const floor = Math.min(...floors.filter((candidate) => candidate > radius));
      expect(floor - radius).toBeGreaterThanOrEqual(0.15 * spacing - 1e-6);
    }

    // And a structural cap a tenth of the spacing wide atop every wedge, just under the glass.
    const caps = meshes(model.object).find(
      (mesh) => mesh !== reflectors && mesh.geometry.getAttribute('position').count === floors.length * 144 * 6,
    )!;
    caps.geometry.computeBoundingBox();
    expect(caps.geometry.boundingBox!.max.y).toBeCloseTo(depth / 2, 3);
    model.dispose();
  });

  it('caps a big disk at a hundred levels, nearly half a kilometre apart', () => {
    const model = buildDiskworld(design({ spinRadiusM: 45_310 }), 1);
    const levels = meshes(model.object).find((mesh) => (mesh.material as THREE.Material).customProgramCacheKey() === 'habitat-land') as THREE.InstancedMesh;
    expect(levels.count).toBe(100);
    model.dispose();
  });


  it('spins the disk and leaves the docking module still', () => {
    const model = buildDiskworld(design({ spinRateRpm: 1 }), 1);
    const [rotor, stator] = model.object.children[0].children[0].children;
    model.update(15);
    expect(rotor.rotation.y).toBeCloseTo(Math.PI / 2);
    expect(stator.rotation.y).toBe(0);
    model.dispose();
  });
});
