import * as THREE from 'three';
import type { Attachment, ElevatorAttachment, RingAttachment } from '../data/CelestialObject';
import { AU_KM } from '../orbital-mechanics/coordinates';
import type { OrbitalElements } from '../orbital-mechanics/elements';
import type { CelestialPole } from '../orbital-mechanics/orientation';
import { ringPlaneNormal } from '../orbital-mechanics/orientation';
import { buildShadowColorAttribute, isPointInSphereShadow } from './analyticShadows';
import { toSceneVector } from './coordinateFrame';
import { TO_SCALE_RENDER_ORDER } from './toScaleRendering';

const RING_SEGMENTS = 128;
const RING_RADIAL_SEGMENTS = 8;

/**
 * Everything about the owning body that some attachment kind might need to build its mesh —
 * bundled so `buildAttachmentMesh`'s signature doesn't have to keep changing as new attachment
 * kinds need new pieces of context; a kind just reads whichever fields it actually uses; a future
 * megastructure kind that needs something not here yet adds a field yet leaves existing kinds
 * untouched.
 */
export interface AttachmentContext {
  parentElements: OrbitalElements;
  axialTiltDeg: number;
  /** The owning body's true IAU pole, when known — what actually orients the ring plane (see `ringPlaneNormal`); `axialTiltDeg` is only the fallback. */
  pole?: CelestialPole;
  /** The owning body's radius in scene units (AU) — a ring needs this to know how big a shadow its own planet casts across it (see analyticShadows.ts). */
  parentRadiusSceneUnits: number;
  /**
   * Unit vector from the owning body toward the Sun, in scene space. Meaningful as a fixed,
   * one-time value only because the app's epoch is fixed (no time animation — see MapScene): the
   * Sun's direction relative to any body never changes during a session, so this never needs
   * re-deriving per frame.
   */
  sunDirectionScene: THREE.Vector3;
  /**
   * The owning body's synchronous-orbit radius in scene units (AU), or undefined if it has no
   * published rotation period or GM. What a space elevator reaches to, by definition — see
   * `synchronousOrbitRadiusKm`, which the geosynchronous habitat rings size themselves from too, so
   * the tethers end exactly where that ring runs.
   */
  synchronousRadiusSceneUnits?: number;
}

/**
 * Builds the to-scale mesh for one attachment — a piece of geometry rendered at a body's position
 * alongside its to-scale sphere (see PlanetSphereField), gated by the same "zoomed in enough to
 * resolve" visibility as the sphere itself. Dispatches on `kind`, the same pattern the inspector's
 * ShapeFactory.buildShapeMesh uses for `shapeType`: purely additive, a future megastructure kind
 * (orbital ring, space elevator) is a new case here plus a new member of the `Attachment` union —
 * nothing in PlanetSphereField or the `CelestialObject` data model needs to change to add one.
 */
export function buildAttachmentMesh(attachment: Attachment, context: AttachmentContext): THREE.Object3D {
  switch (attachment.kind) {
    case 'ring':
      return buildRing(attachment, context);
    case 'elevator':
      return buildElevators(attachment, context);
  }
}

/** Pale and faintly translucent: a tether is a few metres across and tens of thousands of km long, so what reads at this scale is a hairline, not a structure. */
const ELEVATOR_COLOR = 0xbcd2e8;
const ELEVATOR_OPACITY = 0.55;

/**
 * One `LineSegments` holding every tether, as 1D lines — no width at all, which is the honest
 * rendering: an elevator's ribbon is metres across against a length of tens of thousands of km, so
 * any geometry with real thickness would be inventing several orders of magnitude of width.
 *
 * Each runs radially from the equator out to synchronous orbit, `count` of them spaced evenly in
 * longitude. Built flat in the local XY plane and then rotated by the same quaternion a ring uses, so
 * the whole set lands in the body's true equatorial plane — which is where a synchronous tether has
 * to be, since its anchor must stay over one spot on the surface.
 */
