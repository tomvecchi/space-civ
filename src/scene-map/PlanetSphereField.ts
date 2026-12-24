import * as THREE from 'three';
import type { CelestialObject, RingAttachment } from '../data/CelestialObject';
import { AU_KM, sunDirectionFrom } from '../orbital-mechanics/coordinates';
import { computePosition } from '../orbital-mechanics/kepler';
import { ringPlaneNormal } from '../orbital-mechanics/orientation';
import type { AttachmentContext } from './AttachmentFactory';
import { buildAttachmentMesh } from './AttachmentFactory';
import { addRingShadow, sunAngularRadius } from './analyticShadows';
import { MIN_RESOLVED_DIAMETER_PX, projectedDiameterPx } from './apparentSize';
import { toSceneVector } from './coordinateFrame';
import type { PlanetMarkers } from './PlanetMarkers';
import { synchronousOrbitRadiusKm } from '../data/planetPhysics';
import { MOON_COLOR, PLANET_COLORS } from './planetColors';
import { FINE_UNIT_SPHERE_GEOMETRY, TO_SCALE_RENDER_ORDER, UNIT_SPHERE_GEOMETRY } from './toScaleRendering';
import { planetTexture } from '../scene-inspector/shapes/planetTextures';
import { worldDressing, type WorldDressing } from '../scene-inspector/shapes/worldDressing';
import { hasReferenceShape, loadReferenceShape, referenceSpectralType } from '../scene-inspector/shapes/referenceShapes';
import { regolithSeed, withRockSurface } from '../scene-inspector/shapes/rockSurface';
import { spectralTypeAppearance } from '../data/spectralTypeColor';

interface Entry {
  id: string;
  mesh: THREE.Mesh;
  material: THREE.MeshStandardMaterial;
  /** The largest semi-axis in scene units (AU) — for a sphere this is just its radius; for a spheroid (e.g. Phobos) it's a conservative stand-in for "how big this reads on screen," since showing the true-scale mesh a little early on its longest axis is harmless where showing it late would look like a pop-in glitch. */
  radiusSceneUnits: number;
  /** Rings today, later other megastructure attachments — see CelestialObject.attachments. Empty for anything without one. Shown/hidden in lockstep with `mesh` (see updateVisibility): "rendered at the same time the sphere is" is a deliberate choice, not every attachment kind necessarily needs its own independent LOD threshold the way the sphere does. */
  attachmentMeshes: THREE.Object3D[];
  /** A settled world's atmosphere, clouds or tent (see worldDressing) — shown, placed and turned with its sphere. */
  dressing?: WorldDressing;
  /** Toward the Sun from this body, scene frame — fixed, since the epoch is. Set for a dressed body, whose sky it lights. */
  sunDirection?: THREE.Vector3;
  /**
   * For a body drawn in its measured shape (see referenceShapes.ts), tidally locked: the planet its +X
   * keeps facing, and its orbit's normal, which its pole (+Y) keeps to.
   */
  lockedTo?: { parentId: string; pole: THREE.Vector3 };
  /** Fetches its measured shape — once, the first time it's resolved; cleared once called. */
  loadShape?: () => void;
}

/**
 * To-scale sphere/spheroid meshes for every planet and major moon — a small, fixed-size set
 * (currently 8 planets + ~20 moons), so unlike the point-cloud fields nothing here needs GPU
 * instancing: every body gets its own THREE.Mesh, but all of them share one unit-radius geometry
 * (see toScaleRendering.ts), scaled per-instance — non-uniformly for a spheroid — so there's
 * exactly one geometry allocation regardless of count. Also builds each body's attachments (ring
 * systems today — see AttachmentFactory), which get their own per-body geometry (an annulus's
 * inner/outer radii differ per ring, unlike a sphere there's no single shared shape to scale) but
 * share the sphere's exact position and resolved-visibility state.
 *
 * Each mesh starts (and stays, while zoomed out) hidden: PlanetMarkers' flat sprite is the visual
 * at every zoom level too far out to resolve a body as more than a speck, and this field's sphere
 * only takes over once `updateVisibility` (called every frame from MapScene.animate — cheap, a few
 * dozen distance checks) finds it's crossed MIN_RESOLVED_DIAMETER_PX, at which point it also hides
 * that body's marker sprite so exactly one visual represents it at a time.
 *
 * A ringed planet also gets analytic shadows on both its own sphere (the dark band its ring casts
 * across it) and its ring (the shadow the planet itself casts across the ring) — see
 * analyticShadows.ts. Exact geometry worked per pixel in each material's shader, set up once at
 * construction rather than a live shadow map: the app's epoch is fixed (no time animation), so the
 * Sun's direction relative to any body never changes during a session.
 *
 * Deliberately excludes `kind: 'synthetic'` bodies: they are a point cloud (see SyntheticBodyField),
 * so they never get an always-on to-scale sphere here — only the currently *selected* one does, via
 * SelectedBodySphere, same as a selected minor planet.
 */
