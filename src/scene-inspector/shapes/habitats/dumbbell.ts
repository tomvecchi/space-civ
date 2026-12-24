import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { DumbbellDesign } from '../../../data/habitatDesign';
import {
  dockingModule,
  finishModel,
  gridSurface,
  horizontalRing,
  hullPlating,
  radialCylinder,
  toNonIndexed,
  type HabitatModel,
} from './habitatModel';
import { habitatMaterials, type HabitatMaterials, type StructuralFinish } from './habitatMaterials';
import { cloudCover, cloudDeck, cloudyStrips, INTERIOR_CLOUD_HEIGHT_M, landBiome, landLayout, landMaterial, varyLandByHull } from './landscape';
import { separatePowerGear, tetherDisk, type PowerSupply } from './powerSource';

/**
 * The dumbbell — after the tethered-sphere habitats of arXiv:2004.02241: 2 to 10 spheres spun round a
 * hub on tethers, a "bolo" for two and an "asterisk" for more. A sphere is the shape that shields the
 * most volume for the least skin, which is the case for the type.
 *
 * Built at R = 1 (the spin radius) and normalised by finishModel. From the design record:
 *  - `sphereCount` spheres of `sphereRadiusM`, each with its outer face on the spin radius — at
 *    DUMBBELL_TETHER_RADIUS_RATIO that keeps a whole sphere inside 1.0–0.8 g;
 *  - each sphere's floors, `floorsPerSphere` of them, stacked across it perpendicular to its tether —
 *    level surfaces in a tethered sphere are near-flat at that ratio — each covered in the shared
 *    landscape (landscape.ts) at its real size, its underside the **artificial sky** of the storey
 *    below, since nothing here has daylight;
 *  - a **ring road** joining the spheres near the 1 g level (notes/types.md), so nobody has to cross the
 *    weightless hub to visit the next sphere;
 *  - spin at the design's own rate.
 *
 * The canonical design has no windows — it lights itself — which would leave nothing to see but a
 * plain ball. So each sphere is glazed (see SHELL_STYLE) — all over on a lattice of ribs, or in vertical
 * bands — more for looks than for light, but through the glass the floors show stacked one above
 * another.
 *
 * Each **tether** is tapered as the sizing prices it (see tetherMassRatio): held at the material's
 * allowable stress all the way along, which makes its cross-section grow toward the hub as
 * exp[(T² − r²)/(2·r_max·T)]. So how much it visibly tapers is real: a short fiber tether hardly at
 * all, a long or metal one a great deal. With fewer than four spheres, spokes from the hub hold up the
 * ring road between them.
 *
 * The spin axis points at the Sun (SunAlignment 'axis'), so the spheres sweep a plane square to the
 * sunlight and never shadow one another. On the shadow side of the hub a spindle runs out to a
 * stationary **docking module**, as on the other spun habitats.
 *
 * Its **power** (powerSource.ts): that same plane is square to the Sun, so when the design's
 * `solarArrayAreaM2` fits inside the spheres' inner faces it is a **disk** of panels across the tethers,
 * turning with them. Otherwise a stationary annulus beyond the docking module, out past the spheres'
 * sweep; past SOLAR_POWER_MAX_AU, a fusion plant there instead.
 */
