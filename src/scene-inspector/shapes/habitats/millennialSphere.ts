import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { POWER_PER_RESIDENT_W } from '../../../data/habitatCatalog';
import type { MillennialSphereDesign } from '../../../data/habitatDesign';
import { finishModel, gridSurface, horizontalRing, strut, toNonIndexed, type HabitatModel, type HabitatView } from './habitatModel';
import { habitatMaterials, type StructuralFinish } from './habitatMaterials';
import { LAND_CELL_M, landMaterial } from './landscape';
import { buildFusionPlant } from './fusionPlant';
import { hash } from './noise';
import { tileTint } from './solarCollectors';

/**
 * The Millennial Sphere — after Savage's *The Millennial Project*: a weightless habitat, a transparent
 * sphere tinted gold against the Sun's ultraviolet, divided inside into 13 spheres a third its diameter
 * in cuboctahedral packing — one at the middle, twelve round it. Savage carries the division on down,
 * fractally; this draws the first level.
 *
 * Its people live on **strands**: cables TUBE_ACROSS_M thick, laid out in each compartment with the
 * packing's own octahedral symmetry — straight through-strands from wall to wall, crossing at a hub in
 * its middle, and rings round nested shells about it, like an armillary sphere (`strandNetwork`) — with
 * a city built all the way round each one, since in free fall any surface is a floor. The city is the
 * same land the spin habitats' towns are painted with (landscape.ts), in its zero-g style: street grid
 * and blocks at their real 10 m size, its parks the only green, no water. At a city's density
 * (URBAN_DENSITY_PER_KM2), the strands are as long between them as the population needs, so how
 * densely they fill a compartment *is* the density — a close-woven lattice in a crowded sphere, a few
 * spars and hoops in a sparse one. Round each hub float Savage's zero-g **gardens**, balls of foliage
 * grown round a water core.
 *
 * Drawn at two levels of detail, both the strand's own width throughout:
 *  - a strand at least TUBE_MIN_PX across is the **tube** itself, its city painted by the land shader,
 *    which draws as much of it as the pixels can show — grey towns from afar, streets up close — as it
 *    does on every spin habitat; tubes are built a compartment at a time, as one comes near enough;
 *  - a thinner one is a **ribbon**, a strip turned to face the camera and shaded as the tube it stands
 *    for, in the city's colour from afar — never under a pixel wide.
 *
 * A sphere loaded past what its own skin can radiate — over 1× its thermal load — carries a **radiator
 * belt** round its equator for the rest (`radiatorBelt`), as large as the design's `radiatorAreaM2`.
 *
 * Its **power**, to scale, on a mast through its poles, clear of any belt: inside SOLAR_POWER_MAX_AU,
 * two solar wings above and below it, facing the Sun, together the design's `solarArrayAreaM2` — at
 * 5 kW a resident, routinely wider than the sphere itself (`solarWings`); past it, a fusion plant on a
 * boom off its north pole (fusionPlant.ts), small beside the sphere.
 *
 * Built at the sphere's radius = 1 and normalised by finishModel. It doesn't spin.
 */
export function buildMillennialSphere(design: MillennialSphereDesign, population: number, seed: number, finish?: StructuralFinish): HabitatModel {
  const materials = habitatMaterials(finish);
  const stock = strandStock(design, population);
  const network = strandNetwork(stock);
  const content = new THREE.Group();
  content.add(...buildShells(materials.frame.envMap));
  const ribbons = buildRibbons(network, stock);
  const tubes = cityTubes(network, stock, design.radiusM, seed);
  content.add(ribbons.mesh, tubes.group, hubGardens(network, stock, seed));
  if (design.radiatorAreaM2 !== undefined) content.add(...radiatorBelt(design.radiatorAreaM2 / design.radiusM ** 2, materials, seed));
  content.add(
    ...(design.solarArrayAreaM2 !== undefined
      ? solarWings(design.solarArrayAreaM2 / design.radiusM ** 2, materials, seed)
      : poleFusionPlant(population * POWER_PER_RESIDENT_W, design.radiusM, materials)),
  );

  return finishModel({
    content,
    kmPerUnit: design.radiusM / 1000,
    animate: (_elapsedS, view) => {
      if (!view) return;
      content.updateMatrixWorld();
      const camera = content.worldToLocal(view.camera.getWorldPosition(new THREE.Vector3()));
      const worldScale = content.matrixWorld.getMaxScaleOnAxis();
      // Where a tube is TUBE_MIN_PX across: out to this far from the camera, in sphere radii.
      const pxPerRadian = view.heightPx / (2 * Math.tan(THREE.MathUtils.degToRad(view.camera.fov) / 2));
      const tubeReach = (2 * stock.tubeRadius * pxPerRadian) / TUBE_MIN_PX;
      tubes.update(camera, tubeReach);
      ribbons.update(view, worldScale);
    },
    // Obliquely, so the inner spheres stand out against each other.
    viewDirection: new THREE.Vector3(0.45, 0.35, 1),
    sunAlignment: 'azimuth',
  });
}

