import * as THREE from 'three';
import { withHullDetail, withSkyClouds } from './hullDetail';
import { hash } from './noise';

// ---------------------------------------------------------------------------
// Materials
// ---------------------------------------------------------------------------

/** The palette every habitat model draws from, so a torus's hull and an O'Neill's read as the same engineering. Each model gets its own instances, disposed with it. */
export interface HabitatMaterials {
  /** Opaque shielded hull — vertex-coloured by hullPlating, its finer panels, conduits and lights painted over that (hullDetail.ts); double-sided so its inside reads through windows. */
  hull: THREE.MeshStandardMaterial;
  /** Trusses, spokes, hoops, mullions. */
  frame: THREE.MeshStandardMaterial;
  glass: THREE.MeshStandardMaterial;
  mirror: THREE.MeshStandardMaterial;
  mirrorBack: THREE.MeshStandardMaterial;
  /** Dark, matte heat radiators. */
  radiator: THREE.MeshStandardMaterial;
  /** A ring of mirror panels (a cone, a lampshade) — flat-shaded so it reads as facets, not a smooth cone. */
  facetMirror: THREE.MeshStandardMaterial;
  /** Photovoltaic panels: deep blue, glassy. */
  solarPanel: THREE.MeshStandardMaterial;
  /** Tanks, pressurised modules and dishes on a rock's surface: insulated, off-white. Double-sided, for a dish's back. */
  tank: THREE.MeshStandardMaterial;
  /** Industrial radiators run hot enough to glow: a dull red, by their own light (MINING_RADIATOR_K). Double-sided, as all radiators. */
  hotRadiator: THREE.MeshStandardMaterial;
  /** Agricultural modules: glazed and lit from within, glowing green. */
  greenhouse: THREE.MeshStandardMaterial;
  /** An artificial sky, clouds and all: the underside of a stacked deck — the lit ceiling of the level below, which is where that level's daylight comes from — or the inside of a habitat's end caps. */
  artificialSky: THREE.MeshStandardMaterial;
}

/**
 * How a habitat's structure looks, from what it's built of — the hull skin and the frame (trusses,
 * hoops, spokes). Glass, mirrors and land don't change with it.
 */
export interface StructuralFinish {
  hull: SurfaceFinish;
  frame: SurfaceFinish;
}

interface SurfaceFinish {
  color: number;
  roughness: number;
  metalness: number;
  envMapIntensity: number;
}

/**
 * One finish per structural material the sim names (see STRUCTURAL_MATERIAL, the terrarium's raw
 * rock, and the authored megastructures' exotic tiers), chosen so the four common ones are told
 * apart at a glance:
 *  - **Maraging steel**: bright brushed steel — the original look.
 *  - **Basalt fiber**: basalt-fibre composite is a warm bronze-brown with a faint sheen.
 *  - **Carbon fiber**: dark charcoal, glossier than either, catching the light as a sheen rather
 *    than a surface colour.
 *  - **PBO fiber**: the fibre's own golden yellow, brighter and more saturated than basalt's bronze.
 *  - **Carbon nanotube / graphene**: darker still; nanotube with a cool tint, graphene a polished
 *    gunmetal.
 *  - **Raw Fe-Ni / raw silicate rock** (a terrarium's unprocessed host): rough, unpolished.
 */
const FINISHES = {
  steel: {
    hull: { color: 0xc3c7cf, roughness: 0.55, metalness: 0.35, envMapIntensity: 0.8 },
    frame: { color: 0x8e949e, roughness: 0.4, metalness: 0.7, envMapIntensity: 1 },
  },
  basaltFiber: {
    hull: { color: 0xa88a62, roughness: 0.6, metalness: 0.15, envMapIntensity: 0.6 },
    frame: { color: 0x75603f, roughness: 0.5, metalness: 0.3, envMapIntensity: 0.8 },
  },
  carbonFiber: {
    hull: { color: 0x4a4e55, roughness: 0.3, metalness: 0.25, envMapIntensity: 1.3 },
    frame: { color: 0x2e3137, roughness: 0.35, metalness: 0.4, envMapIntensity: 1.2 },
  },
  pboFiber: {
    hull: { color: 0xc9a43c, roughness: 0.45, metalness: 0.1, envMapIntensity: 0.9 },
    frame: { color: 0x8f7428, roughness: 0.45, metalness: 0.2, envMapIntensity: 0.9 },
  },
  carbonNanotube: {
    hull: { color: 0x3c4350, roughness: 0.25, metalness: 0.45, envMapIntensity: 1.4 },
    frame: { color: 0x262b34, roughness: 0.3, metalness: 0.5, envMapIntensity: 1.3 },
  },
  graphene: {
    hull: { color: 0x5a6069, roughness: 0.18, metalness: 0.75, envMapIntensity: 1.5 },
    frame: { color: 0x3b4048, roughness: 0.22, metalness: 0.85, envMapIntensity: 1.4 },
  },
  rawIron: {
    hull: { color: 0x9a948a, roughness: 0.85, metalness: 0.5, envMapIntensity: 0.5 },
    frame: { color: 0x7a756d, roughness: 0.7, metalness: 0.6, envMapIntensity: 0.6 },
  },
  rawRock: {
    hull: { color: 0x7d7568, roughness: 0.95, metalness: 0, envMapIntensity: 0.3 },
    frame: { color: 0x8e949e, roughness: 0.4, metalness: 0.7, envMapIntensity: 1 },
  },
} satisfies Record<string, StructuralFinish>;

