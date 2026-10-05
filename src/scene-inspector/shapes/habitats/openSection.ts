import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { RotatingDesign } from '../../../data/habitatDesign';
import { gridSurface, horizontalRing, hullPlating, radialCylinder, toNonIndexed } from './habitatModel';
import type { HabitatMaterials } from './habitatMaterials';
import { cloudCover, cloudMaterial, landMaterial, type CloudCover, type LandStrip } from './landscape';

/**
 * An open habitat section: a band of land round the inside of a spinning hull, open to the axis, its
 * air held in by spin gravity and by walls along both ends — the whole of a Bishop ring, and each half
 * of a McKendree pair, which is the same thing stretched to ten times its radius in length.
 *
 * Built about the Y axis at R = 1 (the spin radius), `width` long along it. From the design record:
 *  - when the design stacks decks (`levelCount`, `ceilingHeightM`), they run inward from the 1 g floor
 *    and the open land is the innermost of them, with the deck stack hidden behind the end walls;
 *  - the land is painted **continental** at its real size (landMaterial), under a **cloud deck**
 *    CLOUD_HEIGHT_M above it whose shadows it shows, and a translucent **haze** above that;
 *  - the end walls rise WALL_HEIGHT_M above the land — about the depth of the atmosphere they hold —
 *    buttressed by ribs on their outer faces, from an outer hull HULL_DEPTH_M under the 1 g floor.
 *
 * Neither is sunlit — sunlight can't reach land that faces the axis all the way round — so whatever
 * builds one supplies the light along its axis.
 */
export interface OpenSection {
  /** Everything that turns with the section. */
  group: THREE.Group;
  /** Its weather, to `update` each frame. */
  clouds: CloudCover;
  /** Radii, in R: the land, the end walls' inner edge, and the outer hull. */
  surface: number;
  wallTop: number;
  hullRadius: number;
}

export function buildOpenSection(options: {
  design: RotatingDesign;
  seed: number;
  materials: HabitatMaterials;
  /** Length along the axis, in R. */
  width: number;
}): OpenSection {
  const { design, seed, materials, width } = options;
  const R = 1;
  const metresPerUnit = design.spinRadiusM / R;
  // The open surface is the innermost deck: one ceiling height in from the 1 g floor per extra level.
  const levels = design.levelCount ?? 1;
  const surface = R - ((levels - 1) * (design.ceilingHeightM ?? 0)) / metresPerUnit;
  const wallTop = surface - WALL_HEIGHT_M / metresPerUnit;
  // The structure under the 1 g floor has real depth, so the outer hull sits clear of the land even on
  // a single-level section, whose land *is* the 1 g floor — drawn at the same radius, the two z-fight.
  const hullRadius = R + HULL_DEPTH_M / metresPerUnit;
  const strip: LandStrip = { lengthM: TAU * surface * metresPerUnit, widthM: width * metresPerUnit, periodic: true };
  const clouds = cloudCover(strip, seed);

  const group = new THREE.Group();
  group.add(
    new THREE.Mesh(buildHull(hullRadius, width, wallTop, seed), materials.hull),
    buildLand(surface, width, strip, design, seed, clouds),
    new THREE.Mesh(buildFrame(hullRadius, width, wallTop), materials.frame),
    new THREE.Mesh(buildCloudLayer(surface - CLOUD_HEIGHT_M / metresPerUnit, width), cloudMaterial(clouds)),
    new THREE.Mesh(buildHazeLayer(surface, width, wallTop), atmosphereMaterial()),
  );
  return { group, clouds, surface, wallTop, hullRadius };
}

// ---------------------------------------------------------------------------
// Layout
// ---------------------------------------------------------------------------

export const TAU = 2 * Math.PI;

/** How far the rim walls rise above the land, m — about the depth of the atmosphere they hold in. */
export const WALL_HEIGHT_M = 200_000;
/** Depth of the structure under the 1 g floor, m: the outer hull is this far outside it. */
export const HULL_DEPTH_M = 2_000;
/** Segments round the ring — enough that a 1,000 km ring's facets sag only metres between vertices. */
const AROUND = 720;
/** Buttressing ribs on the outer face of each wall. */
const WALL_RIBS = 120;
const SKY = new THREE.Color(0x8fc0ee);
/** How far short of each wall the haze and clouds stop, as a fraction of the section's width — 5 km on a 500 km Bishop ring. */
const HAZE_INSET = 0.01;
/** How much of the land shows through the haze — enough to tint it sky-blue without hiding it. */
const HAZE_OPACITY = 0.14;
/** Height of the cloud deck above the land, m — the top of a terrestrial troposphere. */
export const CLOUD_HEIGHT_M = 12_000;

function ringPoint(radius: number, angle: number, y: number): THREE.Vector3 {
  return new THREE.Vector3(radius * Math.cos(angle), y, radius * Math.sin(angle));
}

