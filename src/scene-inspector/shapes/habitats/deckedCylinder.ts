import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ceilingHeightAtRadiusM, DEFAULT_CEILING_HEIGHT_M, MIRROR_MAX_LEVELS, ROTATING_GEOMETRY } from '../../../data/habitatCatalog';
import type { RotatingDesign } from '../../../data/habitatDesign';
import {
  dockingModule,
  finishModel,
  gridSurface,
  horizontalRing,
  hullPlating,
  radialCylinder,
  strut,
  sunMirror,
  toNonIndexed,
  type HabitatModel,
  type SurfacePoint,
} from './habitatModel';
import { habitatMaterials, type HabitatMaterials, type StructuralFinish } from './habitatMaterials';
import { cloudCover, cloudDeck, cloudyStrips, INTERIOR_CLOUD_HEIGHT_M, landBiome, landLayout, landMaterial, type CloudCover, type LandStrip } from './landscape';
import { hullSolarBand, separatePowerGear, type PowerSupply } from './powerSource';

/**
 * The Kalpana and Hempsell cylinders: short, wide cylinders spun about their long axis, at proportions
 * that keep that spin passively stable. That stability is the point of both designs. It lets the spin
 * axis sit across the sunlight rather than along it, with no need to precess the habitat to follow the
 * Sun the way an O'Neill pair must. Both stack decks inward of the 1 g floor. They differ in what's at
 * the centre:
 *
 *  - **Kalpana** — after Globus, Arora, Bajoria and Straut's *Kalpana One* (2007), L = 1.3R. The whole
 *    interior is pressurised: the air runs right up the axis. Light comes in through a **glazed domed
 *    cap** at one end.
 *  - **Hempsell** — L = 1.6R. The innermost level has a **transparent ceiling**, and inside it the core
 *    along the axis is open vacuum rather than air: no air column to hold, which is what buys the
 *    longer, still-stable proportions (see ROTATING_GEOMETRY). The ends close only the ring between that
 *    ceiling and the hull, as flat **annular end walls**; light comes down the open core and in through
 *    the ceiling.
 *
 * Common to both, built at R = 1 (the spin radius) and normalised by finishModel:
 *  - length L from `lengthM`;
 *  - the whole inside of the hull is land — habitable 2πR × L — on the shared landscape (landscape.ts)
 *    at the habitat's real size;
 *  - `levelCount` floors, `ceilingHeightM` apart, each a land-covered cylinder, every deck's underside
 *    glowing blue: the **artificial sky** that lights the level beneath it, which no sunlight reaches;
 *  - beyond the lit end, a stationary 45° **mirror** facing the Sun across the axis (SunAlignment
 *    'azimuth', as for the torus), turning sunlight along it into the habitat — on a cylinder of up to
 *    MIRROR_MAX_LEVELS levels. Sunlight down the axis only ever reaches the innermost level, so on a
 *    deeper stack the mirror lights a sliver of the floor area and isn't worth building: those go
 *    without, and a Kalpana's lit cap is plated over like its docking end;
 *  - at the other end, a spindle out to a stationary **docking module**, as on the Bernal sphere;
 *  - out from the waist, like Saturn's rings, a flat annular **radiator** for the heat the hull can't
 *    shed (`radiatorAreaM2`; none when it can): in the plane the Sun always lies in for this alignment,
 *    so it stays edge-on to the Sun, and stationary on a bearing race the hull turns inside;
 *  - its **power** (powerSource.ts): a band of panels round the waist of the hull when they fit there, as
 *    wide as `solarArrayAreaM2` needs given that the hull, side-on to the Sun, only ever shows it a
 *    2R × L silhouette; otherwise stationary wings off the docking module; past SOLAR_POWER_MAX_AU a
 *    fusion plant there instead;
 *  - the hull turns at the design's own spin rate.
 */
export function buildKalpanaCylinder(design: RotatingDesign, seed: number, finish?: StructuralFinish, power?: PowerSupply): HabitatModel {
  return buildDeckedCylinder(design, seed, finish, 'kalpana', power);
}