/**
 * The finish for a design's `structuralMaterial` — a display name, not a code, so matched by keyword
 * (most specific first). Anything unrecognised, or absent, gets steel.
 */
export function structuralFinish(material: string | undefined): StructuralFinish {
  const name = material?.toLowerCase() ?? '';
  if (name.includes('silicate') || name.includes('rock')) return FINISHES.rawRock;
  if (name.startsWith('raw')) return FINISHES.rawIron;
  if (name.includes('graphene')) return FINISHES.graphene;
  if (name.includes('nanotube')) return FINISHES.carbonNanotube;
  if (name.includes('carbon')) return FINISHES.carbonFiber;
  if (name.includes('basalt')) return FINISHES.basaltFiber;
  if (name.includes('pbo')) return FINISHES.pboFiber;
  return FINISHES.steel;
}

export function habitatMaterials(finish: StructuralFinish = FINISHES.steel): HabitatMaterials {
  const env = habitatEnvironmentMap();
  return {
    hull: withHullDetail(new THREE.MeshStandardMaterial({ ...finish.hull, vertexColors: true, side: THREE.DoubleSide, envMap: env })),
    frame: new THREE.MeshStandardMaterial({ ...finish.frame, envMap: env }),
    glass: new THREE.MeshStandardMaterial({
      color: 0xb4d6f2,
      roughness: 0.04,
      metalness: 0.1,
      transparent: true,
      opacity: 0.16,
      depthWrite: false,
      side: THREE.DoubleSide,
      envMap: env,
      envMapIntensity: 2.5,
    }),
    mirror: new THREE.MeshStandardMaterial({ color: 0xe9eef6, roughness: 0.07, metalness: 1, envMap: env, side: THREE.DoubleSide }),
    mirrorBack: new THREE.MeshStandardMaterial({ color: 0x30343c, roughness: 0.8, metalness: 0.2 }),
    // Double-sided: a flat radiator radiates from both faces, and both are seen.
    radiator: new THREE.MeshStandardMaterial({
      color: 0x3a3f47,
      roughness: 0.6,
      metalness: 0.3,
      envMap: env,
      envMapIntensity: 0.5,
      side: THREE.DoubleSide,
    }),
    hotRadiator: new THREE.MeshStandardMaterial({
      color: 0x2b2522,
      emissive: blackbodyColour(MINING_RADIATOR_K),
      emissiveIntensity: 0.85,
      roughness: 0.6,
      metalness: 0.3,
      side: THREE.DoubleSide,
    }),
    solarPanel: new THREE.MeshStandardMaterial({ color: 0x1d2f5c, roughness: 0.18, metalness: 0.5, envMap: env, envMapIntensity: 1.2, side: THREE.DoubleSide }),
    tank: new THREE.MeshStandardMaterial({ color: 0xd8d3c6, roughness: 0.55, metalness: 0.1, envMap: env, envMapIntensity: 0.6, side: THREE.DoubleSide }),
    facetMirror: new THREE.MeshStandardMaterial({
      color: 0xdfe6f0,
      roughness: 0.1,
      metalness: 1,
      envMap: env,
      side: THREE.DoubleSide,
      flatShading: true,
    }),
    artificialSky: Object.assign(
      withSkyClouds(new THREE.MeshStandardMaterial({ color: 0x9fcbee, emissive: 0x5d9ad4, emissiveIntensity: 0.65, roughness: 0.9, metalness: 0 })),
      { name: 'artificial sky' },
    ),
    greenhouse: new THREE.MeshStandardMaterial({
      color: 0xb3dc98,
      emissive: 0x3f7a2c,
      emissiveIntensity: 0.7,
      roughness: 0.25,
      metalness: 0.1,
      envMap: env,
    }),
  };
}

/**
 * The temperature an industrial plant's radiators run at, K — past the Draper point, so they glow red
 * (notes/types.md: a mining site's radiators are "distinguished by their red-hot blackbody glow").
 * Hot radiators are small radiators: an ore smelter's heat comes off it hot, and is cheapest shed hot.
 */
