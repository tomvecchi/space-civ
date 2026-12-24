import * as THREE from 'three';
import { dataUrl } from '../../data/dataUrl';

/**
 * Measured shapes for the bodies that have one — Phobos and Deimos, from Ernst et al. 2023's
 * stereophotoclinometry models (see data-pipeline/build-moon-shapes.ts) — in place of the ellipsoid
 * their dimensions alone would give. Both are dark, carbonaceous-looking rock, closest to the D type,
 * and wear the same regolith as any asteroid (rockSurface.ts).
 *
 * The geometry is in km, in three.js's frame: +X toward the planet they're locked to, +Y their pole.
 */
const REFERENCE_SHAPES: Record<string, { url: string; spectralType: string }> = {
  'moon-phobos': { url: dataUrl('shapes/moon-phobos.bin'), spectralType: 'D' },
  'moon-deimos': { url: dataUrl('shapes/moon-deimos.bin'), spectralType: 'D' },
};

/** Whether the body with this id has a measured shape. */
export function hasReferenceShape(id: string): boolean {
  return id in REFERENCE_SHAPES;
}

/** The spectral type its rock is drawn as. */
export function referenceSpectralType(id: string): string {
  return REFERENCE_SHAPES[id]?.spectralType ?? 'C';
}

/** Loaded once each: every caller gets its own clone, to dispose of as it likes. */
const loading = new Map<string, Promise<THREE.BufferGeometry>>();

/** The measured shape of the body with this id, or undefined if it has none. */
export function loadReferenceShape(id: string): Promise<THREE.BufferGeometry> | undefined {
  const shape = REFERENCE_SHAPES[id];
  if (!shape) return undefined;
  let geometry = loading.get(id);
  if (!geometry) {
    geometry = fetch(shape.url)
      .then((response) => {
        if (!response.ok) throw new Error(`Failed to load ${shape.url}: ${response.status} ${response.statusText} — run \`npm run data:moon-shapes\`.`);
        return response.arrayBuffer();
      })
      .then(decodeShape);
    // A failure isn't kept, so a later selection tries again.
    geometry.catch(() => loading.delete(id));
    loading.set(id, geometry);
  }
  return geometry.then((loaded) => loaded.clone());
}

/** The binary build-moon-shapes.ts writes: counts, then positions, then triangle indices. */
export function decodeShape(buffer: ArrayBuffer): THREE.BufferGeometry {
  const [vertexCount, triangleCount] = new Uint32Array(buffer, 0, 2);
  const positions = new Float32Array(buffer, 8, vertexCount * 3);
  const indices = new Uint32Array(buffer, 8 + vertexCount * 12, triangleCount * 3);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}