/** The Hempsell cylinder — see buildKalpanaCylinder for both. */
export function buildHempsellCylinder(design: RotatingDesign, seed: number, finish?: StructuralFinish, power?: PowerSupply): HabitatModel {
  return buildDeckedCylinder(design, seed, finish, 'hempsell', power);
}

type Variant = 'kalpana' | 'hempsell';

/** What differs between the two, as dimensions in R. */
interface Layout {
  R: number;
  L: number;
  /** How far each end bulges past the cylinder's ends — a Kalpana's domed caps; 0 for a Hempsell's flat end walls. */
  capBulge: number;
  /** Radius of a Hempsell's transparent ceiling, inside which the core is vacuum; null for a Kalpana, whose air fills the core. */
  coreRadius: number | null;
  /** Whether it has a sun mirror at the lit end — see MIRROR_MAX_LEVELS. */
  mirrored: boolean;
}

function buildDeckedCylinder(design: RotatingDesign, seed: number, finish: StructuralFinish | undefined, variant: Variant, power: PowerSupply | undefined): HabitatModel {
  const R = 1;
  const lengthCoefficient = ROTATING_GEOMETRY[variant].lengthCoefficient ?? 1.3;
  const L = (design.lengthM ?? lengthCoefficient * design.spinRadiusM) / design.spinRadiusM;
  const materials = habitatMaterials(finish);
  // Decks are one ceiling height apart; `ceilingHeightM` is absent on a type that never stacks. Capped
  // as the sizing caps it (a Hempsell's at 0.25R), in case a record predates the cap.
  const ceilingHeightM = ceilingHeightAtRadiusM(ROTATING_GEOMETRY[variant], design.spinRadiusM, design.ceilingHeightM ?? DEFAULT_CEILING_HEIGHT_M);
  const deckSpacing = (ceilingHeightM / design.spinRadiusM) * R;
  const deckRadii = deckRadiiFor(design.levelCount ?? 1, deckSpacing, R);
  const innermost = deckRadii.at(-1) ?? LAND_RADIUS_R * R;
  const layout: Layout = {
    R,
    L,
    capBulge: variant === 'kalpana' ? CAP_BULGE_R * R : 0,
    // One ceiling height above the innermost floor — or, on a habitat too small for that, enough core
    // left open to read as one.
    coreRadius: variant === 'hempsell' ? Math.max(innermost - deckSpacing, MIN_CORE_RADIUS_R * R) : null,
    mirrored: (design.levelCount ?? 1) <= MIRROR_MAX_LEVELS,
  };

  // Clouds over whichever levels have the headroom: each deck up to the underside of the next, the
  // innermost up to the core — or, with none, the axis.
  const unitM = design.spinRadiusM / R;
  const deckThickness = DECK_THICKNESS * deckSpacing;
  const levelRadii = [LAND_RADIUS_R * R, ...deckRadii];
  const ceilingsM = levelRadii.map((radius, level) => {
    const above = level + 1 < levelRadii.length ? levelRadii[level + 1] + deckThickness : (layout.coreRadius ?? 0);
    return (radius - above) * unitM;
  });
  const strip: LandStrip = { lengthM: TAU * LAND_RADIUS_R * R * unitM, widthM: L * unitM, periodic: true };
  const cloudy = cloudyStrips(ceilingsM);
  const clouds = cloudy ? cloudCover(strip, seed, { strips: cloudy }) : undefined;

  const rotor = new THREE.Group();
  rotor.add(
    new THREE.Mesh(buildShell(layout, seed), materials.hull),
    buildLand(layout, levelRadii, strip, design, seed, clouds),
    new THREE.Mesh(buildRotorFrame(layout), materials.frame),
  );
  const innerSky = buildInnerSky(layout);
  if (innerSky) rotor.add(Object.assign(new THREE.Mesh(innerSky, materials.artificialSky), { name: 'inner sky' }));
  const glazing = buildGlazing(layout);
  if (glazing) rotor.add(new THREE.Mesh(glazing, materials.glass));
  if (clouds && cloudy) rotor.add(cloudDeck(buildCloudSheets(layout, levelRadii, cloudy, INTERIOR_CLOUD_HEIGHT_M / unitM), clouds));
  if (deckRadii.length > 0) rotor.add(Object.assign(new THREE.Mesh(buildDeckUndersides(L, deckRadii, deckThickness), materials.artificialSky), { name: 'deck undersides' }));
  rotor.add(new THREE.Mesh(buildDeckEnds(layout, deckRadii, deckThickness), materials.frame));
  if (power?.mounting === 'hull' && power.solarArrayAreaM2 !== undefined) {
    // Side-on to the Sun, a band `width` long shows it 2R × width however it turns.
    const width = Math.min(power.solarArrayAreaM2 / unitM ** 2 / (2 * R), L);
    rotor.add(hullSolarBand(144, Math.max(2, Math.round((width / L) * 24)), (angle, along) => ({
      position: cylinderPoint(R * HULL_SOLAR_OFFSET, angle, (along - 0.5) * width),
      normal: outward(angle),
    }), materials, seed));
  }

  const content = new THREE.Group();
  const stator = buildStator(layout, materials);
  if (design.radiatorAreaM2 !== undefined) stator.add(...radiatorRing(R, design.radiatorAreaM2 / design.hullCount / unitM ** 2, materials));
  // Past the docking module's far end.
  stator.add(...separatePowerGear(power, { unitM, anchorY: dockingBearingY(layout) - 0.68 * R, alignment: 'azimuth' }, materials, seed));
  content.add(rotor, stator);
  return finishModel({
    content,
    kmPerUnit: design.spinRadiusM / 1000 / R,
    spinners: [{ object: rotor, direction: 1 }],
    spinRateRpm: design.spinRateRpm,
    // From the sunward side, a little above, where the mirror's face and the lit end show.
    viewDirection: new THREE.Vector3(1, 0.45, 0.75),
    sunAlignment: 'azimuth',
    animate: clouds ? (elapsedS) => clouds.update(elapsedS) : undefined,
  });
}

