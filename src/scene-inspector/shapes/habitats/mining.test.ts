import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { describe, expect, it } from 'vitest';
import type { MiningDesign } from '../../../data/habitatDesign';
import { buildMiningComplex, buildMiningRemains, carveMine, massDriverSites, pitLayout } from './mining';

const HOST_RADIUS_KM = 20;

function design(extractionFraction: number): MiningDesign {
  return { kind: 'mining', hostMassKg: 1e17, metalYieldKg: 1e16, extractionFraction };
}

function meshes(root: THREE.Object3D): THREE.Mesh[] {
  const found: THREE.Mesh[] = [];
  root.traverse((node) => {
    if (node instanceof THREE.Mesh) found.push(node);
  });
  return found;
}

function rock(model: ReturnType<typeof buildMiningComplex>): THREE.Mesh {
  return model.object.getObjectByName('host rock') as THREE.Mesh;
}

/** A closed mesh's volume, by the divergence theorem. */
function volume(geometry: THREE.BufferGeometry): number {
  const positions = geometry.getAttribute('position');
  const index = geometry.index!;
  const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  let total = 0;
  for (let triangle = 0; triangle < index.count; triangle += 3) {
    a.fromBufferAttribute(positions, index.getX(triangle));
    b.fromBufferAttribute(positions, index.getX(triangle + 1));
    c.fromBufferAttribute(positions, index.getX(triangle + 2));
    total += a.dot(b.cross(c)) / 6;
  }
  return total;
}

/** As the asteroid generator makes its shapes: an icosphere merged with its texture seam still split. */
const host = () => mergeVertices(new THREE.IcosahedronGeometry(1, 7));

describe('carveMine', () => {
  it('digs out about the extraction fraction of the rock’s volume', () => {
    const whole = volume(carveMine(host(), [], 0).geometry);
    for (const fraction of [0.05, 0.25, 0.4, 0.7]) {
      for (const seed of [1, 2]) {
        const { geometry } = carveMine(host(), pitLayout(seed, fraction), fraction);
        expect(1 - volume(geometry) / whole, `${fraction} on seed ${seed}`).toBeCloseTo(fraction, 2);
      }
    }
  });

  it('cuts terraced pits: flat benches at a handful of levels each, lighter than the weathered surface', () => {
    const sites = pitLayout(1, 0.4);
    const { geometry: carved, pits } = carveMine(host(), sites, 0.4);
    // The same rock, split the same way but not dug: vertex for vertex, what the pits took away.
    const uncut = carveMine(host(), [], 0).geometry;
    const [positions, before, colours] = [carved.getAttribute('position'), uncut.getAttribute('position'), carved.getAttribute('color')];
    expect(positions.count).toBe(before.count);
    const benchLevels = new Set<string>();
    let benches = 0;
    let walls = 0;
    for (let index = 0; index < positions.count; index++) {
      const kept = new THREE.Vector3().fromBufferAttribute(positions, index).length() / new THREE.Vector3().fromBufferAttribute(before, index).length();
      const shade = colours.getX(index);
      if (shade > 1.2) {
        benches++;
        benchLevels.add(kept.toFixed(3));
      } else if (shade < 1) walls++;
    }
    expect(benches).toBeGreaterThan(1000);
    expect(walls).toBeGreaterThan(100);
    // Thousands of bench vertices, on no more levels than the pits have terraces between them.
    expect(benchLevels.size).toBeLessThanOrEqual(pits.reduce((sum, pit) => sum + pit.terraces, 0));
  });

  it('stays one closed surface: every edge shared by exactly two triangles, no cracks where it was split', () => {
    const { geometry } = carveMine(host(), pitLayout(1, 0.6), 0.6);
    const index = geometry.index!;
    const uses = new Map<string, number>();
    for (let triangle = 0; triangle < index.count; triangle += 3) {
      for (let corner = 0; corner < 3; corner++) {
        const [a, b] = [index.getX(triangle + corner), index.getX(triangle + ((corner + 1) % 3))];
        const key = a < b ? `${a},${b}` : `${b},${a}`;
        uses.set(key, (uses.get(key) ?? 0) + 1);
      }
    }
    expect([...uses.values()].every((count) => count === 2)).toBe(true);
    expect(index.count / 3).toBeGreaterThan(60_000);
  });

  it('digs a rubble pile in smooth bowls instead, to the same volume', () => {
    const whole = volume(carveMine(host(), [], 0).geometry);
    for (const fraction of [0.1, 0.4, 0.7]) {
      const { geometry, pits } = carveMine(host(), pitLayout(3, fraction), fraction, 'bowl');
      expect(pits.every((pit) => pit.profile === 'bowl')).toBe(true);
      expect(1 - volume(geometry) / whole).toBeCloseTo(fraction, 2);
    }
  });

  it('has more pits the further through the rock it is', () => {
    expect(pitLayout(1, 0.9).length).toBeGreaterThan(pitLayout(1, 0.1).length);
  });
});