// ---------------------------------------------------------------------------
// How much strand
// ---------------------------------------------------------------------------

/**
 * How densely the strands' cities are built, residents per km² of their surface — a dense city's,
 * Manhattan's, about. Every sphere's strands are built alike, so it's the length of strand that
 * shows how crowded a sphere is.
 */
export const URBAN_DENSITY_PER_KM2 = 30_000;
/** A strand's thickness, m — or less in a small sphere, where it would crowd its compartment (MAX_TUBE_OF_COMPARTMENT). */
export const TUBE_ACROSS_M = 100;
/** The thickest a strand gets, as a fraction of its compartment's radius. */
const MAX_TUBE_OF_COMPARTMENT = 0.12;
/** At most this many strands, however crowded the sphere: past it, they thicken instead. */
export const MAX_STRANDS = 8_000;
/** A strand's typical length, sphere radii: wall to wall through a compartment (a third of the sphere's radius), about a ring's too. Sizes the strand cap. */
const TYPICAL_STRAND_LENGTH = 2 / 3;
/** Gardens: how big one is across (or less in a small sphere, like the strands), and how many float round each compartment's hub. */
const GARDEN_ACROSS_M = 70;
/** The biggest a garden gets, as a fraction of its compartment's radius — in step with MAX_TUBE_OF_COMPARTMENT. */
const MAX_GARDEN_OF_COMPARTMENT = MAX_TUBE_OF_COMPARTMENT * (GARDEN_ACROSS_M / TUBE_ACROSS_M);
const GARDENS_PER_HUB = 14;

/** The strands the sphere's people need: how thick (sphere radii), and how long in all (sphere radii). */
export interface StrandStock {
  tubeRadius: number;
  gardenRadius: number;
  strandLength: number;
  /** The tubes' surface density, residents per km² — URBAN_DENSITY_PER_KM2, unless they've been thickened past the strand cap. */
  densityPerKm2: number;
}

/**
 * The strand the sphere's people need: as much tube surface as their number at URBAN_DENSITY_PER_KM2,
 * on tubes TUBE_ACROSS_M thick (or a small sphere's thinner ones) — so a strand's length is its area
 * over its circumference. Thicker past MAX_STRANDS, rather than more of them.
 */
export function strandStock(design: MillennialSphereDesign, population: number): StrandStock {
  const radiusM = design.radiusM;
  let tubeAcrossM = Math.min(TUBE_ACROSS_M, (MAX_TUBE_OF_COMPARTMENT * radiusM) / 3);
  const areaM2 = (population / URBAN_DENSITY_PER_KM2) * 1e6;
  let lengthM = areaM2 / (Math.PI * tubeAcrossM);
  const capacityM = MAX_STRANDS * TYPICAL_STRAND_LENGTH * radiusM;
  if (lengthM > capacityM) {
    tubeAcrossM *= lengthM / capacityM;
    lengthM = capacityM;
  }
  return {
    tubeRadius: tubeAcrossM / 2 / radiusM,
    gardenRadius: Math.min(GARDEN_ACROSS_M, (MAX_GARDEN_OF_COMPARTMENT * radiusM) / 3) / 2 / radiusM,
    strandLength: lengthM / radiusM,
    densityPerKm2: population / ((Math.PI * tubeAcrossM * lengthM) / 1e6),
  };
}

// ---------------------------------------------------------------------------
// The compartments, and the strands across them
// ---------------------------------------------------------------------------

export interface Compartment {
  centre: THREE.Vector3;
  radius: number;
}

/**
 * The 13 places of cuboctahedral packing in a unit sphere — the middle, and the twelve corners of a
 * cuboctahedron at two thirds of the radius — for spheres a third of its radius, each touching its
 * neighbours and the outer wall.
 */
export function compartments(): Compartment[] {
  const corners: THREE.Vector3[] = [];
  for (const a of [-1, 1]) {
    for (const b of [-1, 1]) corners.push(new THREE.Vector3(a, b, 0), new THREE.Vector3(a, 0, b), new THREE.Vector3(0, a, b));
  }
  return [new THREE.Vector3(), ...corners.map((corner) => corner.normalize().multiplyScalar(2 / 3))].map((centre) => ({ centre, radius: 1 / 3 }));
}

