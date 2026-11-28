import * as THREE from 'three';
import { envelopeOver } from './habitats/excavation';
import { habitatMaterials } from './habitats/habitatMaterials';
import { NOISE_GLSL } from './habitats/landscape';
// The source map is 8,192 × 4,096 — 170 MB on the GPU with its mipmaps — so this is a 4,096-wide
// greyscale copy of it (Lanczos); the original stays alongside, unimported.
import earthCloudsUrl from '../../assets/cloudTextures/earth-clouds-4k.jpg';
import venusCloudsUrl from '../../assets/cloudTextures/venus-clouds.png';

/**
 * What a settled world wears over its surface map (planetTextures.ts), for the inspector and the map
 * alike: an **atmosphere**, glowing at the limb and thinning with height; a **cloud deck**, in the
 * patterns of its own weather (`cloudMaterial`); or, for a world too small
 * to hold air on its own, a **tent** over all of it — the tented asteroid's envelope — with its air
 * underneath.
 *
 * Built at the body's radius = 1, for the caller to scale (km in the inspector, AU on the map) and keep
 * in step with the body, calling `update` each frame.
 */
export interface WorldDressing {
  group: THREE.Group;
  /** How far out it reaches, in body radii — what a camera framing the body has to keep in view. */
  extent: number;
  /**
   * Drifts the clouds to `elapsedS`, and points the atmosphere's light at the Sun: `sunDirection` is
   * toward it, in world space. `camera` is what the atmosphere is seen from.
   */
  update(elapsedS: number, camera: THREE.Camera, sunDirection: THREE.Vector3): void;
  dispose(): void;
}

interface AtmosphereSpec {
  colour: number;
  /** Scale height, body radii — exaggerated several times over, so the thinning reads at the limb. */
  scaleHeight: number;
  /** Optical depth per body radius of air at the surface: how thick it looks for its height. */
  strength: number;
  /** Where the air stops, body radii above the surface. */
  top: number;
}

interface DressingSpec {
  atmosphere?: AtmosphereSpec;
  /**
   * The cloud deck: its height, body radii; its weather (see `cloudMaterial`); and the threshold its
   * noise field has to clear to be cloud — which sets how much of the sky is covered. Or, where it has
   * one, a map of the deck (see CloudMap) — the procedural weather then only sets how fast it drifts,
   * and stands in where there's no browser to load the map in.
   */
  clouds?: { height: number; weather: Weather; threshold: number; map?: CloudMap };
  /** A tent over the whole world, standing `rise` body radii above the ground, panelled at icosphere subdivision `detail`. */
  tent?: { rise: number; detail: number };
}

/**
 * Earth's real scale height is 8.5 km, 0.13% of its radius — a hair at the limb at any size the
 * inspector draws it. Earth's and Venus's are about five times that, which reads as the thin bright
 * band seen in photographs from orbit; everything else below is at its real proportions. Terraformed
 * Venus keeps a thicker, paler sky; the Moon's air is held under its tent, so its sky stops below the
 * tent.
 */
