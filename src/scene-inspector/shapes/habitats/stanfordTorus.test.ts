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
    // The deck is the floor's width, 0.2R: 200 m of 10 m cells on a 1 km torus.
    expect(cellsAcross(1_000)).toBeCloseTo(20);
    expect(cellsAcross(10_000) / cellsAcross(1_000)).toBeCloseTo(10);
  });

  it('flattens the tube: a valley at the spin radius, the hull a bowl just beneath it, a glass arch over — nothing hung below the land', () => {
    const model = buildStanfordTorus(design(), 1);
    const content = model.object.children[0].children[0];
    content.updateMatrixWorld(true);
    const radialExtent = (mesh: THREE.Mesh): [number, number] => {
      const positions = mesh.geometry.getAttribute('position');
      let inner = Infinity;
      let outer = 0;
      for (let index = 0; index < positions.count; index++) {
        const radius = Math.hypot(positions.getX(index), positions.getZ(index));
        inner = Math.min(inner, radius);
        outer = Math.max(outer, radius);
      }
      return [inner, outer];
    };
    const all = meshes(content);
    const land = all.find((mesh) => (mesh.material as THREE.Material).customProgramCacheKey() === 'habitat-land')!;
    const glass = all.find((mesh) => (mesh.material as THREE.MeshStandardMaterial).transparent)!;
    const hull = all.find((mesh) => mesh.geometry.getAttribute('color'))!;
    // The land: level at R = 1 in the middle, rising 0.3r = 0.03 at the walls.
    const [landInner, landOuter] = radialExtent(land);
    expect(landOuter).toBeCloseTo(1, 6);
    expect(landInner).toBeCloseTo(0.97, 6);
    // Nothing outside the land but the hull's own depth — and the hull follows the valley up to the
    // springline, rather than standing out as walls.
    const [hullInner, hullOuter] = radialExtent(hull);
    expect(hullOuter).toBeCloseTo(1.002, 6);
    expect(hullInner).toBeCloseTo(0.972, 6);
    // The arch springs from the walls' tops and crowns r further in.
    const [archInner, archOuter] = radialExtent(glass);
    expect(archOuter).toBeCloseTo(0.97, 6);
    expect(archInner).toBeCloseTo(0.87, 6);
    model.dispose();
  });

  it('keeps its lakes and river to the level middle of the floor, off the valley slopes', () => {
    const model = buildStanfordTorus(design(), 1);
    const land = meshes(model.object).find((mesh) => (mesh.material as THREE.Material).customProgramCacheKey() === 'habitat-land')!;
    const parameters = (land.material as THREE.Material).userData.landscape as LandscapeParameters;
    // Slope 4·0.3·b³ reaches tan 5° at b ≈ 0.42 of the way out to each wall.
    expect(parameters.lakeBand).toBeCloseTo(Math.cbrt(Math.tan((5 * Math.PI) / 180) / 1.2), 6);
    expect(parameters.lakeBand).toBeLessThan(0.45);
    // The river, banks and all, stays inside that band too.
    expect(0.6 * parameters.riverMeander + parameters.riverHalfWidth).toBeLessThanOrEqual(parameters.lakeBand + 1e-9);
    model.dispose();
  });
});

