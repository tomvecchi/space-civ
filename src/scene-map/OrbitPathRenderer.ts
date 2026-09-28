import * as THREE from 'three';
import type { CelestialObject } from '../data/CelestialObject';
import { addVectorsAU, type Vector3AU } from '../orbital-mechanics/coordinates';
import { computePosition, sampleOrbitPath } from '../orbital-mechanics/kepler';
import { toSceneVectorRelative } from './coordinateFrame';

const ORBIT_LINE_COLOR = 0x3a6a9a;
const ZERO_AU: Vector3AU = { x: 0, y: 0, z: 0 };

interface OrbitEntry {
  rawPointsAU: Vector3AU[];
  loop: THREE.LineLoop;
}

/**
 * Draws each planet/major moon's true elliptical orbit as a closed line loop. The underlying
 * orbit shape (`rawPointsAU`, always in heliocentric AU regardless of kind) is sampled once via
 * Kepler's equation and cached — `updateOrigin` only needs to re-subtract the current
 * floating-origin offset from those cached points (cheap vector math), not re-solve the orbit.
 *
 * A moon's own elements only describe its shape/position *relative to its planet* (see
 * `CelestialObject.parentId`), so its orbit path is offset by the parent's heliocentric position
 * at `targetEpochJD` before caching — safe to bake in once since nothing here re-simulates time
 * passing (the app's epoch is fixed; only the floating origin moves), so that offset never goes stale.
 *
 * Excludes `kind: 'synthetic'` bodies: they're rendered like minor planets (see PlanetMarkers),
 * which get no persistent line either — at "hundreds" of objects, a permanent line per body reads
 * as a moon system, not an asteroid field. A selected one still gets a highlighted orbit, the same
 * as a selected minor planet (see SelectedOrbitHighlight, driven by MapScene.selectHeliocentricOrbit
 * / selectParentRelativeOrbit).
 */
export class OrbitPathRenderer {
  readonly group = new THREE.Group();
  private entries: OrbitEntry[] = [];

  constructor(objects: CelestialObject[], targetEpochJD: number) {
    const persistentObjects = objects.filter((object) => object.kind !== 'synthetic');
    const heliocentricPositionById = new Map<string, Vector3AU>();
    for (const object of persistentObjects) {
      if (!object.parentId) heliocentricPositionById.set(object.id, computePosition(object.elements, targetEpochJD));
    }

    for (const object of persistentObjects) {
      const localPointsAU = sampleOrbitPath(object.elements, 180);
      const parentOffsetAU = object.parentId ? heliocentricPositionById.get(object.parentId) : undefined;
      const rawPointsAU = parentOffsetAU ? localPointsAU.map((p) => addVectorsAU(p, parentOffsetAU)) : localPointsAU;
      const geometry = new THREE.BufferGeometry().setFromPoints(
        rawPointsAU.map((p) => toSceneVectorRelative(p, ZERO_AU)),
      );
      const material = new THREE.LineBasicMaterial({
        color: ORBIT_LINE_COLOR,
        transparent: true,
        opacity: 0.45,
        // Same depth-fog treatment as the minor-planet point cloud (see MapScene's scene.fog,
        // rewritten every frame as a multiple of the current camera-to-focus distance): zooming in
        // close to one body fades out every other body's distant orbit line the same way it fades
        // out distant asteroids, decluttering the view instead of leaving every orbit in the solar
        // system equally legible regardless of what you're actually looking at.
        fog: true,
        // A moon's orbit loop is tiny and, depending on its inclination, often viewed near
        // edge-on — exactly the case where the logarithmic depth buffer (needed elsewhere for the
        // scene's huge dynamic range) loses precision on thin line geometry, causing flicker that
        // changes with camera orientation. There's no solid 3D geometry anywhere in this scene for
        // these reference lines to be meaningfully occluded by, so removing them from depth-buffer
        // participation entirely (like the marker sprites already do) is a correctness fix, not a
        // visual compromise — see markers.ts's makeCircleSprite for the same reasoning.
        depthTest: false,
        depthWrite: false,
      });
      const loop = new THREE.LineLoop(geometry, material);
      // Below SelectedOrbitHighlight's line (500) and marker sprites (999) — see those files —
      // so a selected moon's highlighted orbit reliably wins over its own persistent dim line
      // instead of the two flickering against each other at the exact same position.
      loop.renderOrder = 1;
      loop.userData.celestialId = object.id;
      this.group.add(loop);
      this.entries.push({ rawPointsAU, loop });
    }
  }

  updateOrigin(originAU: Vector3AU): void {
    for (const entry of this.entries) {
      const positionAttribute = entry.loop.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < entry.rawPointsAU.length; i++) {
        const scenePosition = toSceneVectorRelative(entry.rawPointsAU[i], originAU);
        positionAttribute.setXYZ(i, scenePosition.x, scenePosition.y, scenePosition.z);
      }
      positionAttribute.needsUpdate = true;
    }
  }
}