describe('buildMiningComplex', () => {
  it('keeps the host at its full size, with mass drivers standing off it', () => {
    for (const fraction of [0.1, 0.5, 0.9]) {
      const model = buildMiningComplex(design(fraction), HOST_RADIUS_KM, 'S', 1);
      model.object.updateMatrixWorld(true);
      const worldScale = new THREE.Vector3().setFromMatrixScale(rock(model).matrixWorld).x;
      // Normalised to the model's bounding radius: back to host radii, the rock is unscaled.
      expect(worldScale * (model.boundingRadiusKm / HOST_RADIUS_KM)).toBeCloseTo(1, 6);
    }
  });

  it('stands a mass driver at the middle of each pit, tall enough to clear its rim', () => {
    for (const fraction of [0.1, 0.5, 0.9]) {
      const { pits } = carveMine(host(), pitLayout(1, fraction), fraction);
      const drivers = massDriverSites(host(), pits, 1);
      expect(drivers).toHaveLength(pits.length);
      drivers.forEach((driver, k) => {
        const pit = pits[k];
        // Straight out from the rock's centre through the pit's: its floor, at the pit's full depth.
        expect(driver.point.clone().normalize().angleTo(pit.centre)).toBeCloseTo(0, 6);
        expect(driver.point.length()).toBeCloseTo(1 - pit.depth, 2);
        expect(driver.kind).toBe('massDriver');
        // Its rails, from the floor, reach past where the surface was.
        expect(driver.point.length() + driver.shape!.length! * driver.size * Math.cos(driver.shape!.lean!)).toBeGreaterThan(1);
      });
    }
  });

  it('works the rock with glowing radiators', () => {
    const model = buildMiningComplex(design(0.3), HOST_RADIUS_KM, 'S', 1);
    const glowing = meshes(model.object).filter((mesh) => (mesh.material as THREE.MeshStandardMaterial).emissive?.getHex() > 0);
    expect(glowing.some((mesh) => mesh.geometry.getAttribute('position')?.count > 0)).toBe(true);
  });

  it('always has solar arrays and radiators to power and cool its plant, even nearly mined out', () => {
    for (const [seed, fraction] of [[1, 0.2], [2, 0.5], [3, 0.8], [4, 0.95]]) {
      const model = buildMiningComplex(design(fraction), HOST_RADIUS_KM, 'S', seed);
      const drawn = (hex: number) =>
        meshes(model.object).some((mesh) => (mesh.material as THREE.MeshStandardMaterial).color?.getHex() === hex && (mesh.geometry.getAttribute('position')?.count ?? 0) > 0);
      expect(drawn(0x1d2f5c), 'solar panels').toBe(true);
      expect(drawn(0x3a3f47), 'radiators').toBe(true);
    }
  });

  it('stands its plant down on the benches of the pits, not floating where the surface used to be', () => {
    const model = buildMiningComplex(design(0.7), HOST_RADIUS_KM, 'S', 1);
    model.setHostShape!(new THREE.IcosahedronGeometry(1, 7));
    const plant = meshes(model.object).filter((mesh) => mesh !== rock(model));
    let deepest = Infinity;
    for (const mesh of plant) {
      const positions = mesh.geometry.getAttribute('position');
      for (let index = 0; index < (positions?.count ?? 0); index++) deepest = Math.min(deepest, new THREE.Vector3().fromBufferAttribute(positions, index).length());
    }
    // Most of the rock is pit by now: some of the plant is well down inside one.
    expect(deepest).toBeLessThan(0.8);
  });

  it('roofs a rubble pile’s workings with tents, and leaves a solid body’s pits open', () => {
    const glass = (model: ReturnType<typeof buildMiningComplex>) =>
      meshes(model.object).filter((mesh) => (mesh.material as THREE.Material).transparent).reduce((sum, mesh) => sum + (mesh.geometry.getAttribute('position')?.count ?? 0), 0);
    const enclosed = buildMiningComplex(design(0.4), HOST_RADIUS_KM, 'S', 1, 'enclosed');
    enclosed.setHostShape!(new THREE.IcosahedronGeometry(1, 7));
    expect(glass(enclosed)).toBeGreaterThan(0);
    const openCut = buildMiningComplex(design(0.4), HOST_RADIUS_KM, 'S', 1, 'openCut');
    openCut.setHostShape!(new THREE.IcosahedronGeometry(1, 7));
    expect(glass(openCut)).toBe(0);
  });

  it('re-cuts its pits and refits its plant to the host shape when handed one', () => {
    const model = buildMiningComplex(design(0.3), HOST_RADIUS_KM, 'S', 1);
    const before = meshes(model.object).map((mesh) => mesh.geometry.getAttribute('position')?.count ?? 0);
    const shape = new THREE.SphereGeometry(1, 48, 24);
    shape.scale(1.2, 0.8, 1);
    model.setHostShape!(shape);
    expect(rock(model).geometry).not.toBe(shape);
    expect(meshes(model.object).map((mesh) => mesh.geometry.getAttribute('position')?.count ?? 0)).not.toEqual(before);
  });
});