/**
 * A strand: which compartment it crosses, its course as points, the distance along it to each (sphere
 * radii), and the two directions square to its course at each point that its tube is built round.
 */
export interface Strand {
  compartment: number;
  points: THREE.Vector3[];
  along: number[];
  sides: THREE.Vector3[];
  ups: THREE.Vector3[];
}

/** Points along a through-strand (straight: its ends will do), and round a ring. */
const THROUGH_SEGMENTS = 2;
const RING_SEGMENTS = 32;
/** What share of the strand length goes to rings; the rest is through-strands. */
const RING_SHARE = 0.5;

/**
 * The strands, laid out in every compartment alike with the octahedral symmetry of the packing itself —
 * see `octahedralAxes` — in two kinds, about half the length each (RING_SHARE):
 *  - **through-strands**, straight from wall to wall through the compartment's middle along lattice
 *    directions — the cube's three axes first, then its six edge directions, then its four diagonals,
 *    then finer ones, a whole symmetry set at a time — all crossing at the middle, the compartment's hub;
 *  - **rings**, round nested shells inside it like an armillary sphere: three great circles at right
 *    angles on each shell, then nine (adding those square to the edge directions), then thirteen (and
 *    the diagonals), as more is needed, on as many shells as it takes, evenly spaced out from the hub.
 * Being whole symmetric sets, they come to about the length needed rather than exactly; `laid` is how
 * much there is.
 */
export function strandNetwork(stock: StrandStock): { strands: Strand[]; hubs: THREE.Vector3[]; laid: number } {
  const share = stock.strandLength / 13;
  const r = compartments()[0].radius;
  // Through-strands, each 2r long, at least the three axes.
  const axes = octahedralAxes(Math.max(3, Math.round((share * (1 - RING_SHARE)) / (2 * r))));
  // Rings: circles per shell, and shells, enough for the rest. A shell at radius ρ carries C circles,
  // 2πρ each, and K shells at ρ = r·k/(K + 1) sum to C·π·r·K.
  const ringLength = share * RING_SHARE;
  // Whole symmetry sets of circles only — square to the axes; and the edge directions; and the diagonals.
  const circleSets = [3, 9, 13];
  let circles = circleSets[0];
  let shells = Math.max(1, Math.round(ringLength / (circles * Math.PI * r)));
  for (const set of circleSets.slice(1)) {
    if (shells <= 6) break;
    circles = set;
    shells = Math.max(1, Math.round(ringLength / (circles * Math.PI * r)));
  }
  const ringNormals = octahedralAxes(circles);

  // One compartment's worth, about its own middle; then the same in each.
  const local: { points: THREE.Vector3[]; sides: THREE.Vector3[]; ups: THREE.Vector3[] }[] = [];
  for (const axis of axes) {
    const side = perpendicular(axis);
    const up = axis.clone().cross(side);
    const points = Array.from({ length: THROUGH_SEGMENTS + 1 }, (_, i) => axis.clone().multiplyScalar(r * ((2 * i) / THROUGH_SEGMENTS - 1)));
    local.push({ points, sides: points.map(() => side), ups: points.map(() => up) });
  }
  for (let k = 1; k <= shells; k++) {
    const radius = (r * k) / (shells + 1);
    for (const normal of ringNormals) {
      const u = perpendicular(normal);
      const v = normal.clone().cross(u);
      const outs = Array.from({ length: RING_SEGMENTS + 1 }, (_, i) => {
        const angle = (i / RING_SEGMENTS) * 2 * Math.PI;
        return u.clone().multiplyScalar(Math.cos(angle)).addScaledVector(v, Math.sin(angle));
      });
      local.push({ points: outs.map((out) => out.clone().multiplyScalar(radius)), sides: outs, ups: outs.map(() => normal) });
    }
  }
  const strands: Strand[] = [];
  let laid = 0;
  compartments().forEach(({ centre }, compartment) => {
    for (const course of local) {
      const points = course.points.map((point) => point.clone().add(centre));
      const along = [0];
      for (let i = 1; i < points.length; i++) along.push(along[i - 1] + points[i].distanceTo(points[i - 1]));
      strands.push({ compartment, points, along, sides: course.sides, ups: course.ups });
      laid += along[along.length - 1];
    }
  });
  return { strands, hubs: compartments().map(({ centre }) => centre.clone()), laid };
}

