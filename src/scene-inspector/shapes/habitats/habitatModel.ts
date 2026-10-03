import * as THREE from 'three';

/**
 * A habitat's 3D model, as both viewers (InspectorScene, the map's SelectedBodySphere) consume it.
 *
 * `object` is normalised to a bounding radius of 1 about its own origin — the habitat's centre of
 * spin, which is where the body sits on the map — so a caller sizes it exactly the way it sizes an
 * asteroid: scale by `boundingRadiusKm`. Callers own that outer transform; everything inside
 * (including any normalising scale) belongs to the model.
 */
export interface HabitatModel {
  object: THREE.Object3D;
  boundingRadiusKm: number;
  /** Advances any animation (spin, at the habitat's real rate) to `elapsedS` seconds of wall-clock time. */
  update(elapsedS: number): void;
  /** Disposes every geometry and material the model created — never the shared environment map. */
  dispose(): void;
  /** Direction the inspector's camera frames from, in model space — a ring reads as nothing edge-on. Defaults to +Z, the same as every natural body. */
  viewDirection?: THREE.Vector3;
}

/**
 * Wraps a finished model built at an arbitrary internal scale: measures how far its farthest vertex
 * sits from the origin, and nests it under a normalising scale so `object` meets the unit-radius
 * contract above. `kmPerUnit` converts that internal scale back to km for `boundingRadiusKm`.
 *
 * `spinning` (if any) is rotated about Y at `spinRateRpm` by `update`. Every model's spin axis is Y.
 */
export function finishModel(options: {
  content: THREE.Object3D;
  kmPerUnit: number;
  spinning?: THREE.Object3D;
  spinRateRpm?: number;
  viewDirection?: THREE.Vector3;
}): HabitatModel {
  const { content, kmPerUnit, spinning, spinRateRpm = 0, viewDirection } = options;
  const radiusUnits = farthestVertexDistance(content);
  const normaliser = new THREE.Group();
  normaliser.scale.setScalar(1 / radiusUnits);
  normaliser.add(content);
  const object = new THREE.Group();
  object.add(normaliser);
  const radiansPerSecond = (spinRateRpm * 2 * Math.PI) / 60;
  return {
    object,
    boundingRadiusKm: radiusUnits * kmPerUnit,
    viewDirection,
    update(elapsedS) {
      if (spinning) spinning.rotation.y = elapsedS * radiansPerSecond;
    },
    dispose() {
      disposeTree(content);
    },
  };
}

function farthestVertexDistance(root: THREE.Object3D): number {
  root.updateMatrixWorld(true);
  const vertex = new THREE.Vector3();
  let farthestSq = 0;
  root.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    const positions = (node.geometry as THREE.BufferGeometry).getAttribute('position');
    for (let index = 0; index < positions.count; index++) {
      vertex.fromBufferAttribute(positions, index).applyMatrix4(node.matrixWorld);
      farthestSq = Math.max(farthestSq, vertex.lengthSq());
    }
  });
  return Math.sqrt(farthestSq) || 1;
}

/** Disposes the geometries and materials under `root`, each once. Leaves textures alone: the only one models share is the environment map, which outlives them all. */
export function disposeTree(root: THREE.Object3D): void {
  const disposed = new Set<{ dispose(): void }>();
  root.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    const materials = Array.isArray(node.material) ? node.material : [node.material];
    for (const resource of [node.geometry, ...materials] as { dispose(): void }[]) {
      if (disposed.has(resource)) continue;
      disposed.add(resource);
      resource.dispose();
    }
  });
}

// ---------------------------------------------------------------------------
// Surfaces
// ---------------------------------------------------------------------------

export interface SurfacePoint {
  position: THREE.Vector3;
  /** The side the surface faces — the side lit as its front. */
  normal: THREE.Vector3;
}

/**
 * Tessellates a parametric surface over u, v ∈ [0, 1] into `uSegments × vSegments` quads, with smooth
 * (analytic) normals but, if `cellColor` is given, one flat colour per quad — so a field, a city
 * block or a hull plate reads as a crisp patch rather than a smear interpolated into its neighbours.
 * Non-indexed for the same reason. Winding is fixed per quad to agree with `at`'s normal, so a
 * double-sided material lights the back face correctly too.
 */