export function buildDumbbell(design: DumbbellDesign, seed: number, maxRadiusM: number, finish?: StructuralFinish, power?: PowerSupply): HabitatModel {
  const R = 1;
  const r = design.sphereRadiusM / design.spinRadiusM;
  const materials = habitatMaterials(finish);
  const floors = floorHeights(r, design.floorsPerSphere);

  // One sphere's shell, ceilings and frames, shared by every sphere — built with its tether running
  // along +Y (outward, the direction of spin gravity), then turned out to each sphere's place round the
  // hub. Its floors are each sphere's own (see buildFloors), so no two spheres share a landscape.
  const sphereMeshes = buildSphere(r, floors, seed, materials);
  const landWidthM = 2 * design.sphereRadiusM;
  const strip = { lengthM: landWidthM, widthM: landWidthM, periodic: false };
  // Clouds over whichever floors have the headroom: up to the underside of the floor above, the top
  // floor up to the shell. (Spin gravity is outward, along +Y here, so "up" is −Y.)
  const unitM = design.spinRadiusM / R;
  const thickness = floorThickness(r, floors);
  const ceilingsM = floors.map((y, level) => (level + 1 < floors.length ? y - (floors[level + 1] + thickness) : y + r) * unitM);
  const cloudy = cloudyStrips(ceilingsM);
  // Strips are numbered on through the spheres (see buildFloors), so the same floors of every sphere repeat every floors.length.
  const clouds = cloudy ? cloudCover(strip, seed, { strips: cloudy, every: floors.length }) : undefined;
  const land = landMaterial(strip, { densityPerKm2: design.densityPerKm2, seed, layout: landLayout(seed), biome: landBiome(seed), clouds });
  const centreRadius = R - r;
  const rotor = new THREE.Group();
  for (let k = 0; k < design.sphereCount; k++) {
    const angle = (k / design.sphereCount) * TAU;
    const sphere = new THREE.Group();
    for (const mesh of sphereMeshes) sphere.add(mesh.clone());
    sphere.add(buildFloors(r, floors, k, land));
    // Each sphere is a hull of its own, with its own climate.
    varyLandByHull(sphere, k);
    if (clouds && cloudy) {
      const decks: THREE.BufferGeometry[] = [];
      for (let level = cloudy[0]; level <= cloudy[1]; level++) {
        decks.push(floorDisk(r, floors[level] - INTERIOR_CLOUD_HEIGHT_M / unitM, -1, k * floors.length + level));
      }
      sphere.add(cloudDeck(mergeGeometries(decks), clouds));
    }
    // Local +Y (outward along the tether) → +X, then round to this sphere's angle.
    sphere.quaternion
      .setFromAxisAngle(UP, -angle)
      .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -Math.PI / 2));
    sphere.position.set(centreRadius * Math.cos(angle), 0, centreRadius * Math.sin(angle));
    rotor.add(sphere);
  }
  rotor.add(new THREE.Mesh(buildTethersAndRoad(R, r, design.sphereCount, maxRadiusM / design.spinRadiusM), materials.frame));

  if (power?.mounting === 'tetherDisk' && power.solarArrayAreaM2 !== undefined) {
    rotor.add(...tetherDisk(power.solarArrayAreaM2 / unitM ** 2, HUB_RADIUS * r, materials, seed));
  }
  const stator = new THREE.Mesh(mergeGeometries(dockingModule(-hubSpindleLength(r), dockScale(r), -1).map(toNonIndexed)), materials.frame);

  const content = new THREE.Group();
  content.add(rotor, stator);
  content.add(
    ...separatePowerGear(
      power,
      { unitM, anchorY: -hubSpindleLength(r) - 0.68 * dockScale(r), alignment: 'axis', clearRadius: 1.05 * R },
      materials,
      seed,
    ),
  );
  return finishModel({
    content,
    kmPerUnit: design.spinRadiusM / 1000 / R,
    spinners: [{ object: rotor, direction: 1 }],
    spinRateRpm: design.spinRateRpm,
    // From above the plane the spheres turn in, at an angle.
    viewDirection: new THREE.Vector3(0.5, 0.9, 0.8),
    sunAlignment: 'axis',
    animate: clouds ? (elapsedS) => clouds.update(elapsedS) : undefined,
  });
}

// ---------------------------------------------------------------------------
// Layout
// ---------------------------------------------------------------------------

const TAU = 2 * Math.PI;
const UP = new THREE.Vector3(0, 1, 0);

/**
 * How each sphere's shell is glazed:
 *  - 'bands': WINDOW_BANDS vertical window bands, pole to pole, between plated ribs as wide as they are;
 *  - 'glazed': glass all over between small plated polar caps, carried on a lattice of ribs and
 *    rings — the same treatment as a Diskworld's glazed face or a Kalpana's end cap.
 */