/** A unit vector square to `direction`. */
function perpendicular(direction: THREE.Vector3): THREE.Vector3 {
  const across = new THREE.Vector3(1, 0, 0).cross(direction);
  if (across.lengthSq() < 1e-8) across.set(0, 1, 0).cross(direction);
  return across.normalize();
}

/**
 * At least `count` directions with the octahedral symmetry of a cube — lattice directions [h k l], each
 * with its opposite counted once — taken a whole symmetry set at a time, simplest first: the 3 axes, the 6
 * edge directions ([1 1 0]), the 4 body diagonals ([1 1 1]), then [1 2 0] (12), [1 1 2] (12), and on.
 */
export function octahedralAxes(count: number): THREE.Vector3[] {
  const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
  const orbits = new Map<string, { norm: number; directions: THREE.Vector3[] }>();
  const limit = 8;
  for (let h = -limit; h <= limit; h++) {
    for (let k = -limit; k <= limit; k++) {
      for (let l = -limit; l <= limit; l++) {
        if (h === 0 && k === 0 && l === 0) continue;
        if (gcd(gcd(Math.abs(h), Math.abs(k)), Math.abs(l)) !== 1) continue;
        // One of each opposite pair: its first non-zero component positive.
        const first = h !== 0 ? h : k !== 0 ? k : l;
        if (first < 0) continue;
        const key = [Math.abs(h), Math.abs(k), Math.abs(l)].sort((a, b) => a - b).join(',');
        let orbit = orbits.get(key);
        if (!orbit) orbits.set(key, (orbit = { norm: h * h + k * k + l * l, directions: [] }));
        orbit.directions.push(new THREE.Vector3(h, k, l).normalize());
      }
    }
  }
  const sorted = [...orbits.values()].sort((a, b) => a.norm - b.norm || a.directions.length - b.directions.length);
  const axes: THREE.Vector3[] = [];
  for (const orbit of sorted) {
    if (axes.length >= count) break;
    axes.push(...orbit.directions);
  }
  return axes;
}

/**
 * How opaque the shells are face-on — the outer one gold-tinted glass, the compartments fainter, so they
 * don't fog each other out — and how much more toward their outlines (SHELL_RIM, a fresnel rim, as a
 * glass globe shows its edges), which is what makes each one read as a sphere through the others.
 */
const SHELL_OPACITY = [0.24, 0.12] as const;
const SHELL_RIM = [0.55, 0.45] as const;
const SHELL_GOLD = 0xe2bd62;

/**
 * A glass shell's material: `colour`-tinted, `opacity` face-on, and up to `rim` more toward its outline —
 * a fresnel rim, as a glass globe shows its edges, which is what makes a shell read as a sphere through
 * whatever is in or behind it. Shared with the Virga sphere.
 */
export function glassShellMaterial(opacity: number, rim: number, colour: THREE.ColorRepresentation, envMap: THREE.Texture | null): THREE.MeshStandardMaterial {
  const shell = new THREE.MeshStandardMaterial({
    color: colour,
    emissive: colour,
    emissiveIntensity: 0.08,
    metalness: 0.55,
    roughness: 0.15,
    transparent: true,
    opacity,
    depthWrite: false,
    envMap,
    envMapIntensity: 1.5,
  });
  const tint = new THREE.Color(colour);
  shell.onBeforeCompile = (shader) => {
    shader.uniforms.uShellRim = { value: rim };
    shader.uniforms.uShellTint = { value: tint };
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uShellRim;\nuniform vec3 uShellTint;')
      .replace(
        '#include <dithering_fragment>',
        `#include <dithering_fragment>
\t// Toward the outline the eye looks through more glass, at a grazing angle: more opaque, and brighter.
\tfloat shellRim = pow(1.0 - abs(dot(normalize(normal), normalize(vViewPosition))), 3.0);
\tgl_FragColor.rgb += uShellTint * shellRim * uShellRim * 0.6;
\tgl_FragColor.a = min(1.0, gl_FragColor.a + shellRim * uShellRim);`,
      );
  };
  shell.customProgramCacheKey = () => 'glass-shell';
  return shell;
}

/** The outer sphere, and the 13 compartments inside it, as transparent gold-tinted shells. */
function buildShells(envMap: THREE.Texture | null): THREE.Mesh[] {
  const material = (opacity: number, rim: number) => glassShellMaterial(opacity, rim, SHELL_GOLD, envMap);
  const inner = mergeGeometries(
    compartments().map((cell) => {
      const sphere = toNonIndexed(new THREE.IcosahedronGeometry(cell.radius, 3));
      sphere.translate(cell.centre.x, cell.centre.y, cell.centre.z);
      return sphere;
    }),
  );
  const outer = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 5), material(SHELL_OPACITY[0], SHELL_RIM[0]));
  const first = new THREE.Mesh(inner, material(SHELL_OPACITY[1], SHELL_RIM[1]));
  outer.name = 'outer shell';
  first.name = 'compartment shells';
  // Outside in, after the strands, so the faint inner shells sit over what's in them.
  outer.renderOrder = 2;
  first.renderOrder = 1;
  return [outer, first];
}

