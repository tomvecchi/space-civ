import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { HabitatDesign } from '../../../data/habitatDesign';
import { designPowerW, powerMounting, type PowerMounting } from '../../../data/habitatSizing';
import { buildFusionPlant } from './fusionPlant';
import { gridSurface, horizontalRing, strut, toNonIndexed, type SunAlignment } from './habitatModel';
import type { HabitatMaterials } from './habitatMaterials';
import { tileTint } from './solarCollectors';

/**
 * A spun habitat's power, drawn to scale from its design (see `powerMounting` in habitatSizing for
 * which of these a habitat gets, and why):
 *  - **hull-mounted** panels — a band round a Kalpana's or Hempsell's hull or a Stanford torus's bowl,
 *    drawn by the model itself with `hullSolarBand`, since only it knows its hull's shape;
 *  - a dumbbell's **tether disk** (`tetherDisk`), turning with the tethers that hold it;
 *  - **separate arrays** that don't turn, hung off the axis at the habitat's docking (or anti-Sun) end —
 *    a pair of **wings** for a habitat whose axis lies across the sunlight ('azimuth'), which can face
 *    the Sun from the axis just as the Millennial Sphere's do; and for one whose axis points at the Sun
 *    ('axis'), an **annulus** square to it, out past everything on the sunward side so it shades none of
 *    the habitat's own light, and nothing of the habitat's shades it;
 *  - past SOLAR_POWER_MAX_AU, a **fusion plant** (fusionPlant.ts) on a boom out of that same end.
 */
export interface PowerSupply {
  mounting: PowerMounting;
  /** Sun-pointing array area, m² — absent on fusion. */
  solarArrayAreaM2?: number;
  /** What the habitat draws, W — sizes the fusion plant. */
  powerW: number;
}

/** A design's power, as the models need it — undefined where there is none to show. */
export function powerSupply(design: HabitatDesign): PowerSupply | undefined {
  const mounting = powerMounting(design);
  if (mounting === undefined) return undefined;
  return {
    mounting,
    solarArrayAreaM2: (design.geometry as { solarArrayAreaM2?: number }).solarArrayAreaM2,
    powerW: designPowerW(design),
  };
}

/** Where a model hangs its separate power gear. */
export interface PowerMount {
  /** Metres per model unit. */
  unitM: number;
  /** The end of the axis the gear hangs off, model units — it extends from here toward −Y. */
  anchorY: number;
  alignment: SunAlignment;
  /** For an 'axis' habitat: the radius, model units, of everything on its sunward side, which the annulus has to clear. */
  clearRadius?: number;
  /**
   * Where an axle to the anchor starts, model units, for a habitat with no stationary dock to hang the
   * gear from — a rock, whose gear goes out on an axle from inside it (see HOST_ROCK_CLEARANCE).
   */
  axle?: { fromY: number; radius: number };
}

/**
 * How far down the axis a rock-built habitat's power gear hangs, in host radii — past the rock's surface
 * on all but the lumpiest hosts, so the axle out to it clears the rock's flank.
 */
export const HOST_ROCK_CLEARANCE = 1.35;

/** The stationary half of a habitat's power — arrays or a fusion plant — or nothing, when its panels are on the hull or the tethers. */
export function separatePowerGear(power: PowerSupply | undefined, mount: PowerMount, materials: HabitatMaterials, seed: number): THREE.Mesh[] {
  const gear = gearFor(power, mount, materials, seed);
  if (gear.length === 0 || mount.axle === undefined) return gear;
  const { fromY, radius } = mount.axle;
  const axle = new THREE.Mesh(strut(new THREE.Vector3(0, fromY, 0), new THREE.Vector3(0, mount.anchorY, 0), radius, 10), materials.frame);
  axle.name = 'power axle';
  return [axle, ...gear];
}

function gearFor(power: PowerSupply | undefined, mount: PowerMount, materials: HabitatMaterials, seed: number): THREE.Mesh[] {
  if (power === undefined) return [];
  if (power.mounting === 'fusion') return fusionPlantBelow(power.powerW, mount, materials);
  if (power.mounting !== 'array' || power.solarArrayAreaM2 === undefined) return [];
  const area = power.solarArrayAreaM2 / mount.unitM ** 2;
  return mount.alignment === 'azimuth'
    ? solarWingPair(area, mount.anchorY, materials, seed)
    : solarAnnulus(area, mount.clearRadius ?? 1, mount.anchorY, materials, seed);
}

// ---------------------------------------------------------------------------
// Separate arrays
// ---------------------------------------------------------------------------

/** How far the gear starts beyond its anchor, as a fraction of its own size. */
const GEAR_GAP = 0.08;
const WING_PANELS_ACROSS = 12;
const WING_PANELS_ALONG = 24;
const SPAR_EVERY = 4;

/**
 * Two wings in the YZ plane facing +X — the Sun, for an 'azimuth' habitat — either side of a mast down
 * the axis from `anchorY`, each twice as long (along ±Z) as it is tall, sharing `area` (model units²).
 * The mast is on bearings, so the wings stay on the Sun as the hull turns; the hull is above them on the
 * axis and the Sun is off to the side, so nothing shades them.
 */