const DRESSINGS: Record<string, DressingSpec> = {
  earth: {
    atmosphere: { colour: 0x5c9cff, scaleHeight: 0.006, strength: 12, top: 0.036 },
    // 45% of the sky: measured on a CPU copy of the field, since the shader's hash is noise.ts's bit for bit.
    clouds: { height: 0.006, weather: 'systems', threshold: 0.448, map: { url: earthCloudsUrl, opacity: 'brightness' } },
  },
  venus: {
    atmosphere: { colour: 0x9cbcf0, scaleHeight: 0.009, strength: 16, top: 0.05 },
    // 58% of the sky, measured likewise.
    clouds: { height: 0.008, weather: 'bands', threshold: 0.431, map: { url: venusCloudsUrl, opacity: 'alpha' } },
  },
  // --- The rest, at their real proportions -----------------------------------------------------------
  // Scale height H is each atmosphere's own (RT/μg), as a fraction of the body's radius; the top is where
  // its visible haze gives out; strength is the vertical optical depth τ over H. Real proportions are
  // thin: a gas giant's visible air is a few tenths of a percent of its radius, a hairline at the limb.
  // Titan's is the exception, a haze a fifth of its radius deep and opaque enough to hide its surface.
  //
  // Terraformed Mars: N₂/O₂ at ~280 K under its 0.38 g gives H ≈ 21 km (today's CO₂ at 210 K, 11 km).
  // The setting keeps its highlands near-airless, so the column is thin — τ 0.04 against Earth's ~0.07 —
  // and dust keeps the sky paler than Earth's.
  //
  // Its weather is Earth's — the same systems, fronts and storm tracks — about one scale height up
  // (~20 km), and as cloudy as Earth: its seed draws a cloudier field, so its threshold is set to give
  // the same cover as Earth's 0.448, measured the same way on a CPU copy of the field.
  mars: {
    atmosphere: { colour: 0x9db7d6, scaleHeight: 21 / 3389.5, strength: 0.04 / (21 / 3389.5), top: 7 * (21 / 3389.5) },
    clouds: { height: 0.006, weather: 'systems', threshold: 0.464 },
  },
  // Jupiter: H 27 km; the haze above its cloud tops reaches a few hundred km. Pale tan.
  jupiter: { atmosphere: { colour: 0xd8c8a8, scaleHeight: 27 / 69911, strength: 0.04 / (27 / 69911), top: 10 * (27 / 69911) } },
  // Saturn: H 60 km — lower gravity, so twice Jupiter's in proportion — with a thicker haze. Butterscotch.
  saturn: { atmosphere: { colour: 0xe0cfa0, scaleHeight: 59.5 / 58232, strength: 0.06 / (59.5 / 58232), top: 10 * (59.5 / 58232) } },
  // Uranus: H 28 km, methane-cyan.
  uranus: { atmosphere: { colour: 0x9fd8e0, scaleHeight: 27.7 / 25362, strength: 0.05 / (27.7 / 25362), top: 10 * (27.7 / 25362) } },
  // Neptune: H 20 km, deeper blue.
  neptune: { atmosphere: { colour: 0x6f9cff, scaleHeight: 19.7 / 24622, strength: 0.05 / (19.7 / 24622), top: 10 * (19.7 / 24622) } },
  // Titan: the haze's scale height is ~50 km, and its detached layer tops out near 500 km — a fifth of
  // Titan's radius. τ ~5 at visible wavelengths, so from outside it's an orange ball and the surface
  // never shows.
  'moon-titan': { atmosphere: { colour: 0xd99a45, scaleHeight: 50 / 2574.7, strength: 5 / (50 / 2574.7), top: 500 / 2574.7 } },

  'moon-luna': {
    // Low for a tent over a whole world, so it's finely panelled — see envelopeOver.
    tent: { rise: 0.015, detail: 9 },
    // Under the membrane everywhere — its flat panels sag between their corners, and its pillars pull it
    // down to half its height — so the air never shows through it.
    atmosphere: { colour: 0x5c9cff, scaleHeight: 0.0015, strength: 14, top: 0.004 },
  },
};

/** How far a tent's cables stand proud of its membrane, body radii (excavation.ts's envelope cables, with room to spare). */
const TENT_CABLE_ALLOWANCE = 0.003;

/** Draw order for the dressing's transparent layers, so the glow always lands on top of the clouds and tent beneath it. */
const CLOUD_RENDER_ORDER = 600;
const TENT_RENDER_ORDER = 601;
const ATMOSPHERE_RENDER_ORDER = 602;

/**
 * The dressing for the body with this id, or undefined if it has none. `fog` is whether its materials
 * take part in the scene's fog (the map's doesn't touch planets).
 */
