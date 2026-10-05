import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { MOON_BRAIN_FOUNTAINS, MOON_BRAIN_STREAMS_PER_FOUNTAIN } from '../../../data/habitatCatalog';
import type { ComputroniumDesign } from '../../../data/habitatDesign';
import { moonBrainStreams } from '../../../data/habitatSizing';
import { finishModel, gridSurface, strut, toNonIndexed, type HabitatModel } from './habitatModel';
import { habitatMaterials, type StructuralFinish } from './habitatMaterials';
import { tileTint } from './solarCollectors';

/**
 * The Moon Brain — a moon rebuilt as a computer (see notes/types.md). Its throughput is capped by the
 * heat it can reject, so what you see of it is mostly its cooling: sheets of **liquid metal** flung up
 * off the surface and caught again downrange, radiating as they fly — the droplet-stream radiators of
 * MOON_BRAIN_FOUNTAINS, which carry most of its heat.
 *
 * The streams are laid out with the icosahedron's symmetry: a fountain at each of its twelve vertices,
 * each throwing its streams in a five-fold fan toward the centres of the five faces round it, steeply,
 * so most of each stream's length is climb and fall. Each is a parabola over the curved ground, its
 * height, range and width from the same `moonBrainStreams` the sizing uses, so what's drawn is what's
 * radiating. It's launched at the design's `streamLaunchTemperatureK`, glowing orange, and has cooled
 * to `streamCatchTemperatureK`, a dull red, by the time it lands — its colour the blackbody colour of
 * its temperature at each point, its glow falling as T⁴ — and bunches of droplets run along it at its
 * launch speed under the moon's own gravity.
 *
 * The skin is the 500 K computronium tier — hot, but well short of glowing — so the sphere is dark: a
 * tiling of processor blocks, a launcher hub at each fountain and a collector basin where each stream
 * lands. Built at the moon's radius = 1 and normalised by finishModel; it doesn't spin, and its streams
 * cover it all round, so how it sits to the Sun doesn't matter.
 */
export function buildMoonBrain(design: ComputroniumDesign, seed: number, finish?: StructuralFinish): HabitatModel {
  const metresPerUnit = design.radiusM;
  const shape = moonBrainStreams(design.radiusM);
  const layout = {
    height: shape.heightM / metresPerUnit,
    range: shape.groundRangeM / metresPerUnit,
    width: shape.widthM / metresPerUnit,
  };
  const materials = habitatMaterials(finish);
  const skin = new THREE.MeshStandardMaterial({
    color: SKIN_COLOUR,
    roughness: 0.5,
    metalness: 0.55,
    envMap: materials.frame.envMap,
    envMapIntensity: 0.6,
    vertexColors: true,
  });

  const fountains = icosahedronVertices();
  const streams = fountains.flatMap((fountain) => fountainHeadings(fountain, fountains).map((heading) => streamPath(fountain, heading, layout)));
  const glow = streamMaterial(launchSpeedMS(design, shape.heightM));
  const temperatures = { launchK: design.streamLaunchTemperatureK, catchK: design.streamCatchTemperatureK };

  const content = new THREE.Group();
  content.add(
    new THREE.Mesh(buildSkin(seed), skin),
    new THREE.Mesh(mergeGeometries(streams.map((path) => streamSheet(path, layout.width, metresPerUnit, temperatures))), glow.material),
    new THREE.Mesh(mergeGeometries(buildSites(fountains, streams, layout.width).map(toNonIndexed)), materials.frame),
  );
  return finishModel({
    content,
    kmPerUnit: metresPerUnit / 1000,
    animate: (elapsedS) => glow.update(elapsedS),
    // Between fountains, so the fans either side frame the view.
    viewDirection: new THREE.Vector3(0.3, 0.55, 1),
    sunAlignment: 'azimuth',
  });
}

// ---------------------------------------------------------------------------
// Layout
// ---------------------------------------------------------------------------

const TAU = 2 * Math.PI;
const GRAVITATIONAL_CONSTANT = 6.674e-11;

const SKIN_COLOUR = 0x34363d;
/** The skin's tiling: cells round and pole to pole, and how many to a seam. */
const SKIN_CELLS_AROUND = 160;
const SKIN_CELLS_POLE_TO_POLE = 80;
const SKIN_SEAM_EVERY = 8;

/** Points along each stream. */
const STREAM_SEGMENTS = 96;
/** Spacing of the droplet bunches along a stream, m. */
const BUNCH_SPACING_M = 20_000;
/** A fountain's launcher hub, and each stream's collector basin, in moon radii. */
const HUB_RADIUS = 0.035;
const HUB_HEIGHT = 0.012;
const BARREL_RADIUS = 0.006;

