import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { decodeShape, hasReferenceShape } from '../src/scene-inspector/shapes/referenceShapes';

const load = (id: string) => {
  const file = readFileSync(`public/data/shapes/${id}.bin`);
  return decodeShape(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength));
};

describe('reference shapes', () => {
  it('has Phobos and Deimos, and nothing else yet', () => {
    expect(hasReferenceShape('moon-phobos')).toBe(true);
    expect(hasReferenceShape('moon-deimos')).toBe(true);
    expect(hasReferenceShape('moon-luna')).toBe(false);
  });

  it.each([
    ['moon-phobos', [13.4, 11.2, 9.2]],
    ['moon-deimos', [7.5, 6.1, 5.2]],
  ] as const)('decodes %s at its real size, long axis toward its planet (+X), pole up (+Y)', (id, [a, b, c]) => {
    const geometry = load(id);
    geometry.computeBoundingBox();
    const size = geometry.boundingBox!.getSize(new THREE.Vector3()).multiplyScalar(0.5);
    // The model's semi-extents against the published triaxial ellipsoid: within ~10%.
    expect(size.x / a).toBeGreaterThan(0.9);
    expect(size.x / a).toBeLessThan(1.1);
    expect(size.z / b).toBeGreaterThan(0.9);
    expect(size.z / b).toBeLessThan(1.1);
    expect(size.y / c).toBeGreaterThan(0.9);
    expect(size.y / c).toBeLessThan(1.1);
    expect(geometry.getIndex()!.count % 3).toBe(0);
  });

  it('faces its triangles outward', () => {
    const geometry = load('moon-phobos');
    const positions = geometry.getAttribute('position');
    const index = geometry.getIndex()!;
    const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    let outward = 0;
    const triangles = index.count / 3;
    for (let t = 0; t < triangles; t += 97) {
      a.fromBufferAttribute(positions, index.getX(t * 3));
      b.fromBufferAttribute(positions, index.getX(t * 3 + 1));
      c.fromBufferAttribute(positions, index.getX(t * 3 + 2));
      const normal = b.clone().sub(a).cross(c.clone().sub(a));
      if (normal.dot(a.clone().add(b).add(c)) > 0) outward++;
    }
    expect(outward / Math.ceil(triangles / 97)).toBeGreaterThan(0.97);
  });
});