export function worldDressing(id: string, options: { fog: boolean }): WorldDressing | undefined {
  const spec = DRESSINGS[id];
  if (!spec) return undefined;
  const group = new THREE.Group();
  group.name = `${id} dressing`;
  const updates: ((elapsedS: number, camera: THREE.Camera, sunDirection: THREE.Vector3) => void)[] = [];
  let extent = 1;

  if (spec.clouds) {
    const { weather, map } = spec.clouds;
    const texture = map && cloudTexture(map);
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(1 + spec.clouds.height, 128, 64));
    mesh.name = 'clouds';
    mesh.renderOrder = CLOUD_RENDER_ORDER;
    if (map && texture) {
      mesh.material = mappedCloudMaterial(texture, map, options.fog);
      // The map drifts by turning the deck, as the procedural weather turns its field: Earth's east, Venus's west.
      const turn = weather === 'bands' ? 1 : -1;
      updates.push((elapsedS) => {
        mesh.rotation.y = turn * ((elapsedS * CLOUD_DRIFT[weather]) % (2 * Math.PI));
      });
    } else {
      const clouds = cloudMaterial(weather, spec.clouds.threshold, hashId(id), options.fog);
      mesh.material = clouds.material;
      updates.push((elapsedS) => clouds.update(elapsedS));
    }
    group.add(mesh);
    extent = Math.max(extent, 1 + spec.clouds.height);
  }

  if (spec.tent) {
    const { membrane, frame } = envelopeOver({ radiusAt: () => 1 }, spec.tent.rise, spec.tent.detail);
    const materials = habitatMaterials();
    for (const material of [materials.glass, materials.frame]) material.fog = options.fog;
    const tent = new THREE.Mesh(membrane, materials.glass);
    tent.name = 'tent membrane';
    tent.renderOrder = TENT_RENDER_ORDER;
    const cables = new THREE.Mesh(frame, materials.frame);
    cables.name = 'tent cables';
    group.add(tent, cables);
    // The membrane's highest corners, and the cables along them.
    extent = Math.max(extent, 1 + spec.tent.rise + TENT_CABLE_ALLOWANCE);
  }

  if (spec.atmosphere) {
    const atmosphere = atmosphereShell(spec.atmosphere, options.fog);
    group.add(atmosphere.mesh);
    updates.push((_elapsedS, camera, sunDirection) => atmosphere.update(camera, sunDirection));
    extent = Math.max(extent, 1 + spec.atmosphere.top);
  }

  return {
    group,
    extent,
    update(elapsedS, camera, sunDirection) {
      for (const update of updates) update(elapsedS, camera, sunDirection);
    },
    dispose() {
      group.traverse((node) => {
        if (!(node instanceof THREE.Mesh)) return;
        node.geometry.dispose();
        (node.material as THREE.Material).dispose();
      });
    },
  };
}

/** A small stable number from an id, to seed a world's weather. */
function hashId(id: string): number {
  let h = 0;
  for (const character of id) h = (Math.imul(h, 31) + (character.codePointAt(0) ?? 0)) >>> 0;
  return h;
}

/**
 * How a world's clouds are laid out:
 *  - 'systems': Earth's — weather systems. Large-scale noise decides where there's weather at all,
 *    and domain-warped fine noise, its swirls and fronts, fills it in, so the sky comes in patches:
 *    overcast over a quarter to a third of the world, nearly clear over another quarter. Latitude
 *    shapes it too: a band of cloud on the equator, the storm tracks at ±50°, and clearer skies over
 *    the desert belts at ±25°.
 *  - 'bands': Venus's — streaks drawn out along the lines of latitude, the noise stretched ~37× across
 *    them, and sheared with latitude so each streak runs diagonally away from the equator, mirrored
 *    north and south: the chevrons of its real cloud deck, which circulates as it does because the
 *    planet barely turns.
 */
type Weather = 'systems' | 'bands';

/**
 * A map of a world's cloud deck: equirectangular, north up, as SphereGeometry's UVs (and the surface
 * maps, planetTextures.ts) expect — and how it says where the cloud is: by its 'brightness', white cloud
 * on black sky (Earth's), or by its own 'alpha' (Venus's).
 */