function outward(angle: number): THREE.Vector3 {
  return new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle));
}

// ---------------------------------------------------------------------------
// Hull, land, atmosphere
// ---------------------------------------------------------------------------

/** The plated structure: the outer hull under the deck stack, at `hullRadius`, and both rim walls, from the hull up to their tops. */
function buildHull(hullRadius: number, width: number, wallTop: number, seed: number): THREE.BufferGeometry {
  const half = width / 2;
  const underside = gridSurface(
    AROUND,
    8,
    (u, v) => {
      const angle = u * TAU;
      return { position: ringPoint(hullRadius, angle, (v - 0.5) * width), normal: outward(angle) };
    },
    hullPlating(seed),
  );
  const walls = [1, -1].map((side) =>
    gridSurface(
      AROUND,
      12,
      (u, v) => {
        const angle = u * TAU;
        return { position: ringPoint(wallTop + v * (hullRadius - wallTop), angle, side * half), normal: new THREE.Vector3(0, side, 0) };
      },
      hullPlating(seed + 1 + side),
    ),
  );
  return mergeGeometries([underside, ...walls]);
}

/** The open land, round the inside of the ring between the walls — painted continental at its real size, under the cloud deck's shadows. */
function buildLand(surface: number, width: number, strip: LandStrip, design: RotatingDesign, seed: number, clouds: CloudCover): THREE.Mesh {
  const geometry = gridSurface(AROUND, 1, (u, v) => {
    const angle = u * TAU;
    return { position: ringPoint(surface, angle, (v - 0.5) * width), normal: outward(angle).negate(), land: new THREE.Vector3(u, v, 0) };
  });
  const material = landMaterial(strip, { densityPerKm2: design.densityPerKm2, seed, style: 'continental', clouds });
  return new THREE.Mesh(geometry, material);
}

/**
 * The cloud deck: a sheet at `radius`, stopped HAZE_INSET short of each wall like the haze. Its
 * `landUV` maps it onto the same (along, across) as the land straight beneath, so every cloud sits
 * exactly over its own shadow.
 */
function buildCloudLayer(radius: number, width: number): THREE.BufferGeometry {
  return gridSurface(AROUND, 1, (u, v) => {
    const angle = u * TAU;
    const across = HAZE_INSET + v * (1 - 2 * HAZE_INSET);
    return { position: ringPoint(radius, angle, (across - 0.5) * width), normal: outward(angle).negate(), land: new THREE.Vector3(u, across, 0) };
  });
}


/**
 * The atmosphere: a sheet of haze between the walls, a quarter of the way up them. Stopped HAZE_INSET
 * short of each wall rather than meeting it: the haze is transparent and doesn't write depth, so where
 * its edge lies only metres behind a wall, any slack in depth precision lets it show through.
 */
function buildHazeLayer(surface: number, width: number, wallTop: number): THREE.BufferGeometry {
  const radius = surface - 0.25 * (surface - wallTop);
  return gridSurface(AROUND, 1, (u, v) => {
    const angle = u * TAU;
    return { position: ringPoint(radius, angle, (v - 0.5) * width * (1 - 2 * HAZE_INSET)), normal: outward(angle).negate() };
  });
}

/**
 * The haze: a plain translucent sheet. Built on a stock material on purpose — a hand-written shader
 * here once transformed its vertices as modelMatrix then viewMatrix on the GPU, in single precision,
 * where every stock material uses the model-view matrix three composes in double precision on the CPU.
 * At a thousand kilometres in the map's AU-scaled scene that difference threw the haze's vertices out
 * by hundreds of metres, frame to frame, and its edges flickered out through the walls.
 */
function atmosphereMaterial(): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({ color: SKY, transparent: true, opacity: HAZE_OPACITY, depthWrite: false, side: THREE.DoubleSide });
}

// ---------------------------------------------------------------------------
// Structure
// ---------------------------------------------------------------------------

/** A lip along the top of each wall, an edge where each wall meets the hull, and ribs buttressing each wall's outer face. */
function buildFrame(hullRadius: number, width: number, wallTop: number): THREE.BufferGeometry {
  const half = width / 2;
  const parts: THREE.BufferGeometry[] = [];
  for (const side of [1, -1]) {
    parts.push(horizontalRing(wallTop, side * half, hullRadius * 0.004, AROUND));
    parts.push(horizontalRing(hullRadius, side * half, hullRadius * 0.003, AROUND));
    for (let k = 0; k < WALL_RIBS; k++) {
      parts.push(radialCylinder((k / WALL_RIBS) * TAU, wallTop, hullRadius, hullRadius * 0.0025, 5, side * (half + hullRadius * 0.002)));
    }
  }
  return mergeGeometries(parts.map(toNonIndexed));
}