describe('buildMiningRemains', () => {
  /** Each chunk's centre and nominal radius, in the body's radii. */
  function chunks(model: ReturnType<typeof buildMiningRemains>): { position: THREE.Vector3; radius: number }[] {
    const found: { position: THREE.Vector3; radius: number }[] = [];
    const matrix = new THREE.Matrix4();
    for (const mesh of meshes(model.object)) {
      if (!(mesh instanceof THREE.InstancedMesh)) continue;
      for (let index = 0; index < mesh.count; index++) {
        mesh.getMatrixAt(index, matrix);
        found.push({ position: new THREE.Vector3().setFromMatrixPosition(matrix), radius: matrix.getMaxScaleOnAxis() });
      }
    }
    return found;
  }

  it('is a dozen or so chunks, filling the body’s radius', () => {
    for (const seed of [1, 2, 3]) {
      const model = buildMiningRemains(HOST_RADIUS_KM, 'S', seed);
      const pile = chunks(model);
      expect(pile.length).toBeGreaterThanOrEqual(9);
      expect(pile.length).toBeLessThanOrEqual(15);
      expect(Math.max(...pile.map((chunk) => chunk.position.length() + chunk.radius))).toBeCloseTo(1, 6);
      expect(model.boundingRadiusKm).toBeCloseTo(HOST_RADIUS_KM, 3);
    }
  });

  it('has fallen together: every chunk resting against another, none floating free', () => {
    for (const seed of [1, 2, 3]) {
      const pile = chunks(buildMiningRemains(HOST_RADIUS_KM, 'S', seed));
      for (const chunk of pile) {
        const gap = Math.min(...pile.filter((other) => other !== chunk).map((other) => other.position.distanceTo(chunk.position) - (other.radius + chunk.radius) * 0.8));
        // Instance matrices are single precision.
        expect(gap).toBeLessThan(1e-6);
      }
    }
  });

  it('turns slowly as one body', () => {
    const model = buildMiningRemains(HOST_RADIUS_KM, 'S', 1);
    const pile = meshes(model.object).find((mesh) => mesh instanceof THREE.InstancedMesh)!.parent!;
    model.update(3600);
    // A quarter turn an hour, on a four-hour rotation.
    expect(pile.rotation.y).toBeCloseTo(Math.PI / 2, 6);
  });
});


