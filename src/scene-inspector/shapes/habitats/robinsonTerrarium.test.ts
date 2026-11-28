import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { TerrariumDesign } from '../../../data/habitatDesign';
import { buildRobinsonTerrarium } from './robinsonTerrarium';

const HOST_RADIUS_KM = 5;

/** A 10 km rock hollowed per habitatSizing: cavity a quarter of the diameter across, 0.7 of it long. */
function design(): TerrariumDesign {
  const diameterM = HOST_RADIUS_KM * 2000;
  return { kind: 'terrarium', cavityRadiusM: diameterM / 4, cavityLengthM: diameterM * 0.7, cavityGravityMS2: 0.3, spinRateRpm: 0.33, densityPerKm2: 500 };
}

function meshes(root: THREE.Object3D): THREE.Mesh[] {
  const found: THREE.Mesh[] = [];
  root.traverse((node) => {
    if (node instanceof THREE.Mesh) found.push(node);
  });
  return found;
}

function byKey(model: ReturnType<typeof buildRobinsonTerrarium>, key: string): THREE.Mesh {
  return meshes(model.object).find((mesh) => (mesh.material as THREE.Material).customProgramCacheKey() === key)!;
}

describe('buildRobinsonTerrarium', () => {
  it('is the size of its host rock, give or take what stands on it', () => {
    const model = buildRobinsonTerrarium(design(), HOST_RADIUS_KM, 'S', 1);
    expect(model.boundingRadiusKm).toBeGreaterThanOrEqual(HOST_RADIUS_KM * 0.99);
    expect(model.boundingRadiusKm).toBeLessThan(HOST_RADIUS_KM * 1.05);
  });

  it('lines the cavity wall with land, at the cavity radius and across its length', () => {
    const land = byKey(buildRobinsonTerrarium(design(), HOST_RADIUS_KM, 'S', 1), 'habitat-land');
    land.geometry.computeBoundingBox();
    const box = land.geometry.boundingBox!;
    // Host radius = 1: cavity radius 0.5, length 1.4.
    expect(box.max.x).toBeCloseTo(0.5, 3);
    expect(box.max.y - box.min.y).toBeCloseTo(1.4, 3);
  });

  it('lines the cavity with an outward-facing hull, just clear of the land', () => {
    const model = buildRobinsonTerrarium(design(), HOST_RADIUS_KM, 'S', 1);
    const liner = meshes(model.object).find((mesh) => mesh.material instanceof THREE.MeshStandardMaterial && mesh.material.vertexColors)!;
    liner.geometry.computeBoundingBox();
    const box = liner.geometry.boundingBox!;
    expect(box.max.x).toBeGreaterThan(0.5);
    expect(box.max.x).toBeLessThan(0.52);
    expect(box.max.y).toBeGreaterThan(0.7);
    // Every vertex's normal points away from the cavity's middle.
    const positions = liner.geometry.getAttribute('position');
    const normals = liner.geometry.getAttribute('normal');
    let inward = 0;
    for (let index = 0; index < positions.count; index++) {
      const outward = new THREE.Vector3().fromBufferAttribute(positions, index).dot(new THREE.Vector3().fromBufferAttribute(normals, index));
      if (outward <= 0) inward++;
    }
    expect(inward).toBe(0);
  });

  it('takes a copy of the host shape when handed one', () => {
    const model = buildRobinsonTerrarium(design(), HOST_RADIUS_KM, 'S', 1);
    const rock = byKey(model, 'terrarium-rock|rock-surface');
    const host = new THREE.DodecahedronGeometry(1, 2);
    model.setHostShape!(host);
    expect(rock.geometry).not.toBe(host);
    expect(rock.geometry.getAttribute('position').count).toBe(host.getAttribute('position').count);
  });

  it('scatters structures over the rock, clear of the portals', () => {
    const model = buildRobinsonTerrarium(design(), HOST_RADIUS_KM, 'S', 1);
    const solar = meshes(model.object).find((mesh) => mesh.material instanceof THREE.MeshStandardMaterial && mesh.material.color.getHex() === 0x1d2f5c);
    const tanks = meshes(model.object).find((mesh) => mesh.material instanceof THREE.MeshStandardMaterial && mesh.material.color.getHex() === 0xd8d3c6)!;
    expect(solar).toBeDefined();
    const positions = tanks.geometry.getAttribute('position');
    expect(positions.count).toBeGreaterThan(0);
    // Portal radius 0.18, kept clear for 2.5 of them, less a structure's overhang.
    let nearest = Infinity;
    for (let index = 0; index < positions.count; index++) nearest = Math.min(nearest, Math.hypot(positions.getX(index), positions.getZ(index)));
    expect(nearest).toBeGreaterThan(0.18 * 2.5 - 0.05);
  });

  it('lights the cavity from its axis', () => {
    const lights: THREE.PointLight[] = [];
    buildRobinsonTerrarium(design(), HOST_RADIUS_KM, 'S', 1).object.traverse((node) => {
      if (node instanceof THREE.PointLight) lights.push(node);
    });
    expect(lights.length).toBeGreaterThan(0);
  });
});

describe('buildRobinsonTerrarium portal shafts', () => {
  /** The shafts' farthest reach from the cavity's middle along the axis, at either end. */
  function shaftReach(model: ReturnType<typeof buildRobinsonTerrarium>): [number, number] {
    const shafts = meshes(model.object).find((mesh) => mesh.geometry.getAttribute('position').count === 2 * 96 * 6)!;
    shafts.geometry.computeBoundingBox();
    return [shafts.geometry.boundingBox!.max.y, shafts.geometry.boundingBox!.min.y];
  }

  it('runs from the cavity out to the rock surface', () => {
    // The stand-in rock is a unit sphere; the portal is 0.36 × 0.5 off the axis.
    const [top, bottom] = shaftReach(buildRobinsonTerrarium(design(), HOST_RADIUS_KM, 'S', 1));
    const surface = Math.sqrt(1 - 0.18 ** 2);
    expect(top).toBeCloseTo(surface, 2);
    expect(bottom).toBeCloseTo(-surface, 2);
  });

  it('is re-cut to the host shape when handed one', () => {
    const model = buildRobinsonTerrarium(design(), HOST_RADIUS_KM, 'S', 1);
    const host = new THREE.SphereGeometry(1, 64, 32);
    host.scale(1, 1.3, 1);
    model.setHostShape!(host);
    const [top] = shaftReach(model);
    expect(top).toBeGreaterThan(1.2);
  });
});
