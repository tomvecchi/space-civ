import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { DISKWORLD_HUB_FRACTION, DISKWORLD_REFLECTOR_TILT_DEG } from '../../../data/habitatCatalog';
import type { RotatingDesign } from '../../../data/habitatDesign';
import { diskworldDepthM, diskworldLevelRadiiM, diskworldLevelSpacingM } from '../../../data/habitatSizing';
import {
  dockingModule,
  finishModel,
  gridSurface,
  horizontalRing,
  hullPlating,
  radialCylinder,
  toNonIndexed,
  type HabitatModel,
  type SurfacePoint,
} from './habitatModel';
import { habitatMaterials, type StructuralFinish } from './habitatMaterials';
import { CLOUD_MIN_CEILING_M, cloudCover, cloudDeck, cloudyStrips, INTERIOR_CLOUD_HEIGHT_M, landBiome, landLayout, landMaterial, type CloudCover } from './landscape';
import { rimSolarAnnulus, separatePowerGear, type PowerSupply } from './powerSource';

/**
 * The Diskworld: in effect a thin Hempsell cylinder whose stacked levels don't stop at the 0.8 g line
 * but run all the way in to the hub — up to DISKWORLD_MAX_LEVELS concentric cylindrical floors stepping inward
 * from 1 g at the rim toward nothing at the axis, each spanning the disk's depth.
 *
 * The point of the shape is that every level can have direct sunlight. The spin axis points at the Sun
 * (SunAlignment 'axis') and the sunward face is **glazed**, but sunlight coming straight down the axis
 * only grazes a floor that faces the axis. So each level's roof is a **reflector**: a conical mirror
 * tilted DISKWORLD_REFLECTOR_TILT_DEG from the axis, leaning out over the level as it goes deeper, which catches the
 * light coming in through the glass above the level and throws it out across the floor — arriving like
 * a sun 60° up the sky. It works like the Stanford torus's secondary mirror ring, at every level.
 *
 * That tilt is what fixes the disk's depth. A roof leaning out by tan(30°) per unit of depth runs into
 * the floor below it at depth spacing / tan(30°); stopping a quarter of the spacing short, as
 * headroom at the bottom of each level, makes the depth about 1.3 times the level
 * spacing. Spacing is DECK_SPACING_MIN_M (100 m), or a hundredth of the disk's radius on a large one so
 * there are never more than DISKWORLD_MAX_LEVELS — so a small disk is a few 100 m levels, and the largest a
 * hundred levels ~450 m apart in a disk the better part of a kilometre deep, almost solid green seen
 * through its glass. These rules live with the sizing (habitatSizing.ts's `diskworldLevelSpacingM` and
 * the rest), so the inspector reads the same levels and depth the model draws.
 *
 * Between each floor and the next level's reflector is a solid wedge of structure, its top edge meeting
 * the glass — so there's nowhere along a level boundary to see through. The shadow face and rim are
 * opaque, shielded hull; at the hub on the shadow side a spindle runs out to a stationary **docking
 * module**, as on the Kalpana and Hempsell.
 *
 * Its **power** (powerSource.ts) can't go on the hull: the whole sunward face is glazing over the
 * levels. Instead an annulus of panels square to the Sun rings the rim, in the disk's own plane, on a
 * bearing race the disk turns inside — so it shades nothing, and stays still (see rimSolarAnnulus).
 * Past SOLAR_POWER_MAX_AU, a fusion plant hangs beyond the docking module instead.
 *
 * The floors are drawn as one instanced unit ring, scaled to each level's radius, and the land shader
 * keeps each ring's cells and towns their usual size on the ground (see landMaterial's `landInstance`).
 */