/** One stream's course: a point at each of STREAM_SEGMENTS + 1 steps from launch (s = 0) to catch (s = 1), in moon radii. */
interface StreamPath {
  points: THREE.Vector3[];
}

/** The twelve vertices of an icosahedron, on the unit sphere — the fountains. */
function icosahedronVertices(): THREE.Vector3[] {
  if (MOON_BRAIN_FOUNTAINS !== 12) throw new Error('The fountains are laid out on an icosahedron, which has 12 vertices');
  const phi = (1 + Math.sqrt(5)) / 2;
  const vertices: THREE.Vector3[] = [];
  for (const a of [-1, 1]) {
    for (const b of [-phi, phi]) {
      vertices.push(new THREE.Vector3(0, a, b), new THREE.Vector3(a, b, 0), new THREE.Vector3(b, 0, a));
    }
  }
  return vertices.map((vertex) => vertex.normalize());
}

/**
 * The bearings a fountain throws its streams on: toward the centres of the five faces round its vertex,
 * so its fan sits between the edges to its neighbours and the whole layout keeps the icosahedron's
 * symmetry. Each as a unit vector along the surface.
 */
function fountainHeadings(fountain: THREE.Vector3, fountains: THREE.Vector3[]): THREE.Vector3[] {
  if (MOON_BRAIN_STREAMS_PER_FOUNTAIN !== 5) throw new Error("A fountain's fan follows the five faces round an icosahedron's vertex");
  const edge = Math.min(...fountains.filter((other) => other !== fountain).map((other) => other.distanceTo(fountain)));
  const neighbours = fountains.filter((other) => other !== fountain && other.distanceTo(fountain) < edge * 1.01);
  const headings: THREE.Vector3[] = [];
  for (let a = 0; a < neighbours.length; a++) {
    for (let b = a + 1; b < neighbours.length; b++) {
      if (neighbours[a].distanceTo(neighbours[b]) > edge * 1.01) continue;
      const centre = fountain.clone().add(neighbours[a]).add(neighbours[b]);
      headings.push(centre.addScaledVector(fountain, -centre.dot(fountain)).normalize());
    }
  }
  return headings;
}

/**
 * A stream's course from `fountain` along `heading`: carried round the surface through `range` radians
 * while rising and falling as a parabola — height 4h·s(1 − s) over the curved ground, so it lands back on
 * the surface rather than cutting into it.
 */
function streamPath(fountain: THREE.Vector3, heading: THREE.Vector3, layout: { height: number; range: number }): StreamPath {
  const axis = fountain.clone().cross(heading).normalize();
  const points: THREE.Vector3[] = [];
  for (let step = 0; step <= STREAM_SEGMENTS; step++) {
    const s = step / STREAM_SEGMENTS;
    points.push(fountain.clone().applyAxisAngle(axis, layout.range * s).multiplyScalar(1 + 4 * layout.height * s * (1 - s)));
  }
  return { points };
}

/**
 * How fast a stream leaves its launcher, m/s: enough to climb `heightM` against the moon's gravity
 * (falling off with height, not the surface value) at the launch elevation the stream's shape implies.
 */
function launchSpeedMS(design: ComputroniumDesign, heightM: number): number {
  const gm = GRAVITATIONAL_CONSTANT * design.massKg;
  const vertical = Math.sqrt(2 * gm * (1 / design.radiusM - 1 / (design.radiusM + heightM)));
  const shape = moonBrainStreams(design.radiusM);
  const elevation = Math.atan((4 * shape.heightM) / shape.groundRangeM);
  return vertical / Math.sin(elevation);
}

// ---------------------------------------------------------------------------
// The skin and its sites
// ---------------------------------------------------------------------------

/** The computronium sphere: latitude-longitude cells, each a processor block of slightly different shade, seamed in larger blocks. */
function buildSkin(seed: number): THREE.BufferGeometry {
  return gridSurface(
    SKIN_CELLS_AROUND,
    SKIN_CELLS_POLE_TO_POLE,
    (u, v) => {
      const longitude = u * TAU;
      const colatitude = v * Math.PI;
      const direction = new THREE.Vector3(Math.sin(colatitude) * Math.cos(longitude), Math.cos(colatitude), Math.sin(colatitude) * Math.sin(longitude));
      return { position: direction.clone(), normal: direction };
    },
    tileTint(seed, SKIN_SEAM_EVERY, 0.2),
  );
}

