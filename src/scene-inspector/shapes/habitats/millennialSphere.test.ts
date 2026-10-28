import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { asteroidComposition } from '../../../data/asteroidComposition';
import type { MillennialSphereDesign } from '../../../data/habitatDesign';
import { POWER_PER_RESIDENT_W } from '../../../data/habitatCatalog';
import { fusionPlant, habitatDesign } from '../../../data/habitatSizing';
import type { LandscapeParameters } from './landscape';
import {
  buildMillennialSphere,
  compartments,
  MAX_STRANDS,
  octahedralAxes,
  strandNetwork,
  strandStock,
  TUBE_ACROSS_M,
  URBAN_DENSITY_PER_KM2,
} from './millennialSphere';

/** A generated sphere on a host of `diameterKm`, with its population. */
function sphere(diameterKm: number): { design: MillennialSphereDesign; population: number } {
  const record = habitatDesign(`ms-${diameterKm}`, 'millennialSphere', asteroidComposition(`ms-${diameterKm}`, 'C', diameterKm), 2.7, 2.4);
  if (record.geometry.kind !== 'millennialSphere') throw new Error('not a sphere');
  return { design: record.geometry, population: record.population ?? 0 };
}

/** A camera at `position` (in the model's own frame, sphere radii), looking at the middle. */
function view(model: ReturnType<typeof buildMillennialSphere>, position: THREE.Vector3, heightPx = 1000) {
  const camera = new THREE.PerspectiveCamera(50, 1, 1e-6, 100);
  model.object.updateMatrixWorld(true);
  // The model's own frame sits under finishModel's normalising scale; the content is its grandchild.
  const content = model.object.children[0].children[0];
  camera.position.copy(content.localToWorld(position.clone()));
  camera.lookAt(content.localToWorld(new THREE.Vector3(0, 0, 0.001)));
  camera.updateMatrixWorld(true);
  return { camera, heightPx };
}

/** The city tubes shown, as meshes. */
function shownTubes(model: ReturnType<typeof buildMillennialSphere>): THREE.Mesh[] {
  return (model.object.getObjectByName('city tubes') as THREE.Group).children.filter((child): child is THREE.Mesh => child instanceof THREE.Mesh && child.visible);
}

describe('compartments', () => {
  it('packs 13 spheres a third the size, cuboctahedrally — touching, never overlapping', () => {
    const cells = compartments();
    expect(cells).toHaveLength(13);
    for (const a of cells) {
      expect(a.centre.length() + a.radius).toBeLessThanOrEqual(1 + 1e-9);
      for (const b of cells) if (a !== b) expect(a.centre.distanceTo(b.centre)).toBeGreaterThanOrEqual(a.radius + b.radius - 1e-9);
    }
  });
});

describe('strandStock', () => {
  it('gives the people tube surface at a dense city’s density, on tubes 100 m thick', () => {
    const { design, population } = sphere(3);
    const stock = strandStock(design, population);
    expect(stock.tubeRadius * 2 * design.radiusM).toBeCloseTo(TUBE_ACROSS_M, 6);
    const areaKm2 = (Math.PI * TUBE_ACROSS_M * stock.strandLength * design.radiusM) / 1e6;
    expect(population / areaKm2).toBeCloseTo(URBAN_DENSITY_PER_KM2, 0);
    expect(stock.densityPerKm2).toBeCloseTo(URBAN_DENSITY_PER_KM2, 0);
  });

  it('thins the tubes in a small sphere, where 100 m would crowd its compartments', () => {
    const { design, population } = sphere(0.3);
    const stock = strandStock(design, population);
    expect(stock.tubeRadius * 2 * design.radiusM).toBeLessThan(TUBE_ACROSS_M);
    expect(stock.tubeRadius * 2).toBeLessThanOrEqual((0.12 / 3) * 1.000001);
  });

  it('crowds a small sphere with strand and thins a large one out', () => {
    // How much of the sphere's face its tubes would cover, laid side by side: the density, as they show it.
    const coverage = ({ design, population }: { design: MillennialSphereDesign; population: number }) => {
      const stock = strandStock(design, population);
      return (stock.strandLength * 2 * stock.tubeRadius) / Math.PI;
    };
    expect(coverage(sphere(1))).toBeGreaterThan(1.5);
    expect(coverage(sphere(30))).toBeLessThan(0.5);
  });

  it('thickens the tubes rather than adding strands, past the cap', () => {
    // No catalogued sphere is crowded enough to reach the cap: forty times the people is.
    const { design, population } = sphere(100);
    const stock = strandStock(design, population * 40);
    expect(stock.tubeRadius * 2 * design.radiusM).toBeGreaterThan(TUBE_ACROSS_M);
    expect(strandNetwork(stock).strands.length).toBeLessThan(MAX_STRANDS * 1.3);
  });
});

