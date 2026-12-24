import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { STANFORD_TUBE_FRACTION, STANFORD_WALL_FRACTION, stanfordValleyRise } from '../../../data/habitatCatalog';
import type { RotatingDesign } from '../../../data/habitatDesign';
import {
  finishModel,
  gridSurface,
  horizontalRing,
  hullPlating,
  radialCylinder,
  strut,
  sunMirror,
  toNonIndexed,
  type HabitatModel,
} from './habitatModel';
import { habitatMaterials, type HabitatMaterials, type StructuralFinish } from './habitatMaterials';
import { cloudCover, cloudDeck, hasClouds, INTERIOR_CLOUD_HEIGHT_M, landBiome, landLayout, landMaterial, type CloudCover } from './landscape';
import { hullSolarBand, separatePowerGear, type PowerSupply } from './powerSource';

/**
 * The Stanford torus, after the 1975 NASA/Stanford summer study (NASA SP-413): a ring-shaped tube
 * spun for gravity, joined to a central hub by spokes, lit by a stationary mirror overhead.
 *
 * Built at R = 1 (the spin radius) and normalised by finishModel. Every proportion comes from the
 * habitat catalogue or the design record, not the 1975 numbers, so the model is the habitat the sim
 * actually sized:
 *  - the cross-section is the catalogue's (see STANFORD_TUBE_FRACTION): not SP-413's round tube with
 *    its deck slung across the middle, but that tube with its lower half flattened into a **shallow
 *    valley** 2r wide — level across the middle at the 1 g spin radius, curving up at the edges — under
 *    a **semicircular glass arch**, so nothing under the land is enclosed and shielded for nothing;
 *  - the land lies in that valley, its lakes and river kept to the level part, and the hull follows the
 *    same curve just beneath it: from outside, a rounded bowl under a glass dome;
 *  - how much of that floor is town rather than parkland follows the design's population density;
 *  - and the rim turns at the design's own spin rate.
 *
 * The light path, which is most of what's visible from outside:
 *   sunlight (across the spin axis, from +X — `orient` turns the model so +X faces the Sun) → the
 *   **primary mirror**, stationary above the hub and
 *   tilted 45° → straight down the spin axis → the **secondary mirrors**, a 45° conical ring between
 *   hub and rim → radially outward → through the **glass arch** → onto the floor. The bowl beneath is
 *   opaque, shielded hull.
 *
 * Its **power** (powerSource.ts): with the ring edge-on to the Sun, the bowl shows it a band 2R across
 * and up to 2r high, so when the design's `solarArrayAreaM2` fits in that, a band of panels runs round
 * the bowl's outer face, as tall as it needs. Otherwise, stationary wings on a mast out of the docking
 * bay; past SOLAR_POWER_MAX_AU, a fusion plant there instead.
 *
 * Left out: SP-413's separate non-rotating radiation shield (a slag shell around the tube that would
 * hide everything else here), and individual buildings, which a ring of any real size would have
 * millions of.
 */
export function buildStanfordTorus(design: RotatingDesign, seed: number, finish?: StructuralFinish, power?: PowerSupply): HabitatModel {
  const R = 1;
  const profile = torusProfile(R);
  const r = profile.r;

  const materials = habitatMaterials(finish);
  const unitM = design.spinRadiusM / R;

  // Clouds, if the tube is tall enough — floor to the arch's crown — for weather of its own.
  const clouds = hasClouds((profile.wall + r) * unitM)
    ? cloudCover({ lengthM: TAU * R * unitM, widthM: 2 * r * unitM, periodic: true }, seed, { strips: [0, 0] })
    : undefined;

  // The rotor turns; the primary mirror and its mast don't.
  const rotor = new THREE.Group();
  rotor.add(
    new THREE.Mesh(buildHull(profile, seed), materials.hull),
    new THREE.Mesh(buildArch(profile), materials.glass),
    buildFloor(profile, design, seed, clouds),
    new THREE.Mesh(buildRotorFrame(profile), materials.frame),
    new THREE.Mesh(buildSecondaryMirror(r), materials.facetMirror),
  );
  if (clouds) rotor.add(cloudDeck(buildCloudSheet(profile, INTERIOR_CLOUD_HEIGHT_M / unitM), clouds));
  if (power?.mounting === 'hull' && power.solarArrayAreaM2 !== undefined) {
    // Edge-on, a band `height` tall shows the Sun 2R × height however the ring turns.
    const height = Math.min(power.solarArrayAreaM2 / unitM ** 2 / (2 * R), 2 * r);
    rotor.add(hullSolarBand(AROUND, Math.max(2, Math.round((height / (2 * r)) * 12)), (angle, along) => {
      const y = (along - 0.5) * height;
      return { position: ringPoint(valleyRadius(profile, y, HULL_SOLAR_OUTSET_R * r), y, angle), normal: radialDirection(angle) };
    }, materials, seed));
  }
  const stator = buildPrimaryMirror(r, materials);
  // Below the docking bay at the bottom of the hub's spindle.
  stator.add(...separatePowerGear(power, { unitM, anchorY: -r * 3.45, alignment: 'azimuth' }, materials, seed));

  const content = new THREE.Group();
  content.add(rotor, stator);
  return finishModel({
    content,
    kmPerUnit: design.spinRadiusM / 1000 / R,
    spinners: [{ object: rotor, direction: 1 }],
    spinRateRpm: design.spinRateRpm,
    // From above, on the mirror's sunward side, where its reflecting face shows.
    viewDirection: new THREE.Vector3(1, 0.6, 0.4),
    sunAlignment: 'azimuth',
    animate: clouds ? (elapsedS) => clouds.update(elapsedS) : undefined,
  });
}