// ---------------------------------------------------------------------------
// Layout
// ---------------------------------------------------------------------------

const TAU = 2 * Math.PI;

/** Hull-mounted panels sit this far out from the hull, in R — clear of its plating. */
const HULL_SOLAR_OFFSET = 1.004;
/** How far a Kalpana's domed end caps bulge past the cylinder's ends, in R. */
const CAP_BULGE_R = 0.12;
/** Clearance between the lit end and the near edge of its mirror, in R. */
const MIRROR_GAP_R = 0.3;
/** The mirror's footprint along the axis, as a multiple of the opening it lights — the whole cap on a Kalpana, the open core on a Hempsell. */
const MIRROR_FOOTPRINT = 1.04;
const LAND_RADIUS_R = 0.99;
/** How thick each deck is — its structure, between the land on top and the sky beneath — as a fraction of the level spacing. */
const DECK_THICKNESS = 0.2;
/** A Hempsell's glazed end walls sit this far beyond the decks' ends, in R, clear of the deck ends' caps. */
const END_GLASS_OFFSET_R = 0.003;
/** Glazing bars across each of a Hempsell's glazed end walls. */
const END_WALL_BARS = 24;
/** A Hempsell's open core is never narrower than this, in R. */
const MIN_CORE_RADIUS_R = 0.2;
/** Which end (+1 up, −1 down the axis) is lit, with the mirror; the other has the dock. */
const MIRROR_END = 1;
const DOCKING_END = -1;
/** How far beyond the docking end's pole its bearing sits, in R. */
const DOCKING_SPINDLE_R = 0.25;
/** Where the radiator ring's panels start, in R — at its bearing race, round the hull's waist. */
const RADIATOR_INNER_R = 1.01;
/** Spokes holding each end's hub across a Hempsell's open core. */
const CORE_SPOKES = 6;

/** The pole at `end` — the top of a Kalpana's dome, the plane of a Hempsell's end wall. */
function poleY(layout: Layout, end: number): number {
  return end * (layout.L / 2 + layout.capBulge);
}

/** Where the docking end's spindle meets the stationary docking module. */
function dockingBearingY(layout: Layout): number {
  return poleY(layout, DOCKING_END) + DOCKING_END * DOCKING_SPINDLE_R * layout.R;
}