export function buildDiskworld(design: RotatingDesign, seed: number, finish?: StructuralFinish, power?: PowerSupply): HabitatModel {
  const R = 1;
  const materials = habitatMaterials(finish);
  const layout = diskLayout(design, R);
  const metresPerUnit = design.spinRadiusM / R;

  // Clouds over the levels with the headroom for them: floor to reflector, at its highest — by the glass.
  const cloudy = cloudyStrips(layout.floorRadii.map(() => glassHeadroom(layout) * metresPerUnit));
  const clouds = cloudy
    ? cloudCover({ lengthM: TAU * layout.floorRadii[0] * metresPerUnit, widthM: layout.thickness * metresPerUnit, periodic: true }, seed, { strips: cloudy })
    : undefined;

  const rotor = new THREE.Group();
  rotor.add(
    new THREE.Mesh(buildShell(layout, seed), materials.hull),
    new THREE.Mesh(buildGlazing(layout), materials.glass),
    buildLevels(layout, design, seed, clouds),
    new THREE.Mesh(buildRotorFrame(layout), materials.frame),
  );
  if (layout.floorRadii.length > 0) {
    rotor.add(new THREE.Mesh(buildReflectors(layout), materials.facetMirror));
    rotor.add(new THREE.Mesh(buildLevelCaps(layout), materials.frame));
  }
  if (clouds && cloudy) {
    rotor.add(cloudDeck(buildCloudSheets(layout, cloudy, INTERIOR_CLOUD_HEIGHT_M / metresPerUnit, CLOUD_MIN_CEILING_M / metresPerUnit), clouds));
  }
  const stator = new THREE.Mesh(mergeGeometries(dockingModule(layout.bearingY, DOCK_SCALE_R * R, -1).map(toNonIndexed)), materials.frame);

  const content = new THREE.Group();
  content.add(rotor, stator);
  content.add(
    ...(power?.mounting === 'array' && power.solarArrayAreaM2 !== undefined
      ? rimSolarAnnulus(power.solarArrayAreaM2 / metresPerUnit ** 2, R, layout.thickness, materials, seed)
      : separatePowerGear(
          power,
          { unitM: metresPerUnit, anchorY: layout.bearingY - 0.68 * DOCK_SCALE_R * R, alignment: 'axis', clearRadius: 1.05 * R },
          materials,
          seed,
        )),
  );
  return finishModel({
    content,
    kmPerUnit: design.spinRadiusM / 1000 / R,
    spinners: [{ object: rotor, direction: 1 }],
    spinRateRpm: design.spinRateRpm,
    // From the sunward side, at an angle, looking in through the glazed face and down the slots.
    viewDirection: new THREE.Vector3(0.45, 1, 0.75),
    sunAlignment: 'axis',
    animate: clouds ? (elapsedS) => clouds.update(elapsedS) : undefined,
  });
}

// ---------------------------------------------------------------------------
// Layout
// ---------------------------------------------------------------------------

const TAU = 2 * Math.PI;
/** Width of the structural cap on each wedge's top, as a fraction of the level spacing. Taken out of the level's headroom: the reflector starts that much further out. */
const LEVEL_CAP = 0.1;
const REFLECTOR_TILT = (DISKWORLD_REFLECTOR_TILT_DEG * Math.PI) / 180;

/** How far beyond the shadow face the docking module's bearing sits, in R. */
const SPINDLE_R = 0.12;
/** Size of the docking module, as a scale on its standard proportions (see dockingModule), in R. */
const DOCK_SCALE_R = 0.3;
const GLAZING_SPOKES = 36;
const GLAZING_RINGS = 8;

interface DiskLayout {
  R: number;
  spacing: number;
  thickness: number;
  hubRadius: number;
  /** Radius of each level's floor, outermost first, down to the hub. */
  floorRadii: number[];
  bearingY: number;
}

function diskLayout(design: RotatingDesign, R: number): DiskLayout {
  // The level rules live with the sizing (habitatSizing.ts), where the inspector reads them too.
  const metresPerUnit = design.spinRadiusM / R;
  const spacing = diskworldLevelSpacingM(design.spinRadiusM) / metresPerUnit;
  const thickness = diskworldDepthM(design.spinRadiusM) / metresPerUnit;
  const hubRadius = DISKWORLD_HUB_FRACTION * R;
  const floorRadii = diskworldLevelRadiiM(design.spinRadiusM).map((radiusM) => radiusM / metresPerUnit);
  return {
    R,
    spacing,
    thickness,
    hubRadius,
    floorRadii,
    bearingY: -(thickness / 2 + SPINDLE_R * R),
  };
}

function diskPoint(radius: number, angle: number, y: number): THREE.Vector3 {
  return new THREE.Vector3(radius * Math.cos(angle), y, radius * Math.sin(angle));
}

function outward(angle: number): THREE.Vector3 {
  return new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle));
}

/** An annulus across the disk at height `y`, from the hub to the rim, facing `facing` (±1 along Y). */
function annulus(layout: DiskLayout, y: number, facing: number): (u: number, v: number) => SurfacePoint {
  return (u, v) => {
    const angle = u * TAU;
    const radius = layout.hubRadius + v * (layout.R - layout.hubRadius);
    return { position: diskPoint(radius, angle, y), normal: new THREE.Vector3(0, facing, 0) };
  };
}

