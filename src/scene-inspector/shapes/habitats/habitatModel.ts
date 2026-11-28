import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { SUN_DIRECTION } from './habitatMaterials';
import { setHullDetail } from './hullDetail';
import { hash } from './noise';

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
  update(elapsedS: number, view?: HabitatView): void;
  /** Disposes every geometry and material the model created — never the shared environment map. */
  dispose(): void;
  /** Direction the inspector's camera frames from, in model space (before `orient`) — a ring reads as nothing edge-on. Defaults to +Z, the same as every natural body. */
  viewDirection?: THREE.Vector3;
  /**
   * Turns the model to face the Sun, per its type's {@link SunAlignment}, by setting `object`'s
   * quaternion — and turns its reflections to match, so the sun its mirrors and hull reflect is the one
   * lighting it. Both directions are unit vectors in `object`'s parent frame: `sun` toward the Sun,
   * `north` the "up" a horizontally-mounted design keeps its axis on (ecliptic north on the map).
   */
  orient(sun: THREE.Vector3, north: THREE.Vector3): void;
  /**
   * For a habitat carved from its host rock (a Robinson terrarium): the host's own generated shape,
   * unit-radius, as AsteroidShapeGenerator gives it. Generation is asynchronous, so the model starts
   * with a stand-in and the viewer hands this over once the shape arrives — the same shape it shows for
   * the natural view. The model takes a copy; the caller keeps its own.
   */
  setHostShape?(geometry: THREE.BufferGeometry): void;
}

/**
 * What a viewer is looking through, for a model whose detail depends on it (a Millennial Sphere draws its
 * buildings only near the camera): the camera, and the height of the view it renders into, px.
 */
export interface HabitatView {
  camera: THREE.PerspectiveCamera;
  heightPx: number;
}

/**
 * How a habitat type sits relative to the Sun. Every model is built with its spin axis along +Y.
 *  - 'axis': the spin axis points at the Sun (+Y → sun) — the O'Neill cylinder and the Bernal
 *    sphere, which take their light in along the axis.
 *  - 'azimuth': the spin axis stays on `north`, and the model turns about it to put its +X toward
 *    the Sun's direction across that plane — the Stanford torus, whose stationary mirror faces +X
 *    and assumes sunlight across the axis, not down it.
 */
export type SunAlignment = 'axis' | 'azimuth';

const UP = new THREE.Vector3(0, 1, 0);
const ACROSS = new THREE.Vector3(1, 0, 0);

/** The rotation `orient` applies — see SunAlignment. */
export function sunOrientation(alignment: SunAlignment, sun: THREE.Vector3, north: THREE.Vector3): THREE.Quaternion {
  if (alignment === 'axis') return new THREE.Quaternion().setFromUnitVectors(UP, sun);
  const upright = new THREE.Quaternion().setFromUnitVectors(UP, north);
  const facing = ACROSS.clone().applyQuaternion(upright);
  const sunAcross = sun.clone().addScaledVector(north, -sun.dot(north));
  // Sun straight along the axis: no direction across it to face, so any heading is as good as another.
  if (sunAcross.lengthSq() < 1e-12) return upright;
  sunAcross.normalize();
  const angle = Math.atan2(new THREE.Vector3().crossVectors(facing, sunAcross).dot(north), facing.dot(sunAcross));
  return new THREE.Quaternion().setFromAxisAngle(north, angle).multiply(upright);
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
  sunAlignment: SunAlignment;
  /** Anything else that moves with time — a cloud deck drifting — called with the same elapsed time as the spin, and the view, if the viewer gave one. */
  animate?: (elapsedS: number, view?: HabitatView) => void;
  /** See HabitatModel.setHostShape. */
  setHostShape?: (geometry: THREE.BufferGeometry) => void;
}): HabitatModel {
  const { content, kmPerUnit, spinners = [], spinRateRpm = 0, viewDirection, sunAlignment, animate, setHostShape } = options;
  const reflective = new Set<THREE.MeshStandardMaterial>();
  const materials = new Set<THREE.Material>();
  content.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
      materials.add(material);
      if (material instanceof THREE.MeshStandardMaterial && material.envMap) reflective.add(material);
    }
  });
  // The hull's shell detail is laid out in metres (see hullDetail.ts): a unit of the content is kmPerUnit.
  for (const material of materials) setHullDetail(material, { metresPerUnit: kmPerUnit * 1000 });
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
    update(elapsedS, view) {
      for (const spinner of spinners) spinner.object.rotation.y = spinner.direction * elapsedS * radiansPerSecond;
      for (const material of materials) setHullDetail(material, { elapsedS });
      animate?.(elapsedS, view);
    },
    dispose() {
      disposeTree(content);
    },
    setHostShape,
    orient(sun, north) {
      object.quaternion.copy(sunOrientation(sunAlignment, sun, north));
      // The environment map draws its sun at SUN_DIRECTION; turn the lookup so it lands on `sun`.
      // Three samples at envMapRotationᵀ · direction, so this is the rotation carrying one onto the other.
      const rotation = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(SUN_DIRECTION, sun));
      for (const material of reflective) material.envMapRotation.copy(rotation);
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
    // An empty part — a material no structure on this rock happened to use — reaches nowhere.
    if (!geometry.getAttribute('position')) return;
    if (node instanceof THREE.InstancedMesh) {
      // Each instance by its bounding sphere — which holds however the instance turns, so a tumbling
      // chunk of rubble is measured once for every orientation it will ever take.
      geometry.computeBoundingSphere();
      const sphere = geometry.boundingSphere!;
      const instance = new THREE.Matrix4();
      for (let index = 0; index < node.count; index++) {
        node.getMatrixAt(index, instance);
        instance.premultiply(node.matrixWorld);
        farthest = Math.max(farthest, vertex.copy(sphere.center).applyMatrix4(instance).length() + sphere.radius * instance.getMaxScaleOnAxis());
      }
      return;
    }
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
  /** For land: (along 0…1, across 0…1, strip index), written to the `landUV` attribute landMaterial paints from. */
  land?: THREE.Vector3;
}

