import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { describe, expect, it } from 'vitest';
import type { TentedDesign } from '../../../data/habitatDesign';
import { envelopeOver, surfaceProbe } from './excavation';
import { hash } from './noise';
import { rockAppearance } from './hostRock';
import { buildTentedAsteroid, landEverywhere } from './tentedAsteroid';

const HOST_RADIUS_KM = 5;
const DESIGN: TentedDesign = { kind: 'tented', enclosedFraction: 1, densityPerKm2: 300, surfaceGravityMS2: 0.002 };

/** A lumpy rock, as the generator makes them: an icosphere, its vertices pushed in and out. */
function lumpyRock(): THREE.BufferGeometry {
  const rock = mergeVertices(new THREE.IcosahedronGeometry(1, 7).deleteAttribute('normal').deleteAttribute('uv'));
  const positions = rock.getAttribute('position');
  const point = new THREE.Vector3();
  for (let vertex = 0; vertex < positions.count; vertex++) {
    point.fromBufferAttribute(positions, vertex);
    const bump = 0.8 + 0.2 * hash(Math.round(point.x * 6), Math.round(point.y * 6), Math.round(point.z * 6));
    point.multiplyScalar(bump);
    positions.setXYZ(vertex, point.x, point.y, point.z);
  }
  return rock;
}

describe('envelopeOver', () => {
  it('closes right round the rock, clear of the ground everywhere — at its corners and across its panels', () => {
    const rock = lumpyRock();
    const probe = surfaceProbe(rock);
    const { membrane } = envelopeOver(probe, 0.06);
    const positions = membrane.getAttribute('position');
    const index = membrane.index!;
    const uses = new Map<string, number>();
    const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    let lowest = Infinity;
    for (let triangle = 0; triangle < index.count; triangle += 3) {
      for (let corner = 0; corner < 3; corner++) {
        const [from, to] = [index.getX(triangle + corner), index.getX(triangle + ((corner + 1) % 3))];
        const key = from < to ? `${from},${to}` : `${to},${from}`;
        uses.set(key, (uses.get(key) ?? 0) + 1);
      }
      a.fromBufferAttribute(positions, index.getX(triangle));
      b.fromBufferAttribute(positions, index.getX(triangle + 1));
      c.fromBufferAttribute(positions, index.getX(triangle + 2));
      // Each panel's corners and middle, against the ground straight below.
      for (const point of [a, b, c, a.clone().add(b).add(c).divideScalar(3)]) {
        lowest = Math.min(lowest, point.length() - probe.radiusAt(point.clone().normalize()));
      }
    }
    probe.dispose();
    expect([...uses.values()].every((count) => count === 2)).toBe(true);
    expect(lowest).toBeGreaterThan(0.02);
  });
});

describe('envelopeOver pillars', () => {
  it('holds the envelope down with pillars from the ground to the membrane, dimpling it at each', () => {
    // A smooth unit sphere, so the ground is at radius 1 everywhere and the dimples stand out plainly.
    const probe = { radiusAt: () => 1 };
    const { membrane, frame } = envelopeOver(probe, 0.06);
    const radii = (geometry: THREE.BufferGeometry) => {
      const positions = geometry.getAttribute('position');
      return Array.from({ length: positions.count }, (_, index) => new THREE.Vector3().fromBufferAttribute(positions, index).length());
    };
    // The pillars' footings sit on the ground; the membrane is everywhere clear of it.
    expect(Math.min(...radii(frame))).toBeLessThan(1.001);
    expect(Math.min(...radii(membrane))).toBeGreaterThan(1.025);
    // At a pillar (an icosahedron corner) the membrane is pulled down by half its rise; well away from
    // any, it's nearly the full rise.
    const radiusToward = (direction: THREE.Vector3) => {
      const positions = membrane.getAttribute('position');
      let best = Infinity;
      let radius = 0;
      for (let index = 0; index < positions.count; index++) {
        const point = new THREE.Vector3().fromBufferAttribute(positions, index);
        const angle = point.angleTo(direction);
        if (angle < best) [best, radius] = [angle, point.length()];
      }
      return radius;
    };
    const phi = (1 + Math.sqrt(5)) / 2;
    const pillar = new THREE.Vector3(0, 1, phi).normalize();
    // The middle of one of the icosahedron's faces: the edge midpoints are pillars too, so between three.
    const between = pillar.clone().add(new THREE.Vector3(0, -1, phi).normalize()).add(new THREE.Vector3(phi, 0, 1).normalize()).normalize();
    expect(radiusToward(pillar)).toBeCloseTo(1.03, 3);
    expect(radiusToward(between)).toBeGreaterThan(1.045);
  });
});

describe('landEverywhere', () => {
  it('makes every triangle land, each wholly on one cube face, laid out within it', () => {
    const land = landEverywhere(lumpyRock());
    const landUV = land.getAttribute('landUV');
    const faces = new Set<number>();
    for (let triangle = 0; triangle < landUV.count; triangle += 3) {
      const face = landUV.getZ(triangle);
      faces.add(face);
      for (let corner = 0; corner < 3; corner++) {
        expect(landUV.getZ(triangle + corner)).toBe(face);
        // A triangle straddling an edge reaches a little past its face.
        expect(landUV.getX(triangle + corner)).toBeGreaterThan(-0.15);
        expect(landUV.getX(triangle + corner)).toBeLessThan(1.15);
      }
    }
    expect([...faces].sort()).toEqual([0, 1, 2, 3, 4, 5]);
  });
});

describe('buildTentedAsteroid', () => {
  it('is all land under one envelope, and refits both to the host shape', () => {
    const model = buildTentedAsteroid(DESIGN, HOST_RADIUS_KM, 'S', 1);
    const ground = model.object.getObjectByName('host rock') as THREE.Mesh;
    expect((ground.material as THREE.Material).customProgramCacheKey()).toBe('habitat-land');
    const membranes = model.object.getObjectByName('tent membranes') as THREE.Mesh;
    const before = membranes.geometry;
    model.setHostShape!(lumpyRock());
    expect(membranes.geometry).not.toBe(before);
    expect(ground.geometry.getAttribute('landUV').count).toBeGreaterThan(3000);
    // The envelope, 6% clear of the ground less where its pillars pull it in, is the farthest thing out.
    expect(model.boundingRadiusKm).toBeGreaterThan(HOST_RADIUS_KM * 1.04);
    expect(model.boundingRadiusKm).toBeLessThan(HOST_RADIUS_KM * 1.1);
  });

  it('tints its land toward the rock it was made on', () => {
    const model = buildTentedAsteroid(DESIGN, HOST_RADIUS_KM, 'S', 1);
    const land = (model.object.getObjectByName('host rock') as THREE.Mesh).material as THREE.Material;
    const shader = { uniforms: {} as Record<string, { value: unknown }>, vertexShader: '#include <common>\n#include <begin_vertex>', fragmentShader: '#include <common>\n#include <color_fragment>\n#include <emissivemap_fragment>' };
    land.onBeforeCompile(shader as never, undefined as never);
    expect(shader.uniforms.uGroundBlend.value).toBe(0.4);
    expect((shader.uniforms.uGroundTint.value as THREE.Color).getHex()).toBe(new THREE.Color(rockAppearance('S').color).getHex());
    expect(shader.fragmentShader).toContain('mix(habitatLand(vLand, vLandScale), uGroundTint, uGroundBlend)');
  });
});
