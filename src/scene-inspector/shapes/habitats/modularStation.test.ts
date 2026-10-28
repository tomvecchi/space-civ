import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { asteroidComposition } from '../../../data/asteroidComposition';
import type { ModularDesign } from '../../../data/habitatDesign';
import { habitatDesign } from '../../../data/habitatSizing';
import { buildHabitatModel } from '../HabitatShape';
import { buildModularStation, moduleLayout, radiatorWings, solarWings } from './modularStation';

/** A station sized for a C-type host `diameterKm` across, `distanceAU` out. */
function station(diameterKm: number, distanceAU = 1.1): ModularDesign {
  const record = habitatDesign(`station-${diameterKm}`, 'modular', asteroidComposition(`station-${diameterKm}`, 'C', diameterKm), distanceAU, distanceAU);
  if (record.geometry.kind !== 'modular') throw new Error('not a station');
  return record.geometry;
}

function area(mesh: THREE.Mesh): number {
  const positions = mesh.geometry.getAttribute('position');
  const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  let total = 0;
  for (let index = 0; index < positions.count; index += 3) {
    a.fromBufferAttribute(positions, index);
    b.fromBufferAttribute(positions, index + 1);
    c.fromBufferAttribute(positions, index + 2);
    total += b.sub(a).cross(c.sub(a)).length() / 2;
  }
  return total;
}

describe('moduleLayout', () => {
  it('grows a tree of the asked-for modules between neighbouring lattice points, never up from the root', () => {
    for (const count of [2, 9, 62]) {
      const { points, modules } = moduleLayout(count, 4);
      expect(modules).toHaveLength(count);
      expect(points).toHaveLength(count + 1);
      expect(new Set(points.map((point) => point.join(','))).size).toBe(points.length);
      for (const [from, to] of modules) {
        const step = points[to].map((value, axis) => Math.abs(value - points[from][axis]));
        expect(step.reduce((sum, value) => sum + value, 0)).toBe(1);
      }
      for (const point of points) expect(point[1]).toBeLessThanOrEqual(0);
    }
  });

  it('differs from seed to seed', () => {
    expect(moduleLayout(20, 1).points).not.toEqual(moduleLayout(20, 2).points);
  });
});

describe('buildModularStation', () => {
  it('spreads exactly the design’s solar and radiator areas over its wings', () => {
    for (const size of [0.03, 0.06]) {
      const design = station(size);
      const model = buildModularStation(design, 100, 1);
      const solar = area(model.object.getObjectByName('solar wings') as THREE.Mesh);
      const radiators = area(model.object.getObjectByName('radiators') as THREE.Mesh);
      // Both faces of every wing are one sheet, so a wing's area is its one face, as the design counts it.
      expect(solar / design.solarArrayAreaM2!).toBeCloseTo(1, 6);
      expect(radiators / design.radiatorAreaM2).toBeCloseTo(1, 6);
    }
  });

  it('keeps its solar wings clear of the modules', () => {
    const design = station(0.06);
    const model = buildModularStation(design, 100, 3);
    // Both in the model's own frame, in metres.
    const modules = (model.object.getObjectByName('modules') as THREE.Mesh).geometry;
    modules.computeBoundingBox();
    const positions = (model.object.getObjectByName('solar wings') as THREE.Mesh).geometry.getAttribute('position');
    const point = new THREE.Vector3();
    for (let index = 0; index < positions.count; index++) {
      expect(modules.boundingBox!.containsPoint(point.fromBufferAttribute(positions, index))).toBe(false);
    }
  });

  it('runs on a fusion reactor, with no wings, past where solar pays', () => {
    const design = station(0.06, 12);
    expect(design.solarArrayAreaM2).toBeUndefined();
    const model = buildModularStation(design, 100, 1);
    expect(model.object.getObjectByName('solar wings')).toBeUndefined();
    expect(model.object.getObjectByName('radiators')).toBeDefined();
    expect(model.object.getObjectByName('fusion reactor')).toBeDefined();
  });

  it('is metres across — about as big as its modules and arrays make it', () => {
    const design = station(0.06);
    const model = buildModularStation(design, 100, 1);
    expect(model.boundingRadiusKm).toBeGreaterThan(0.05);
    expect(model.boundingRadiusKm).toBeLessThan(0.5);
  });

  it('is what a generated station is drawn as', () => {
    const design = station(0.04);
    const model = buildHabitatModel({ type: 'modular', design: { type: 'modular', population: 50, geometry: design } }, 0.02, 'station-0')!;
    expect(model.object.getObjectByName('modules')).toBeDefined();
  });
});

describe('wing sizing', () => {
  it('adds pairs rather than letting wings grow past their longest', () => {
    expect(solarWings(100).pairs).toBe(1);
    expect(solarWings(5_000).pairs).toBeGreaterThan(1);
    expect(radiatorWings(5_000).length).toBeLessThanOrEqual(28);
  });
});