/**
 * Tessellates a parametric surface over u, v ∈ [0, 1] into `uSegments × vSegments` quads, with smooth
 * (analytic) normals but, if `cellColor` is given, one flat colour per quad — so a field, a city
 * block or a hull plate reads as a crisp patch rather than a smear interpolated into its neighbours.
 * A surface with `cellColor` — a plated hull — also carries `surfaceUV`: distance along it in each
 * direction, in the geometry's units, and 1 to say it has one — what its shell detail is laid out on
 * (hullDetail.ts). Measured along each row and each column separately, so it's true distance however
 * the surface stretches, and its panels keep their size on a sphere's narrowing rows.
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
  const land = grid[0].land ? new Float32Array(quadCount * 18) : undefined;
  const surface = cellColor ? new Float32Array(quadCount * 18) : undefined;
  // Distance along each row (u) and down each column (v) to every grid point.
  const along = new Float32Array(grid.length);
  const down = new Float32Array(grid.length);
  if (surface) {
    for (let j = 0; j <= vSegments; j++) {
      for (let i = 1; i <= uSegments; i++) along[j * (uSegments + 1) + i] = along[j * (uSegments + 1) + i - 1] + point(i, j).position.distanceTo(point(i - 1, j).position);
    }
    for (let i = 0; i <= uSegments; i++) {
      for (let j = 1; j <= vSegments; j++) down[j * (uSegments + 1) + i] = down[(j - 1) * (uSegments + 1) + i] + point(i, j).position.distanceTo(point(i, j - 1).position);
    }
  }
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
      const corners: [number, number][] = faceNormal.dot(a.normal) >= 0
        ? [[i, j], [i + 1, j], [i + 1, j + 1], [i, j], [i + 1, j + 1], [i, j + 1]]
        : [[i, j], [i + 1, j + 1], [i + 1, j], [i, j], [i, j + 1], [i + 1, j + 1]];
      const color = cellColor?.(i, j);
      for (const [ci, cj] of corners) {
        const vertex = point(ci, cj);
        vertex.position.toArray(positions, offset);
        vertex.normal.toArray(normals, offset);
        if (colors && color) color.toArray(colors, offset);
        if (land && vertex.land) vertex.land.toArray(land, offset);
        if (surface) {
          const index = cj * (uSegments + 1) + ci;
          surface[offset] = along[index];
          surface[offset + 1] = down[index];
          surface[offset + 2] = 1;
        }
        offset += 3;
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  if (colors) geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  if (land) geometry.setAttribute('landUV', new THREE.BufferAttribute(land, 3));
  if (surface) geometry.setAttribute('surfaceUV', new THREE.BufferAttribute(surface, 3));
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

/** A round strut from `from` to `to`. */
export function strut(from: THREE.Vector3, to: THREE.Vector3, radius: number, segments = 6): THREE.BufferGeometry {
  const span = new THREE.Vector3().subVectors(to, from);
  const cylinder = new THREE.CylinderGeometry(radius, radius, span.length(), segments);
  cylinder.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), span.clone().normalize()));
  cylinder.translate((from.x + to.x) / 2, (from.y + to.y) / 2, (from.z + to.z) / 2);
  return cylinder;
}