export class PlanetSphereField {
  readonly group = new THREE.Group();
  private entries: Entry[] = [];

  constructor(objects: CelestialObject[], epochJD: number) {
    for (const object of objects) {
      if (object.kind !== 'planet' && object.kind !== 'moon') continue;

      const isMoon = object.kind === 'moon';
      // A body with a surface map wears it, as in the inspector (see planetTextures.ts), untinted.
      const map = planetTexture(object.id);
      const color = map ? 0xffffff : isMoon ? MOON_COLOR : (PLANET_COLORS[object.id] ?? 0xffffff);
      // Same color the marker sprite it replaces already uses (see PlanetMarkers) — the swap
      // should read as "this dot grew into a sphere," not a color change. Lit (not Basic) so it
      // picks up MapScene's sun light and actually reads as a sphere (day/night terminator) rather
      // than a flat colored disc — same roughness/metalness as the inspector's ShapeFactory, for a
      // consistent look between the two.
      //
      // **Opaque**, which is load-bearing: three.js renders its entire opaque list before its entire
      // transparent list, so this lays down the depth of every resolved body before any point cloud,
      // orbit line, ring or tether draws. All of those then simply depth-test and land on the right
      // side of the planet. It was `transparent: true` for a while, purely so TO_SCALE_RENDER_ORDER
      // could place it *after* the then-depthTest:false orbit lines — and drawing last is exactly what
      // made it paint over things it should have been behind. See TO_SCALE_RENDER_ORDER.
      const dimensionsKm = object.physical.dimensionsKm;
      // A body with a measured shape (Phobos, Deimos) is rock, as an asteroid is: coloured by its type,
      // in the regolith's colouring (relief is for the inspector — see RockSurfaceOptions.relief).
      const reference = hasReferenceShape(object.id);
      const rock = reference ? spectralTypeAppearance(referenceSpectralType(object.id)) : undefined;
      const material = new THREE.MeshStandardMaterial({
        color: rock?.color ?? color,
        map: map ?? null,
        roughness: rock?.roughness ?? (map ? 0.85 : 0.9),
        metalness: rock?.metalness ?? (map ? 0 : 0.05),
        fog: false,
      });
      if (reference) {
        const radiusKm = dimensionsKm ? Math.max(...dimensionsKm) : (object.physical.radiusKm ?? 1);
        withRockSurface(material, { radiusKm, kmPerUnit: 1, seed: regolithSeed(object.id), relief: false });
      }

      let radiusSceneUnits: number;
      let scale: [number, number, number];
      if (dimensionsKm) {
        const [a, b, c] = dimensionsKm;
        scale = [a / AU_KM, b / AU_KM, c / AU_KM];
        radiusSceneUnits = Math.max(a, b, c) / AU_KM;
      } else {
        radiusSceneUnits = (object.physical.radiusKm ?? 0) / AU_KM;
        scale = [radiusSceneUnits, radiusSceneUnits, radiusSceneUnits];
      }

      const attachments = object.attachments ?? [];
      // Rings specifically, for the analytic shadow below — that is a ring-only concern, where
      // mesh *building* (further down) covers every kind.
      const ringAttachments = attachments.filter(
        (attachment): attachment is RingAttachment => attachment.kind === 'ring',
      );

      // Computed once here, straight from orbital elements (rather than the scene-relative position
      // PlanetMarkers derives, which doesn't exist yet at construction time) since this only needs
      // the *true* heliocentric position once anyway. For any attachment at all, not just rings: the
      // context below hands it to every kind, and only a ring happens to read it today.
      const dressing = worldDressing(object.id, { fog: false });
      const sunDirectionScene =
        attachments.length > 0 || dressing
          ? toSceneVector(sunDirectionFrom(computePosition(object.elements, epochJD))).normalize()
          : undefined;
      // A space elevator reaches exactly to synchronous orbit, so it needs that radius — and gets it
      // from the same helper the geosynchronous habitat rings use, which is what makes a tether's tip
      // land on the ring it serves rather than near it.
      const synchronousRadiusKm = synchronousOrbitRadiusKm(object.id);

      // A mapped or dressed body is turned to its real pole, so its map sits the right way up — north
      // along the same axis its rings are square to — and drawn on the finer sphere its atmosphere needs
      // (see FINE_SPHERE_SEGMENTS). Anything else is a plain colour, and stays as it was.
      const turned = map !== undefined || dressing !== undefined;
      const orientation = new THREE.Quaternion();
      if (turned) {
        const pole = toSceneVector(ringPlaneNormal(object.elements.iDeg, object.elements.omDeg, object.axialTiltDeg ?? 0, object.pole)).normalize();
        orientation.setFromUnitVectors(new THREE.Vector3(0, 1, 0), pole);
      }
      const geometry = turned ? FINE_UNIT_SPHERE_GEOMETRY : UNIT_SPHERE_GEOMETRY;
      // The rings' shadow across the planet, per pixel (see analyticShadows.ts), in the sphere's own
      // frame: the Sun and the ring plane's normal turned back by its orientation.
      if (ringAttachments.length > 0 && sunDirectionScene) {
        const toLocal = orientation.clone().invert();
        const ringNormal = toSceneVector(ringPlaneNormal(object.elements.iDeg, object.elements.omDeg, object.axialTiltDeg ?? 0, object.pole)).normalize();
        const radiusKm = object.physical.radiusKm ?? 1;
        addRingShadow(
          material,
          ringAttachments.map((ring) => ({ inner: ring.innerRadiusKm / radiusKm, outer: ring.outerRadiusKm / radiusKm, opacity: ring.opacity })),
          sunDirectionScene.clone().applyQuaternion(toLocal),
          ringNormal.applyQuaternion(toLocal),
          sunAngularRadius(object.elements.a),
        );
      }

      const mesh = new THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>(geometry, material);
      mesh.visible = false;
      // See TO_SCALE_RENDER_ORDER's comment: orbit lines render with depthTest:false and would
      // otherwise paint over this sphere regardless of actual depth.
      mesh.renderOrder = TO_SCALE_RENDER_ORDER;
      mesh.scale.set(...scale);
      mesh.quaternion.copy(orientation);
      this.group.add(mesh);
      // Its measured shape, in km, replaces the ellipsoid — fetched the first time it's drawn, not before.
      const loadShape = reference
        ? () =>
            loadReferenceShape(object.id)
              ?.then((geometry) => {
                mesh.geometry = geometry;
                mesh.scale.setScalar(1 / AU_KM);
              })
              .catch((error: unknown) => console.error(`Failed to load ${object.name}'s shape:`, error))
        : undefined;
      const lockedTo =
        reference && object.parentId !== undefined
          ? { parentId: object.parentId, pole: toSceneVector(ringPlaneNormal(object.elements.iDeg, object.elements.omDeg, 0)).normalize() }
          : undefined;

      if (dressing) {
        dressing.group.scale.setScalar(radiusSceneUnits);
        dressing.group.quaternion.copy(mesh.quaternion);
        dressing.group.visible = false;
        this.group.add(dressing.group);
      }

      // Siblings of the sphere, not children: an attachment's own scale/position is computed
      // directly from real-world km values (see AttachmentFactory), never inherited from the
      // sphere mesh's own (possibly non-uniform, spheroid) transform — keeps this correct today
      // and decoupled enough that a future attachment kind with different sizing/visibility rules
      // doesn't have to fight whatever transform its parent sphere happens to carry.
      const attachmentMeshes = attachments.map((attachment) => {
        const context: AttachmentContext = {
          parentElements: object.elements,
          axialTiltDeg: object.axialTiltDeg ?? 0,
          pole: object.pole,
          parentRadiusSceneUnits: radiusSceneUnits,
          sunDirectionScene: sunDirectionScene!,
          synchronousRadiusSceneUnits: synchronousRadiusKm === undefined ? undefined : synchronousRadiusKm / AU_KM,
        };
        const attachmentMesh = buildAttachmentMesh(attachment, context);
        attachmentMesh.visible = false;
        this.group.add(attachmentMesh);
        return attachmentMesh;
      });

      this.entries.push({ id: object.id, mesh, material, radiusSceneUnits, attachmentMeshes, dressing, sunDirection: sunDirectionScene, lockedTo, loadShape });
    }
  }

