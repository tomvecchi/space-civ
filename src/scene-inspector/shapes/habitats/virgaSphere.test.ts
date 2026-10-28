import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import syntheticBodiesSource from '../../../../data-pipeline/synthetic-bodies.json';
import type { HabitatDesign, MillennialSphereDesign } from '../../../data/habitatDesign';
import { buildHabitatModel } from '../HabitatShape';
import { buildVirgaSphere, CITY_POPULATION, webCityGeometry, cityLayout, CLUSTER_INNER, CLUSTER_OUTER, LESSER_SUNS, MAX_CITIES, SUN_SPACING, sunLayout } from './virgaSphere';

/** The authored Virga sphere — the catalogue's only one, shared by its constellation. */
function virga(): { design: MillennialSphereDesign; population: number; record: HabitatDesign } {
  const entries = syntheticBodiesSource as unknown as { id: string; constellation?: { variants?: { habitat?: HabitatDesign }[] } }[];
  const record = entries.find((entry) => entry.id === 'kuiper-virga-spheres')!.constellation!.variants![0].habitat!;
  if (record.geometry.kind !== 'millennialSphere') throw new Error('not a sphere');
  return { design: record.geometry, population: record.population ?? 0, record };
}

/** A camera at `position` (in the model's own frame, sphere radii), looking at the middle. */
function view(model: ReturnType<typeof buildVirgaSphere>, position: THREE.Vector3, heightPx = 1000) {
  const camera = new THREE.PerspectiveCamera(50, 1, 1e-6, 100);
  model.object.updateMatrixWorld(true);
  const content = model.object.children[0].children[0];
  camera.position.copy(content.localToWorld(position.clone()));
  camera.lookAt(content.localToWorld(new THREE.Vector3(0, 0, 0.001)));
  camera.updateMatrixWorld(true);
  return { camera, heightPx };
}

function shownClusters(model: ReturnType<typeof buildVirgaSphere>): THREE.InstancedMesh[] {
  return (model.object.getObjectByName('city clusters') as THREE.Group).children.filter((child): child is THREE.InstancedMesh => child instanceof THREE.InstancedMesh && child.visible);
}

describe('sunLayout', () => {
  it('puts Candesce at the middle and the lesser suns apart from it and each other, well inside the skin', () => {
    const suns = sunLayout(7);
    expect(suns).toHaveLength(LESSER_SUNS + 1);
    expect(suns[0].central).toBe(true);
    expect(suns[0].position.length()).toBe(0);
    for (const a of suns) {
      expect(a.position.length() + CLUSTER_OUTER).toBeLessThan(1);
      for (const b of suns) if (a !== b) expect(a.position.distanceTo(b.position)).toBeGreaterThanOrEqual(SUN_SPACING);
    }
  });

  it('differs from seed to seed', () => {
    expect(sunLayout(1)[1].position.equals(sunLayout(2)[1].position)).toBe(false);
  });
});

describe('cityLayout', () => {
  it('builds a city per CITY_POPULATION people, clustered round the lesser suns and inside the sphere', () => {
    const { population } = virga();
    const suns = sunLayout(3);
    const cities = cityLayout(population, suns, 3);
    expect(cities.length / (population / CITY_POPULATION)).toBeGreaterThan(0.97);
    expect(cities.length / (population / CITY_POPULATION)).toBeLessThan(1.03);
    for (const city of cities) {
      expect(suns[city.sun].central).toBe(false);
      const distance = city.position.distanceTo(suns[city.sun].position);
      expect(distance).toBeGreaterThanOrEqual(CLUSTER_INNER - 1e-9);
      expect(distance).toBeLessThanOrEqual(CLUSTER_OUTER + 1e-9);
      expect(city.position.length()).toBeLessThan(1);
    }
    expect(new Set(cities.map((city) => city.sun)).size).toBe(LESSER_SUNS);
  });

  it('caps the count, and gives every lesser sun a city however few people', () => {
    const suns = sunLayout(3);
    expect(cityLayout(1e15, suns, 3).length).toBeLessThanOrEqual(MAX_CITIES * 1.01);
    expect(new Set(cityLayout(1, suns, 3).map((city) => city.sun)).size).toBe(LESSER_SUNS);
  });
});

describe('buildVirgaSphere', () => {
  it('has one shell and no compartments, a light per sun', () => {
    const { design, population } = virga();
    const model = buildVirgaSphere(design, population, 1);
    const shells: THREE.Object3D[] = [];
    const lights: THREE.PointLight[] = [];
    model.object.traverse((node) => {
      if (node.name.includes('shell')) shells.push(node);
      if (node instanceof THREE.PointLight) lights.push(node);
    });
    expect(shells.map((shell) => shell.name)).toEqual(['outer shell']);
    expect(lights).toHaveLength(LESSER_SUNS + 1);
    expect(model.boundingRadiusKm).toBeCloseTo(design.radiusM / 1000, 0);
  });

  it('shows a cluster’s cities only up close', () => {
    const { design, population } = virga();
    const far = buildVirgaSphere(design, population, 1);
    far.update(0, view(far, new THREE.Vector3(0, 0, 3)));
    expect(shownClusters(far)).toHaveLength(0);
    // A small view, so a 20 km city is soon under a few pixels: only the nearest clusters are in reach.
    const near = buildVirgaSphere(design, population, 1);
    const sun = sunLayout(1)[1].position;
    near.update(0, view(near, sun.clone().add(new THREE.Vector3(0, 0, CLUSTER_OUTER)), 100));
    expect(shownClusters(near).length).toBeGreaterThanOrEqual(1);
    expect(shownClusters(near).length).toBeLessThan(LESSER_SUNS);
  });

  it('keeps a city light enough to draw thousands of', () => {
    expect(webCityGeometry(1).getAttribute('position').count / 3).toBeLessThan(1_600);
  });

  it('is what the catalogue’s Virga spheres are built as', () => {
    const { record } = virga();
    const model = buildHabitatModel({ type: 'virgaSphere', design: record }, 2500, 'kuiper-virga-spheres-0')!;
    expect(model.object.getObjectByName('city clusters')).toBeDefined();
    expect(model.object.getObjectByName('sun glows')).toBeDefined();
  });
});