describe('strandNetwork', () => {
  it('lays about the strand needed, the same in every compartment, and inside it', () => {
    for (const size of [1, 3, 30]) {
      const { design, population } = sphere(size);
      const stock = strandStock(design, population);
      const { strands, laid } = strandNetwork(stock);
      // Whole symmetric sets, so not exactly: within a symmetry set's worth.
      expect(laid / stock.strandLength).toBeGreaterThan(0.6);
      expect(laid / stock.strandLength).toBeLessThan(1.8);
      expect(strands.length % 13).toBe(0);
      const cells = compartments();
      for (const { points, compartment } of strands) {
        for (const point of points) expect(point.distanceTo(cells[compartment].centre)).toBeLessThanOrEqual(cells[compartment].radius + 1e-9);
      }
    }
  });

  it('runs its through-strands wall to wall through the hub', () => {
    const { design, population } = sphere(3);
    const { strands } = strandNetwork(strandStock(design, population));
    const home = compartments()[0];
    const through = strands.filter(({ points, compartment }) => compartment === 0 && points[0].distanceTo(points[points.length - 1]) > 1e-6);
    expect(through.length).toBeGreaterThanOrEqual(3);
    for (const { points } of through) {
      expect(points[0].distanceTo(home.centre)).toBeCloseTo(home.radius, 9);
      expect(points[points.length - 1].distanceTo(home.centre)).toBeCloseTo(home.radius, 9);
      expect(points[Math.floor(points.length / 2)].distanceTo(home.centre)).toBeLessThan(1e-9);
    }
  });

  it('is octahedrally symmetric: a quarter turn about any cube axis gives back the same strands', () => {
    const { design, population } = sphere(30);
    const { strands } = strandNetwork(strandStock(design, population));
    const home = compartments()[0].centre;
    const mine = strands.filter((strand) => strand.compartment === 0).map(({ points }) => points.map((point) => point.clone().sub(home)));
    // A through-strand by its two ends, either way round; a ring by its plane and radius.
    const round = (value: number) => (Math.abs(value) < 5e-7 ? 0 : value).toFixed(6);
    const key = (points: THREE.Vector3[]) => {
      const first = points[0];
      const last = points[points.length - 1];
      if (first.distanceTo(last) > 1e-6) return [first, last].map((point) => point.toArray().map(round).join(',')).sort().join('|');
      const normal = points[1].clone().cross(points[Math.floor(points.length / 4)]).normalize();
      // Either way up: signed by its first component that isn't rounding noise.
      const sign = Math.sign(normal.toArray().find((value) => Math.abs(value) > 1e-6) ?? 1);
      return `ring ${normal.multiplyScalar(sign).toArray().map(round).join(',')} ${round(first.length())}`;
    };
    const keys = new Set(mine.map(key));
    expect(keys.size).toBe(mine.length);
    for (const axis of [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)]) {
      const turn = new THREE.Quaternion().setFromAxisAngle(axis, Math.PI / 2);
      for (const points of mine) expect(keys.has(key(points.map((point) => point.clone().applyQuaternion(turn))))).toBe(true);
    }
  });
});

describe('octahedralAxes', () => {
  it('comes a whole symmetry set at a time, simplest first: 3 axes, 6 edges, 4 diagonals', () => {
    expect(octahedralAxes(3)).toHaveLength(3);
    expect(octahedralAxes(4)).toHaveLength(9);
    expect(octahedralAxes(10)).toHaveLength(13);
    expect(octahedralAxes(14).length).toBeGreaterThan(13);
  });
});

