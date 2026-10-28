import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { TentedDesign } from '../../../data/habitatDesign';
import { CRATER_RIM_REACH } from './excavation';
import { buildTentedCraters, craterLayout } from './tentedCraters';

const HOST_RADIUS_KM = 40;
const DESIGN: TentedDesign = { kind: 'tented', enclosedFraction: 0.2, densityPerKm2: 300, surfaceGravityMS2: 0.01 };

function meshes(root: THREE.Object3D): THREE.Mesh[] {
  const found: THREE.Mesh[] = [];
  root.traverse((node) => {
    if (node instanceof THREE.Mesh) found.push(node);
  });
  return found;
}

describe('craterLayout', () => {
  it('covers about the enclosed fraction of the surface, in craters that don’t overlap', () => {
    for (const seed of [1, 2, 3, 4]) {
      const craters = craterLayout(seed, 0.2);
      expect(craters.length).toBeGreaterThanOrEqual(5);
      const covered = craters.reduce((sum, crater) => sum + (1 - Math.cos(crater.radius)) / 2, 0);
      // A crater that couldn't find room is left out, so at most the design's area, and near it.
      expect(covered).toBeLessThanOrEqual(0.2 + 1e-9);
      expect(covered).toBeGreaterThan(0.12);
      for (const crater of craters) {
        for (const other of craters) {
          if (other !== crater) expect(other.centre.angleTo(crater.centre)).toBeGreaterThan(other.radius + crater.radius);
        }
      }
    }
  });
});

describe('buildTentedCraters', () => {
  it('lands each crater’s floor, roofs it with a tent, and keeps the plant outside', () => {
    const model = buildTentedCraters(DESIGN, HOST_RADIUS_KM, 'C', 1);
    model.setHostShape!(new THREE.IcosahedronGeometry(1, 7));
    const rock = model.object.getObjectByName('host rock') as THREE.Mesh;
    const groups = rock.geometry.groups;
    expect(groups).toHaveLength(2);
    const landGroup = groups.find((group) => group.materialIndex === 1)!;
    expect(landGroup.count).toBeGreaterThan(3000);
    expect(((rock.material as THREE.Material[])[1]).customProgramCacheKey()).toBe('habitat-land');

    const tents = meshes(model.object).filter((mesh) => mesh.name.startsWith('tent '));
    expect(tents.reduce((sum, mesh) => sum + mesh.geometry.getAttribute('position').count, 0)).toBeGreaterThan(0);

    // Every structure vertex well clear of every crater and its rim.
    const craters = craterLayout(1, 0.2);
    const plant = meshes(model.object).filter((mesh) => mesh !== rock && !tents.includes(mesh) && mesh.geometry.getAttribute('position')?.count > 0);
    const point = new THREE.Vector3();
    let closest = Infinity;
    for (const mesh of plant) {
      const positions = mesh.geometry.getAttribute('position');
      for (let index = 0; index < positions.count; index++) {
        point.fromBufferAttribute(positions, index).normalize();
        for (const crater of craters) closest = Math.min(closest, point.angleTo(crater.centre) / crater.radius);
      }
    }
    // Sites are kept off the rim; a structure's footprint can lean in a little past where it stands.
    expect(closest).toBeGreaterThan(CRATER_RIM_REACH * 0.85);
  });

  it('roofs each crater with a shallow tent, held down to the floor by a ring of cables inside', () => {
    const model = buildTentedCraters(DESIGN, HOST_RADIUS_KM, 'C', 1);
    const craters = craterLayout(1, 0.2);
    // On the unit-sphere stand-in, each crater's floor is 1 − depth at its middle and its rim crest a
    // little over 1; a membrane rises at most 8% of the crater's width over that.
    const membranes = (model.object.getObjectByName('tent membranes') as THREE.Mesh).geometry.getAttribute('position');
    let highest = 0;
    for (let index = 0; index < membranes.count; index++) highest = Math.max(highest, new THREE.Vector3().fromBufferAttribute(membranes, index).length() - 1);
    expect(highest).toBeLessThan(Math.max(...craters.map((crater) => crater.radius * 0.08 + crater.depth * 0.2)));
    // The tie-downs reach from the membrane right down to the crater floors, well below the rims.
    const cables = (model.object.getObjectByName('tent cables') as THREE.Mesh).geometry.getAttribute('position');
    let lowest = Infinity;
    for (let index = 0; index < cables.count; index++) lowest = Math.min(lowest, new THREE.Vector3().fromBufferAttribute(cables, index).length());
    expect(lowest).toBeLessThan(1 - Math.min(...craters.map((crater) => crater.depth)) * 0.5);
  });
});