// ---------------------------------------------------------------------------
// Close enough: the city tubes
// ---------------------------------------------------------------------------

/** A strand is drawn as its tube from this many pixels across; thinner, as a ribbon. */
const TUBE_MIN_PX = 2;
/** Faces round a tube. */
const TUBE_SIDES = 12;

/**
 * The strands as tubes, their city on the outside: built a compartment at a time, the first time one
 * comes within `reach` — where its nearest strand would be TUBE_MIN_PX across — and shown while it is.
 *
 * The land wraps round each tube — round its circumference, which it's periodic in, so the street
 * grid meets itself — and runs along it, each strand its own strip (so its own seed), laid out against
 * the longest so the cells are their real size on every one.
 */
function cityTubes(network: { strands: Strand[] }, stock: StrandStock, radiusM: number, seed: number) {
  const circumferenceM = 2 * Math.PI * stock.tubeRadius * radiusM;
  const longestM = Math.max(...network.strands.map((strand) => strand.along[strand.along.length - 1])) * radiusM;
  const material = landMaterial(
    { lengthM: Math.max(circumferenceM, LAND_CELL_M), widthM: longestM, periodic: true },
    { densityPerKm2: stock.densityPerKm2, seed, style: 'zeroG' },
  );
  const group = new THREE.Group();
  group.name = 'city tubes';
  const cells = compartments();
  const built = new Map<number, THREE.Mesh>();

  const build = (compartment: number): THREE.Mesh => {
    const parts: THREE.BufferGeometry[] = [];
    network.strands.forEach((strand, index) => {
      if (strand.compartment !== compartment) return;
      const { points, along, sides, ups } = strand;
      const length = points.length - 1;
      parts.push(
        gridSurface(TUBE_SIDES, length, (u, v) => {
          const i = Math.round(v * length);
          const angle = u * 2 * Math.PI;
          const out = sides[i].clone().multiplyScalar(Math.cos(angle)).addScaledVector(ups[i], Math.sin(angle));
          return {
            position: points[i].clone().addScaledVector(out, stock.tubeRadius),
            normal: out,
            land: new THREE.Vector3(u, (along[i] * radiusM) / longestM, index),
          };
        }),
      );
    });
    const mesh = new THREE.Mesh(parts.length > 0 ? mergeGeometries(parts) : new THREE.BufferGeometry(), material);
    for (const part of parts) part.dispose();
    mesh.frustumCulled = false;
    group.add(mesh);
    built.set(compartment, mesh);
    return mesh;
  };

  return {
    group,
    /** Shows the tubes of each compartment whose nearest point is within `reach` of the camera (sphere radii, the model's own frame). */
    update(camera: THREE.Vector3, reach: number) {
      cells.forEach((cell, compartment) => {
        const near = camera.distanceTo(cell.centre) - cell.radius < reach;
        const mesh = built.get(compartment) ?? (near ? build(compartment) : undefined);
        if (mesh) mesh.visible = near;
      });
    },
  };
}

// ---------------------------------------------------------------------------
// From afar: ribbons
// ---------------------------------------------------------------------------

/** The ribbon's colour — the city's, from afar: its blocks' greys, a little of its parks' green. */
const RIBBON_COLOUR = 0xa4a397;

/**
 * The strands as ribbons: a strip of two vertices at each point of each strand, pushed apart on screen
 * across its course — as wide as its tube, in view units, but never under a pixel. Opaque, and lit as if
 * it were the tube: its normal swings from one side, through facing the camera, to the other, across its
 * width, so it's shaded by the same sun and reads as solid. Where the tube would be TUBE_MIN_PX across,
 * the tube itself is drawn instead (cityTubes), and the ribbon gives way to it.
 */