/**
 * Radii of the decks stacked inward of the 1 g floor, outermost first, in R — one every
 * `ceilingHeightM` for `levelCount` floors in all. Empty for a single-floor design.
 */
function deckRadiiFor(levels: number, spacing: number, R: number): number[] {
  const radii: number[] = [];
  for (let level = 1; level < levels; level++) {
    const radius = LAND_RADIUS_R * R - level * spacing;
    if (radius > 0.05 * R) radii.push(radius);
  }
  return radii;
}

function cylinderPoint(radius: number, angle: number, y: number): THREE.Vector3 {
  return new THREE.Vector3(radius * Math.cos(angle), y, radius * Math.sin(angle));
}

function outward(angle: number): THREE.Vector3 {
  return new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle));
}

/** A point on a Kalpana's domed cap: `t` 0 at the rim, 1 at the pole; `end` ±1 picks the end. */
function capPoint(layout: Layout, radius: number, angle: number, t: number, end: number): THREE.Vector3 {
  const theta = t * (Math.PI / 2);
  return cylinderPoint(radius * Math.cos(theta), angle, end * (layout.L / 2 + layout.capBulge * Math.sin(theta)));
}

// ---------------------------------------------------------------------------
// Hull, glazing, land
// ---------------------------------------------------------------------------

/** A Kalpana's shallow domed cap over one end: `end` ±1 picks the end. */
function domeSurface(layout: Layout, end: number): (u: number, v: number) => SurfacePoint {
  return (u, v) => {
    const angle = u * TAU;
    const theta = v * (Math.PI / 2);
    const normal = outward(angle)
      .multiplyScalar(Math.cos(theta) / layout.R)
      .setY((end * Math.sin(theta)) / layout.capBulge)
      .normalize();
    return { position: capPoint(layout, layout.R, angle, v, end), normal };
  };
}

/** A flat annulus across the end at `end` (±1), from `inner` to `outer`, at `offset` beyond the cylinder's end, facing outward. */
function endAnnulus(layout: Layout, inner: number, outer: number, end: number, offset = 0): (u: number, v: number) => SurfacePoint {
  return (u, v) => {
    const angle = u * TAU;
    const radius = inner + v * (outer - inner);
    return { position: cylinderPoint(radius, angle, end * (layout.L / 2 + offset)), normal: new THREE.Vector3(0, end, 0) };
  };
}

/** The opaque, plated hull: the lateral wall, plus the docking end's dome on a Kalpana. (A Hempsell's end walls are glass — see buildGlazing.) */
function buildShell(layout: Layout, seed: number): THREE.BufferGeometry {
  const { R, L, coreRadius } = layout;
  const around = 144;
  const along = Math.max(4, Math.round((around * L) / (TAU * R)));
  const parts = [
    gridSurface(
      around,
      along,
      (u, v) => {
        const angle = u * TAU;
        return { position: cylinderPoint(R, angle, (v - 0.5) * L), normal: outward(angle) };
      },
      hullPlating(seed),
    ),
  ];
  if (coreRadius === null) {
    parts.push(gridSurface(around, 10, domeSurface(layout, DOCKING_END), hullPlating(seed + 1)));
    // With no mirror to light it, the lit end's cap is hull too.
    if (!layout.mirrored) parts.push(gridSurface(around, 10, domeSurface(layout, MIRROR_END), hullPlating(seed + 2)));
  }
  return mergeGeometries(parts);
}

/** How far inside the hull a Kalpana's inner sky sits, as a fraction of R. */
const INNER_SKY_SCALE = 0.995;

/**
 * The inside of a Kalpana's opaque domed caps, facing in: an artificial sky over each end — the docking
 * end's, and the lit end's too when there's no mirror to glaze it for. None for a Hempsell, whose end
 * walls are glass.
 */