interface CloudMap {
  url: string;
  opacity: 'brightness' | 'alpha';
}

/** Loaded once each and kept, as the surface maps are: shared by every deck built for its world, so it outlives them. */
const cloudTextures = new Map<string, THREE.Texture>();

/** The texture for a cloud map, or undefined outside a browser, where there's nothing to load an image with. */
function cloudTexture(map: CloudMap): THREE.Texture | undefined {
  if (typeof document === 'undefined') return undefined;
  let texture = cloudTextures.get(map.url);
  if (!texture) {
    texture = new THREE.TextureLoader().load(map.url, undefined, undefined, (error) => console.error(`Failed to load the cloud map ${map.url}:`, error));
    // A brightness map is opacity — linear data, not colour; an alpha map carries its colour in sRGB.
    if (map.opacity === 'alpha') texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 8;
    cloudTextures.set(map.url, texture);
  }
  return texture;
}

/**
 * A mapped cloud deck: white, lit by the Sun like the procedural one, its opacity read off the map —
 * through three.js's alphaMap, which reads a greyscale map's brightness, or its colour map's own alpha.
 */
function mappedCloudMaterial(texture: THREE.Texture, map: CloudMap, fog: boolean): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 1,
    metalness: 0,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog,
    opacity: CLOUD_OPACITY,
    ...(map.opacity === 'brightness' ? { alphaMap: texture } : { map: texture }),
  });
}

/** How fast each drifts, radians of longitude per second — fast enough to see move: Earth once round in 30 minutes, Venus's super-rotating deck in 15. */
const CLOUD_DRIFT: Record<Weather, number> = { systems: (2 * Math.PI) / 1800, bands: (2 * Math.PI) / 900 };
/** How opaque the thickest cloud is. */
const CLOUD_OPACITY = 0.9;

/**
 * A world's clouds: white, lit by the Sun like the ground beneath — so dark on the night side — and as
 * opaque as their weather (see Weather) says. The noise is three-dimensional, sampled at each point's
 * direction from the centre, so there's no seam and nothing crowds toward the poles; and it's worked
 * from the cloud deck's own vertices, radius ~1, which keeps it precise on the map's AU scale.
 */
function cloudMaterial(weather: Weather, threshold: number, seed: number, fog: boolean) {
  const uniforms = {
    uCloudTime: { value: 0 },
    uCloudThreshold: { value: threshold },
    uCloudSeed: { value: seed >>> 0 },
  };
  const material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCloudDirection;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvCloudDirection = normalize(position);');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vCloudDirection;\n${NOISE_GLSL}\n${PLANET_CLOUD_GLSL}`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>\n\tdiffuseColor.a *= ${weather === 'bands' ? 'bandClouds' : 'weatherSystems'}(normalize(vCloudDirection)) * ${CLOUD_OPACITY.toFixed(2)};`,
      );
  };
  material.customProgramCacheKey = () => `world-clouds-${weather}`;
  return {
    material,
    update(elapsedS: number) {
      uniforms.uCloudTime.value = (elapsedS * CLOUD_DRIFT[weather]) % (2 * Math.PI);
    },
  };
}

/**
 * The cloud fields. Value noise in three dimensions on the same integer hash as the land's (NOISE_GLSL's
 * landHash, noise.ts's `hash` bit for bit), so the thresholds above could be calibrated on the CPU.
 */