// ---------------------------------------------------------------------------
// Layout
// ---------------------------------------------------------------------------

const SPOKE_COUNT = 6;
/** Hoops round the profile — structure on the hull, mullions over the glass. A multiple of SPOKE_COUNT so every spoke lands on one. */
const HOOP_COUNT = 72;
const HUB_RADIUS_R = 1.3;
/** The secondary mirror ring spans this, in r, radially — inner edge high, outer edge low, at 45°. Its 2r height matches the arch it lights. */
const SECONDARY_INNER_R = 2.2;
const SECONDARY_OUTER_R = 4.2;
/** The outer hull sits this far outside the land's level floor, in r — the structure under it, and enough that the two never z-fight. */
const HULL_DEPTH_R = 0.02;
/** Hull-mounted panels sit this far outside the land's level floor, in r — just outside the hull. */
const HULL_SOLAR_OUTSET_R = 0.03;
const AROUND = 360;
/** The steepest the valley floor can be and still hold a lake, degrees. */
const LAKE_MAX_SLOPE_DEG = 5;

const TAU = 2 * Math.PI;

/**
 * The cross-section, in the plane of the radial direction and the spin axis: distances from the axis
 * (`radial`) and along it (`y`). The valley 2r across, level at the spin radius R in the middle and
 * rising `wall` toward the axis at its edges (stanfordValleyRise), to the arch's springline at
 * R − wall; the arch a semicircle of radius r over that, its crown at R − wall − r. The hull follows
 * the valley HULL_DEPTH_R·r outside it.
 */
interface TorusProfile {
  R: number;
  r: number;
  wall: number;
  /** Radial distance of the arch's springline — its centre — from the axis. */
  springline: number;
  hullRadius: number;
}

function torusProfile(R: number): TorusProfile {
  const r = STANFORD_TUBE_FRACTION * R;
  const wall = STANFORD_WALL_FRACTION * r;
  return { R, r, wall, springline: R - wall, hullRadius: R + HULL_DEPTH_R * r };
}

/** A point on the ring: `radial` from the spin axis, at `y` along it, `theta` round. */
function ringPoint(radial: number, y: number, theta: number): THREE.Vector3 {
  return new THREE.Vector3(radial * Math.cos(theta), y, radial * Math.sin(theta));
}

function radialDirection(theta: number): THREE.Vector3 {
  return new THREE.Vector3(Math.cos(theta), 0, Math.sin(theta));
}

/** The valley's distance from the axis at `y` across it, `outset` further out — the land at 0, the hull at its depth. */
function valleyRadius(profile: TorusProfile, y: number, outset = 0): number {
  return profile.R + outset - profile.r * stanfordValleyRise(y / profile.r);
}

/** dρ/dy of the valley at `y`: how steeply it climbs toward the axis there. */
function valleySlope(profile: TorusProfile, y: number): number {
  return -4 * profile.wall * (y / profile.r) ** 3 / profile.r;
}

/** A point on the arch at angle `t` (0 at one springline, π/2 the crown, π the other springline), pushed `inflate` outward. */
function archPoint(profile: TorusProfile, t: number, theta: number, inflate = 0): THREE.Vector3 {
  const radius = profile.r + inflate;
  return ringPoint(profile.springline - radius * Math.sin(t), radius * Math.cos(t), theta);
}

/** The arch's outward normal at `t` — away from its centre: toward the axis at the crown. */
function archNormal(t: number, theta: number): THREE.Vector3 {
  return radialDirection(theta).multiplyScalar(-Math.sin(t)).setY(Math.cos(t));
}

// ---------------------------------------------------------------------------
// Hull, arch, floor
// ---------------------------------------------------------------------------