function buildRibbons(network: { strands: Strand[] }, stock: StrandStock) {
  const positions: number[] = [];
  const tangents: number[] = [];
  const sides: number[] = [];
  const indices: number[] = [];
  for (const { points } of network.strands) {
    // A straight strand needs only its ends to be drawn straight, but its ribbon's width is worked out
    // per vertex, so it's split finer — enough that its pixel width follows the perspective along it.
    const course = points.length > 3 ? points : subdivideCourse(points, 16);
    const start = positions.length / 3;
    course.forEach((point, i) => {
      const tangent = course[Math.min(i + 1, course.length - 1)].clone().sub(course[Math.max(i - 1, 0)]).normalize();
      for (const side of [-1, 1]) {
        positions.push(point.x, point.y, point.z);
        tangents.push(tangent.x, tangent.y, tangent.z);
        sides.push(side);
      }
    });
    for (let i = 0; i < course.length - 1; i++) {
      const a = start + i * 2;
      indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('strandTangent', new THREE.Float32BufferAttribute(tangents, 3));
  geometry.setAttribute('strandSide', new THREE.Float32BufferAttribute(sides, 1));
  geometry.setIndex(indices);

  const uniforms = {
    uHeightPx: { value: 1 },
    uAspect: { value: 1 },
    uWidthView: { value: 0 },
  };
  const material = new THREE.MeshStandardMaterial({ color: RIBBON_COLOUR, roughness: 0.7, metalness: 0.1, side: THREE.DoubleSide });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${RIBBON_VERTEX_GLSL}`)
      .replace('#include <project_vertex>', RIBBON_PROJECT_GLSL);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRibbonAcross;\nvarying float vRibbonSide;\nvarying float vRibbonPx;')
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>\n\tif (vRibbonPx >= ${TUBE_MIN_PX.toFixed(1)}) discard;`)
      .replace('#include <normal_fragment_begin>', RIBBON_NORMAL_GLSL);
  };
  material.customProgramCacheKey = () => 'millennial-ribbons';
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'strand ribbons';
  mesh.frustumCulled = false;
  return {
    mesh,
    uniforms,
    update(view: HabitatView, worldScale: number) {
      uniforms.uHeightPx.value = view.heightPx;
      uniforms.uAspect.value = view.camera.aspect;
      uniforms.uWidthView.value = 2 * stock.tubeRadius * worldScale;
    },
  };
}

/** A straight course split into `n` even pieces. */
function subdivideCourse(points: THREE.Vector3[], n: number): THREE.Vector3[] {
  const first = points[0];
  const last = points[points.length - 1];
  return Array.from({ length: n + 1 }, (_, i) => first.clone().lerp(last, i / n));
}

const RIBBON_VERTEX_GLSL = /* glsl */ `
attribute vec3 strandTangent;
attribute float strandSide;
uniform float uHeightPx;
uniform float uAspect;
uniform float uWidthView;
varying vec3 vRibbonAcross;
varying float vRibbonSide;
varying float vRibbonPx;
`;

/**
 * Replaces project_vertex: the strand's point to clip space, then out sideways on screen — across the
 * strand's course as it appears there — by half the tube's width in pixels, at least half a pixel.
 */
const RIBBON_PROJECT_GLSL = /* glsl */ `
vec4 mvPosition = modelViewMatrix * vec4(transformed, 1.0);
vec4 clipCentre = projectionMatrix * mvPosition;
vec3 tangentView = normalize(mat3(modelViewMatrix) * strandTangent);
vec4 clipAhead = projectionMatrix * vec4(mvPosition.xyz + tangentView * max(-mvPosition.z, 1e-9) * 0.01, 1.0);
vec2 screenCentre = clipCentre.xy / clipCentre.w * vec2(uAspect, 1.0);
vec2 screenAhead = clipAhead.xy / clipAhead.w * vec2(uAspect, 1.0);
vec2 across = screenAhead - screenCentre;
across = length(across) > 0.0 ? normalize(vec2(-across.y, across.x)) : vec2(0.0, 1.0);
float widthPx = uWidthView * projectionMatrix[1][1] * uHeightPx * 0.5 / max(-mvPosition.z, 1e-12);
vRibbonPx = widthPx;
// Across the strand on screen is across it in view space too (the view's x and y are the screen's).
vRibbonAcross = vec3(across, 0.0);
vRibbonSide = strandSide;
vec2 offset = across * strandSide * max(widthPx, 1.0) / uHeightPx;
offset.x /= uAspect;
gl_Position = clipCentre + vec4(offset * clipCentre.w, 0.0, 0.0);
`;

/** Replaces normal_fragment_begin: the normal of the tube the ribbon stands for, at this point across it. */
const RIBBON_NORMAL_GLSL = /* glsl */ `
float faceDirection = gl_FrontFacing ? 1.0 : - 1.0;
float ribbonSide = clamp(vRibbonSide, -1.0, 1.0);
vec3 normal = normalize(normalize(vRibbonAcross) * ribbonSide + normalize(vViewPosition) * sqrt(max(1.0 - ribbonSide * ribbonSide, 0.0)));
vec3 nonPerturbedNormal = normal;
`;