export function gridSurface(
  uSegments: number,
  vSegments: number,
  at: (u: number, v: number) => SurfacePoint,
  cellColor?: (i: number, j: number) => THREE.Color,
): THREE.BufferGeometry {
  const grid: SurfacePoint[] = [];
  for (let j = 0; j <= vSegments; j++) {
    for (let i = 0; i <= uSegments; i++) grid.push(at(i / uSegments, j / vSegments));
  }
  const point = (i: number, j: number): SurfacePoint => grid[j * (uSegments + 1) + i];

  const quadCount = uSegments * vSegments;
  const positions = new Float32Array(quadCount * 18);
  const normals = new Float32Array(quadCount * 18);
  const colors = cellColor ? new Float32Array(quadCount * 18) : undefined;
  const edgeA = new THREE.Vector3();
  const edgeB = new THREE.Vector3();
  let offset = 0;
  for (let j = 0; j < vSegments; j++) {
    for (let i = 0; i < uSegments; i++) {
      const a = point(i, j);
      const b = point(i + 1, j);
      const c = point(i + 1, j + 1);
      const d = point(i, j + 1);
      edgeA.subVectors(b.position, a.position);
      edgeB.subVectors(c.position, a.position);
      const faceNormal = edgeA.cross(edgeB);
      const triangles = faceNormal.dot(a.normal) >= 0 ? [a, b, c, a, c, d] : [a, c, b, a, d, c];
      const color = cellColor?.(i, j);
      for (const vertex of triangles) {
        vertex.position.toArray(positions, offset);
        vertex.normal.toArray(normals, offset);
        if (colors && color) color.toArray(colors, offset);
        offset += 3;
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  if (colors) geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geometry;
}

// ---------------------------------------------------------------------------
// Deterministic noise — so the same habitat always gets the same fields and plating
// ---------------------------------------------------------------------------

/** Integer hash to [0, 1). */
export function hash(...values: number[]): number {
  let h = 0x811c9dc5;
  for (const value of values) {
    h = Math.imul(h ^ (value | 0), 0x01000193);
    h ^= h >>> 15;
    h = Math.imul(h, 0x2c1b3c6d);
    h ^= h >>> 12;
  }
  return (h >>> 0) / 4294967296;
}

/** 2D value noise in [0, 1), periodic in x with integer `periodX` — so it wraps seamlessly around a ring. */
export function periodicNoise(x: number, y: number, periodX: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fx = smooth(x - xi);
  const fy = smooth(y - yi);
  const wrap = (value: number): number => ((value % periodX) + periodX) % periodX;
  const corner = (dx: number, dy: number): number => hash(wrap(xi + dx), yi + dy, seed);
  const bottom = corner(0, 0) + (corner(1, 0) - corner(0, 0)) * fx;
  const top = corner(0, 1) + (corner(1, 1) - corner(0, 1)) * fx;
  return bottom + (top - bottom) * fy;
}

function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}

// ---------------------------------------------------------------------------
// Environment
// ---------------------------------------------------------------------------

/** Same direction as both viewers' key light (InspectorScene's keyLight, SelectedBodySphere's KEY_LIGHT_DIRECTION) — the sun the reflections show has to be where the shading says it is. */
export const SUN_DIRECTION = new THREE.Vector3(3, 2, 4).normalize();
const FILL_DIRECTION = new THREE.Vector3(-4, -1, -2).normalize();

const ENVIRONMENT_WIDTH = 256;
const ENVIRONMENT_HEIGHT = 128;

let environmentMap: THREE.DataTexture | undefined;

/**
 * What a habitat's metal and glass reflect: black space, a scatter of stars, the Sun (matching the
 * key light), and a faint blue glow on the fill side. Without one, a metallic MeshStandardMaterial
 * has nothing to reflect and renders as a flat black disc — which is what a real mirror in space
 * does at most angles, but not what makes a model legible.
 *
 * An HDR equirectangular DataTexture: the renderer turns it into the prefiltered form standard
 * materials need on first use, per renderer, so one texture serves both viewers. Built once, lazily
 * (it needs no renderer), and never disposed.
 */
export function habitatEnvironmentMap(): THREE.Texture {
  if (environmentMap) return environmentMap;
  const data = new Uint16Array(ENVIRONMENT_WIDTH * ENVIRONMENT_HEIGHT * 4);
  const direction = new THREE.Vector3();
  for (let row = 0; row < ENVIRONMENT_HEIGHT; row++) {
    // Three's equirect lookup: v = asin(y)/π + 0.5, u = atan2(z, x)/2π + 0.5; DataTexture row 0 is v = 0.
    const latitude = ((row + 0.5) / ENVIRONMENT_HEIGHT - 0.5) * Math.PI;
    for (let column = 0; column < ENVIRONMENT_WIDTH; column++) {
      const longitude = ((column + 0.5) / ENVIRONMENT_WIDTH - 0.5) * 2 * Math.PI;
      direction.set(Math.cos(latitude) * Math.cos(longitude), Math.sin(latitude), Math.cos(latitude) * Math.sin(longitude));
      const sun = Math.max(direction.dot(SUN_DIRECTION), 0);
      const fill = Math.max(direction.dot(FILL_DIRECTION), 0);
      const sunCore = 60 * sun ** 4000;
      const sunHalo = 0.5 * sun ** 12;
      const fillGlow = 0.12 * fill ** 3;
      const starSeed = hash(row, column, 7);
      const star = starSeed > 0.994 ? 0.4 + 3 * hash(row, column, 11) ** 3 : 0;
      const index = (row * ENVIRONMENT_WIDTH + column) * 4;
      data[index] = THREE.DataUtils.toHalfFloat(0.012 + sunCore + sunHalo + fillGlow * 0.6 + star);
      data[index + 1] = THREE.DataUtils.toHalfFloat(0.014 + sunCore + sunHalo * 0.95 + fillGlow * 0.75 + star);
      data[index + 2] = THREE.DataUtils.toHalfFloat(0.022 + sunCore + sunHalo * 0.85 + fillGlow + star);
      data[index + 3] = THREE.DataUtils.toHalfFloat(1);
    }
  }
  environmentMap = new THREE.DataTexture(data, ENVIRONMENT_WIDTH, ENVIRONMENT_HEIGHT, THREE.RGBAFormat, THREE.HalfFloatType);
  environmentMap.mapping = THREE.EquirectangularReflectionMapping;
  environmentMap.magFilter = THREE.LinearFilter;
  environmentMap.minFilter = THREE.LinearFilter;
  environmentMap.needsUpdate = true;
  return environmentMap;
}

/**
 * Makes a vertex-coloured material also *glow* at a fraction of its vertex colour, so an interior
 * lit by its own mirrors and windows stays readable on the side of the ring facing away from the
 * viewer's key light. Uniform `emissive` can't do this — it would wash every field the same tint.
 */
export function addVertexColorGlow(material: THREE.MeshStandardMaterial, strength: number): void {
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>\n\ttotalEmissiveRadiance += vColor.rgb * ${strength.toFixed(3)};`,
    );
  };
  material.customProgramCacheKey = () => `vertex-color-glow-${strength}`;
}