type ShellStyle = 'bands' | 'glazed';
const SHELL_STYLE: ShellStyle = 'glazed';
const WINDOW_BANDS = 12;
/** How close to each pole the glass runs, from the pole: the caps beyond are hull. Smaller when the whole shell is glazed — the caps then only have to carry the tether and the outer pole. */
const WINDOW_CAP = ((SHELL_STYLE === 'glazed' ? 12 : 22) * Math.PI) / 180;
/** A glazed shell's lattice: meridian ribs (every fourth a heavier main rib) and rings of latitude. */
const GLAZED_RIBS = 24;
const GLAZED_RING_SPACING = (15 * Math.PI) / 180;
/** Thickness of a tether where it meets its sphere, as a fraction of the sphere radius. Thicker toward the hub, by the taper. */
const TETHER_TIP_RADIUS = 0.035;
/** The thickest a tether is drawn at its hub end, as a fraction of the sphere radius — see taperedTether. */
const MAX_TETHER_RADIUS = 0.3;
/** Ring-road spokes are lighter: they carry only the road. */
const SPOKE_TIP_RADIUS = 0.015;
/** How thick each floor is — its structure, between the land on top and the sky beneath — as a fraction of the storey height. */
const FLOOR_THICKNESS = 0.15;
/** The hub at the centre, as a multiple of the sphere radius. */
const HUB_RADIUS = 0.45;
/** The ring road's distance out from the sphere centres, as a fraction of the sphere radius — near the outer, 1 g face. */
const RING_ROAD_OFFSET = 0.55;

/**
 * The height (along the sphere's tether axis, +Y outward) of each floor, outermost first. Spaced evenly
 * across the sphere, `floors` of them — the design's own count, so the spacing comes out at its
 * DUMBBELL_FLOOR_SPACING_M.
 */
function floorHeights(r: number, floors: number): number[] {
  const count = Math.max(1, Math.round(floors));
  const storey = (2 * r) / count;
  return Array.from({ length: count }, (_, k) => r - (k + 0.5) * storey);
}

function hubSpindleLength(r: number): number {
  return r * 2.2;
}

function dockScale(r: number): number {
  return r * 1.2;
}

/** A point on a sphere of radius `r` about the origin: `phi` from +Y (the outer pole), `theta` round. */
function spherePoint(r: number, phi: number, theta: number): THREE.Vector3 {
  return new THREE.Vector3(r * Math.sin(phi) * Math.cos(theta), r * Math.cos(phi), r * Math.sin(phi) * Math.sin(theta));
}

// ---------------------------------------------------------------------------
// One sphere
// ---------------------------------------------------------------------------

function buildSphere(r: number, floors: number[], seed: number, materials: HabitatMaterials): THREE.Mesh[] {
  const { opaque, windows } = buildShell(r, seed);
  return [
    new THREE.Mesh(opaque, materials.hull),
    new THREE.Mesh(windows, materials.glass),
    new THREE.Mesh(buildCeilings(r, floors), materials.artificialSky),
    new THREE.Mesh(buildFloorRims(r, floors), materials.frame),
    new THREE.Mesh(buildWindowFrames(r), materials.frame),
  ];
}

/** The shell, split into opaque plated hull and glass, per SHELL_STYLE. The polar caps are always plated. */
function buildShell(r: number, seed: number): { opaque: THREE.BufferGeometry; windows: THREE.BufferGeometry } {
  const surface = (phiFrom: number, phiTo: number, thetaFrom: number, thetaTo: number) => (u: number, v: number) => {
    const phi = phiFrom + v * (phiTo - phiFrom);
    const theta = thetaFrom + u * (thetaTo - thetaFrom);
    return { position: spherePoint(r, phi, theta), normal: spherePoint(1, phi, theta) };
  };
  const capRows = 6;
  const bandRows = 24;
  const opaque: THREE.BufferGeometry[] = [
    gridSurface(64, capRows, surface(0, WINDOW_CAP, 0, TAU), hullPlating(seed)),
    gridSurface(64, capRows, surface(Math.PI - WINDOW_CAP, Math.PI, 0, TAU), hullPlating(seed + 1)),
  ];
  const windows: THREE.BufferGeometry[] = [];
  if (SHELL_STYLE === 'glazed') {
    windows.push(gridSurface(64, bandRows, surface(WINDOW_CAP, Math.PI - WINDOW_CAP, 0, TAU)));
  } else {
    const sector = TAU / (2 * WINDOW_BANDS);
    for (let k = 0; k < 2 * WINDOW_BANDS; k++) {
      const piece = surface(WINDOW_CAP, Math.PI - WINDOW_CAP, k * sector, (k + 1) * sector);
      if (k % 2 === 1) windows.push(gridSurface(4, bandRows, piece));
      else opaque.push(gridSurface(4, bandRows, piece, hullPlating(seed + 2 + k)));
    }
  }
  return { opaque: mergeGeometries(opaque), windows: mergeGeometries(windows) };
}