const PLANET_CLOUD_GLSL = /* glsl */ `
uniform float uCloudTime;
uniform float uCloudThreshold;
uniform uint uCloudSeed;

float cloudNoise(vec3 p, uint seed) {
  vec3 i = floor(p);
  vec3 f = p - i;
  f = f * f * (3.0 - 2.0 * f);
  uint x0 = uint(int(i.x));
  uint y0 = uint(int(i.y));
  uint z0 = uint(int(i.z));
  uint x1 = x0 + 1u;
  uint y1 = y0 + 1u;
  uint z1 = z0 + 1u;
  float near = mix(mix(landHash(x0, y0, z0, seed), landHash(x1, y0, z0, seed), f.x), mix(landHash(x0, y1, z0, seed), landHash(x1, y1, z0, seed), f.x), f.y);
  float far = mix(mix(landHash(x0, y0, z1, seed), landHash(x1, y0, z1, seed), f.x), mix(landHash(x0, y1, z1, seed), landHash(x1, y1, z1, seed), f.x), f.y);
  return mix(near, far, f.z);
}

float cloudFbm(vec3 p, uint seed, int octaves) {
  float sum = 0.0;
  float weight = 0.5;
  float total = 0.0;
  float frequency = 1.0;
  for (int octave = 0; octave < 6; octave++) {
    if (octave >= octaves) break;
    sum += weight * cloudNoise(p * frequency, seed + uint(octave) * 31u);
    total += weight;
    weight *= 0.5;
    frequency *= 2.0;
  }
  return sum / total;
}

float belt(float x, float width) {
  return exp(-(x / width) * (x / width));
}

/** Earth: weather systems, drifting east. */
float weatherSystems(vec3 direction) {
  float c = cos(uCloudTime);
  float s = sin(uCloudTime);
  vec3 d = vec3(c * direction.x + s * direction.z, direction.y, -s * direction.x + c * direction.z);
  float latitude = d.y;
  float systems = cloudFbm(d * 1.8 + vec3(3.1, 0.0, 0.0), uCloudSeed + 11u, 3);
  float belts = 0.12 * belt(latitude, 0.15) + 0.1 * belt(abs(latitude) - 0.77, 0.15) - 0.12 * belt(abs(latitude) - 0.42, 0.13);
  vec3 q = d * 7.0;
  vec3 warp = vec3(
    cloudFbm(q + vec3(1.7, 9.2, 0.0), uCloudSeed + 3u, 3),
    cloudFbm(q + vec3(8.3, 2.8, 4.1), uCloudSeed + 5u, 3),
    cloudFbm(q + vec3(5.5, 1.3, 7.7), uCloudSeed + 7u, 3)
  ) - 0.5;
  float detail = cloudFbm(q + warp * 1.8, uCloudSeed, 5);
  return smoothstep(uCloudThreshold, uCloudThreshold + 0.08, 0.5 * detail + 0.5 * (systems + belts));
}

/** Venus: streaks along the latitudes, sheared into chevrons either side of the equator, super-rotating. */
float bandClouds(vec3 direction) {
  float latitude = asin(clamp(direction.y, -1.0, 1.0));
  float longitude = atan(direction.z, direction.x) + 1.3 * abs(latitude) + uCloudTime;
  vec3 p = vec3(cos(longitude) * 0.8, sin(longitude) * 0.8, latitude * 30.0);
  float warp = cloudFbm(vec3(p.x * 2.0 + 4.2, p.y * 2.0, p.z * 0.3), uCloudSeed + 9u, 2) - 0.5;
  float n = cloudFbm(p + vec3(0.0, 0.0, warp * 4.0), uCloudSeed, 5);
  return smoothstep(uCloudThreshold, uCloudThreshold + 0.1, n);
}
`;

/** Ray-march samples through the air, per pixel — enough to step through Titan's haze, ten scale heights deep, without banding. */
const ATMOSPHERE_SAMPLES = 24;

/**
 * The atmosphere: a shell at its top, drawing — for each pixel — what the air along its line of sight,
 * from where it enters the shell to where it leaves it or meets the ground, does to the view. The air
 * thins exponentially with height (`scaleHeight`). It **dims** whatever is behind it by its whole
 * optical depth, lit or not; and it **glows** with the sunlight it scatters toward the eye, each sample
 * lit by the Sun as the ground beneath it is, fading through twilight across the terminator, so the sky
 * shines on the day side only. Seen at the limb a line of sight grazes through the most air, so it's
 * brightest there and thins visibly outward; over the disc it's a faint haze deepening toward the edge —
 * or, for one as thick as Titan's, a veil the ground never shows through.
 *
 * Everything is worked out in the body's own frame, radius 1 — the camera and the Sun handed in by
 * `update`, converted on the CPU — rather than in world space: on the map, world space is AU from the
 * Sun, where 32-bit floats can't resolve the few kilometres the air thins over.
 *
 * Drawn from whichever side of the shell faces the camera: its near side from outside, its far side
 * from within.
 */
