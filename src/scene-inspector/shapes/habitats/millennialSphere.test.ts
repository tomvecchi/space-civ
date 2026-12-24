import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { asteroidComposition } from '../../../data/asteroidComposition';
import type { MillennialSphereDesign } from '../../../data/habitatDesign';
import { POWER_PER_RESIDENT_W } from '../../../data/habitatCatalog';
import { fusionPlant, habitatDesign } from '../../../data/habitatSizing';
import { buildMillennialSphere, octahedralAxes } from './millennialSphere';
import { builtVolume, compartments, FLOOR_HEIGHT_M, LIGHT_SOURCES, URBAN_DENSITY_PER_KM2 } from './zeroGCommon';
import { crowding, rollZeroG, ZERO_G_CLIMATES, type ZeroGRolls } from './zeroGInterior';
import { ZERO_G_LAYOUTS, type ZeroGLayout } from './zeroGLayouts';

/** A generated sphere on a host of `diameterKm`, with its population. */
function sphere(diameterKm: number): { design: MillennialSphereDesign; population: number } {
  const record = habitatDesign(`ms-${diameterKm}`, 'millennialSphere', asteroidComposition(`ms-${diameterKm}`, 'C', diameterKm), 2.7, 2.4);
  if (record.geometry.kind !== 'millennialSphere') throw new Error('not a sphere');
  return { design: record.geometry, population: record.population ?? 0 };
}

/**
 * Every instance in the interior: its centre, the radius of a ball of its volume — what it holds — and how
 * far from the sphere's middle its farthest bounding-box corner reaches.
 */
function placements(model: THREE.Object3D): { name: string; centre: THREE.Vector3; radius: number; reach: number }[] {
  const found: { name: string; centre: THREE.Vector3; radius: number; reach: number }[] = [];
  const interior = model.getObjectByName('zero-g interior')!;
  const matrix = new THREE.Matrix4();
  const [position, turn, scale] = [new THREE.Vector3(), new THREE.Quaternion(), new THREE.Vector3()];
  interior.traverse((node) => {
    if (!(node instanceof THREE.InstancedMesh)) return;
    node.geometry.computeBoundingBox();
    node.geometry.computeBoundingSphere();
    const { min, max } = node.geometry.boundingBox!;
    const ball = node.geometry.boundingSphere!;
    const corners = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => new THREE.Vector3(k & 1 ? max.x : min.x, k & 2 ? max.y : min.y, k & 4 ? max.z : min.z));
    const size = max.clone().sub(min);
    for (let index = 0; index < node.count; index++) {
      node.getMatrixAt(index, matrix);
      matrix.decompose(position, turn, scale);
      // Two bounds on how far it reaches — its box's corners, its bounding ball's — of which the nearer is the tighter.
      const reach = Math.min(
        Math.max(...corners.map((corner) => corner.clone().applyMatrix4(matrix).length())),
        ball.center.clone().applyMatrix4(matrix).length() + ball.radius * Math.max(scale.x, scale.y, scale.z),
      );
      // The geometry's own volume, taken as its box's for a box and a ball's for the rest.
      const boxVolume = size.x * size.y * size.z * scale.x * scale.y * scale.z;
      const volume = node.geometry.type === 'BoxGeometry' ? boxVolume : (Math.PI / 6) * boxVolume;
      found.push({ name: node.name, centre: position.clone(), radius: Math.cbrt((3 * volume) / (4 * Math.PI)), reach });
    }
  });
  return found;
}

const build = (diameterKm: number, rolls: Partial<ZeroGRolls>) => {
  const { design, population } = sphere(diameterKm);
  return buildMillennialSphere(design, population, 7, undefined, rolls);
};

describe('builtVolume', () => {
  it("is the people's floor at a dense city's density, a storey deep", () => {
    const radiusM = 1000;
    const volume = builtVolume(30_000, radiusM);
    expect(volume * radiusM ** 3).toBeCloseTo((30_000 / URBAN_DENSITY_PER_KM2) * 1e6 * FLOOR_HEIGHT_M, 3);
  });
});