function solarWingPair(area: number, anchorY: number, materials: HabitatMaterials, seed: number): THREE.Mesh[] {
  const height = Math.sqrt(area) / 2;
  const length = 2 * height;
  const gap = GEAR_GAP * height;
  const top = anchorY - gap;
  const member = height * 0.008;
  const panels: THREE.BufferGeometry[] = [];
  const frame: THREE.BufferGeometry[] = [strut(new THREE.Vector3(0, anchorY, 0), new THREE.Vector3(0, top - height, 0), member * 3, 8)];
  const behind = new THREE.Vector3(-member * 3, 0, 0);
  for (const side of [1, -1]) {
    const at = (along: number, down: number) => new THREE.Vector3(0, top - down * height, side * (gap + along * length));
    panels.push(gridSurface(WING_PANELS_ALONG, WING_PANELS_ACROSS, (u, v) => ({ position: at(u, v), normal: new THREE.Vector3(1, 0, 0) }), tileTint(seed + side, SPAR_EVERY, 0.12)));
    for (const [from, to] of [[at(0, 0), at(1, 0)], [at(0, 1), at(1, 1)], [at(1, 0), at(1, 1)], [at(0, 0), at(0, 1)]]) frame.push(strut(from.add(behind), to.add(behind), member, 4));
    for (let k = SPAR_EVERY; k < WING_PANELS_ALONG; k += SPAR_EVERY) {
      frame.push(strut(at(k / WING_PANELS_ALONG, 0).add(behind), at(k / WING_PANELS_ALONG, 1).add(behind), member * 0.7, 4));
    }
    // The boom out along the wing's middle, from the mast.
    frame.push(strut(new THREE.Vector3(0, top - height / 2, 0).add(behind), at(1, 0.5).add(behind), member * 1.5, 6));
  }
  return panelMeshes(panels, frame, materials, 'solar wings', 'solar wing frame');
}

const ANNULUS_PANELS_AROUND = 96;
const ANNULUS_SPOKES = 8;

/**
 * A flat ring of panels square to +Y — the Sun, for an 'axis' habitat — just beyond `anchorY`, from
 * `innerRadius` (clear of everything sunward of it) out to whatever radius makes up `area` (model
 * units²), on spokes from the axis. Facing the Sun square-on, it needn't track anything as it turns.
 */
function solarAnnulus(area: number, innerRadius: number, anchorY: number, materials: HabitatMaterials, seed: number): THREE.Mesh[] {
  const outerRadius = Math.sqrt(innerRadius ** 2 + area / Math.PI);
  const y = anchorY - GEAR_GAP * innerRadius;
  const member = outerRadius * 0.003;
  const radialPanels = Math.max(2, Math.round((ANNULUS_PANELS_AROUND * (outerRadius - innerRadius)) / (2 * Math.PI * outerRadius)));
  const panels = [annulusSurface(innerRadius, outerRadius, y, radialPanels, seed)];
  const frame = [horizontalRing(innerRadius, y - member, member, 128), horizontalRing(outerRadius, y - member, member, 128)];
  for (let k = 0; k < ANNULUS_SPOKES; k++) {
    const angle = (k / ANNULUS_SPOKES) * 2 * Math.PI;
    const out = (radius: number) => new THREE.Vector3(radius * Math.cos(angle), y - member, radius * Math.sin(angle));
    frame.push(strut(new THREE.Vector3(0, anchorY, 0), out(innerRadius), member * 2, 6));
    frame.push(strut(out(innerRadius), out(outerRadius), member, 4));
  }
  return panelMeshes(panels, frame, materials, 'solar annulus', 'solar annulus frame');
}

/** Ribs across a rim-mounted annulus, from its bearing race out to its edge. */
const RIM_ANNULUS_RIBS = 24;
/** How far out from the rim a rim-mounted annulus's panels start, as a fraction of the rim's radius — room for the bearing race. */
const RIM_ANNULUS_GAP = 0.02;

/**
 * A flat ring of panels square to +Y — the Sun, for an 'axis' habitat — in the plane of a disk's rim,
 * from just outside `rimRadius` out to whatever radius makes up `area` (model units²). Riding on a
 * bearing race round the rim: the disk turns inside it and the ring stays still, since a ring facing the
 * Sun along the spin axis has no reason to turn — and one that turned would be in hoop tension growing
 * as radius squared. Most rings are many times the rim's radius (the panels need 2–10× the disk's own
 * area), well past where a spun ring can hold itself together; held still, in free fall, it carries next
 * to nothing.
 *
 * `rimDepth` is the rim's height along the axis, model units, which the race is sized to.
 */