function buildInnerSky(layout: Layout): THREE.BufferGeometry | null {
  if (layout.coreRadius !== null) return null;
  const ends = layout.mirrored ? [DOCKING_END] : [DOCKING_END, MIRROR_END];
  return mergeGeometries(
    ends.map((end) => {
      const dome = domeSurface(layout, end);
      return gridSurface(144, 10, (u, v) => {
        const point = dome(u, v);
        return { position: point.position.multiplyScalar(INNER_SKY_SCALE), normal: point.normal.negate() };
      });
    }),
  );
}

/**
 * The glass: a Kalpana's glazed cap at the lit end, if it has a mirror to light it (none otherwise); or
 * a Hempsell's transparent ceiling round the core, full length, and both its annular end walls, glazed
 * so the stacked levels show end-on through them.
 */
function buildGlazing(layout: Layout): THREE.BufferGeometry | null {
  const { R, L, coreRadius } = layout;
  if (coreRadius === null) return layout.mirrored ? gridSurface(96, 10, domeSurface(layout, MIRROR_END)) : null;
  const ceiling = gridSurface(96, 2, (u, v) => {
    const angle = u * TAU;
    return { position: cylinderPoint(coreRadius, angle, (v - 0.5) * L), normal: outward(angle).negate() };
  });
  const ends = [MIRROR_END, DOCKING_END].map((end) => gridSurface(96, 4, endAnnulus(layout, coreRadius, R, end, END_GLASS_OFFSET_R * R)));
  return mergeGeometries([ceiling, ...ends]);
}

/**
 * The land: the 1 g floor just inside the hull, and each stacked deck inward of it — all one material,
 * the deck index seeding each level differently. Every level is a ring round the axis by the
 * cylinder's length across. Straight along the axis, so a couple of segments that way suffice.
 */
function buildLand(layout: Layout, levelRadii: number[], strip: LandStrip, design: RotatingDesign, seed: number, clouds: CloudCover | undefined): THREE.Mesh {
  const { L } = layout;
  const geometry = mergeGeometries(levelRadii.map((radius, level) => gridSurface(144, 2, levelSurface(L, radius, level))));
  const material = landMaterial(strip, { densityPerKm2: design.densityPerKm2, seed, layout: landLayout(seed), biome: landBiome(seed), clouds });
  return new THREE.Mesh(geometry, material);
}

/** Level `level`'s land as a surface at `radius`, facing the axis and carrying its `landUV`. */
function levelSurface(L: number, radius: number, level: number): (u: number, v: number) => SurfacePoint {
  return (u, v) => {
    const angle = u * TAU;
    return { position: cylinderPoint(radius, angle, (v - 0.5) * L), normal: outward(angle).negate(), land: new THREE.Vector3(u, v, level) };
  };
}

/** The cloud deck over each level from `cloudy[0]` to `cloudy[1]`: a sheet `height` in from its land, over the same (along, across). */
function buildCloudSheets(layout: Layout, levelRadii: number[], cloudy: [number, number], height: number): THREE.BufferGeometry {
  const sheets: THREE.BufferGeometry[] = [];
  for (let level = cloudy[0]; level <= cloudy[1]; level++) sheets.push(gridSurface(144, 2, levelSurface(layout.L, levelRadii[level] - height, level)));
  return mergeGeometries(sheets);
}

/**
 * The underside of each stacked deck: the artificial sky of the level below, glowing blue — the deck's
 * thickness (DECK_THICKNESS of the spacing) outside its floor, so it never lands on the level below
 * however tightly the decks are packed.
 */
function buildDeckUndersides(L: number, deckRadii: number[], thickness: number): THREE.BufferGeometry {
  return mergeGeometries(
    deckRadii.map((radius) =>
      gridSurface(144, 1, (u, v) => {
        const angle = u * TAU;
        return { position: cylinderPoint(radius + thickness, angle, (v - 0.5) * L), normal: outward(angle) };
      }),
    ),
  );
}

/**
 * The decks' ends: at both ends of the cylinder, an annulus across each deck's thickness — between the
 * land on top and the sky beneath — so a deck reads as a slab seen end-on rather than vanishing into a
 * line. The 1 g floor's runs out to the hull.
 */