// ---------------------------------------------------------------------------
// The radiator belt
// ---------------------------------------------------------------------------

/** Where the belt starts, clear of the shell, in sphere radii; its panelling, round and out; and its framing — a spar every so many panels, and pylons to the shell. */
const BELT_INNER = 1.03;
const BELT_PANELS_AROUND = 192;
const BELT_PANELS_OUT = 8;
const BELT_SPAR_EVERY = 8;
const BELT_PYLONS = 24;

/**
 * The radiator belt: a flat ring round the equator, `area` (sphere radii², one face — it radiates from
 * both) in panels, held edge-on to the Sun — the equator is the plane the Sun lies in, for this model's
 * alignment, as for a Kalpana's — with a rim at each edge, spars out across it, and pylons from its
 * inner rim to the shell.
 */
function radiatorBelt(area: number, materials: ReturnType<typeof habitatMaterials>, seed: number): THREE.Mesh[] {
  const outer = Math.sqrt(area / Math.PI + BELT_INNER ** 2);
  const at = (around: number, out: number) => {
    const angle = around * 2 * Math.PI;
    const radius = BELT_INNER + out * (outer - BELT_INNER);
    return new THREE.Vector3(radius * Math.cos(angle), 0, radius * Math.sin(angle));
  };
  const panels = gridSurface(BELT_PANELS_AROUND, BELT_PANELS_OUT, (u, v) => ({ position: at(u, v), normal: new THREE.Vector3(0, 1, 0) }), tileTint(seed, BELT_SPAR_EVERY, 0.16));
  const panelMaterial = materials.radiator.clone();
  panelMaterial.vertexColors = true;

  const member = (outer - BELT_INNER) * 0.012;
  const frame: THREE.BufferGeometry[] = [horizontalRing(BELT_INNER, 0, member * 1.5, BELT_PANELS_AROUND), horizontalRing(outer, 0, member * 1.5, BELT_PANELS_AROUND)];
  for (let k = 0; k < BELT_PANELS_AROUND; k += BELT_SPAR_EVERY) frame.push(strut(at(k / BELT_PANELS_AROUND, 0), at(k / BELT_PANELS_AROUND, 1), member, 4));
  for (let k = 0; k < BELT_PYLONS; k++) {
    const around = k / BELT_PYLONS;
    const foot = at(around, 0);
    for (const lift of [-1, 1]) frame.push(strut(foot, foot.clone().setLength(1).applyAxisAngle(new THREE.Vector3(-foot.z, 0, foot.x).normalize(), lift * 0.12), member, 4));
  }
  return [new THREE.Mesh(panels, panelMaterial), new THREE.Mesh(mergeGeometries(frame.map(toNonIndexed)), materials.frame)].map((mesh, k) => {
    mesh.name = k === 0 ? 'radiator belt' : 'radiator belt frame';
    return mesh;
  });
}

// ---------------------------------------------------------------------------
// Power
// ---------------------------------------------------------------------------

/** How far a wing starts from the shell, in sphere radii; its panelling across and along; and a cross spar every so many panels. */
const WING_GAP = 0.08;
const WING_PANELS_ACROSS = 16;
const WING_PANELS_ALONG = 32;
const WING_SPAR_EVERY = 4;

/**
 * The solar wings: `area` (sphere radii²) split between two, one above the north pole and one below the
 * south, each twice as long as it is wide and facing +X — the Sun, for this model's alignment — on a mast
 * from the pole, behind it, with a rim round each and a spar across every few panels.
 */