/** The opaque, shielded part: the valley-shaped bowl under the land, plated, its edges meeting the arch's springline. */
function buildHull(profile: TorusProfile, seed: number): THREE.BufferGeometry {
  const { r, hullRadius, R } = profile;
  const depth = hullRadius - R;
  return gridSurface(
    AROUND,
    24,
    (u, v) => {
      const theta = u * TAU;
      const y = (v * 2 - 1) * r;
      // Facing away from the axis: the land's normal, turned round.
      const normal = radialDirection(theta).setY(-valleySlope(profile, y)).normalize();
      return { position: ringPoint(valleyRadius(profile, y, depth), y, theta), normal };
    },
    hullPlating(seed),
  );
}

/** The glass arch over the floor, springline to springline. Mullions come from the hoops in buildRotorFrame. */
function buildArch(profile: TorusProfile): THREE.BufferGeometry {
  return gridSurface(AROUND, 16, (u, v) => {
    const t = v * Math.PI;
    return { position: archPoint(profile, t, u * TAU), normal: archNormal(t, u * TAU) };
  });
}

/**
 * The deck: a cylindrical band round the spin axis at R — "level", as spin gravity sees it — 2r wide,
 * curving up at both edges into a shallow valley that meets the arch's springline. Painted by landMaterial at the habitat's real size, 2πR round by the floor's width across.
 */
function buildFloor(profile: TorusProfile, design: RotatingDesign, seed: number, clouds: CloudCover | undefined): THREE.Mesh {
  const { R, r, wall } = profile;

  // Only as many triangles as the curvature needs: the land itself is painted per pixel.
  const geometry = gridSurface(AROUND, 16, (u, v) => {
    const theta = u * TAU;
    const y = (v * 2 - 1) * r;
    const position = ringPoint(valleyRadius(profile, y), y, theta);
    // Facing the axis (up, to whoever stands on it), tilted by the valley's slope.
    const normal = radialDirection(theta).negate().setY(valleySlope(profile, y)).normalize();
    return { position, normal, land: new THREE.Vector3(u, v, 0) };
  });
  // Level enough for lakes — and for the river to wander — out to where the valley's slope reaches
  // LAKE_MAX_SLOPE_DEG: slope 4·wall·b³/r for b the fraction of the half-width out, so b = (tan θ·r / 4·wall)^⅓.
  const flatHalfWidth = Math.cbrt((Math.tan((LAKE_MAX_SLOPE_DEG * Math.PI) / 180) * r) / (4 * wall));
  const metresPerUnit = design.spinRadiusM / R;
  const material = landMaterial(
    { lengthM: TAU * R * metresPerUnit, widthM: 2 * r * metresPerUnit, periodic: true },
    { densityPerKm2: design.densityPerKm2, seed, flatHalfWidth, layout: landLayout(seed), biome: landBiome(seed), clouds },
  );
  return new THREE.Mesh(geometry, material);
}

/**
 * The cloud deck: a band round the ring `height` in from the floor's middle, out across the tube as far
 * as it stays clear of the valley's sides and the arch, a little short of either. Its `landUV` is the
 * floor's straight beneath, so each cloud sits over its own shadow.
 */
function buildCloudSheet(profile: TorusProfile, height: number): THREE.BufferGeometry {
  const { R, r, springline } = profile;
  const radius = R - height;
  const clear = (y: number) =>
    radius < valleyRadius(profile, y) && (radius >= springline || (springline - radius) ** 2 + y * y < r * r);
  let halfWidth = 0;
  for (let step = 1; step <= 200 && clear((step / 200) * r); step++) halfWidth = (step / 200) * r;
  halfWidth *= 0.96;
  return gridSurface(AROUND, 8, (u, v) => {
    const theta = u * TAU;
    const y = (v * 2 - 1) * halfWidth;
    return { position: ringPoint(radius, y, theta), normal: radialDirection(theta).negate(), land: new THREE.Vector3(u, (y / r + 1) / 2, 0) };
  });
}

// ---------------------------------------------------------------------------
// Structure: hoops, spokes, hub
// ---------------------------------------------------------------------------