describe('rollZeroG', () => {
  it('rolls every layout, climate and light source across enough spheres, the same each time for a seed', () => {
    const layouts = new Set<string>();
    const climates = new Set<string>();
    const lights = new Set<string>();
    for (let seed = 0; seed < 600; seed++) {
      const rolls = rollZeroG(seed, 0.01);
      layouts.add(rolls.layout);
      climates.add(rolls.climate);
      lights.add(rolls.light);
    }
    expect([...layouts].sort()).toEqual([...ZERO_G_LAYOUTS].sort());
    expect([...climates].sort()).toEqual([...ZERO_G_CLIMATES].sort());
    expect([...lights].sort()).toEqual([...LIGHT_SOURCES].sort());
    expect(rollZeroG(42, 0.01)).toEqual(rollZeroG(42, 0.01));
  });

  it('lights a spindle down its axis, and never lights a city on the walls from them', () => {
    for (let seed = 0; seed < 600; seed++) {
      const { layout, light } = rollZeroG(seed, 0.01);
      if (layout === 'spindle') expect(light).toBe('axis');
      else expect(light).not.toBe('axis');
      if (layout === 'insideOut') expect(light).not.toBe('walls');
    }
  });

  it('leans a crowded sphere toward froth and the fractal, a sparse one toward swarms and reefs', () => {
    const share = (volume: number, layouts: ZeroGLayout[]) =>
      Array.from({ length: 2000 }, (_, seed) => rollZeroG(seed, volume).layout).filter((layout) => layouts.includes(layout)).length;
    const crowded = 0.5;
    const sparse = 1e-7;
    expect(crowding(crowded)).toBeGreaterThan(0.9);
    expect(crowding(sparse)).toBe(0);
    expect(share(crowded, ['froth', 'savage'])).toBeGreaterThan(share(sparse, ['froth', 'savage']) * 1.5);
    expect(share(sparse, ['lanternSwarm'])).toBeGreaterThan(share(crowded, ['lanternSwarm']) * 1.5);
  });
});