  /** Copies each sphere's (and its attachments') position from the already-computed marker sprite at the same id — avoids re-deriving orbital positions a second time (see PlanetMarkers.updatePositions, which this must be called right after). */
  syncPositionsFrom(planetMarkers: PlanetMarkers): void {
    for (const entry of this.entries) {
      const position = planetMarkers.getPositionById(entry.id);
      if (!position) continue;
      entry.mesh.position.copy(position);
      entry.dressing?.group.position.copy(position);
      if (entry.lockedTo) this.faceParent(entry.mesh, entry.lockedTo, planetMarkers);
      for (const attachmentMesh of entry.attachmentMeshes) {
        attachmentMesh.position.copy(position);
      }
    }
  }

  /**
   * Shows each sphere (and hides its marker sprite) once it's big enough on screen to read as
   * more than a speck, per MIN_RESOLVED_DIAMETER_PX — cheap (a few dozen distance checks, no
   * allocations), called every frame from MapScene.animate(). Any attachments (rings) are shown
   * and hidden in lockstep with the sphere itself, per this class's doc comment.
   */
  updateVisibility(camera: THREE.PerspectiveCamera, viewportHeightPx: number, planetMarkers: PlanetMarkers): void {
    for (const entry of this.entries) {
      const distance = camera.position.distanceTo(entry.mesh.position);
      const diameterPx = projectedDiameterPx(entry.radiusSceneUnits, distance, camera.fov, viewportHeightPx);
      const resolved = diameterPx >= MIN_RESOLVED_DIAMETER_PX;
      entry.mesh.visible = resolved;
      if (resolved && entry.loadShape) {
        entry.loadShape();
        entry.loadShape = undefined;
      }
      planetMarkers.setMarkerVisible(entry.id, !resolved);
      if (entry.dressing) entry.dressing.group.visible = resolved;
      for (const attachmentMesh of entry.attachmentMeshes) {
        attachmentMesh.visible = resolved;
      }
    }
  }