/** A unit-radius floor round the axis, the disk's depth wide, facing the axis — scaled per instance to each level's radius. */
function unitFloor(thickness: number): THREE.BufferGeometry {
  return gridSurface(144, 1, (u, v) => {
    const angle = u * TAU;
    return {
      position: diskPoint(1, angle, (v - 0.5) * thickness),
      normal: outward(angle).negate(),
      land: new THREE.Vector3(u, v, 0),
    };
  });
}

// ---------------------------------------------------------------------------
// Shell, glazing, levels
// ---------------------------------------------------------------------------

/** The opaque, plated hull: the shadow-side face — the far wall of every level's slot, seen from inside — and the rim. */
function buildShell(layout: DiskLayout, seed: number): THREE.BufferGeometry {
  const { R, thickness } = layout;
  const face = gridSurface(144, 24, annulus(layout, -thickness / 2, -1), hullPlating(seed));
  const rim = gridSurface(
    192,
    6,
    (u, v) => {
      const angle = u * TAU;
      return { position: diskPoint(R, angle, (v - 0.5) * thickness), normal: outward(angle) };
    },
    hullPlating(seed + 1),
  );
  return mergeGeometries([face, rim]);
}

/** The sunward face: glass from the hub to the rim. */
function buildGlazing(layout: DiskLayout): THREE.BufferGeometry {
  return gridSurface(96, 8, annulus(layout, layout.thickness / 2, 1));
}

/**
 * Every level's floor — one instanced unit ring, scaled to each radius, facing the axis. Each instance
 * carries `landInstance` (its length as a fraction of the outermost floor's, and its index), so the
 * land shader gives every ring whole 10 m cells and fixed-size towns, and its own seed.
 */
function buildLevels(layout: DiskLayout, design: RotatingDesign, seed: number, clouds: CloudCover | undefined): THREE.InstancedMesh {
  const { R, thickness, floorRadii } = layout;
  const geometry = unitFloor(thickness);
  const outer = floorRadii[0];
  const instances = new Float32Array(floorRadii.length * 2);
  floorRadii.forEach((radius, level) => {
    instances[level * 2] = radius / outer;
    instances[level * 2 + 1] = level;
  });
  geometry.setAttribute('landInstance', new THREE.InstancedBufferAttribute(instances, 2));

  const metresPerUnit = design.spinRadiusM / R;
  const material = landMaterial(
    { lengthM: TAU * outer * metresPerUnit, widthM: thickness * metresPerUnit, periodic: true },
    { densityPerKm2: design.densityPerKm2, seed, layout: landLayout(seed), biome: landBiome(seed), clouds },
  );
  const mesh = new THREE.InstancedMesh(geometry, material, floorRadii.length);
  const matrix = new THREE.Matrix4();
  floorRadii.forEach((radius, level) => mesh.setMatrixAt(level, matrix.makeScale(radius, 1, radius)));
  return mesh;
}

/** A level's headroom, in R: from its floor to its reflector where that's highest, at the glass. */
function glassHeadroom(layout: DiskLayout): number {
  return layout.spacing * (1 - LEVEL_CAP);
}

/**
 * The cloud deck over each level from `cloudy[0]` to `cloudy[1]`: a band `height` in from its floor,
 * from the glass back across the level as far as the reflector, leaning in over it, still leaves
 * `minCeiling` of headroom. Its `landUV` is the floor's beneath — that ring's (along, across) and
 * level, as the instanced floor's `landInstance` gives them — so each cloud sits over its own shadow.
 */
function buildCloudSheets(layout: DiskLayout, cloudy: [number, number], height: number, minCeiling: number): THREE.BufferGeometry {
  const { thickness, floorRadii } = layout;
  const lean = thickness * Math.tan(REFLECTOR_TILT);
  // How far back from the glass (0…1 of the depth) the headroom stays over the minimum.
  const depth = Math.min(1, Math.max(0, (glassHeadroom(layout) - minCeiling) / lean));
  const sheets: THREE.BufferGeometry[] = [];
  for (let level = cloudy[0]; level <= cloudy[1]; level++) {
    const radius = floorRadii[level] - height;
    sheets.push(
      gridSurface(144, 2, (u, v) => {
        const angle = u * TAU;
        const y = (0.5 - v * depth) * thickness;
        return { position: diskPoint(radius, angle, y), normal: outward(angle).negate(), land: new THREE.Vector3(u, 0.5 + y / thickness, level) };
      }),
    );
  }
  return mergeGeometries(sheets);
}

