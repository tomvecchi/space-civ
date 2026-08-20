import * as THREE from 'three';
import type { CelestialObject } from '../data/CelestialObject';
import type { Vector3AU } from '../orbital-mechanics/coordinates';
import { sampleOrbitPath } from '../orbital-mechanics/kepler';
import { toSceneVectorRelative } from './coordinateFrame';

const ORBIT_LINE_COLOR = 0x3a6a9a;
const ZERO_AU: Vector3AU = { x: 0, y: 0, z: 0 };

interface OrbitEntry {
  rawPointsAU: Vector3AU[];
  loop: THREE.LineLoop;
}

/**
 * Draws each planet/major moon's true elliptical orbit as a closed line loop. The underlying
 * orbit shape (`rawPointsAU`, in heliocentric AU) is sampled once via Kepler's equation and
 * cached — `updateOrigin` only needs to re-subtract the current floating-origin offset from
 * those cached points (cheap vector math), not re-solve the orbit.
 */
export class OrbitPathRenderer {
  readonly group = new THREE.Group();
  private entries: OrbitEntry[] = [];

  constructor(objects: CelestialObject[]) {
    for (const object of objects) {
      const rawPointsAU = sampleOrbitPath(object.elements, 180);
      const geometry = new THREE.BufferGeometry().setFromPoints(
        rawPointsAU.map((p) => toSceneVectorRelative(p, ZERO_AU)),
      );
      const material = new THREE.LineBasicMaterial({
        color: ORBIT_LINE_COLOR,
        transparent: true,
        opacity: 0.45,
        // Reference orbits stay legible at any zoom level — only the minor-planet point cloud
        // gets the depth-fog treatment, see MapScene's scene.fog.
        fog: false,
      });
      const loop = new THREE.LineLoop(geometry, material);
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
