import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { asteroidComposition } from '../../../data/asteroidComposition';
import type { ComputroniumDesign } from '../../../data/habitatDesign';
import { habitatDesign, moonBrainStreams } from '../../../data/habitatSizing';
import { blackbodyColour } from './habitatMaterials';
import { buildMoonBrain } from './moonBrain';

/** A generated Moon Brain, so the record is exactly what the sizing makes. */
function design(): ComputroniumDesign {
  const composition = asteroidComposition('brain-fixture', 'C', 1_000);
  const record = habitatDesign('brain-fixture', 'moonBrain', composition, 0.1, 0.1);
  if (record.geometry.kind !== 'computronium') throw new Error('not computronium');
  return record.geometry;
}

function streams(model: ReturnType<typeof buildMoonBrain>): THREE.Mesh {
  let found: THREE.Mesh | undefined;
  model.object.traverse((node) => {
    if (node instanceof THREE.Mesh && (node.material as THREE.Material).customProgramCacheKey() === 'moon-brain-streams') found = node;
  });
  return found!;
}

/** Each stream's vertices, launch to catch: two per step, one each side of the sheet. */
function perStream(mesh: THREE.Mesh): THREE.Vector3[][] {
  const positions = mesh.geometry.getAttribute('position');
  const distances = mesh.geometry.getAttribute('streamM');
  const result: THREE.Vector3[][] = [];
  for (let index = 0; index < positions.count; index += 2) {
    if (distances.getX(index) === 0) result.push([]);
    // The sheet's centre line, between its two edges.
    result[result.length - 1].push(new THREE.Vector3().fromBufferAttribute(positions, index).add(new THREE.Vector3().fromBufferAttribute(positions, index + 1)).multiplyScalar(0.5));
  }
  return result;
}

describe('buildMoonBrain', () => {
  it('draws the streams the sizing counts, 12 fountains of 5', () => {
    const lines = perStream(streams(buildMoonBrain(design(), 1)));
    expect(lines).toHaveLength(60);
    // Twelve distinct launch points, five streams from each.
    const launches = new Map<string, number>();
    for (const line of lines) {
      const key = line[0].toArray().map((value) => value.toFixed(4)).join();
      launches.set(key, (launches.get(key) ?? 0) + 1);
    }
    expect([...launches.values()]).toEqual(new Array(12).fill(5));
  });

  it('launches each from the surface, up to the sizing’s height, and lands it back on the surface where the sizing says', () => {
    const record = design();
    const shape = moonBrainStreams(record.radiusM);
    for (const line of perStream(streams(buildMoonBrain(record, 1)))) {
      // Geometry stays in moon radii (finishModel normalises with a scale on its parent): the surface is at 1.
      expect(line[0].length()).toBeCloseTo(1, 6);
      expect(line[line.length - 1].length()).toBeCloseTo(1, 6);
      expect(Math.max(...line.map((point) => point.length())) - 1).toBeCloseTo(shape.heightM / record.radiusM, 3);
      expect(line[0].angleTo(line[line.length - 1])).toBeCloseTo(shape.groundRangeM / record.radiusM, 6);
    }
  });

  it('is symmetric: each fountain’s five streams fanned 72° apart', () => {
    const lines = perStream(streams(buildMoonBrain(design(), 1)));
    for (const line of lines) {
      const launch = line[0];
      // Bearing across the surface, from the launch toward the landing.
      const bearing = (path: THREE.Vector3[]) => {
        const toward = path[path.length - 1].clone().sub(launch);
        return toward.addScaledVector(launch, -toward.dot(launch) / launch.lengthSq()).normalize();
      };
      const fan = lines.filter((other) => other[0].distanceTo(launch) < 1e-6);
      const nearest = Math.min(...fan.filter((other) => other !== line).map((other) => bearing(other).angleTo(bearing(line))));
      expect(THREE.MathUtils.radToDeg(nearest)).toBeCloseTo(72, 3);
    }
  });

  it('glows brighter and more orange at launch than at the catch', () => {
    const mesh = streams(buildMoonBrain(design(), 1));
    const colours = mesh.geometry.getAttribute('color') as THREE.BufferAttribute;
    const distances = mesh.geometry.getAttribute('streamM');
    let last = 0;
    while (last + 2 < distances.count && distances.getX(last + 2) !== 0) last += 2;
    const launch = new THREE.Color().fromBufferAttribute(colours, 0);
    const caught = new THREE.Color().fromBufferAttribute(colours, last);
    expect(launch.r + launch.g).toBeGreaterThan(caught.r + caught.g);
    expect(launch.g / launch.r).toBeGreaterThan(caught.g / caught.r);
  });
});

describe('blackbodyColour', () => {
  it('runs red to orange to white with temperature', () => {
    const dull = blackbodyColour(900);
    const orange = blackbodyColour(1300);
    const white = blackbodyColour(6600);
    expect(dull.b).toBe(0);
    expect(orange.g / orange.r).toBeGreaterThan(dull.g / dull.r);
    expect(white.r).toBeCloseTo(1, 1);
    expect(white.g).toBeGreaterThan(0.9);
    expect(white.b).toBeGreaterThan(0.9);
  });
});