function solarWings(area: number, materials: ReturnType<typeof habitatMaterials>, seed: number): THREE.Mesh[] {
  const width = Math.sqrt(area / 4);
  const length = 2 * width;
  const member = width * 0.006;
  const panels: THREE.BufferGeometry[] = [];
  const frame: THREE.BufferGeometry[] = [];
  for (const side of [1, -1]) {
    const at = (across: number, along: number) => new THREE.Vector3(0, side * (1 + WING_GAP + along * length), (across - 0.5) * width);
    panels.push(gridSurface(WING_PANELS_ACROSS, WING_PANELS_ALONG, (u, v) => ({ position: at(u, v), normal: new THREE.Vector3(1, 0, 0) }), tileTint(seed + side, WING_SPAR_EVERY, 0.12)));
    // The mast, just behind the wing, from the pole to its tip.
    const behind = new THREE.Vector3(-member * 3, 0, 0);
    frame.push(strut(new THREE.Vector3(0, side, 0).add(behind), at(0.5, 1).add(behind), member * 2.5, 6));
    for (const [from, to] of [[at(0, 0), at(0, 1)], [at(1, 0), at(1, 1)], [at(0, 1), at(1, 1)], [at(0, 0), at(1, 0)]]) frame.push(strut(from.add(behind), to.add(behind), member, 4));
    for (let k = WING_SPAR_EVERY; k < WING_PANELS_ALONG; k += WING_SPAR_EVERY) {
      frame.push(strut(at(0, k / WING_PANELS_ALONG).add(behind), at(1, k / WING_PANELS_ALONG).add(behind), member * 0.7, 4));
    }
  }
  const panelMaterial = materials.solarPanel.clone();
  panelMaterial.vertexColors = true;
  const wings = new THREE.Mesh(mergeGeometries(panels), panelMaterial);
  wings.name = 'solar wings';
  const mast = new THREE.Mesh(mergeGeometries(frame.map(toNonIndexed)), materials.frame);
  mast.name = 'solar mast';
  return [wings, mast];
}

/** The fusion plant's boom, in sphere radii. */
const FUSION_BOOM = 0.08;

/** A fusion plant for `powerW`, to scale, on a boom up from the north pole — built in metres and brought to the sphere's radius = 1. Its fins stay in the XY plane, edge-on to the Sun. */
function poleFusionPlant(powerW: number, radiusM: number, materials: ReturnType<typeof habitatMaterials>): THREE.Mesh[] {
  return buildFusionPlant(powerW, FUSION_BOOM * radiusM, materials).map((mesh) => {
    mesh.geometry.scale(1 / radiusM, 1 / radiusM, 1 / radiusM).translate(0, 1, 0);
    return mesh;
  });
}

// ---------------------------------------------------------------------------
// The gardens
// ---------------------------------------------------------------------------

const GARDEN_COLOURS = [0x4f8f3f, 0x5c9b45, 0x3f7a36, 0x6aa64e, 0x467f3b] as const;

/** Savage's zero-g gardens: balls of foliage floating round each compartment's hub, clear of the strands crossing there. */
function hubGardens(network: { hubs: THREE.Vector3[] }, stock: StrandStock, seed: number): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(
    gardenGeometry(stock.gardenRadius, seed),
    new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0, flatShading: true }),
    network.hubs.length * GARDENS_PER_HUB,
  );
  mesh.name = 'zero-g gardens';
  const matrix = new THREE.Matrix4();
  const colour = new THREE.Color();
  network.hubs.forEach((hub, h) => {
    for (let k = 0; k < GARDENS_PER_HUB; k++) {
      const random = (n: number) => hash(seed, 4_219, h, k, n);
      const z = 2 * random(0) - 1;
      const azimuth = random(1) * 2 * Math.PI;
      const out = new THREE.Vector3(Math.sqrt(1 - z * z) * Math.cos(azimuth), z, Math.sqrt(1 - z * z) * Math.sin(azimuth));
      const point = hub.clone().addScaledVector(out, stock.tubeRadius * 2 + stock.gardenRadius * (1.5 + 2 * random(2)));
      const turn = new THREE.Quaternion().setFromEuler(new THREE.Euler(random(3) * 6.283, random(4) * 6.283, random(5) * 6.283));
      mesh.setMatrixAt(h * GARDENS_PER_HUB + k, matrix.compose(point, turn, new THREE.Vector3(1, 1, 1)));
      mesh.setColorAt(h * GARDENS_PER_HUB + k, colour.setHex(GARDEN_COLOURS[Math.floor(random(6) * GARDEN_COLOURS.length)]));
    }
  });
  return mesh;
}

/** A garden: a lumpy ball of foliage, faceted, `radius` at most. */
function gardenGeometry(radius: number, seed: number): THREE.BufferGeometry {
  const geometry = new THREE.IcosahedronGeometry(1, 1);
  const positions = geometry.getAttribute('position');
  const point = new THREE.Vector3();
  for (let index = 0; index < positions.count; index++) {
    point.fromBufferAttribute(positions, index);
    const bump = 0.75 + 0.25 * hash(seed, 77, Math.round(point.x * 1000), Math.round(point.y * 1000), Math.round(point.z * 1000));
    point.multiplyScalar(radius * bump);
    positions.setXYZ(index, point.x, point.y, point.z);
  }
  geometry.deleteAttribute('uv');
  geometry.computeVertexNormals();
  return geometry;
}