/** Each fountain's launcher hub, with a barrel up each stream's first stretch; and each stream's collector basin, a ring round where it lands. */
function buildSites(fountains: THREE.Vector3[], streams: StreamPath[], width: number): THREE.BufferGeometry[] {
  const parts: THREE.BufferGeometry[] = [];
  const up = new THREE.Vector3(0, 1, 0);
  for (const fountain of fountains) {
    const hub = new THREE.CylinderGeometry(HUB_RADIUS, HUB_RADIUS * 1.2, HUB_HEIGHT, 30);
    hub.translate(0, HUB_HEIGHT / 2 - HUB_HEIGHT * 0.3, 0);
    hub.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, fountain));
    hub.translate(fountain.x, fountain.y, fountain.z);
    parts.push(hub);
  }
  for (const { points } of streams) {
    parts.push(strut(points[0], points[4], BARREL_RADIUS, 8));
    const landing = points[points.length - 1];
    const basin = new THREE.TorusGeometry(width * 0.7, BARREL_RADIUS * 0.8, 6, 32);
    basin.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), landing.clone().normalize()));
    basin.translate(landing.x, landing.y, landing.z);
    parts.push(basin);
  }
  return parts;
}

// ---------------------------------------------------------------------------
// The streams
// ---------------------------------------------------------------------------

/**
 * A stream as a sheet `width` across, edge to edge sideways to its course, coloured along its length by
 * its temperature: the blackbody colour at each point, scaled by T⁴ against the launch so it dims as it
 * cools. Carries `streamM`, the distance along the stream in metres, for the droplet bunches to run
 * along, and `streamAcross`, −1 to 1 edge to edge, to soften its edges.
 */
function streamSheet(path: StreamPath, width: number, metresPerUnit: number, temperatures: { launchK: number; catchK: number }): THREE.BufferGeometry {
  const { points } = path;
  const positions: number[] = [];
  const colours: number[] = [];
  const distances: number[] = [];
  const across: number[] = [];
  const indices: number[] = [];
  const tangent = new THREE.Vector3();
  const side = new THREE.Vector3();
  let travelled = 0;
  for (let step = 0; step < points.length; step++) {
    const point = points[step];
    if (step > 0) travelled += point.distanceTo(points[step - 1]) * metresPerUnit;
    tangent.subVectors(points[Math.min(step + 1, points.length - 1)], points[Math.max(step - 1, 0)]).normalize();
    side.crossVectors(tangent, point).normalize().multiplyScalar(width / 2);
    const temperatureK = THREE.MathUtils.lerp(temperatures.launchK, temperatures.catchK, step / (points.length - 1));
    const colour = blackbodyColour(temperatureK).multiplyScalar(0.3 + 0.7 * (temperatureK / temperatures.launchK) ** 4);
    for (const edge of [-1, 1]) {
      positions.push(point.x + edge * side.x, point.y + edge * side.y, point.z + edge * side.z);
      colours.push(colour.r, colour.g, colour.b);
      distances.push(travelled);
      across.push(edge);
    }
  }
  for (let step = 0; step < points.length - 1; step++) {
    const a = step * 2;
    indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  geometry.setAttribute('streamM', new THREE.Float32BufferAttribute(distances, 1));
  geometry.setAttribute('streamAcross', new THREE.Float32BufferAttribute(across, 1));
  geometry.setIndex(indices);
  return geometry;
}

/**
 * The streams' material: their own light, added to whatever's behind them — a glowing sheet of
 * droplets, not a lit surface — fading toward its edges, and brightened and dimmed in bunches
 * BUNCH_SPACING_M apart running along at `speedMS`, so the metal visibly flows from launcher to
 * collector.
 */
function streamMaterial(speedMS: number): { material: THREE.MeshBasicMaterial; update(elapsedS: number): void } {
  const material = new THREE.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const time = { value: 0 };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uStreamTime = time;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float streamM;\nattribute float streamAcross;\nvarying float vStreamM;\nvarying float vStreamAcross;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvStreamM = streamM;\n\tvStreamAcross = streamAcross;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uStreamTime;\nvarying float vStreamM;\nvarying float vStreamAcross;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
\tfloat bunch = fract((vStreamM - uStreamTime * ${speedMS.toFixed(3)}) / ${BUNCH_SPACING_M.toFixed(1)});
\t// Denser where the bunch is, never quite dark between: the sheet is continuous, only thicker in places.
\tfloat bunchFade = clamp(fwidth(vStreamM) / ${BUNCH_SPACING_M.toFixed(1)} * 2.0, 0.0, 1.0);
\tdiffuseColor.rgb *= mix(0.55 + 0.45 * smoothstep(0.6, 0.0, abs(bunch - 0.5) * 2.0), 0.75, bunchFade);
\t// Thinning out toward its edges, where fewer droplets overlap along the line of sight.
\tdiffuseColor.rgb *= 1.0 - vStreamAcross * vStreamAcross;`,
      );
  };
  material.customProgramCacheKey = () => 'moon-brain-streams';
  return { material, update: (elapsedS) => (time.value = elapsedS) };
}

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
