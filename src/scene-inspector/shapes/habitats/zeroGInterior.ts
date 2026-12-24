import * as THREE from 'three';
import type { LandBiome } from './landscape';
import {
  gardenGeometry,
  instanced,
  LIGHT_SOURCES,
  pick,
  seeded,
  withInterior,
  type ClimateLook,
  type LayoutKit,
  type LightSource,
  type Placement,
  type ZeroGUniforms,
} from './zeroGCommon';
import { GARDEN_GREENS, LAYOUT_BUILDERS, waterMaterial, type ZeroGLayout } from './zeroGLayouts';

/**
 * The inside of a weightless habitat — a Millennial Sphere's — rolled per sphere from three things:
 *
 * - its **layout** (zeroGLayouts.ts): how the city is built in three dimensions, eight ways — with the
 *   odds leaning by how crowded the sphere is: a small, volume-bound sphere toward froth and Savage's
 *   fractal, a vast heat-bound one, mostly empty air, toward swarms, reefs and cities on its walls;
 * - its **light source**: a sun at the core, light piped in at the poles, glowing walls, or a light tube
 *   down the axis. With nothing to fall toward, the light is what "up" is: everything's lit brightest
 *   on the side facing it (see withInterior);
 * - its **climate** (CLIMATES): the light's colour and strength, the haze in the air, how green and how
 *   watery it is, the colours it's built in, and the land painted on any surface of city.
 *
 * Shared by them all: the **haze** — the air between the camera and anything inside, thickening with
 * how much of it there is to look through, so a big sphere's far side fades into its sky — and
 * floating **gardens** and **water globes** in the layout's open air.
 */

export interface Climate extends ClimateLook {
  light: number;
  lightColour: number;
  ambient: number;
  hazeColour: number;
  /** Haze per sphere radius, at least; and the distance it takes to thicken by one more, km — so a giant sphere is hazier than a small one. */
  hazeBase: number;
  hazeKm: number;
  windowLit: number;
  windowColour: number;
}

export const ZERO_G_CLIMATES = ['clear', 'misty', 'jungle', 'aquatic', 'night', 'arctic'] as const;
export type ZeroGClimate = (typeof ZERO_G_CLIMATES)[number];

const biome = (name: LandBiome) => name;

export const CLIMATES: Record<ZeroGClimate, Climate> = {
  clear: {
    light: 0.9, lightColour: 0xfff1d6, ambient: 0.15, hazeColour: 0xcfe3f5, hazeBase: 0.15, hazeKm: 500,
    windowLit: 0.35, windowColour: 0xffe2a8, gardens: 1, water: 0.3,
    modules: [0xd9d4c7, 0xc9c2b2, 0xe6e1d3, 0xb8b3a6, 0xcfc8b8], membranes: [0xe8eef2, 0xdfe8ee, 0xf0ece2, 0xd2dde6],
    biome: biome('temperate'),
  },
  misty: {
    light: 0.7, lightColour: 0xe8f0ff, ambient: 0.25, hazeColour: 0xc4d2e0, hazeBase: 1.2, hazeKm: 20,
    windowLit: 0.45, windowColour: 0xffe8c0, gardens: 1, water: 0.4,
    modules: [0xb9c0c8, 0xa9b2bc, 0xc8cdd2, 0x9aa4ae], membranes: [0xd6dee6, 0xc9d3dd, 0xe2e8ee],
    biome: biome('boreal'),
  },
  jungle: {
    light: 0.85, lightColour: 0xfff0c0, ambient: 0.2, hazeColour: 0xb8d9a8, hazeBase: 0.5, hazeKm: 60,
    windowLit: 0.3, windowColour: 0xffe0a0, gardens: 3.5, water: 0.5,
    modules: [0xc8cfae, 0xb4bf98, 0xd6d8bc, 0xa2b08a], membranes: [0xd9ecc8, 0xc6e2b4, 0xe4f0d4],
    biome: biome('tropical'),
  },
  aquatic: {
    light: 0.8, lightColour: 0xd8f4ff, ambient: 0.2, hazeColour: 0x9fd0e0, hazeBase: 0.6, hazeKm: 80,
    windowLit: 0.35, windowColour: 0xd8f0ff, gardens: 0.6, water: 1,
    modules: [0xe4eef0, 0xc8e0e4, 0xd6e8ea, 0xb4d4da], membranes: [0xcfeef4, 0xbfe6ee, 0xe0f6fa],
    biome: biome('archipelago'),
  },
  night: {
    light: 0.18, lightColour: 0x7a86c0, ambient: 0.05, hazeColour: 0x1a2238, hazeBase: 0.3, hazeKm: 200,
    windowLit: 0.75, windowColour: 0xffc070, gardens: 0.7, water: 0.3,
    modules: [0x8a8f9a, 0x7a808c, 0x9a9ea8, 0x6c727e], membranes: [0x9aa2b4, 0x8a92a6, 0xa8aec0],
    biome: biome('temperate'),
  },
  arctic: {
    light: 0.9, lightColour: 0xe0f0ff, ambient: 0.22, hazeColour: 0xe6f2fa, hazeBase: 0.5, hazeKm: 100,
    windowLit: 0.3, windowColour: 0xfff4e0, gardens: 0.5, water: 0.2,
    modules: [0xf0f4f6, 0xe2eaee, 0xd4e0e8, 0xf6f6f2], membranes: [0xeef6fa, 0xe0eef6, 0xf8fbfc],
    biome: biome('boreal'),
  },
};