/** Everything structural that turns with the ring, merged into one geometry. */
function buildRotorFrame(profile: TorusProfile): THREE.BufferGeometry {
  const { r, springline, hullRadius } = profile;
  const parts: THREE.BufferGeometry[] = [];
  const skin = r * 0.012;

  // Hoops round the profile — the bowl beneath, then the arch over — heavier where a spoke joins.
  const spokeEvery = HOOP_COUNT / SPOKE_COUNT;
  const bowlSteps = 16;
  const archSteps = 16;
  const depth = hullRadius - profile.R + skin;
  for (let k = 0; k < HOOP_COUNT; k++) {
    const theta = (k / HOOP_COUNT) * TAU;
    const thickness = r * (k % spokeEvery === 0 ? 0.045 : 0.016);
    const outline = [
      ...Array.from({ length: bowlSteps + 1 }, (_, step) => {
        const y = (step / bowlSteps) * 2 * r - r;
        return ringPoint(valleyRadius(profile, y, depth), y, theta);
      }),
      ...Array.from({ length: archSteps + 1 }, (_, step) => archPoint(profile, (step / archSteps) * Math.PI, theta, skin)),
    ];
    for (let index = 0; index + 1 < outline.length; index++) parts.push(strut(outline[index], outline[index + 1], thickness, 6));
  }

  // Frames along the ring: heavy ones at the springlines, where bowl and arch meet — covering the
  // hull's edge there — and mullions along the arch.
  for (const side of [1, -1]) parts.push(horizontalRing(springline + skin, side * (r + skin), r * 0.035, AROUND));
  for (const t of [Math.PI / 4, Math.PI / 2, (3 * Math.PI) / 4]) {
    const point = archPoint(profile, t, 0, skin);
    parts.push(horizontalRing(point.x, point.y, r * 0.012, AROUND));
  }

  // Spokes, from inside the hub to the arch's crown, with a collar at each end.
  const crown = springline - r;
  const spokeStart = HUB_RADIUS_R * r * 0.8;
  for (let k = 0; k < SPOKE_COUNT; k++) {
    const theta = (k / SPOKE_COUNT) * TAU;
    parts.push(radialCylinder(theta, spokeStart, crown + r * 0.05, r * 0.12, 12));
    parts.push(radialCylinder(theta, crown - r * 0.3, crown + r * 0.08, r * 0.26, 16));
    parts.push(radialCylinder(theta, HUB_RADIUS_R * r * 0.9, HUB_RADIUS_R * r * 1.3, r * 0.24, 16));
  }

  // The hub, its docking spindle along the axis, and the docking ring and bay at its far end.
  parts.push(new THREE.SphereGeometry(HUB_RADIUS_R * r, 40, 20));
  const spindle = new THREE.CylinderGeometry(r * 0.45, r * 0.45, r * 5.2, 32);
  spindle.translate(0, -r * 0.6, 0);
  parts.push(spindle);
  const dockingRing = new THREE.TorusGeometry(r * 0.8, r * 0.1, 10, 48);
  dockingRing.rotateX(Math.PI / 2);
  dockingRing.translate(0, -r * 2.6, 0);
  parts.push(dockingRing);
  const bay = new THREE.CylinderGeometry(r * 0.65, r * 0.65, r * 0.35, 32);
  bay.translate(0, -r * 3.2, 0);
  parts.push(bay);
  for (let k = 0; k < 4; k++) {
    parts.push(radialCylinder((k / 4) * TAU + Math.PI / 4, r * 0.4, r * 0.8, r * 0.07, 8, -r * 2.6));
  }
  // The bearing the stationary mast turns against.
  const bearing = new THREE.CylinderGeometry(r * 0.62, r * 0.62, r * 0.3, 32);
  bearing.translate(0, r * 2.05, 0);
  parts.push(bearing);

  // Rims on the secondary mirror ring, and the struts that hang it off the spokes.
  parts.push(horizontalRing(SECONDARY_INNER_R * r, r, r * 0.05));
  parts.push(horizontalRing(SECONDARY_OUTER_R * r, -r, r * 0.05));

  return mergeGeometries(parts.map(toNonIndexed));
}

/** The 45° conical ring of secondary mirrors, faceted so it reads as panels rather than a smooth cone. Inner edge high, outer edge low: light coming down the axis leaves radially outward, toward the windows. */
function buildSecondaryMirror(r: number): THREE.BufferGeometry {
  return new THREE.LatheGeometry(
    [new THREE.Vector2(SECONDARY_INNER_R * r, r), new THREE.Vector2(SECONDARY_OUTER_R * r, -r)],
    36,
  );
}

// ---------------------------------------------------------------------------
// The primary mirror (stationary)
// ---------------------------------------------------------------------------

/**
 * The stationary primary mirror (see sunMirror), sending sunlight down the axis onto the secondary
 * ring: its footprint just covers that ring. Held on a mast from the hub's bearing.
 */
function buildPrimaryMirror(r: number, materials: HabitatMaterials): THREE.Group {
  const footprint = SECONDARY_OUTER_R * r * 1.05;
  const height = footprint + r * 2.8;
  const mirror = sunMirror({ footprint, centreY: height, direction: -1, thickness: r * 0.08, truss: r * 0.16 }, materials);

  // The mast rises from the bearing to the mirror's centre.
  const mastBottom = r * 2.2;
  const mast = new THREE.CylinderGeometry(r * 0.13, r * 0.13, height - mastBottom, 12);
  mast.translate(0, (height + mastBottom) / 2, 0);

  const stator = new THREE.Group();
  stator.add(mirror, new THREE.Mesh(mast, materials.frame));
  return stator;
}
