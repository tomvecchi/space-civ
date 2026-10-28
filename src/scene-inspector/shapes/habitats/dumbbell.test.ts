import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { DumbbellDesign } from '../../../data/habitatDesign';
import { buildDumbbell } from './dumbbell';

/** Fiber tier's r_max, m. */
const FIBER_MAX_RADIUS_M = 90_600;

function design(overrides: Partial<DumbbellDesign> = {}): DumbbellDesign {
  return {
    kind: 'dumbbell',
    sphereCount: 2,
    sphereRadiusM: 500,
    floorsPerSphere: 10,
    spinRadiusM: 5_000,
    spinRateRpm: 0.42,
    densityPerKm2: 8_000,
    shieldingMassKg: 1,
    deckMassKg: 1,
    tetherMassKg: 1,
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

/** The spheres: the groups directly under the rotor. */
function spheres(model: ReturnType<typeof buildDumbbell>): THREE.Object3D[] {
  const rotor = model.object.children[0].children[0].children[0];
  return rotor.children.filter((child) => child instanceof THREE.Group);
}

describe('buildDumbbell', () => {
  it('stays inside its unit bound at every point in its spin, with no degenerate vertices', () => {
    const model = buildDumbbell(design({ sphereCount: 5 }), 1, FIBER_MAX_RADIUS_M);
    for (let step = 0; step < 6; step++) {
      model.update(step * 13);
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
    }
    model.dispose();
  });

  it('puts each sphere’s outer face on the spin radius, evenly round the hub', () => {
    const model = buildDumbbell(design({ sphereCount: 4 }), 1, FIBER_MAX_RADIUS_M);
    const placed = spheres(model);
    expect(placed).toHaveLength(4);
    for (const sphere of placed) {
      // Centre at R − r, so the outer face is at R (in the model's R = 1 units, r = 500/5000).
      expect(sphere.position.length()).toBeCloseTo(0.9);
      // And turned so its tether axis (+Y locally) points straight out from the hub.
      const out = new THREE.Vector3(0, 1, 0).applyQuaternion(sphere.quaternion);
      expect(out.dot(sphere.position.clone().normalize())).toBeCloseTo(1);
    }
    model.dispose();
  });

  it('lays a floor per storey across each sphere, and glazes it between plated polar caps', () => {
    const model = buildDumbbell(design({ floorsPerSphere: 10 }), 1, FIBER_MAX_RADIUS_M);
    const [first] = spheres(model);
    const floor = meshes(first).find((mesh) => (mesh.material as THREE.Material).customProgramCacheKey() === 'habitat-land')!;
    const heights = new Set<string>();
    const positions = floor.geometry.getAttribute('position');
    for (let index = 0; index < positions.count; index++) heights.add(positions.getY(index).toFixed(5));
    expect(heights.size).toBe(10);
    // Storeys 0.1 R / 10 apart: 100 m, the dumbbell's floor spacing, at a 5 km spin radius.
    const sorted = [...heights].map(Number).sort((a, b) => a - b);
    expect(sorted[1] - sorted[0]).toBeCloseTo(0.02);

    // Glass from cap to cap: every glass vertex clear of the plated polar caps, and some on every side.
    const glass = meshes(first).find((mesh) => (mesh.material as THREE.MeshStandardMaterial).transparent)!;
    const glassPositions = glass.geometry.getAttribute('position');
    const r = 0.1;
    const sides = new Set<number>();
    for (let index = 0; index < glassPositions.count; index++) {
      const y = glassPositions.getY(index);
      expect(Math.abs(y)).toBeLessThan(r * Math.cos((10 * Math.PI) / 180));
      sides.add(Math.floor(((Math.atan2(glassPositions.getZ(index), glassPositions.getX(index)) + 2 * Math.PI) % (2 * Math.PI)) / (Math.PI / 2)));
    }
    expect(sides.size).toBe(4);
    model.dispose();
  });

  it('tapers each tether as a constant-stress tether does — hardly at all well inside r_max, a lot past it', () => {
    /** The +X tether's rings, clear of the hub and the sphere's collar: [distance out, radius]. */
    const rings = (maxRadiusM: number): [number, number][] => {
      const model = buildDumbbell(design({ sphereCount: 4 }), 1, maxRadiusM);
      const rotor = model.object.children[0].children[0].children[0];
      const frame = rotor.children.find((child) => child instanceof THREE.Mesh) as THREE.Mesh;
      const positions = frame.geometry.getAttribute('position');
      const byDistance = new Map<string, number>();
      for (let index = 0; index < positions.count; index++) {
        const x = positions.getX(index);
        const thickness = Math.hypot(positions.getY(index), positions.getZ(index));
        if (x < 0.05 || x > 0.77 || thickness > 0.03) continue;
        const key = x.toFixed(4);
        byDistance.set(key, Math.max(byDistance.get(key) ?? 0, thickness));
      }
      model.dispose();
      return [...byDistance].map(([x, radius]) => [Number(x), radius] as [number, number]).sort((p, q) => p[0] - q[0]);
    };
    /** Radius ratio a constant-stress tether has between two distances out, at a 5 km spin radius. */
    const expected = (from: number, to: number, maxRadiusM: number): number =>
      Math.exp(((to ** 2 - from ** 2) * 5_000) / (4 * maxRadiusM));

    for (const maxRadiusM of [90_600, 1_960]) {
      const profile = rings(maxRadiusM);
      const [innerX, innerRadius] = profile[0];
      const [outerX, outerRadius] = profile.at(-1)!;
      expect(innerRadius / outerRadius).toBeCloseTo(expected(innerX, outerX, maxRadiusM), 2);
    }
    // In words: a 5 km fiber tether against fiber's 90.6 km barely tapers; at metal's 1.96 km, plainly.
    const [fiberInner, fiberOuter] = [rings(90_600)[0][1], rings(90_600).at(-1)![1]];
    const [metalInner, metalOuter] = [rings(1_960)[0][1], rings(1_960).at(-1)![1]];
    expect(fiberInner / fiberOuter).toBeLessThan(1.02);
    expect(metalInner / metalOuter).toBeGreaterThan(1.3);
  });

  it('gives every floor of every sphere a landscape of its own', () => {
    const model = buildDumbbell(design({ sphereCount: 5, floorsPerSphere: 10 }), 1, FIBER_MAX_RADIUS_M);
    // The landscape is seeded by each floor's strip index (landUV.z), so distinct strips are distinct worlds.
    const stripsPerSphere = spheres(model).map((sphere) => {
      const floor = meshes(sphere).find((mesh) => (mesh.material as THREE.Material).customProgramCacheKey() === 'habitat-land')!;
      const land = floor.geometry.getAttribute('landUV');
      const strips = new Set<number>();
      for (let index = 0; index < land.count; index++) strips.add(Math.round(land.getZ(index)));
      return strips;
    });
    expect(stripsPerSphere).toHaveLength(5);
    const all = new Set(stripsPerSphere.flatMap((strips) => [...strips]));
    for (const strips of stripsPerSphere) expect(strips.size).toBe(10);
    expect(all.size).toBe(50);
    model.dispose();
  });

  it('holds up the ring road with spokes between the spheres when there are fewer than four', () => {
    const spokeCount = (sphereCount: number): number => {
      const model = buildDumbbell(design({ sphereCount }), 1, FIBER_MAX_RADIUS_M);
      const rotor = model.object.children[0].children[0].children[0];
      const frame = rotor.children.find((child) => child instanceof THREE.Mesh) as THREE.Mesh;
      const positions = frame.geometry.getAttribute('position');
      // Anything structural at mid-radius, off the line of every tether, is a spoke.
      const angles = new Set<number>();
      for (let index = 0; index < positions.count; index++) {
        const x = positions.getX(index);
        const z = positions.getZ(index);
        const radius = Math.hypot(x, z);
        if (radius < 0.4 || radius > 0.6 || Math.abs(positions.getY(index)) > 0.01) continue;
        angles.add(Math.round((Math.atan2(z, x) / Math.PI) * 180));
      }
      model.dispose();
      const tetherAngles = new Set(Array.from({ length: sphereCount }, (_, k) => Math.round(((k / sphereCount) * 360 + 180) % 360) - 180));
      return new Set([...angles].filter((angle) => ![...tetherAngles].some((tether) => Math.abs(tether - angle) < 4))).size > 0 ? sphereCount : 0;
    };
    expect(spokeCount(2)).toBe(2);
    expect(spokeCount(3)).toBe(3);
    expect(spokeCount(5)).toBe(0);
  });

  it('spins the spheres and leaves the docking module still', () => {
    const model = buildDumbbell(design({ spinRateRpm: 1 }), 1, FIBER_MAX_RADIUS_M);
    const [rotor, stator] = model.object.children[0].children[0].children;
    model.update(15);
    expect(rotor.rotation.y).toBeCloseTo(Math.PI / 2);
    expect(stator.rotation.y).toBe(0);
    model.dispose();
  });

  it('gives every floor a thickness: its sky that far beneath it, and a rim between the two', () => {
    const model = buildDumbbell(design({ floorsPerSphere: 10 }), 1, FIBER_MAX_RADIUS_M);
    const [first] = spheres(model);
    const heightsOf = (mesh: THREE.Mesh): number[] => {
      const heights = new Set<string>();
      const positions = mesh.geometry.getAttribute('position');
      for (let index = 0; index < positions.count; index++) heights.add(positions.getY(index).toFixed(5));
      return [...heights].map(Number).sort((a, b) => a - b);
    };
    const floor = meshes(first).find((mesh) => (mesh.material as THREE.Material).customProgramCacheKey() === 'habitat-land')!;
    const sky = meshes(first).find((mesh) => (mesh.material as THREE.Material).name === 'artificial sky')!;
    // Storeys 0.02 R apart (r = 0.1 R, ten of them); floors 15% of that thick, so 0.003 R.
    const floors = heightsOf(floor);
    const skies = heightsOf(sky);
    expect(skies).toHaveLength(floors.length);
    skies.forEach((y, index) => expect(y - floors[index]).toBeCloseTo(0.003, 5));
    model.dispose();
  });
});