export const ZERO_G_CLIMATE_LABEL: Record<ZeroGClimate, string> = {
  clear: 'Clear',
  misty: 'Misty',
  jungle: 'Jungle',
  aquatic: 'Aquatic',
  night: 'Night city',
  arctic: 'Arctic',
};

export const LIGHT_SOURCE_LABEL: Record<LightSource, string> = {
  core: 'Core sun',
  poles: 'Polar light',
  walls: 'Glowing walls',
  axis: 'Light tube',
};

/** What a sphere rolled. */
export interface ZeroGRolls {
  layout: ZeroGLayout;
  climate: ZeroGClimate;
  light: LightSource;
}

/**
 * How crowded a sphere is, 0 (a giant's interior, mostly air) to 1 (a small sphere's, a seventh or more
 * of it built) — from the share of its volume its city fills, on a log scale.
 */
export function crowding(volume: number): number {
  const share = volume / ((4 / 3) * Math.PI);
  return THREE.MathUtils.clamp((Math.log10(Math.max(share, 1e-12)) + 4) / 3, 0, 1);
}

/** The odds of each layout, leaning with crowding. */
function layoutWeights(crowd: number): Record<ZeroGLayout, number> {
  return {
    froth: 0.6 + 1.4 * crowd,
    lanternSwarm: 1.4 - 0.8 * crowd,
    insideOut: 1.2 - 0.4 * crowd,
    onion: 1,
    reef: 1,
    spindle: 0.9,
    web: 0.8,
    savage: 0.6 + 0.8 * crowd,
  };
}

function weightedPick<T extends string>(weights: Record<T, number>, roll: number): T {
  const entries = Object.entries(weights) as [T, number][];
  let left = roll * entries.reduce((sum, [, weight]) => sum + weight, 0);
  for (const [key, weight] of entries) {
    left -= weight;
    if (left < 0) return key;
  }
  return entries[entries.length - 1][0];
}

/**
 * The sphere's rolls. The light suits the layout: a spindle is built round its light tube; a city on
 * the walls can't be lit by them.
 */
export function rollZeroG(seed: number, volume: number): ZeroGRolls {
  const layout = weightedPick(layoutWeights(crowding(volume)), seeded(seed, 301));
  const climate = weightedPick({ clear: 1.4, misty: 1, jungle: 1, aquatic: 0.9, night: 0.8, arctic: 0.7 } as Record<ZeroGClimate, number>, seeded(seed, 302));
  const lightWeights: Record<LightSource, number> =
    layout === 'spindle' ? { core: 0, poles: 0, walls: 0, axis: 1 } : layout === 'insideOut' ? { core: 0.6, poles: 0.4, walls: 0, axis: 0 } : { core: 0.5, poles: 0.3, walls: 0.2, axis: 0 };
  return { layout, climate, light: weightedPick(lightWeights, seeded(seed, 303)) };
}

/** How many floating gardens a climate of `gardens` 1 has. */
const GARDENS = 36;
/** A garden's and a globe's size, sphere radii. */
const GARDEN_RADIUS = 0.022;
const GLOBE_RADIUS = 0.05;
/** The core sun's radius, and its halo's, sphere radii. */
const SUN_RADIUS = 0.04;
const SUN_HALO = 0.1;

export interface ZeroGInterior {
  group: THREE.Group;
  rolls: ZeroGRolls;
  update(camera: THREE.Vector3 | undefined, elapsedS: number): void;
}

/**
 * A sphere's interior: rolled, built, and kept in step with the camera (for the haze) and the time (for
 * drift). `frame` is the habitat's structural material; `envMap` its reflections.
 */