export function rimSolarAnnulus(area: number, rimRadius: number, rimDepth: number, materials: HabitatMaterials, seed: number): THREE.Mesh[] {
  const innerRadius = rimRadius * (1 + RIM_ANNULUS_GAP);
  const outerRadius = Math.sqrt(innerRadius ** 2 + area / Math.PI);
  const member = outerRadius * 0.003;
  const radialPanels = Math.max(2, Math.round((ANNULUS_PANELS_AROUND * (outerRadius - innerRadius)) / (2 * Math.PI * outerRadius)));
  const panels = [annulusSurface(innerRadius, outerRadius, 0, radialPanels, seed)];
  // The race: a ring hugging the rim, as deep as the rim is, that the panels' inner edge hangs off.
  const race = Math.max(rimDepth * 0.35, (innerRadius - rimRadius) * 0.5);
  const frame = [horizontalRing(rimRadius + race, 0, race, 192), horizontalRing(outerRadius, -member, member, 128)];
  for (let k = 0; k < RIM_ANNULUS_RIBS; k++) {
    const angle = (k / RIM_ANNULUS_RIBS) * 2 * Math.PI;
    const out = (radius: number) => new THREE.Vector3(radius * Math.cos(angle), -member, radius * Math.sin(angle));
    frame.push(strut(out(rimRadius + race), out(outerRadius), member, 4));
  }
  return panelMeshes(panels, frame, materials, 'solar annulus', 'solar annulus frame');
}

function annulusSurface(innerRadius: number, outerRadius: number, y: number, radialPanels: number, seed: number): THREE.BufferGeometry {
  return gridSurface(
    ANNULUS_PANELS_AROUND,
    radialPanels,
    (u, v) => {
      const angle = u * 2 * Math.PI;
      const radius = innerRadius + v * (outerRadius - innerRadius);
      return { position: new THREE.Vector3(radius * Math.cos(angle), y, radius * Math.sin(angle)), normal: new THREE.Vector3(0, 1, 0) };
    },
    tileTint(seed, SPAR_EVERY, 0.12),
  );
}

// ---------------------------------------------------------------------------
// On the habitat itself
// ---------------------------------------------------------------------------

/**
 * A dumbbell's tether disk: `area` (model units²) of panels in the plane its tethers sweep, square to the
 * Sun along its spin axis, from the hub out — for the rotor, since it turns with them.
 */
export function tetherDisk(area: number, hubRadius: number, materials: HabitatMaterials, seed: number): THREE.Mesh[] {
  const outerRadius = Math.sqrt(hubRadius ** 2 + area / Math.PI);
  const member = outerRadius * 0.004;
  const radialPanels = Math.max(2, Math.round((ANNULUS_PANELS_AROUND * (outerRadius - hubRadius)) / (2 * Math.PI * outerRadius)));
  const frame = [horizontalRing(outerRadius, 0, member, 128), horizontalRing(hubRadius, 0, member, 64)];
  return panelMeshes([annulusSurface(hubRadius, outerRadius, 0, radialPanels, seed)], frame, materials, 'tether solar disk', 'tether disk rim');
}

/**
 * Panels wrapped round a hull: `around(angle, along)` places a point on the hull's outer surface, with
 * `along` running 0…1 across the band. For the rotor — it turns with the hull.
 */
export function hullSolarBand(
  around: number,
  across: number,
  at: (angle: number, along: number) => { position: THREE.Vector3; normal: THREE.Vector3 },
  materials: HabitatMaterials,
  seed: number,
): THREE.Mesh {
  const panelMaterial = materials.solarPanel.clone();
  panelMaterial.vertexColors = true;
  const band = new THREE.Mesh(
    gridSurface(around, across, (u, v) => at(u * 2 * Math.PI, v), tileTint(seed, SPAR_EVERY, 0.1)),
    panelMaterial,
  );
  band.name = 'hull solar band';
  return band;
}

// ---------------------------------------------------------------------------
// Fusion
// ---------------------------------------------------------------------------

/** The fusion plant's boom, in metres per metre of the habitat's own unit — a short reach off the end of the axis. */
const FUSION_BOOM_FRACTION = 0.06;

/**
 * A fusion plant for `powerW`, to scale, on a boom down the axis from `anchorY` — built in metres along
 * +Y (fusionPlant.ts) and turned end for end. Its radiator fins stay in the XY plane either way, which
 * holds them edge-on to the Sun for both alignments: +X for 'azimuth', +Y for 'axis'.
 */
function fusionPlantBelow(powerW: number, mount: PowerMount, materials: HabitatMaterials): THREE.Mesh[] {
  return buildFusionPlant(powerW, FUSION_BOOM_FRACTION * mount.unitM, materials).map((mesh) => {
    mesh.geometry.scale(1 / mount.unitM, 1 / mount.unitM, 1 / mount.unitM).rotateZ(Math.PI).translate(0, mount.anchorY, 0);
    return mesh;
  });
}

function panelMeshes(panels: THREE.BufferGeometry[], frame: THREE.BufferGeometry[], materials: HabitatMaterials, panelName: string, frameName: string): THREE.Mesh[] {
  const panelMaterial = materials.solarPanel.clone();
  panelMaterial.vertexColors = true;
  const panelMesh = new THREE.Mesh(mergeGeometries(panels), panelMaterial);
  panelMesh.name = panelName;
  const frameMesh = new THREE.Mesh(mergeGeometries(frame.map(toNonIndexed)), materials.frame);
  frameMesh.name = frameName;
  return [panelMesh, frameMesh];
}
