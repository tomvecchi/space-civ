import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { RotatingDesign } from '../../../data/habitatDesign';
import { STRUCTURAL_MATERIAL } from '../../../data/asteroidComposition';
import { structuralFinish, SUN_DIRECTION } from './habitatMaterials';
import { sunOrientation } from './habitatModel';
import { buildStanfordTorus } from './stanfordTorus';

const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);

function expectClose(actual: THREE.Vector3, expected: THREE.Vector3): void {
  expect(actual.distanceTo(expected)).toBeLessThan(1e-6);
}

describe('sunOrientation', () => {
  const sun = new THREE.Vector3(0.3, -0.5, 0.8).normalize();
  const north = Y;

  it("points an 'axis' model's spin axis at the Sun", () => {
    expectClose(Y.clone().applyQuaternion(sunOrientation('axis', sun, north)), sun);
  });

  it("keeps an 'azimuth' model's axis on north, and turns its +X to face the Sun across it", () => {
    const rotation = sunOrientation('azimuth', sun, north);
    expectClose(Y.clone().applyQuaternion(rotation), north);
    const sunAcross = sun.clone().setY(0).normalize();
    expectClose(X.clone().applyQuaternion(rotation), sunAcross);
  });

  it('honours a north that is not the frame’s Y', () => {
    const tiltedNorth = new THREE.Vector3(0, 1, 1).normalize();
    const rotation = sunOrientation('azimuth', X, tiltedNorth);
    expectClose(Y.clone().applyQuaternion(rotation), tiltedNorth);
    expect(X.clone().applyQuaternion(rotation).dot(X)).toBeCloseTo(1, 6);
  });
});

describe('HabitatModel.orient', () => {
  const design: RotatingDesign = {
    kind: 'rotating',
    hullCount: 1,
    spinRadiusM: 1_000,
    spinRateRpm: 1,
    densityPerKm2: 5_000,
    shieldingMassKg: 1,
    structuralMassKg: 1,
  };

  it('turns the reflections so the environment’s sun lands on the real one', () => {
    const model = buildStanfordTorus(design, 1);
    const sun = new THREE.Vector3(-0.6, 0.1, -0.79).normalize();
    model.orient(sun, Y);
    const materials = new Set<THREE.MeshStandardMaterial>();
    model.object.traverse((node) => {
      if (!(node instanceof THREE.Mesh)) return;
      for (const material of [node.material].flat()) if (material instanceof THREE.MeshStandardMaterial && material.envMap) materials.add(material);
    });
    expect(materials.size).toBeGreaterThan(0);
    for (const material of materials) {
      // Three looks up envMapRotationᵀ · direction, so the direction that samples the map's sun is R · SUN_DIRECTION.
      const rotation = new THREE.Matrix4().makeRotationFromEuler(material.envMapRotation);
      expectClose(SUN_DIRECTION.clone().applyMatrix4(rotation), sun);
    }
    model.dispose();
  });
});

describe('structuralFinish', () => {
  it('gives each of the four common materials its own look', () => {
    const steel = structuralFinish('Maraging steel');
    const basalt = structuralFinish('Basalt fiber');
    const carbon = structuralFinish('Carbon fiber');
    const pbo = structuralFinish('PBO fiber');
    expect(new Set([steel.hull.color, basalt.hull.color, carbon.hull.color, pbo.hull.color]).size).toBe(4);
    // Carbon fibre reads as the dark one, steel the bright one.
    const brightness = (hex: number): number => new THREE.Color(hex).getHSL({ h: 0, s: 0, l: 0 }).l;
    expect(brightness(carbon.hull.color)).toBeLessThan(brightness(basalt.hull.color));
    expect(brightness(basalt.hull.color)).toBeLessThan(brightness(steel.hull.color));
  });

  it('recognises every material an asteroid can be built from, and falls back to steel', () => {
    for (const material of new Set(Object.values(STRUCTURAL_MATERIAL))) {
      expect(structuralFinish(material)).toBeDefined();
    }
    expect(structuralFinish(undefined)).toBe(structuralFinish('Maraging steel'));
    expect(structuralFinish('Raw silicate rock')).not.toBe(structuralFinish('Raw Fe-Ni'));
    expect(structuralFinish('Carbon nanotube')).not.toBe(structuralFinish('Carbon fiber'));
  });
});