export function buildZeroGInterior(options: {
  seed: number;
  radiusM: number;
  population: number;
  volume: number;
  frame: THREE.MeshStandardMaterial;
  envMap: THREE.Texture | null;
  rolls?: Partial<ZeroGRolls>;
}): ZeroGInterior {
  const { seed, radiusM, population, volume, frame, envMap } = options;
  const rolls = { ...rollZeroG(seed, volume), ...options.rolls };
  const climate = CLIMATES[rolls.climate];
  const uniforms: ZeroGUniforms = {
    uZgCamera: { value: new THREE.Vector3(0, 0, 10) },
    uZgTime: { value: 0 },
    uZgLightKind: { value: LIGHT_SOURCES.indexOf(rolls.light) },
    uZgLightColour: { value: new THREE.Color(climate.lightColour) },
    uZgLight: { value: climate.light },
    uZgAmbient: { value: climate.ambient },
    uZgHazeColour: { value: new THREE.Color(climate.hazeColour) },
    uZgHaze: { value: Math.min(6, climate.hazeBase + radiusM / 1000 / climate.hazeKm) },
    uZgWindowColour: { value: new THREE.Color(climate.windowColour) },
    uZgWindowLit: { value: climate.windowLit },
    uZgMetresPerUnit: { value: radiusM },
  };
  const kit: LayoutKit = { seed, radiusM, population, volume, uniforms, climate, light: rolls.light, frame, envMap };
  const layout = LAYOUT_BUILDERS[rolls.layout](kit);
  const group = new THREE.Group();
  group.name = 'zero-g interior';
  group.add(layout.group, ...lightFixtures(rolls.light, climate));

  // Floating gardens and water globes, in the layout's open air.
  const random = (...n: number[]) => seeded(seed, 401, ...n);
  if (layout.spots.length > 0) {
    const gardens: Placement[] = Array.from({ length: Math.round(GARDENS * climate.gardens) }, (_, k) => ({
      position: pick(layout.spots, random(1, k)).clone().addScaledVector(new THREE.Vector3(random(2, k) - 0.5, random(3, k) - 0.5, random(4, k) - 0.5), 0.06),
      quaternion: new THREE.Quaternion().setFromEuler(new THREE.Euler(random(5, k) * 6.28, random(6, k) * 6.28, 0)),
      scale: GARDEN_RADIUS * (0.6 + 0.8 * random(7, k)),
      colour: pick(GARDEN_GREENS, random(8, k)),
    }));
    if (gardens.length > 0) group.add(instanced('zero-g gardens', gardenGeometry(seed), withInterior(new THREE.MeshStandardMaterial({ roughness: 0.9, flatShading: true }), uniforms), gardens));
    const globes: Placement[] = Array.from({ length: Math.round(8 * climate.water * random(9)) }, (_, k) => ({
      position: pick(layout.spots, random(10, k)).clone(),
      scale: GLOBE_RADIUS * (0.5 + random(11, k)),
    }));
    if (globes.length > 0) group.add(instanced('water globes', new THREE.IcosahedronGeometry(1, 3), waterMaterial(kit), globes));
  }
  // An open middle not already lit by a sun there gets a centrepiece: a forest, or a lake, afloat.
  if (layout.openCore && rolls.light !== 'core') {
    const lake = random(20) < 0.3 + 0.5 * climate.water;
    const material = lake ? waterMaterial(kit) : withInterior(new THREE.MeshStandardMaterial({ color: GARDEN_GREENS[2], roughness: 0.9, flatShading: true }), uniforms);
    const centre = new THREE.Mesh(lake ? new THREE.IcosahedronGeometry(1, 4) : gardenGeometry(seed + 1), material);
    centre.scale.setScalar(0.1 + 0.06 * random(21));
    centre.name = lake ? 'central lake' : 'central forest';
    group.add(centre);
  }

  return {
    group,
    rolls,
    update(camera, elapsedS) {
      if (camera) uniforms.uZgCamera.value.copy(camera);
      uniforms.uZgTime.value = elapsedS;
    },
  };
}

/** What the light comes from: a sun with a halo at the core; discs of light at the poles; a glow over the walls; or a light tube on the axis. */
function lightFixtures(light: LightSource, climate: Climate): THREE.Object3D[] {
  const colour = new THREE.Color(climate.lightColour).multiplyScalar(0.6 + 0.6 * climate.light);
  const glowing = (opacity: number, side: THREE.Side = THREE.FrontSide) =>
    new THREE.MeshBasicMaterial({ color: colour, transparent: opacity < 1, opacity, side, depthWrite: opacity >= 1, blending: opacity < 1 ? THREE.AdditiveBlending : THREE.NormalBlending });
  const named = (mesh: THREE.Mesh, name: string) => Object.assign(mesh, { name });
  switch (light) {
    case 'core':
      return [named(new THREE.Mesh(new THREE.IcosahedronGeometry(SUN_RADIUS, 3), glowing(1)), 'core sun'), named(new THREE.Mesh(new THREE.IcosahedronGeometry(SUN_HALO, 3), glowing(0.25)), 'core sun halo')];
    case 'poles':
      return [1, -1].map((end) => {
        const disc = new THREE.Mesh(new THREE.CircleGeometry(0.28, 48), glowing(0.9, THREE.DoubleSide));
        disc.rotation.x = Math.PI / 2;
        disc.position.y = end * Math.sqrt(1 - 0.28 ** 2) * 0.99;
        return named(disc, 'polar light');
      });
    case 'walls':
      return [named(new THREE.Mesh(new THREE.IcosahedronGeometry(0.985, 4), glowing(0.18, THREE.BackSide)), 'glowing walls')];
    case 'axis':
      return [named(new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 1.94, 16, 1, true), glowing(1)), 'light tube')];
  }
}