export const MINING_RADIATOR_K = 950;

/**
 * The colour of a blackbody at `temperatureK`, as a linear-light colour at unit peak — Tanner Helland's
 * fit to the CIE blackbody locus, good from 1,000 K to 40,000 K and serviceable just below it.
 */
export function blackbodyColour(temperatureK: number): THREE.Color {
  const t = temperatureK / 100;
  const red = t <= 66 ? 255 : 329.698727446 * (t - 60) ** -0.1332047592;
  const green = t <= 66 ? 99.4708025861 * Math.log(t) - 161.1195681661 : 288.1221695283 * (t - 60) ** -0.0755148492;
  const blue = t >= 66 ? 255 : t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
  const clamp = (value: number) => THREE.MathUtils.clamp(value, 0, 255) / 255;
  return new THREE.Color().setRGB(clamp(red), clamp(green), clamp(blue), THREE.SRGBColorSpace);
}

// ---------------------------------------------------------------------------
// Environment
// ---------------------------------------------------------------------------

/** Same direction as both viewers' key light (InspectorScene's keyLight, SelectedBodySphere's KEY_LIGHT_DIRECTION) — the sun the reflections show has to be where the shading says it is. */
export const SUN_DIRECTION = new THREE.Vector3(3, 2, 4).normalize();
const FILL_DIRECTION = new THREE.Vector3(-4, -1, -2).normalize();

const ENVIRONMENT_WIDTH = 256;
const ENVIRONMENT_HEIGHT = 128;

let environmentMap: THREE.DataTexture | undefined;

/**
 * What a habitat's metal and glass reflect: black space, a scatter of stars, the Sun (matching the
 * key light), and a faint blue glow on the fill side. Without one, a metallic MeshStandardMaterial
 * has nothing to reflect and renders as a flat black disc — which is what a real mirror in space
 * does at most angles, but not what makes a model legible.
 *
 * An HDR equirectangular DataTexture: the renderer turns it into the prefiltered form standard
 * materials need on first use, per renderer, so one texture serves both viewers. Built once, lazily
 * (it needs no renderer), and never disposed.
 */
export function habitatEnvironmentMap(): THREE.Texture {
  if (environmentMap) return environmentMap;
  const data = new Uint16Array(ENVIRONMENT_WIDTH * ENVIRONMENT_HEIGHT * 4);
  const direction = new THREE.Vector3();
  for (let row = 0; row < ENVIRONMENT_HEIGHT; row++) {
    // Three's equirect lookup: v = asin(y)/π + 0.5, u = atan2(z, x)/2π + 0.5; DataTexture row 0 is v = 0.
    const latitude = ((row + 0.5) / ENVIRONMENT_HEIGHT - 0.5) * Math.PI;
    for (let column = 0; column < ENVIRONMENT_WIDTH; column++) {
      const longitude = ((column + 0.5) / ENVIRONMENT_WIDTH - 0.5) * 2 * Math.PI;
      direction.set(Math.cos(latitude) * Math.cos(longitude), Math.sin(latitude), Math.cos(latitude) * Math.sin(longitude));
      const sun = Math.max(direction.dot(SUN_DIRECTION), 0);
      const fill = Math.max(direction.dot(FILL_DIRECTION), 0);
      const sunCore = 60 * sun ** 4000;
      const sunHalo = 0.5 * sun ** 12;
      const fillGlow = 0.12 * fill ** 3;
      const starSeed = hash(row, column, 7);
      const star = starSeed > 0.994 ? 0.4 + 3 * hash(row, column, 11) ** 3 : 0;
      const index = (row * ENVIRONMENT_WIDTH + column) * 4;
      data[index] = THREE.DataUtils.toHalfFloat(0.012 + sunCore + sunHalo + fillGlow * 0.6 + star);
      data[index + 1] = THREE.DataUtils.toHalfFloat(0.014 + sunCore + sunHalo * 0.95 + fillGlow * 0.75 + star);
      data[index + 2] = THREE.DataUtils.toHalfFloat(0.022 + sunCore + sunHalo * 0.85 + fillGlow + star);
      data[index + 3] = THREE.DataUtils.toHalfFloat(1);
    }
  }
  environmentMap = new THREE.DataTexture(data, ENVIRONMENT_WIDTH, ENVIRONMENT_HEIGHT, THREE.RGBAFormat, THREE.HalfFloatType);
  environmentMap.mapping = THREE.EquirectangularReflectionMapping;
  environmentMap.magFilter = THREE.LinearFilter;
  environmentMap.minFilter = THREE.LinearFilter;
  environmentMap.needsUpdate = true;
  return environmentMap;
}
