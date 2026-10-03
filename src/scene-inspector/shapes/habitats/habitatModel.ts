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

/** A part of a model that turns about its own local Y axis — a hull, a ring — at the habitat's spin rate. `direction` −1 counter-rotates it, as an O'Neill pair does to cancel out their angular momentum. */
export interface Spinner {
  object: THREE.Object3D;
  direction: 1 | -1;
}

/**
 * Wraps a finished model built at an arbitrary internal scale: measures how far its farthest vertex
 * can get from the origin, and nests it under a normalising scale so `object` meets the unit-radius
 * contract above. `kmPerUnit` converts that internal scale back to km for `boundingRadiusKm`.
 *
 * Each spinner is rotated about its Y at `spinRateRpm` by `update`. Every spin axis is parallel to the
 * model's Y; a spinner placed off the origin (one hull of a pair) sweeps a wider circle than it
 * occupies at rest, and the bound accounts for that.
 */
export function finishModel(options: {
  content: THREE.Object3D;
  kmPerUnit: number;
  spinners?: Spinner[];
  spinRateRpm?: number;
  viewDirection?: THREE.Vector3;
}): HabitatModel {
  const { content, kmPerUnit, spinners = [], spinRateRpm = 0, viewDirection } = options;
  const radiusUnits = farthestReach(content, spinners.map((spinner) => spinner.object));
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
      for (const spinner of spinners) spinner.object.rotation.y = spinner.direction * elapsedS * radiansPerSecond;
    },
    dispose() {
      disposeTree(content);
    },
  };
}

/**
 * The farthest any vertex gets from the origin. A vertex under a spinner is measured over the
 * spinner's whole turn: at distance ρ from the spin axis, which itself sits `c` off the model's Y
 * axis, it reaches c + ρ horizontally at some point in the turn.
 *
 * Spinning geometry is reduced to a profile first — the farthest ρ in each of PROFILE_BANDS height
 * bands, in the spinner's own frame — and cached by geometry and placement, so the cloned hulls of an
 * O'Neill complex cost one pass between them rather than one each. Each band is charged at whichever
 * of its edges is farther out, so the bound only ever errs large, by at most a band's height.
 */
function farthestReach(root: THREE.Object3D, spinners: THREE.Object3D[]): number {
  root.updateMatrixWorld(true);
  const vertex = new THREE.Vector3();
  const axis = new THREE.Vector3();
  const relative = new THREE.Matrix4();
  const profiles = new Map<string, SpinProfile>();
  let farthest = 0;
  root.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    const geometry = node.geometry as THREE.BufferGeometry;
    let spinner: THREE.Object3D | undefined;
    for (let ancestor: THREE.Object3D | null = node; ancestor && !spinner; ancestor = ancestor.parent) {
      if (spinners.includes(ancestor)) spinner = ancestor;
    }
    if (!spinner) {
      const positions = geometry.getAttribute('position');
      for (let index = 0; index < positions.count; index++) {
        farthest = Math.max(farthest, vertex.fromBufferAttribute(positions, index).applyMatrix4(node.matrixWorld).length());
      }
      return;
    }
    // The mesh's placement within its spinner, which is the same for every clone of a hull.
    relative.copy(spinner.matrixWorld).invert().multiply(node.matrixWorld);
    const key = `${geometry.uuid}:${relative.elements.map((element) => element.toFixed(6)).join(',')}`;
    let profile = profiles.get(key);
    if (!profile) {
      profile = spinProfile(geometry, relative);
      profiles.set(key, profile);
    }
    axis.setFromMatrixPosition(spinner.matrixWorld);
    const axisOffset = Math.hypot(axis.x, axis.z);
    const bandHeight = (profile.yMax - profile.yMin) / PROFILE_BANDS;
    for (let band = 0; band < PROFILE_BANDS; band++) {
      if (profile.maxRho[band] < 0) continue;
      const lowY = axis.y + profile.yMin + band * bandHeight;
      const y = Math.max(Math.abs(lowY), Math.abs(lowY + bandHeight));
      farthest = Math.max(farthest, Math.hypot(axisOffset + profile.maxRho[band], y));
    }
  });
  return farthest || 1;
}

const PROFILE_BANDS = 256;

interface SpinProfile {
  yMin: number;
  yMax: number;
  /** Farthest distance from the spin axis within each height band; −1 for an empty band. */
  maxRho: Float32Array;
}

