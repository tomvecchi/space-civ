import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { RotatingDesign } from '../../../data/habitatDesign';
import type { HabitatModel } from './habitatModel';
import { buildHempsellCylinder, buildKalpanaCylinder } from './deckedCylinder';

function design(overrides: Partial<RotatingDesign> = {}): RotatingDesign {
  return {
    kind: 'rotating',
    hullCount: 1,
    spinRadiusM: 2_000,
    lengthM: 2_600,
    spinRateRpm: 0.67,
    densityPerKm2: 5_000,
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

function land(model: HabitatModel): THREE.Mesh {
  return meshes(model.object).find((mesh) => (mesh.material as THREE.Material).customProgramCacheKey() === 'habitat-land')!;
}

/** Distinct radii (from the axis) the land surfaces sit at, in the model's own units. */
function landRadii(model: HabitatModel): number[] {
  const positions = land(model).geometry.getAttribute('position');
  const radii = new Set<string>();
  for (let index = 0; index < positions.count; index++) {
    radii.add(Math.hypot(positions.getX(index), positions.getZ(index)).toFixed(4));
  }
  return [...radii].map(Number).sort((a, b) => b - a);
}

describe('buildKalpanaCylinder', () => {
  it('is normalised to a unit bounding radius, with no degenerate vertices', () => {
    const model = buildKalpanaCylinder(design(), 1);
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

  it('lays one floor for a single-level design, and one per level for a stacked one, a ceiling apart', () => {
    const single = buildKalpanaCylinder(design({ levelCount: 1 }), 1);
    expect(landRadii(single)).toHaveLength(1);
    single.dispose();

    const stacked = buildKalpanaCylinder(design({ levelCount: 5, ceilingHeightM: 140 }), 1);
    const radii = landRadii(stacked);
    expect(radii).toHaveLength(5);
    for (let level = 1; level < radii.length; level++) {
      // 140 m at a 2 km spin radius.
      expect(radii[level - 1] - radii[level]).toBeCloseTo(0.07, 3);
    }
    stacked.dispose();
  });

  it('keeps every deck’s underside between its own floor and the floor below, even when decks are packed tight', () => {
    // 83 levels 110 m apart in a 45 km cylinder — the tightest stack the sizing produces.
    const model = buildKalpanaCylinder(design({ spinRadiusM: 45_310, lengthM: 58_900, levelCount: 83, ceilingHeightM: 110 }), 1);
    const spacing = 110 / 45_310;
    const floors = landRadii(model);
    const undersides = meshes(model.object).find((mesh) => mesh.name === 'deck undersides')!;
    const positions = undersides.geometry.getAttribute('position');
    for (let index = 0; index < positions.count; index += 97) {
      const radius = Math.hypot(positions.getX(index), positions.getZ(index));
      const floorBelow = floors.find((floor) => floor > radius)!;
      expect(floorBelow - radius).toBeGreaterThan(spacing * 0.5);
    }
    model.dispose();
  });

  it('spins the hull and leaves the end mirrors still', () => {
    const model = buildKalpanaCylinder(design({ spinRateRpm: 1 }), 1);
    const [rotor, stator] = model.object.children[0].children[0].children;
    model.update(15);
    expect(rotor.rotation.y).toBeCloseTo(Math.PI / 2);
    expect(stator.rotation.y).toBe(0);
    model.dispose();
  });
});

describe('the sun mirror', () => {
  /** A cylinder big enough to stack `levelCount` levels 100 m apart. */
  const stacked = (levelCount: number, lengthM = 13_000) => design({ spinRadiusM: 10_000, lengthM, ceilingHeightM: 100, levelCount });
  const mirrors = (model: HabitatModel) => model.object.children[0].children[0].children[1].children.filter((child) => child instanceof THREE.Group);
  const glazed = (model: HabitatModel) => meshes(model.object).some((mesh) => mesh.name !== 'clouds' && (mesh.material as THREE.MeshStandardMaterial).transparent);

  it('lights a stack of up to ten levels, and is left off a deeper one', () => {
    for (const build of [buildKalpanaCylinder, buildHempsellCylinder]) {
      for (const [levelCount, mirrored] of [[1, true], [10, true], [11, false], [20, false]] as const) {
        const model = build(stacked(levelCount, build === buildKalpanaCylinder ? 13_000 : 16_000), 1);
        expect(mirrors(model), `${build.name} at ${levelCount} levels`).toHaveLength(mirrored ? 1 : 0);
        model.dispose();
      }
    }
  });

  it('plates over a Kalpana’s lit cap when there is no mirror to light it', () => {
    const lit = buildKalpanaCylinder(stacked(10), 1);
    const dark = buildKalpanaCylinder(stacked(11), 1);
    expect(glazed(lit)).toBe(true);
    expect(glazed(dark)).toBe(false);
    lit.dispose();
    dark.dispose();
  });
});

describe('buildHempsellCylinder', () => {
  const hempsell = (overrides: Partial<RotatingDesign> = {}): RotatingDesign => design({ lengthM: 3_200, ...overrides });

  function glass(model: HabitatModel): THREE.Mesh {
    return meshes(model.object).find((mesh) => (mesh.material as THREE.MeshStandardMaterial).transparent)!;
  }

  /** Radii (from the axis) the ceiling glass sits at, in the model's own units — the glass along the length, not the glazed end walls. */
  function glassRadii(model: HabitatModel): Set<string> {
    const positions = glass(model).geometry.getAttribute('position');
    const radii = new Set<string>();
    for (let index = 0; index < positions.count; index++) {
      if (Math.abs(positions.getY(index)) > 0.799) continue; // the end walls, at ±(L/2 + a little)
      radii.add(Math.hypot(positions.getX(index), positions.getZ(index)).toFixed(4));
    }
    return radii;
  }

  it('glazes a ceiling one level above the innermost floor, the full length of the cylinder', () => {
    const model = buildHempsellCylinder(hempsell({ levelCount: 5, ceilingHeightM: 140 }), 1);
    const floors = landRadii(model);
    const ceiling = [...glassRadii(model)].map(Number);
    // A cylinder: one radius everywhere, 140 m (0.07 R) inside the innermost of the five floors.
    expect(ceiling).toHaveLength(1);
    expect(floors.at(-1)! - ceiling[0]).toBeCloseTo(0.07, 3);
    model.dispose();
  });

  it('keeps the core open even when the ceiling height would reach the axis', () => {
    const model = buildHempsellCylinder(hempsell({ spinRadiusM: 400, lengthM: 640, ceilingHeightM: 1_000 }), 1);
    expect(Number([...glassRadii(model)][0])).toBeGreaterThan(0.19);
    model.dispose();
  });

  it('runs 1.6R long against a Kalpana’s 1.3R, and is still normalised', () => {
    /** Length of the land along the axis, in R — the hull's length, the land running its whole inside. */
    const landLength = (model: HabitatModel): number => {
      const positions = land(model).geometry.getAttribute('position');
      let top = -Infinity;
      let bottom = Infinity;
      for (let index = 0; index < positions.count; index++) {
        top = Math.max(top, positions.getY(index));
        bottom = Math.min(bottom, positions.getY(index));
      }
      return top - bottom;
    };
    const kalpana = buildKalpanaCylinder(design(), 1);
    const model = buildHempsellCylinder(hempsell(), 1);
    expect(landLength(kalpana)).toBeCloseTo(1.3);
    expect(landLength(model)).toBeCloseTo(1.6);
    model.object.updateMatrixWorld(true);
    const vertex = new THREE.Vector3();
    let farthest = 0;
    for (const mesh of meshes(model.object)) {
      const positions = mesh.geometry.getAttribute('position');
      for (let index = 0; index < positions.count; index++) {
        farthest = Math.max(farthest, vertex.fromBufferAttribute(positions, index).applyMatrix4(mesh.matrixWorld).length());
      }
    }
    expect(farthest).toBeLessThanOrEqual(1 + 1e-6);
    kalpana.dispose();
    model.dispose();
  });

  it('glazes its end walls, from the core out to the hull, so the levels show end-on', () => {
    const model = buildHempsellCylinder(hempsell({ levelCount: 5, ceilingHeightM: 140 }), 1);
    const positions = glass(model).geometry.getAttribute('position');
    let outermostEndGlass = 0;
    for (let index = 0; index < positions.count; index++) {
      if (Math.abs(positions.getY(index)) <= 0.8) continue;
      outermostEndGlass = Math.max(outermostEndGlass, Math.hypot(positions.getX(index), positions.getZ(index)));
    }
    expect(outermostEndGlass).toBeCloseTo(1, 5);
    model.dispose();
  });

  it('gives every deck a thickness, capped at both ends, with its sky beneath it', () => {
    // 5 levels 140 m apart at a 2 km radius: 0.07 R spacing, so decks 0.014 R thick.
    const model = buildHempsellCylinder(hempsell({ levelCount: 5, ceilingHeightM: 140 }), 1);
    const sky = meshes(model.object).find((mesh) => (mesh.material as THREE.Material).name === 'artificial sky')!;
    const skyRadii = new Set<string>();
    const skyPositions = sky.geometry.getAttribute('position');
    for (let index = 0; index < skyPositions.count; index++) skyRadii.add(Math.hypot(skyPositions.getX(index), skyPositions.getZ(index)).toFixed(4));
    const floors = landRadii(model);
    // Each deck's sky is its thickness below its floor.
    for (const floor of floors.slice(1)) expect(skyRadii.has((floor + 0.014).toFixed(4))).toBe(true);
    model.dispose();
  });
});


describe('the radiator ring', () => {
  const ring = (model: HabitatModel) => meshes(model.object).find((mesh) => mesh.name === 'radiator ring');
  /** Furthest any of the ring's vertices sit from the axis, in R. */
  const outerRadius = (mesh: THREE.Mesh) => {
    const positions = mesh.geometry.getAttribute('position');
    let outer = 0;
    for (let index = 0; index < positions.count; index++) outer = Math.max(outer, Math.hypot(positions.getX(index), positions.getZ(index)));
    return outer;
  };

  it('is left off a cylinder whose hull sheds its own heat', () => {
    for (const build of [buildKalpanaCylinder, buildHempsellCylinder]) {
      const model = build(design(), 1);
      expect(ring(model), build.name).toBeUndefined();
      model.dispose();
    }
  });

  /** One face's area, split over the hulls: each hull's ring is π(outer² − inner²) of it. */
  it('is as large as the design says, on each hull', () => {
    const R = 2_000;
    for (const [hullCount, areaM2] of [[1, 3 * R ** 2], [1, 30 * R ** 2], [4, 40 * R ** 2]] as const) {
      const model = buildKalpanaCylinder(design({ hullCount, radiatorAreaM2: areaM2 }), 1);
      const mesh = ring(model)!;
      // Measured in the hull's own units (R = 1), before the cluster and normalisation scale it.
      const outer = outerRadius(mesh);
      expect(Math.PI * (outer ** 2 - 1.01 ** 2)).toBeCloseTo(areaM2 / hullCount / R ** 2, 1);
      model.dispose();
    }
  });

  it('stays still while the hull turns inside it', () => {
    const model = buildHempsellCylinder(design({ lengthM: 3_200, radiatorAreaM2: 5e7 }), 1);
    model.object.updateMatrixWorld(true);
    const mesh = ring(model)!;
    const before = mesh.matrixWorld.clone();
    model.update(600);
    model.object.updateMatrixWorld(true);
    expect(mesh.matrixWorld.equals(before)).toBe(true);
    model.dispose();
  });
});

describe('clouds', () => {
  const clouds = (model: HabitatModel) => meshes(model.object).find((mesh) => mesh.name === 'clouds');

  it('fill a single tall level, and stay off a small one', () => {
    const big = buildKalpanaCylinder(design({ spinRadiusM: 4_000, lengthM: 5_200 }), 1);
    const small = buildKalpanaCylinder(design({ spinRadiusM: 1_500, lengthM: 2_000 }), 1);
    expect(clouds(big)).toBeDefined();
    expect(clouds(small)).toBeUndefined();
    big.dispose();
    small.dispose();
  });

  it('form only over the levels with the headroom — in a stack of low decks, just the innermost, open to the axis', () => {
    const model = buildKalpanaCylinder(design({ spinRadiusM: 10_000, lengthM: 13_000, ceilingHeightM: 100, levelCount: 5 }), 1);
    const deck = clouds(model)!;
    // One sheet: the strip index it carries is the innermost level's.
    const strips = new Set(Array.from((deck.geometry.getAttribute('landUV').array as Float32Array).filter((_, index) => index % 3 === 2)));
    expect([...strips]).toEqual([4]);
    model.dispose();
  });
});