function buildElevators(elevator: ElevatorAttachment, context: AttachmentContext): THREE.Object3D {
  const topRadius = context.synchronousRadiusSceneUnits;
  // Nothing to draw rather than something wrong: a body with no known rotation period has no
  // synchronous orbit to reach, so it cannot have an elevator either.
  if (topRadius === undefined || topRadius <= context.parentRadiusSceneUnits) return new THREE.Group();

  const positions = new Float32Array(elevator.count * 6);
  for (let i = 0; i < elevator.count; i++) {
    const longitude = (2 * Math.PI * i) / elevator.count;
    const cos = Math.cos(longitude);
    const sin = Math.sin(longitude);
    // Anchor on the surface, tip at synchronous orbit — the two ends that define the thing.
    positions[i * 6] = context.parentRadiusSceneUnits * cos;
    positions[i * 6 + 1] = context.parentRadiusSceneUnits * sin;
    positions[i * 6 + 2] = 0;
    positions[i * 6 + 3] = topRadius * cos;
    positions[i * 6 + 4] = topRadius * sin;
    positions[i * 6 + 5] = 0;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));

  // transparent: true for the same reason every other to-scale material sets it — see
  // TO_SCALE_RENDER_ORDER. depthTest and depthWrite stay on (the defaults): a tether on the far side
  // of the planet genuinely is behind it and should be hidden, which is the whole reason not to
  // follow the orbit lines' depthTest:false convention here.
  const material = new THREE.LineBasicMaterial({
    color: ELEVATOR_COLOR,
    transparent: true,
    opacity: ELEVATOR_OPACITY,
    fog: false,
  });
  const lines = new THREE.LineSegments(geometry, material);
  lines.renderOrder = TO_SCALE_RENDER_ORDER;

  // Same local-XY-to-equatorial-plane rotation buildRing applies, and for the same reason.
  const normalAU = ringPlaneNormal(
    context.parentElements.iDeg,
    context.parentElements.omDeg,
    context.axialTiltDeg,
    context.pole,
  );
  lines.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), toSceneVector(normalAU).normalize());
  return lines;
}

function buildRing(ring: RingAttachment, context: AttachmentContext): THREE.Mesh {
  const innerRadius = ring.innerRadiusKm / AU_KM;
  const outerRadius = ring.outerRadiusKm / AU_KM;
  // phiSegments (radial) > the default 1 so the planet's shadow band (see below) has room to
  // fade in across a few rows of vertices rather than snapping hard between the ring's two edges.
  const geometry = new THREE.RingGeometry(innerRadius, outerRadius, RING_SEGMENTS, RING_RADIAL_SEGMENTS);

  // transparent: true (even at the ring's own, already-partial opacity) puts this in the same
  // render list as the depthTest:false orbit lines — see TO_SCALE_RENDER_ORDER's comment; without
  // it, opacity aside, a distant orbit line could still paint over an otherwise-opaque-looking
  // ring the same way it did over the planet sphere before that fix. side: DoubleSide since a ring
  // is a flat disc that's routinely viewed edge-on or from "underneath". vertexColors: true so the
  // planet's shadow (baked into the geometry below) darkens part of the ring without touching the
  // base `color` everywhere else.
  const material = new THREE.MeshStandardMaterial({
    color: ring.color,
    transparent: true,
    opacity: ring.opacity,
    side: THREE.DoubleSide,
    roughness: 0.9,
    metalness: 0.05,
    fog: false,
    vertexColors: true,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.renderOrder = TO_SCALE_RENDER_ORDER;

  // RingGeometry lies flat in its local XY plane (normal along local +Z) by default; rotate that
  // local +Z onto the body's actual ring-plane normal so it reads as a real 3D ring rather than
  // always facing the camera edge-on/flat regardless of viewing angle.
  const normalAU = ringPlaneNormal(
    context.parentElements.iDeg,
    context.parentElements.omDeg,
    context.axialTiltDeg,
    context.pole,
  );
  const sceneNormal = toSceneVector(normalAU).normalize();
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), sceneNormal);

  // The planet's own shadow across its ring: a ring vertex starts out flat in local XY (Z=0), so
  // rotating it by the same quaternion just applied to the mesh gives its position relative to
  // the planet's center in the same scene-space frame `sunDirectionScene` is already expressed in
  // — no further scaling needed, RingGeometry was already built with real inner/outer radii above.
  const colorAttribute = buildShadowColorAttribute(
    geometry.getAttribute('position') as THREE.BufferAttribute,
    (localVertex) => localVertex.applyQuaternion(mesh.quaternion),
    (worldPosition) => isPointInSphereShadow(worldPosition, context.sunDirectionScene, context.parentRadiusSceneUnits),
  );
  geometry.setAttribute('color', colorAttribute);

  return mesh;
}