function atmosphereShell(spec: AtmosphereSpec, fog: boolean) {
  const uniforms = {
    uAtmosColour: { value: new THREE.Color(spec.colour) },
    uScaleHeight: { value: spec.scaleHeight },
    uStrength: { value: spec.strength },
    uTop: { value: spec.top },
    uCameraLocal: { value: new THREE.Vector3(0, 0, 10) },
    uSunLocal: { value: new THREE.Vector3(1, 0, 0) },
  };
  // Premultiplied: the air's own light added, and whatever's behind it dimmed by what it lets through.
  const material = new THREE.MeshBasicMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    fog,
  });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vAtmosLocal;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvAtmosLocal = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${ATMOSPHERE_GLSL}`)
      .replace('#include <opaque_fragment>', 'gl_FragColor = atmosphereGlow();');
  };
  material.customProgramCacheKey = () => 'world-atmosphere';
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1 + spec.top, 96, 48), material);
  mesh.name = 'atmosphere';
  mesh.renderOrder = ATMOSPHERE_RENDER_ORDER;
  const inverse = new THREE.Matrix4();
  return {
    mesh,
    update(camera: THREE.Camera, sunDirection: THREE.Vector3) {
      mesh.updateWorldMatrix(true, false);
      inverse.copy(mesh.matrixWorld).invert();
      uniforms.uCameraLocal.value.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(inverse);
      uniforms.uSunLocal.value.copy(sunDirection).transformDirection(inverse);
    },
  };
}

const ATMOSPHERE_GLSL = /* glsl */ `
uniform vec3 uAtmosColour;
uniform float uScaleHeight;
uniform float uStrength;
uniform float uTop;
uniform vec3 uCameraLocal;
uniform vec3 uSunLocal;
varying vec3 vAtmosLocal;

vec4 atmosphereGlow() {
  vec3 origin = uCameraLocal;
  vec3 ray = normalize(vAtmosLocal - origin);
  float outer = 1.0 + uTop;
  // One side of the shell only: the near side from outside it, the far side from inside.
  bool inside = dot(origin, origin) < outer * outer;
  if (inside == gl_FrontFacing) discard;
  float b = dot(origin, ray);
  float shell = b * b - (dot(origin, origin) - outer * outer);
  if (shell <= 0.0) discard;
  float enter = max(-b - sqrt(shell), 0.0);
  float leave = -b + sqrt(shell);
  float ground = b * b - (dot(origin, origin) - 1.0);
  if (ground > 0.0) {
    float hit = -b - sqrt(ground);
    if (hit > 0.0) leave = min(leave, hit);
  }
  float step = (leave - enter) / float(${ATMOSPHERE_SAMPLES});
  float column = 0.0;
  float lit = 0.0;
  for (int i = 0; i < ${ATMOSPHERE_SAMPLES}; i++) {
    vec3 p = origin + ray * (enter + (float(i) + 0.5) * step);
    float r = length(p);
    float density = exp(-max(r - 1.0, 0.0) / uScaleHeight) * step;
    column += density;
    lit += density * smoothstep(-0.18, 0.25, dot(p / r, uSunLocal));
  }
  // What it blocks, lit or not; and of that, the share the Sun lights, which it sends back as glow.
  float opacity = 1.0 - exp(-uStrength * column);
  float daylight = column > 0.0 ? lit / column : 0.0;
  return vec4(uAtmosColour * opacity * daylight, opacity);
}
`;