  /** Drifts the clouds of every world on screen and points its sky at the Sun and at `camera` — every frame, from MapScene.animate, after `updateVisibility`. */
  update(elapsedS: number, camera: THREE.Camera): void {
    for (const entry of this.entries) {
      if (entry.dressing?.group.visible && entry.sunDirection) entry.dressing.update(elapsedS, camera, entry.sunDirection);
    }
  }

  /** Turns a tidally locked body's +X to its planet, its pole (+Y) as near its orbit's normal as that allows. */
  private faceParent(mesh: THREE.Mesh, lockedTo: { parentId: string; pole: THREE.Vector3 }, planetMarkers: PlanetMarkers): void {
    const parent = planetMarkers.getPositionById(lockedTo.parentId);
    if (!parent) return;
    const toward = parent.clone().sub(mesh.position);
    if (toward.lengthSq() === 0) return;
    toward.normalize();
    const pole = lockedTo.pole.clone().addScaledVector(toward, -lockedTo.pole.dot(toward)).normalize();
    const third = new THREE.Vector3().crossVectors(toward, pole);
    mesh.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(toward, pole, third));
  }

  dispose(): void {
    for (const entry of this.entries) {
      // A measured shape is the mesh's own; the shared unit spheres aren't.
      if (entry.mesh.geometry !== UNIT_SPHERE_GEOMETRY && entry.mesh.geometry !== FINE_UNIT_SPHERE_GEOMETRY) entry.mesh.geometry.dispose();
      entry.material.dispose();
      entry.dressing?.dispose();
      // Unlike the shared UNIT_SPHERE_GEOMETRY, an attachment's geometry is per-instance (a ring's
      // inner/outer radii vary per body, so there's no single shape to share) — dispose it here.
      // .traverse rather than assuming a single Mesh: AttachmentFactory returns THREE.Object3D
      // precisely because a future attachment kind (e.g. a space elevator) might be a compound
      // Group of several meshes, and this shouldn't need to change when one shows up.
      for (const attachmentMesh of entry.attachmentMeshes) {
        attachmentMesh.traverse((child) => {
          if (!(child instanceof THREE.Mesh)) return;
          child.geometry.dispose();
          const material = child.material;
          if (Array.isArray(material)) material.forEach((m) => m.dispose());
          else material.dispose();
        });
      }
    }
  }
}