describe('buildMillennialSphere', () => {
  it('shows the city tubes of the compartments near the camera, and none from far away', () => {
    const { design, population } = sphere(30);
    const model = buildMillennialSphere(design, population, 1);
    model.update(0, view(model, new THREE.Vector3(0, 0.62, 0)));
    const near = shownTubes(model);
    expect(near.length).toBeGreaterThan(0);
    expect(near.length).toBeLessThan(13);
    const far = buildMillennialSphere(design, population, 1);
    far.update(0, view(far, new THREE.Vector3(0, 0, 50)));
    expect(shownTubes(far)).toHaveLength(0);
  });

  it('wraps each tube in the zero-g city: all streets and blocks, no water, at real size', () => {
    const { design, population } = sphere(3);
    const model = buildMillennialSphere(design, population, 1);
    // Close enough, from the middle, for every compartment's tubes.
    model.update(0, view(model, new THREE.Vector3(0, 0, 0.001), 100_000));
    const tubes = shownTubes(model);
    expect(tubes).toHaveLength(13);
    const material = tubes[0].material as THREE.Material;
    expect(material.customProgramCacheKey()).toBe('habitat-land');
    const landscape = material.userData.landscape as LandscapeParameters;
    expect(landscape.urbanFraction).toBe(1);
    expect(landscape.lakes).toBe(false);
    expect(landscape.riverHalfWidth).toBe(0);
    expect(landscape.periodic).toBe(true);
    // Tube surface, all compartments: about what the people need, give or take the whole symmetry sets.
    const stock = strandStock(design, population);
    const { laid } = strandNetwork(stock);
    let area = 0;
    for (const tube of tubes) {
      const positions = tube.geometry.getAttribute('position');
      const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
      for (let index = 0; index < positions.count; index += 3) {
        a.fromBufferAttribute(positions, index);
        b.fromBufferAttribute(positions, index + 1);
        c.fromBufferAttribute(positions, index + 2);
        area += b.sub(a).cross(c.sub(a)).length() / 2;
      }
    }
    // A 12-sided tube is a touch under a round one's surface.
    expect(area / (laid * 2 * Math.PI * stock.tubeRadius)).toBeGreaterThan(0.95);
    expect(area / (laid * 2 * Math.PI * stock.tubeRadius)).toBeLessThan(1.01);
  });

  it('floats gardens round every hub', () => {
    const { design, population } = sphere(3);
    const model = buildMillennialSphere(design, population, 1);
    const gardens = model.object.getObjectByName('zero-g gardens') as THREE.InstancedMesh;
    expect(gardens.count).toBe(13 * 14);
  });

  it('shrinks its gardens with a small sphere, so they don’t crowd its compartments', () => {
    const { design, population } = sphere(3);
    const small = strandStock({ ...design, radiusM: 50 }, population);
    const compartment = compartments()[0].radius;
    expect(small.gardenRadius * 2).toBeLessThan(0.1 * compartment);
    expect(small.gardenRadius).toBeLessThan(small.tubeRadius);
  });

  it('rings the equator with a radiator belt of the design’s area, when it has one', () => {
    const { design, population } = sphere(3);
    const areaM2 = 2 * Math.PI * design.radiusM ** 2;
    const model = buildMillennialSphere({ ...design, radiatorAreaM2: areaM2 }, population, 1);
    const belt = (model.object.getObjectByName('radiator belt') as THREE.Mesh).geometry.getAttribute('position');
    let area = 0;
    let off = 0;
    const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    for (let index = 0; index < belt.count; index += 3) {
      a.fromBufferAttribute(belt, index);
      b.fromBufferAttribute(belt, index + 1);
      c.fromBufferAttribute(belt, index + 2);
      off = Math.max(off, Math.abs(a.y));
      area += b.sub(a).cross(c.sub(a)).length() / 2;
    }
    // In the equator's plane, and (a polygon a touch inside its circle) its area to within a percent.
    expect(off).toBe(0);
    expect(area / (areaM2 / design.radiusM ** 2)).toBeGreaterThan(0.99);
    expect(area / (areaM2 / design.radiusM ** 2)).toBeLessThanOrEqual(1);
    expect(buildMillennialSphere(design, population, 1).object.getObjectByName('radiator belt')).toBeUndefined();
  });

  it('carries its solar arrays to scale, on a mast clear of its shell', () => {
    const { design, population } = sphere(3);
    expect(design.solarArrayAreaM2).toBeGreaterThan(0);
    const model = buildMillennialSphere(design, population, 1);
    const wings = (model.object.getObjectByName('solar wings') as THREE.Mesh).geometry.getAttribute('position');
    const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    let area = 0;
    for (let index = 0; index < wings.count; index += 3) {
      a.fromBufferAttribute(wings, index);
      b.fromBufferAttribute(wings, index + 1);
      c.fromBufferAttribute(wings, index + 2);
      for (const point of [a, b, c]) expect(Math.abs(point.y)).toBeGreaterThan(1);
      area += b.sub(a).cross(c.sub(a)).length() / 2;
    }
    expect(area / (design.solarArrayAreaM2! / design.radiusM ** 2)).toBeCloseTo(1, 6);
    expect(model.object.getObjectByName('fusion reactor')).toBeUndefined();
  });

  it('runs on a fusion plant instead when it has no arrays', () => {
    const { design, population } = sphere(3);
    const model = buildMillennialSphere({ ...design, solarArrayAreaM2: undefined }, population, 1);
    expect(model.object.getObjectByName('solar wings')).toBeUndefined();
    const reactor = (model.object.getObjectByName('fusion reactor') as THREE.Mesh).geometry;
    reactor.computeBoundingBox();
    // Off the north pole, and to scale: a drum as long as it's wide holding the reactor's volume, its magnet ring the widest of it.
    expect(reactor.boundingBox!.min.y).toBeGreaterThan(1);
    const drumRadiusM = Math.cbrt(fusionPlant(population * POWER_PER_RESIDENT_W).reactorVolumeM3 / (2 * Math.PI));
    const acrossM = (reactor.boundingBox!.max.x - reactor.boundingBox!.min.x) * design.radiusM;
    expect(acrossM / (2 * 1.47 * drumRadiusM)).toBeCloseTo(1, 2);
    expect(acrossM / (2 * design.radiusM)).toBeLessThan(0.1);
  });
});