function buildDeckEnds(layout: Layout, deckRadii: number[], thickness: number): THREE.BufferGeometry {
  const { R } = layout;
  const slabs: [inner: number, outer: number][] = [[LAND_RADIUS_R * R, R], ...deckRadii.map((radius): [number, number] => [radius, radius + thickness])];
  return mergeGeometries(
    slabs.flatMap(([inner, outer]) => [MIRROR_END, DOCKING_END].map((end) => gridSurface(144, 1, endAnnulus(layout, inner, outer, end)))),
  );
}

// ---------------------------------------------------------------------------
// Structure that turns with the hull
// ---------------------------------------------------------------------------

/**
 * Hoops along the hull; the glazing bars (over a Kalpana's cap, or along a Hempsell's ceiling, with
 * spokes across its open core at each end); a hub at each pole; the spindle and bearing at the docking
 * end.
 */
function buildRotorFrame(layout: Layout): THREE.BufferGeometry {
  const { R, L, coreRadius } = layout;
  const parts: THREE.BufferGeometry[] = [];

  const hoopCount = Math.round(L * 7.5);
  for (let k = 0; k <= hoopCount; k++) {
    const end = k === 0 || k === hoopCount;
    parts.push(horizontalRing(R * 1.006, (k / hoopCount - 0.5) * L, R * (end ? 0.03 : 0.01), 128));
  }

  if (coreRadius === null) {
    if (layout.mirrored) parts.push(...capRibs(layout));
  } else {
    // Along the transparent ceiling: hoops, and bars running its length.
    const ceilingHoops = Math.round(L * 6);
    for (let k = 0; k <= ceilingHoops; k++) {
      parts.push(horizontalRing(coreRadius * 0.996, (k / ceilingHoops - 0.5) * L, R * 0.006, 96));
    }
    const bars = 16;
    for (let k = 0; k < bars; k++) {
      const angle = (k / bars) * TAU;
      parts.push(new THREE.CylinderGeometry(R * 0.005, R * 0.005, L, 5).translate(coreRadius * 0.996 * Math.cos(angle), 0, coreRadius * 0.996 * Math.sin(angle)));
    }
    // At each end: the core's rim, spokes across the open core to the hub, and glazing bars across the
    // glass end wall, from the core out to the hull.
    for (const end of [MIRROR_END, DOCKING_END]) {
      const y = end * (L / 2);
      parts.push(horizontalRing(coreRadius, y, R * 0.02, 96));
      for (let k = 0; k < END_WALL_BARS; k++) {
        parts.push(radialCylinder((k / END_WALL_BARS) * TAU, coreRadius, R, R * 0.004, 5, end * (L / 2 + END_GLASS_OFFSET_R * R)));
      }
      for (let k = 0; k < CORE_SPOKES; k++) {
        parts.push(radialCylinder((k / CORE_SPOKES) * TAU, R * 0.1, coreRadius, R * 0.014, 6, y));
      }
    }
  }

  // A hub at each pole: on the lit end, what the mirror's mast bears against; on the docking end, the
  // root of the spindle that turns in the docking module's bearing.
  for (const end of [MIRROR_END, DOCKING_END]) {
    parts.push(new THREE.CylinderGeometry(R * 0.11, R * 0.13, R * 0.08, 24).translate(0, poleY(layout, end), 0));
  }
  const dockingPole = poleY(layout, DOCKING_END);
  const bearingY = dockingBearingY(layout);
  parts.push(new THREE.CylinderGeometry(R * 0.07, R * 0.07, Math.abs(bearingY - dockingPole), 16).translate(0, (dockingPole + bearingY) / 2, 0));
  parts.push(new THREE.CylinderGeometry(R * 0.2, R * 0.2, R * 0.07, 24).translate(0, bearingY, 0));

  return mergeGeometries(parts.map(toNonIndexed));
}

/**
 * The radiator ring: a flat annulus out from the waist, in the equatorial plane, `area` (R², one face) —
 * as large as the heat the hull can't shed needs (see RotatingDesign.radiatorAreaM2), and absent when it
 * sheds its own. With the spin axis kept square to the sunlight, that plane always contains the Sun's
 * direction, so every part of the ring is edge-on to it however the hull turns.
 *
 * Stationary, on a bearing race round the waist that the hull turns inside, like the Diskworld's solar
 * annulus: the deepest stacks need rings several hull radii across, past where one spun with the hull
 * could hold itself together, and a ring edge-on to the Sun gains nothing from turning.
 */