/** A disk across the sphere at height `y`, facing `facing` (±1 along Y), sized to where it meets the shell. */
function floorDisk(r: number, y: number, facing: number, level: number | null): THREE.BufferGeometry {
  const radius = Math.sqrt(Math.max(r * r - y * y, 0)) * 0.995;
  return gridSurface(48, 3, (u, v) => {
    const theta = u * TAU;
    const position = new THREE.Vector3(v * radius * Math.cos(theta), y, v * radius * Math.sin(theta));
    return {
      position,
      normal: new THREE.Vector3(0, facing, 0),
      // Landscape laid flat across the sphere's width — a square strip 2r on a side, its middle under the floor.
      land: level === null ? undefined : new THREE.Vector3((position.x / r + 1) / 2, (position.z / r + 1) / 2, level),
    };
  });
}

/**
 * One sphere's floors, facing up — toward the hub, against spin gravity — covered in landscape at its
 * real size. The landscape is seeded by strip index, so each floor gets its own: numbered on from the
 * spheres before it (`sphereIndex` × floors per sphere), so that no floor repeats another anywhere in
 * the cluster.
 */
function buildFloors(r: number, floors: number[], sphereIndex: number, material: THREE.Material): THREE.Mesh {
  const firstLevel = sphereIndex * floors.length;
  const geometry = mergeGeometries(floors.map((y, level) => floorDisk(r, y, -1, firstLevel + level)));
  return new THREE.Mesh(geometry, material);
}

/** Every floor's underside — the artificial sky of the storey below it — the floor's thickness beneath it. */
function buildCeilings(r: number, floors: number[]): THREE.BufferGeometry {
  const thickness = floorThickness(r, floors);
  return mergeGeometries(floors.map((y) => floorDisk(r, y + thickness, 1, null)));
}

/**
 * The rim of each floor, between its land on top and its sky beneath, where it meets the shell — so a
 * floor reads as a slab seen edge-on through the glass rather than vanishing into a line.
 */
function buildFloorRims(r: number, floors: number[]): THREE.BufferGeometry {
  const thickness = floorThickness(r, floors);
  return mergeGeometries(
    floors.map((floor) =>
      gridSurface(48, 1, (u, v) => {
        const theta = u * TAU;
        const y = floor + v * thickness;
        const radius = Math.sqrt(Math.max(r * r - y * y, 0)) * 0.995;
        return { position: new THREE.Vector3(radius * Math.cos(theta), y, radius * Math.sin(theta)), normal: new THREE.Vector3(Math.cos(theta), 0, Math.sin(theta)) };
      }),
    ),
  );
}

/** A floor's structural thickness: FLOOR_THICKNESS of the storey height. */
function floorThickness(r: number, floors: number[]): number {
  return ((2 * r) / floors.length) * FLOOR_THICKNESS;
}

/**
 * The frame over the glass: a rib down each band edge for 'bands', or for 'glazed' the lattice of
 * meridian ribs and latitude rings; and a heavier ring round each polar cap's edge either way.
 */
function buildWindowFrames(r: number): THREE.BufferGeometry {
  const skin = r * 1.004;
  const parts: THREE.BufferGeometry[] = [];
  // A rib from cap to cap at longitude θ. TorusGeometry's arc starts at +X and runs toward +Y; a point
  // at angle a from +X is at φ = 90° − a from the +Y pole, so φ from WINDOW_CAP to 180° − WINDOW_CAP is
  // a from −(90° − WINDOW_CAP) up.
  const rib = (theta: number, thickness: number): THREE.BufferGeometry => {
    const frame = new THREE.TorusGeometry(skin, thickness, 5, 48, Math.PI - 2 * WINDOW_CAP);
    frame.rotateZ(-(Math.PI / 2 - WINDOW_CAP));
    frame.rotateY(-theta);
    return frame;
  };
  if (SHELL_STYLE === 'glazed') {
    for (let k = 0; k < GLAZED_RIBS; k++) parts.push(rib((k / GLAZED_RIBS) * TAU, r * (k % 4 === 0 ? 0.014 : 0.007)));
    for (let phi = WINDOW_CAP + GLAZED_RING_SPACING; phi < Math.PI - WINDOW_CAP - 1e-6; phi += GLAZED_RING_SPACING) {
      parts.push(horizontalRing(skin * Math.sin(phi), skin * Math.cos(phi), r * 0.006, 96));
    }
  } else {
    const sector = TAU / (2 * WINDOW_BANDS);
    for (let k = 0; k < 2 * WINDOW_BANDS; k++) parts.push(rib(k * sector, r * 0.008));
  }
  for (const phi of [WINDOW_CAP, Math.PI - WINDOW_CAP]) {
    parts.push(horizontalRing(skin * Math.sin(phi), skin * Math.cos(phi), r * 0.012, 96));
  }
  return mergeGeometries(parts.map(toNonIndexed));
}