/** A geometry's extent about its spinner's axis — see farthestReach. `relative` places it in the spinner's frame. A mirrored spinner (scale −1) doesn't change ρ, so the profile holds for both hulls of a pair. */
function spinProfile(geometry: THREE.BufferGeometry, relative: THREE.Matrix4): SpinProfile {
  const positions = geometry.getAttribute('position');
  const vertex = new THREE.Vector3();
  const ys = new Float32Array(positions.count);
  const rhos = new Float32Array(positions.count);
  let yMin = Infinity;
  let yMax = -Infinity;
  for (let index = 0; index < positions.count; index++) {
    vertex.fromBufferAttribute(positions, index).applyMatrix4(relative);
    ys[index] = vertex.y;
    rhos[index] = Math.hypot(vertex.x, vertex.z);
    yMin = Math.min(yMin, vertex.y);
    yMax = Math.max(yMax, vertex.y);
  }
  const maxRho = new Float32Array(PROFILE_BANDS).fill(-1);
  const scale = PROFILE_BANDS / Math.max(yMax - yMin, 1e-9);
  for (let index = 0; index < positions.count; index++) {
    const band = Math.min(PROFILE_BANDS - 1, Math.floor((ys[index] - yMin) * scale));
    maxRho[band] = Math.max(maxRho[band], rhos[index]);
  }
  return { yMin, yMax, maxRho };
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
      // Diagonals rather than edges: still right when one edge collapses to a point, as at a dome's pole.
      edgeA.subVectors(c.position, a.position);
      edgeB.subVectors(d.position, b.position);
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

/**
 * Per-cell shading for an opaque hull: plates of 3 × 4 cells, staggered row to row like real plating,
 * each a slightly different grey, with a darker seam along the first row of every plate row. A
 * multiplier on the hull material's own colour.
 */
export function hullPlating(seed: number): (i: number, j: number) => THREE.Color {
  return (i, j) => {
    const plateRow = Math.floor(j / 4);
    const plateColumn = Math.floor((i + (plateRow % 2) * 1.5) / 3);
    let value = 0.9 + 0.12 * hash(plateColumn, plateRow, seed);
    if (j % 4 === 0) value *= 0.9;
    return new THREE.Color().setScalar(value);
  };
}

// ---------------------------------------------------------------------------
// Materials
// ---------------------------------------------------------------------------

/** The palette every habitat model draws from, so a torus's hull and an O'Neill's read as the same engineering. Each model gets its own instances, disposed with it. */
export interface HabitatMaterials {
  /** Opaque shielded hull — vertex-coloured by hullPlating, double-sided so its inside reads through windows. */
  hull: THREE.MeshStandardMaterial;
  /** Trusses, spokes, hoops, mullions. */
  frame: THREE.MeshStandardMaterial;
  glass: THREE.MeshStandardMaterial;
  /** Land: vertex-coloured by landUse, glowing faintly in its own colours (see addVertexColorGlow). */
  floor: THREE.MeshStandardMaterial;
  mirror: THREE.MeshStandardMaterial;
  mirrorBack: THREE.MeshStandardMaterial;
  /** Dark, matte heat radiators. */
  radiator: THREE.MeshStandardMaterial;
}

export function habitatMaterials(): HabitatMaterials {
  const env = habitatEnvironmentMap();
  const floor = new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0, vertexColors: true });
  // The interior is lit by mirrors and windows, not by whichever way the viewer's key light happens to fall.
  addVertexColorGlow(floor, 0.35);
  return {
    hull: new THREE.MeshStandardMaterial({
      color: 0xc3c7cf,
      roughness: 0.55,
      metalness: 0.35,
      vertexColors: true,
      side: THREE.DoubleSide,
      envMap: env,
      envMapIntensity: 0.8,
    }),
    frame: new THREE.MeshStandardMaterial({ color: 0x8e949e, roughness: 0.4, metalness: 0.7, envMap: env }),
    glass: new THREE.MeshStandardMaterial({
      color: 0xb4d6f2,
      roughness: 0.04,
      metalness: 0.1,
      transparent: true,
      opacity: 0.16,
      depthWrite: false,
      side: THREE.DoubleSide,
      envMap: env,
      envMapIntensity: 2.5,
    }),
    floor,
    mirror: new THREE.MeshStandardMaterial({ color: 0xe9eef6, roughness: 0.07, metalness: 1, envMap: env, side: THREE.DoubleSide }),
    mirrorBack: new THREE.MeshStandardMaterial({ color: 0x30343c, roughness: 0.8, metalness: 0.2 }),
    radiator: new THREE.MeshStandardMaterial({ color: 0x3a3f47, roughness: 0.6, metalness: 0.3, envMap: env, envMapIntensity: 0.5 }),
  };
}

// ---------------------------------------------------------------------------
// Geometry helpers
// ---------------------------------------------------------------------------

/** A cylinder lying along the radial direction at angle θ, from `from` to `to` out from the axis, at height `y`. */
export function radialCylinder(theta: number, from: number, to: number, radius: number, segments: number, y = 0): THREE.BufferGeometry {
  const cylinder = new THREE.CylinderGeometry(radius, radius, to - from, segments);
  cylinder.rotateZ(-Math.PI / 2); // along +X
  cylinder.translate((from + to) / 2, y, 0);
  cylinder.rotateY(-theta); // +X → (cos θ, 0, sin θ)
  return cylinder;
}

/** A thin ring around the spin axis, radius `radius`, at height `y`. */
export function horizontalRing(radius: number, y: number, tube: number, segments = 96): THREE.BufferGeometry {
  const ring = new THREE.TorusGeometry(radius, tube, 6, segments);
  ring.rotateX(Math.PI / 2);
  ring.translate(0, y, 0);
  return ring;
}

/** mergeGeometries needs every input indexed or every input not; normalise to the latter, and drop UVs, which no habitat model uses. */
export function toNonIndexed(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const flat = geometry.index ? geometry.toNonIndexed() : geometry;
  flat.deleteAttribute('uv');
  if (flat !== geometry) geometry.dispose();
  return flat;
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