/**
 * A flat elliptical mirror on the spin axis, tilted 45° to turn sunlight arriving across the axis from
 * +X (a model's sunward side under SunAlignment 'azimuth') straight along it — down the axis for
 * `direction` −1, up it for +1. Its footprint seen along the axis is a circle of radius `footprint`,
 * which makes it √2 longer along the tilt. A cross of trusses on its back. Centred on the axis at
 * height `centreY`; whatever holds it there (a mast, a strut) is the caller's.
 */
export function sunMirror(
  options: { footprint: number; centreY: number; direction: 1 | -1; thickness: number; truss: number },
  materials: { mirror: THREE.Material; mirrorBack: THREE.Material; frame: THREE.Material },
): THREE.Group {
  const { footprint, centreY, direction, thickness, truss } = options;
  // Turning −X (sunlight travelling in) into (0, direction, 0) needs a normal halfway between them.
  const normal = new THREE.Vector3(1, direction, 0).normalize();
  const along = new THREE.Vector3(1, -direction, 0).normalize();
  const across = new THREE.Vector3().crossVectors(along, normal);

  const mirror = new THREE.Group();
  mirror.matrixAutoUpdate = false;
  mirror.matrix.makeBasis(along, normal, across).setPosition(0, centreY, 0);

  // CylinderGeometry's groups: 0 = side (rim), 1 = top cap (+Y, the reflecting face), 2 = bottom cap.
  const disc = new THREE.CylinderGeometry(1, 1, thickness, 96);
  disc.scale(footprint * Math.SQRT2, 1, footprint);
  mirror.add(new THREE.Mesh(disc, [materials.frame, materials.mirror, materials.mirrorBack]));

  const trusses = [
    new THREE.BoxGeometry(footprint * Math.SQRT2 * 2, truss * 0.75, truss),
    new THREE.BoxGeometry(truss, truss * 0.75, footprint * 2),
  ].map((beam) => toNonIndexed(beam.translate(0, -thickness / 2 - truss * 0.375, 0)));
  mirror.add(new THREE.Mesh(mergeGeometries(trusses), materials.frame));
  return mirror;
}

/**
 * A stationary docking module on the spin axis, beyond the bearing a habitat's spindle turns in: a
 * drum, a docking ring and port at its far end, and four docking arms. `direction` is which way along
 * the axis it extends from `bearingY` (+1 up, −1 down); `scale` sizes it (a Bernal sphere's or a
 * Kalpana's R). Returned as parts for the caller to merge with whatever else shares the frame material.
 */
export function dockingModule(bearingY: number, scale: number, direction: 1 | -1): THREE.BufferGeometry[] {
  const near = bearingY + direction * 0.04 * scale;
  const far = bearingY + direction * 0.6 * scale;
  const parts: THREE.BufferGeometry[] = [
    new THREE.CylinderGeometry(scale * 0.16, scale * 0.16, Math.abs(far - near), 24).translate(0, (near + far) / 2, 0),
    horizontalRing(scale * 0.22, far, scale * 0.035, 48),
    new THREE.CylinderGeometry(scale * 0.1, scale * 0.1, scale * 0.08, 16).translate(0, far + direction * 0.04 * scale, 0),
  ];
  for (let k = 0; k < 4; k++) {
    const angle = (k / 4) * 2 * Math.PI + Math.PI / 4;
    parts.push(radialCylinder(angle, scale * 0.16, scale * 0.26, scale * 0.035, 8, far - direction * 0.12 * scale));
  }
  return parts;
}

/** mergeGeometries needs every input indexed or every input not; normalise to the latter, and drop UVs, which no habitat model uses. */
export function toNonIndexed(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const flat = geometry.index ? geometry.toNonIndexed() : geometry;
  flat.deleteAttribute('uv');
  if (flat !== geometry) geometry.dispose();
  return flat;
}