// ---------------------------------------------------------------------------
// Tethers, ring road, hub
// ---------------------------------------------------------------------------


/**
 * A tapered tether lying along the radial direction at `angle`, from `from` to `to` out from the axis:
 * held at constant stress, its cross-section goes as exp[(T² − x²)/(2·r_max·T)] at distance x out —
 * thickest at the hub — so its radius goes as the square root of that. `tipRadius` is its radius at `to`.
 */
function taperedTether(angle: number, from: number, to: number, tipRadius: number, maxThickness: number, spinRadius: number, maxRadius: number, y = 0): THREE.BufferGeometry {
  const area = (x: number): number => Math.exp((spinRadius * spinRadius - x * x) / (2 * maxRadius * spinRadius));
  const steps = 16;
  const profile: THREE.Vector2[] = [];
  for (let step = 0; step <= steps; step++) {
    const x = from + (step / steps) * (to - from);
    // Capped for drawing's sake: a tether far past its material's r_max (a long metal one) tapers by a
    // factor of hundreds, and drawn true it would dwarf the spheres it holds.
    profile.push(new THREE.Vector2(Math.min(tipRadius * Math.sqrt(area(x) / area(to)), maxThickness), x));
  }
  // Lathed round Y, then laid along +X and swung round to `angle`.
  const tether = new THREE.LatheGeometry(profile, 10);
  tether.rotateZ(-Math.PI / 2);
  tether.translate(0, y, 0);
  tether.rotateY(-angle);
  return tether;
}

/**
 * A tapered tether from the hub out to each sphere's inner pole, with a collar where it meets the
 * sphere; the ring road through every sphere near its outer face, held up between the spheres by
 * spokes when there are fewer than four of them; the hub; and the spindle out of the hub's shadow side
 * to the docking module's bearing. `maxRadius` is the material's r_max, in the same units as `R`.
 */
function buildTethersAndRoad(R: number, r: number, sphereCount: number, maxRadius: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const hub = HUB_RADIUS * r;
  const innerPole = R - 2 * r;
  const road = R - r + RING_ROAD_OFFSET * r;
  for (let k = 0; k < sphereCount; k++) {
    const angle = (k / sphereCount) * TAU;
    parts.push(taperedTether(angle, hub * 0.8, innerPole + 0.02 * r, TETHER_TIP_RADIUS * r, MAX_TETHER_RADIUS * r, R, maxRadius));
    parts.push(radialCylinder(angle, innerPole - 0.12 * r, innerPole + 0.04 * r, r * 0.2, 16));
  }
  parts.push(horizontalRing(road, 0, r * 0.06, Math.max(96, sphereCount * 48)));
  if (sphereCount < 4) {
    // Spokes to the ring road midway between each pair of spheres.
    for (let k = 0; k < sphereCount; k++) {
      const angle = ((k + 0.5) / sphereCount) * TAU;
      parts.push(taperedTether(angle, hub * 0.8, road, SPOKE_TIP_RADIUS * r, MAX_TETHER_RADIUS * r * 0.5, R, maxRadius));
      parts.push(radialCylinder(angle, road - 0.1 * r, road + 0.02 * r, r * 0.09, 12));
    }
  }

  parts.push(new THREE.SphereGeometry(hub, 32, 16));
  const spindle = hubSpindleLength(r);
  parts.push(new THREE.CylinderGeometry(r * 0.08, r * 0.08, spindle - hub * 0.5, 12).translate(0, -(spindle + hub * 0.5) / 2, 0));
  parts.push(new THREE.CylinderGeometry(r * 0.22, r * 0.22, r * 0.08, 24).translate(0, -spindle, 0));
  return mergeGeometries(parts.map(toNonIndexed));
}
