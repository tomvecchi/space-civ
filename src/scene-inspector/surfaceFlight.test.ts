import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { flyStep } from './surfaceFlight';

const limits = { standoff: 0.0015, maxDistance: 1000, closeDistance: 0.5, minPivot: 0.001 };
// Looking down −Z; the cursor off to one side.
const forward = new THREE.Vector3(0, 0, -1);
const ray = new THREE.Ray(new THREE.Vector3(0, 0, 10), new THREE.Vector3(0.3, 0.1, -1).normalize());

describe('flyStep', () => {
  it('moves along the cursor’s ray, closing a share of the way and never past the surface', () => {
    let { position } = flyStep(ray, forward, 10, -100, limits);
    expect(position.distanceTo(ray.at(10, new THREE.Vector3()))).toBeCloseTo(7, 3);
    let origin = position;
    for (let step = 0; step < 200; step++) {
      const remaining = origin.distanceTo(ray.at(10, new THREE.Vector3()));
      ({ position } = flyStep(new THREE.Ray(origin, ray.direction), forward, remaining, -100, limits));
      origin = position;
    }
    expect(origin.distanceTo(ray.at(10, new THREE.Vector3()))).toBeCloseTo(limits.standoff, 9);
  });

  it('keeps the camera facing the way it was: its pivot straight ahead, not on the cursor', () => {
    const { position, target } = flyStep(ray, forward, 10, -100, limits);
    const ahead = target.clone().sub(position).normalize();
    expect(ahead.dot(forward)).toBeCloseTo(1, 12);
  });

  it('draws the pivot in close once near, so a drag looks around from there', () => {
    const { position, target } = flyStep(ray, forward, 0.1, -100, limits);
    expect(target.distanceTo(position)).toBeLessThan(0.01);
    expect(target.distanceTo(position)).toBeGreaterThanOrEqual(limits.minPivot - 1e-12);
  });

  it('backs away by the same share, no farther than the limit', () => {
    const { position } = flyStep(ray, forward, 7, 100, limits);
    expect(position.distanceTo(ray.at(7, new THREE.Vector3()))).toBeCloseTo(10, 9);
  });
});
