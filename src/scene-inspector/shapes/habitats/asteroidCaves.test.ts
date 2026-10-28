import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { asteroidComposition } from '../../../data/asteroidComposition';
import type { CavesDesign } from '../../../data/habitatDesign';
import { habitatDesign } from '../../../data/habitatSizing';
import { buildAsteroidCaves, CAVE_REACH, caveField, caveSurface, cavernFraction, rubblePile } from './asteroidCaves';
import type { LandscapeParameters } from './landscape';

/** Generated caves in a rubble pile `diameterKm` across, with its population. */
function caves(diameterKm: number): { design: CavesDesign; population: number } {
  const composition = { ...asteroidComposition(`caves-${diameterKm}`, 'C', diameterKm), macroporosity: 0.4 };
  const record = habitatDesign(`caves-${diameterKm}`, 'asteroidCaves', composition, 2.7, 2.4);
  if (record.geometry.kind !== 'caves') throw new Error('not caves');
  return { design: record.geometry, population: record.population ?? 0 };
}

const sphere = () => 1;
/** An egg of a rock: its surface radius in a direction. */
const egg = (direction: THREE.Vector3) => 1 / Math.hypot(direction.x, direction.y / 0.7, direction.z / 0.85);

describe('caveSurface', () => {
  const { design } = caves(2);
  const target = cavernFraction(design, 1);
  const boulders = rubblePile(5);
  const result = caveSurface(boulders, target, sphere, 5);

  it('sizes the boulders so the gaps between them are the design’s share of the rock', () => {
    expect(target).toBeGreaterThan(0.02);
    expect(result.fraction / target).toBeGreaterThan(0.9);
    expect(result.fraction / target).toBeLessThan(1.1);
  });

  it('faces every wall into its cavern', () => {
    const positions = result.geometry.getAttribute('position');
    const normals = result.geometry.getAttribute('normal');
    expect(positions.count).toBeGreaterThan(1000);
    // The field the walls were drawn from, boulders sized as they were, wells and all.
    let into = 0;
    const field = caveField(boulders, result.scale, sphere, result.wells);
    const [point, normal] = [new THREE.Vector3(), new THREE.Vector3()];
    for (let index = 0; index < positions.count; index += 7) {
      point.fromBufferAttribute(positions, index);
      normal.fromBufferAttribute(normals, index);
      const ahead = point.clone().addScaledVector(normal, 0.02);
      const behind = point.clone().addScaledVector(normal, -0.02);
      if (field(ahead.x, ahead.y, ahead.z) > field(behind.x, behind.y, behind.z)) into++;
    }
    expect(into / Math.ceil(positions.count / 7)).toBeGreaterThan(0.97);
  });

  it('floats its suns in open cavern, and bores its wells from a cavern to glazing inside the rock', () => {
    expect(result.suns.length).toBeGreaterThan(2);
    for (const sun of result.suns) expect(sun.clearance).toBeGreaterThan(0);
    expect(result.wells.length).toBeGreaterThan(0);
    for (const well of result.wells) {
      expect(well.from).toBeLessThan(well.to);
      expect(well.to).toBeLessThan(1);
    }
  });

  it('leaves each well open at its glazing, rather than capped', () => {
    const positions = result.geometry.getAttribute('position');
    const point = new THREE.Vector3();
    for (let index = 0; index < positions.count; index++) {
      point.fromBufferAttribute(positions, index);
      for (const well of result.wells) {
        const along = point.dot(well.axis);
        const off = Math.sqrt(Math.max(0, point.lengthSq() - along * along));
        if (off < well.radius * 0.9) expect(along).toBeLessThan(well.to + 0.04);
      }
    }
  });

  it('keeps the caverns inside the rock’s own shape', () => {
    const fitted = caveSurface(boulders, target, egg, 5);
    const positions = fitted.geometry.getAttribute('position');
    const point = new THREE.Vector3();
    for (let index = 0; index < positions.count; index++) {
      point.fromBufferAttribute(positions, index);
      const reach = egg(point.clone().normalize());
      const inWell = fitted.wells.some((well) => point.clone().normalize().dot(well.axis) > 0.95);
      expect(point.length()).toBeLessThan(reach * (inWell ? 0.95 : CAVE_REACH + 0.05));
    }
  });
});

describe('buildAsteroidCaves', () => {
  it('terraforms the walls — fields, woods and towns, but no water — and lights them with suns', () => {
    const { design, population } = caves(2);
    const model = buildAsteroidCaves(design, 1, 'C', population, 1);
    const walls = model.object.getObjectByName('cavern walls') as THREE.Mesh;
    const landscape = (walls.material as THREE.Material).userData.landscape as LandscapeParameters;
    expect(landscape.urbanFraction).toBeGreaterThan(0);
    expect(landscape.urbanFraction).toBeLessThan(1);
    expect(landscape.lakes).toBe(false);
    expect(landscape.riverHalfWidth).toBe(0);
    let lights = 0;
    model.object.traverse((node) => {
      if (node instanceof THREE.PointLight) lights++;
    });
    expect(lights).toBeGreaterThan(2);
  });

  it('refits its caverns and wells to the rock’s real shape', () => {
    const { design, population } = caves(2);
    const model = buildAsteroidCaves(design, 1, 'C', population, 1);
    const rock = new THREE.IcosahedronGeometry(1, 4).scale(1, 0.7, 0.85);
    model.setHostShape!(rock);
    const walls = model.object.getObjectByName('cavern walls') as THREE.Mesh;
    const shafts = model.object.getObjectByName('well shafts') as THREE.Mesh;
    expect(walls.geometry.getAttribute('position').count).toBeGreaterThan(1000);
    expect(shafts.geometry.getAttribute('position').count).toBeGreaterThan(0);
    model.dispose();
  });
});