describe('buildMillennialSphere', () => {
  it('builds every layout, small to giant, with everything inside the shell', () => {
    for (const diameterKm of [0.1, 3, 300]) {
      for (const layout of ZERO_G_LAYOUTS) {
        const model = build(diameterKm, { layout });
        expect(model.object.userData.interior.layout).toBe(layout);
        for (const { name, reach } of placements(model.object)) {
          // Inside the shell: the fractal's glass tiers just touch it, by design.
          expect(reach, `${layout} ${name} at ${diameterKm} km`).toBeLessThanOrEqual(1 + 2e-3);
        }
        model.dispose();
      }
    }
  });

  it('keeps every layout to a few thousand instances, however many people', () => {
    for (const layout of ZERO_G_LAYOUTS) {
      const total = placements(build(300, { layout }).object).length;
      expect(total, layout).toBeLessThan(7000);
    }
  });

  it('holds its city at its real size where the sphere is small enough to see it', () => {
    const { design, population } = sphere(3);
    const volume = builtVolume(population, design.radiusM);
    for (const layout of ['froth', 'lanternSwarm'] as const) {
      const modules = placements(buildMillennialSphere(design, population, 7, undefined, { layout }).object).filter(({ name }) => name === 'froth bubbles' || name === 'lantern modules');
      expect(modules.length).toBeGreaterThan(40);
      const drawn = modules.reduce((sum, { radius }) => sum + (4 / 3) * Math.PI * radius ** 3, 0);
      expect(drawn / volume, layout).toBeGreaterThan(0.6);
      expect(drawn / volume, layout).toBeLessThan(1.6);
    }
  });

  it("draws Savage's fractal three tiers deep, the smallest the city", () => {
    const model = build(3, { layout: 'savage' });
    const tier = (name: string) => model.object.getObjectByName(name) as THREE.InstancedMesh | undefined;
    expect(tier('compartment shells')!.count).toBe(13);
    expect(tier('sub-compartment shells')!.count).toBe(169);
    const cells = ['fractal city', 'fractal gardens', 'fractal pools'].reduce((sum, name) => sum + (tier(name)?.count ?? 0), 0);
    expect(cells).toBeLessThanOrEqual(13 ** 3);
    expect(tier('fractal city')!.count).toBeGreaterThanOrEqual(0.25 * 13 ** 3 * 0.8);
    // The packing it's built on: 13 spheres a third the size, touching, never overlapping.
    const packing = compartments();
    for (const a of packing) {
      expect(a.centre.length() + a.radius).toBeLessThanOrEqual(1 + 1e-9);
      for (const b of packing) if (a !== b) expect(a.centre.distanceTo(b.centre)).toBeGreaterThanOrEqual(a.radius + b.radius - 1e-9);
    }
  });

  /** Each tower's base and the direction it rises (its +Y), in the sphere's frame. */
  const towers = (layout: ZeroGLayout, name: string) => {
    const mesh = build(3, { layout }).object.getObjectByName(name) as THREE.InstancedMesh;
    const matrix = new THREE.Matrix4();
    return Array.from({ length: mesh.count }, (_, index) => {
      mesh.getMatrixAt(index, matrix);
      const base = new THREE.Vector3().setFromMatrixPosition(matrix);
      const up = new THREE.Vector3(0, 1, 0).transformDirection(matrix);
      const height = new THREE.Vector3().setFromMatrixColumn(matrix, 1).length();
      return { base, up, height };
    });
  };

  it('stands the inside-out city on the inner wall, rising toward the open middle', () => {
    const city = towers('insideOut', 'wall city');
    expect(city.length).toBeGreaterThan(300);
    for (const { base, up, height } of city) {
      expect(base.length()).toBeCloseTo(0.975, 6);
      expect(up.dot(base.clone().normalize())).toBeCloseTo(-1, 6);
      expect(base.length() - height).toBeGreaterThanOrEqual(0.45 - 1e-9);
    }
  });

  it('builds the onion on its shells, both faces, never across to the next', () => {
    const model = build(3, { layout: 'onion' }).object;
    const shells = model.getObjectByName('onion shells') as THREE.InstancedMesh;
    const radii = Array.from({ length: shells.count }, (_, index) => {
      const matrix = new THREE.Matrix4();
      shells.getMatrixAt(index, matrix);
      return new THREE.Vector3().setFromMatrixColumn(matrix, 0).length();
    });
    const city = towers('onion', 'onion towers');
    let inward = 0;
    for (const { base, up } of city) {
      expect(radii.some((radius) => Math.abs(base.length() - radius) < 1e-6)).toBe(true);
      expect(Math.abs(up.dot(base.clone().normalize()))).toBeCloseTo(1, 6);
      if (up.dot(base) < 0) inward++;
    }
    expect(inward / city.length).toBeGreaterThan(0.3);
    expect(inward / city.length).toBeLessThan(0.7);
  });

  it('roots the spindle’s towers on the axis, bristling straight out from it', () => {
    for (const { base, up } of towers('spindle', 'spindle towers')) {
      expect(Math.hypot(base.x, base.z)).toBeCloseTo(0.035, 6);
      expect(up.y).toBeCloseTo(0, 6);
      expect(up.dot(new THREE.Vector3(base.x, 0, base.z).normalize())).toBeCloseTo(1, 6);
    }
  });

  it('shows its light source, and a centrepiece in an open middle the light isn’t in', () => {
    expect(build(3, { layout: 'reef', light: 'core' }).object.getObjectByName('core sun')).toBeDefined();
    expect(build(3, { layout: 'spindle', light: 'axis' }).object.getObjectByName('light tube')).toBeDefined();
    const reef = build(3, { layout: 'reef', light: 'poles' }).object;
    expect(reef.getObjectByName('polar light')).toBeDefined();
    expect(reef.getObjectByName('central lake') ?? reef.getObjectByName('central forest')).toBeDefined();
  });

  it('measures the haze from the camera, in the sphere’s own frame', () => {
    const model = build(3, { layout: 'froth' });
    const camera = new THREE.PerspectiveCamera(50, 1, 1e-6, 100);
    model.object.updateMatrixWorld(true);
    const content = model.object.children[0].children[0];
    camera.position.copy(content.localToWorld(new THREE.Vector3(0, 0, 3)));
    camera.updateMatrixWorld(true);
    model.update(5, { camera, heightPx: 1000 });
    // Any interior material carries the shared uniforms; compile one to read them.
    const bubbles = model.object.getObjectByName('froth bubbles') as THREE.Mesh;
    const shader = {
      uniforms: {} as Record<string, { value: unknown }>,
      vertexShader: '#include <common>\n#include <begin_vertex>',
      fragmentShader: '#include <common>\n#include <color_fragment>\n#include <emissivemap_fragment>\n#include <fog_fragment>',
    };
    (bubbles.material as THREE.Material).onBeforeCompile(shader as never, undefined as never);
    expect((shader.uniforms.uZgCamera.value as THREE.Vector3).z).toBeCloseTo(3, 6);
    expect(shader.uniforms.uZgTime.value).toBe(5);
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

describe('octahedralAxes', () => {
  it('comes a whole symmetry set at a time, simplest first: 3 axes, 6 edges, 4 diagonals', () => {
    expect(octahedralAxes(3)).toHaveLength(3);
    expect(octahedralAxes(4)).toHaveLength(9);
    expect(octahedralAxes(10)).toHaveLength(13);
    expect(octahedralAxes(14).length).toBeGreaterThan(13);
  });
});