function radiatorRing(R: number, area: number, materials: HabitatMaterials): THREE.Mesh[] {
  const inner = RADIATOR_INNER_R * R;
  const outer = Math.sqrt(inner ** 2 + area / Math.PI);
  const panels = new THREE.RingGeometry(inner, outer, 192, 1);
  panels.rotateX(-Math.PI / 2);
  const panelMesh = new THREE.Mesh(panels, materials.radiator);
  panelMesh.name = 'radiator ring';

  // The race at its root, seams between its panels, a rim, and radial spars.
  const parts: THREE.BufferGeometry[] = [horizontalRing(inner, 0, R * 0.022, 128)];
  const seams = Math.max(1, Math.round((outer - inner) / (0.12 * R)));
  for (let k = 1; k <= seams; k++) parts.push(horizontalRing(inner + (k / (seams + 1)) * (outer - inner), 0, R * 0.005, 160));
  parts.push(horizontalRing(outer, 0, R * 0.01, 192));
  const spars = 24;
  for (let k = 0; k < spars; k++) parts.push(radialCylinder((k / spars) * TAU, inner, outer, R * 0.006, 5));
  const frameMesh = new THREE.Mesh(mergeGeometries(parts.map(toNonIndexed)), materials.frame);
  frameMesh.name = 'radiator ring frame';
  return [panelMesh, frameMesh];
}

// ---------------------------------------------------------------------------
// The stationary parts
// ---------------------------------------------------------------------------

/** Over a Kalpana's glazed cap: rings of latitude, and ribs from rim to pole. */
function capRibs(layout: Layout): THREE.BufferGeometry[] {
  const { R } = layout;
  const parts: THREE.BufferGeometry[] = [];
  const end = MIRROR_END;
  for (const t of [0.3, 0.55, 0.78]) {
    const point = capPoint(layout, R, 0, t, end);
    parts.push(horizontalRing(Math.hypot(point.x, point.z) * 1.003, point.y + end * R * 0.002, R * 0.008, 96));
  }
  const ribs = 16;
  const steps = 8;
  for (let k = 0; k < ribs; k++) {
    const angle = (k / ribs) * TAU;
    for (let step = 0; step < steps; step++) {
      parts.push(strut(capPoint(layout, R * 1.003, angle, step / steps, end), capPoint(layout, R * 1.003, angle, (step + 1) / steps, end), R * 0.008, 5));
    }
  }
  return parts;
}

/**
 * The stationary parts: the mirror beyond the lit end (see sunMirror), if it has one, turning sunlight
 * along the axis in through the glazing, on a mast from that end's hub; and the docking module beyond
 * the bearing at the other end (see dockingModule). Both hold still — the mirror tracking the Sun, the
 * dock giving arriving ships something that isn't spinning — while the hull turns between them.
 */
function buildStator(layout: Layout, materials: HabitatMaterials): THREE.Group {
  const { R, L, coreRadius } = layout;
  const stator = new THREE.Group();
  const frame = dockingModule(dockingBearingY(layout), R, DOCKING_END);
  if (layout.mirrored) {
    const footprint = MIRROR_FOOTPRINT * (coreRadius ?? R);
    const centreY = MIRROR_END * (L / 2 + MIRROR_GAP_R * R + footprint);
    stator.add(sunMirror({ footprint, centreY, direction: -MIRROR_END as 1 | -1, thickness: R * 0.012, truss: R * 0.03 }, materials));
    const mastFoot = poleY(layout, MIRROR_END) + MIRROR_END * R * 0.04;
    frame.push(new THREE.CylinderGeometry(R * 0.025, R * 0.025, Math.abs(centreY - mastFoot), 10).translate(0, (centreY + mastFoot) / 2, 0));
  }
  stator.add(new THREE.Mesh(mergeGeometries(frame.map(toNonIndexed)), materials.frame));
  return stator;
}