/**
 * Each level's roof: a conical reflector from the glass, just outside the cap on the wedge's top (see
 * buildLevelCaps), leaning out at REFLECTOR_TILT to the back face, short of the level's own floor by
 * what's left of the headroom. Faces out and up, toward the glass and the floor: sunlight coming down
 * the axis leaves it 30° below horizontal, across the floor. The wedge between it and the next floor in
 * is solid structure.
 */
function buildReflectors(layout: DiskLayout): THREE.BufferGeometry {
  const { thickness, floorRadii, spacing } = layout;
  const lean = thickness * Math.tan(REFLECTOR_TILT);
  return mergeGeometries(
    floorRadii.map((floor) => {
      const top = floor - spacing + LEVEL_CAP * spacing;
      return gridSurface(144, 1, (u, v) => {
        const angle = u * TAU;
        const radius = top + v * lean;
        return {
          position: diskPoint(radius, angle, (0.5 - v) * thickness),
          // Perpendicular to the slope (lean out, down): out from the axis and up toward the glass.
          normal: outward(angle).multiplyScalar(thickness).setY(lean).normalize(),
        };
      });
    }),
  );
}

/**
 * The top of each wedge, under the glass: a ring LEVEL_CAP of the spacing wide between the next floor
 * in and the reflector, so every level boundary shows as a band of structure seen face-on, rather than
 * the zero-width edge where a floor meets a reflector. Set a hair below the glass, which doesn't write
 * depth and would otherwise fight it.
 */
function buildLevelCaps(layout: DiskLayout): THREE.BufferGeometry {
  const { thickness, floorRadii, spacing } = layout;
  const y = thickness / 2 - thickness * 0.002;
  return mergeGeometries(
    floorRadii.map((floor) => {
      const inner = floor - spacing;
      return gridSurface(144, 1, (u, v) => {
        const angle = u * TAU;
        return { position: diskPoint(inner + v * LEVEL_CAP * spacing, angle, y), normal: new THREE.Vector3(0, 1, 0) };
      });
    }),
  );
}

// ---------------------------------------------------------------------------
// Structure that turns with the disk
// ---------------------------------------------------------------------------

/** Glazing bars over the sunward face, the rim's edges, the hub drum, and the shadow-side spindle and bearing. */
function buildRotorFrame(layout: DiskLayout): THREE.BufferGeometry {
  const { R, thickness, hubRadius, bearingY } = layout;
  const half = thickness / 2;
  // Bars sized to the disk, which can be thinner than any bar sized to R.
  const bar = Math.min(R * 0.004, thickness * 0.15);
  const parts: THREE.BufferGeometry[] = [];

  for (let k = 0; k < GLAZING_SPOKES; k++) {
    parts.push(radialCylinder((k / GLAZING_SPOKES) * TAU, hubRadius, R, bar, 5, half + bar * 0.5));
  }
  for (let k = 1; k < GLAZING_RINGS; k++) {
    const radius = hubRadius + (k / GLAZING_RINGS) * (R - hubRadius);
    parts.push(horizontalRing(radius, half + bar * 0.5, bar, 160));
  }
  for (const y of [half, -half]) parts.push(horizontalRing(R, y, Math.min(R * 0.012, thickness * 0.3), 192));

  // The hub: a drum through the disk, capped on the sunward side.
  const hubHeight = Math.max(thickness * 1.2, R * 0.02);
  parts.push(new THREE.CylinderGeometry(hubRadius, hubRadius, hubHeight, 32));
  parts.push(new THREE.CylinderGeometry(hubRadius * 0.7, hubRadius, R * 0.01, 32).translate(0, hubHeight / 2 + R * 0.005, 0));

  // The shadow-side spindle, out to the bearing the docking module turns against.
  const spindleTop = -hubHeight / 2;
  parts.push(new THREE.CylinderGeometry(R * 0.015, R * 0.015, spindleTop - bearingY, 16).translate(0, (spindleTop + bearingY) / 2, 0));
  parts.push(new THREE.CylinderGeometry(R * 0.04, R * 0.04, R * 0.015, 24).translate(0, bearingY, 0));

  return mergeGeometries(parts.map(toNonIndexed));
}
