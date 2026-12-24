import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BERNAL_LAND_HALF_LATITUDE_DEG } from '../../../data/habitatCatalog';
import type { RotatingDesign } from '../../../data/habitatDesign';
import {
  dockingModule,
  finishModel,
  gridSurface,
  horizontalRing,
  hullPlating,
  radialCylinder,
  strut,
  toNonIndexed,
  type HabitatModel,
} from './habitatModel';
import { habitatMaterials, type HabitatMaterials, type StructuralFinish } from './habitatMaterials';
import { cloudCover, cloudDeck, hasClouds, INTERIOR_CLOUD_HEIGHT_M, landBiome, landLayout, landMaterial, type CloudCover, type LandStrip } from './landscape';
import { rimSolarAnnulus, separatePowerGear, type PowerSupply } from './powerSource';

/**
 * The Bernal sphere — "Island One", after Gerard O'Neill's 1977 design and the Stanford/Princeton
 * studies around it: a sphere spun for gravity, with its people living on the inside of the equator,
 * where the spin gravity is full strength, and the gravity falling off toward the poles.
 *
 * Built at R = 1 (the spin radius, which for a sphere is its radius) and normalised by finishModel.
 * From the catalogue and the design record:
 *  - the land is the equatorial band out to ±38° latitude, where the windows begin on the sun side —
 *    spin gravity there is cos 38° ≈ 0.79 g, the same 0.8 g line the stacked cylinders stop at. Being on
 *    a sphere it rises toward the axis at its edges: a valley, its slopes steepening to 38° off level
 *    at the rims. Land that isn't level holds no lakes — any water would run downhill and pool along the
 *    equator — so it has none, and one straight river down the equator instead;
 *  - land use follows the design's population density, on the shared landscape (landscape.ts);
 *  - the sphere turns at the design's own spin rate.
 *
 * The light path: the spin axis points at the Sun — built with it at +Y, and turned to it by
 * `orient` (SunAlignment 'axis'). Sunlight coming down it lands on the
 * **lampshade**, a 60° cone of mirror panels around the Sun-side pole, which throws it 30° below
 * horizontal, inward through the ring of **windows** around that pole (latitudes 38–74°, which is
 * where that geometry lands it) and on across the sphere onto the far side of the equatorial valley.
 * Everything else is opaque, shielded hull. Up the axis on the Sun side, in direct sunlight of their
 * own, is a stack of toroidal **agricultural rings**; on the shadow side, beyond a bearing, a
 * stationary **docking module** carries the **radiator** wings.
 *
 * Its **power** (powerSource.ts) can't go on the hull, whose sunward half is windows and lampshade: a
 * stationary annulus of panels square to the Sun rings the lampshade's top rim instead, on a bearing
 * race the lampshade turns inside (see rimSolarAnnulus) — out past the mirror, so it shades none of its
 * light. Past SOLAR_POWER_MAX_AU, a fusion plant hangs beyond the docking module instead.
 */
export function buildBernalSphere(design: RotatingDesign, seed: number, finish?: StructuralFinish, power?: PowerSupply): HabitatModel {
  const R = 1;
  const materials = habitatMaterials(finish);

  // Clouds, if the equator is far enough from the axis — its headroom — for weather of its own.
  const strip = landStrip(R, design);
  const clouds = hasClouds(LAND_RADIUS_R * design.spinRadiusM) ? cloudCover(strip, seed, { strips: [0, 0] }) : undefined;

  const rotor = new THREE.Group();
  rotor.add(
    new THREE.Mesh(buildShell(R, seed), materials.hull),
    new THREE.Mesh(buildWindows(R), materials.glass),
    new THREE.Mesh(buildInnerSky(R), materials.artificialSky),
    buildLand(R, strip, design, seed, clouds),
    new THREE.Mesh(buildRotorFrame(R), materials.frame),
    new THREE.Mesh(buildLampshade(R), materials.facetMirror),
    new THREE.Mesh(buildAgriculturalRings(R), materials.greenhouse),
  );
  const stator = new THREE.Group();
  stator.add(
    new THREE.Mesh(buildDockingModule(R), materials.frame),
    new THREE.Mesh(buildRadiatorWings(R), materials.radiator),
    ...(power?.mounting === 'array' && power.solarArrayAreaM2 !== undefined
      ? lampshadeSolarAnnulus(power.solarArrayAreaM2 / (design.spinRadiusM / R) ** 2, R, materials, seed)
      : separatePowerGear(power, { unitM: design.spinRadiusM / R, anchorY: (BEARING_Y - 0.68) * R, alignment: 'axis' }, materials, seed)),
  );

  if (clouds) rotor.add(cloudDeck(landBand(LAND_RADIUS_R * R - INTERIOR_CLOUD_HEIGHT_M / design.spinRadiusM), clouds));

  const content = new THREE.Group();
  content.add(rotor, stator);
  return finishModel({
    content,
    kmPerUnit: design.spinRadiusM / 1000 / R,
    spinners: [{ object: rotor, direction: 1 }],
    spinRateRpm: design.spinRateRpm,
    viewDirection: new THREE.Vector3(0.45, 0.55, 1),
    sunAlignment: 'axis',
    animate: clouds ? (elapsedS) => clouds.update(elapsedS) : undefined,
  });
}

// ---------------------------------------------------------------------------
// Layout
// ---------------------------------------------------------------------------

const DEG = Math.PI / 180;
const TAU = 2 * Math.PI;

/** The window ring round the Sun-side pole — where the lampshade's light comes in (see the file comment). */
/** Half-width of the land band — the catalogue's, which is set by where the windows begin, on both sides. */
const LAND_HALF_LATITUDE = BERNAL_LAND_HALF_LATITUDE_DEG * DEG;
const WINDOW_LATITUDES: [number, number] = [LAND_HALF_LATITUDE, 74 * DEG];
const LAND_RADIUS_R = 0.985;

/** The lampshade: a cone of mirror panels, inner edge low, outer edge high, at 60° to the equatorial plane. */
const LAMPSHADE_SLOPE = 60 * DEG;
const LAMPSHADE_INNER: [radius: number, y: number] = [1.25, 0.85];
const LAMPSHADE_OUTER: [radius: number, y: number] = [1.85, 0.85 + 0.6 * Math.tan(LAMPSHADE_SLOPE)];
/** Tube radius of the lampshade's rims — the solar annulus's bearing race is sized to the top one. */
const LAMPSHADE_RIM_TUBE_R = 0.02;

const AGRICULTURAL_RING_COUNT = 3;
const AGRICULTURAL_RING_RADIUS_R = 0.55;
const AGRICULTURAL_RING_TUBE_R = 0.085;
const AGRICULTURAL_RING_BASE_Y = 1.22;
const AGRICULTURAL_RING_SPACING = 0.22;

/** Where the shadow-side spindle meets the stationary docking module's bearing. */
const BEARING_Y = -1.35;

/** A point on a sphere of radius `radius`, at longitude θ and latitude `latitude`. */
function spherePoint(radius: number, theta: number, latitude: number): THREE.Vector3 {
  return new THREE.Vector3(
    radius * Math.cos(latitude) * Math.cos(theta),
    radius * Math.sin(latitude),
    radius * Math.cos(latitude) * Math.sin(theta),
  );
}

/** Splits a latitude span into cells about 2.5° tall, matching the 144 cells round the equator. */
function latitudeCells(from: number, to: number): number {
  return Math.max(2, Math.round((to - from) / (2.5 * DEG)));
}

// ---------------------------------------------------------------------------
// Shell, windows, land
// ---------------------------------------------------------------------------

/** The opaque, plated sphere: everything but the window ring — the whole of the shadow side and equator up to the windows, and the Sun-side polar cap above them. */
function buildShell(R: number, seed: number): THREE.BufferGeometry {
  const spans: [number, number][] = [
    [-90 * DEG, WINDOW_LATITUDES[0]],
    [WINDOW_LATITUDES[1], 90 * DEG],
  ];
  return mergeGeometries(
    spans.map(([from, to], index) =>
      gridSurface(
        144,
        latitudeCells(from, to),
        (u, v) => {
          const theta = u * TAU;
          const latitude = from + v * (to - from);
          return { position: spherePoint(R, theta, latitude), normal: spherePoint(1, theta, latitude) };
        },
        hullPlating(seed + index),
      ),
    ),
  );
}

/** How far inside the hull the inner sky sits, as a fraction of R — inside the shell, outside the land. */
const INNER_SKY_RADIUS_R = 0.993;

/**
 * The inside of the opaque polar caps, facing in: an artificial sky over each end of the valley — the
 * whole shadow side below the land, and the Sun-side cap above the windows.
 */
function buildInnerSky(R: number): THREE.BufferGeometry {
  const spans: [number, number][] = [
    [-90 * DEG, -LAND_HALF_LATITUDE],
    [WINDOW_LATITUDES[1], 90 * DEG],
  ];
  return mergeGeometries(
    spans.map(([from, to]) =>
      gridSurface(144, latitudeCells(from, to), (u, v) => {
        const theta = u * TAU;
        const latitude = from + v * (to - from);
        return { position: spherePoint(INNER_SKY_RADIUS_R * R, theta, latitude), normal: spherePoint(1, theta, latitude).negate() };
      }),
    ),
  );
}

function buildWindows(R: number): THREE.BufferGeometry {
  const [from, to] = WINDOW_LATITUDES;
  return gridSurface(96, latitudeCells(from, to), (u, v) => {
    const theta = u * TAU;
    const latitude = from + v * (to - from);
    return { position: spherePoint(R, theta, latitude), normal: spherePoint(1, theta, latitude) };
  });
}

/**
 * The equatorial valley, on the inside, facing the axis — a ring, so its landscape closes on itself.
 * Painted by landMaterial at the habitat's real size, the equator round by the band's arc across, with
 * its 'equatorial' water: no lakes on slopes, and a straight river down the equator.
 */
function buildLand(R: number, strip: LandStrip, design: RotatingDesign, seed: number, clouds: CloudCover | undefined): THREE.Mesh {
  const radius = LAND_RADIUS_R * R;
  const metresPerUnit = design.spinRadiusM / R;
  const material = landMaterial(strip, {
    densityPerKm2: design.densityPerKm2,
    seed,
    layout: landLayout(seed),
    biome: landBiome(seed),
    water: 'equatorial',
    curvatureRadiusM: radius * metresPerUnit,
    clouds,
  });
  return new THREE.Mesh(landBand(radius), material);
}

/** The ground the land band covers, at the habitat's real size. */
function landStrip(R: number, design: RotatingDesign): LandStrip {
  const radius = LAND_RADIUS_R * R;
  const metresPerUnit = design.spinRadiusM / R;
  return { lengthM: TAU * radius * metresPerUnit, widthM: 2 * LAND_HALF_LATITUDE * radius * metresPerUnit, periodic: true };
}

/** The land's band of latitudes on a sphere of `radius`, facing the centre and carrying its `landUV` — the land itself, or a cloud deck over it. */
function landBand(radius: number): THREE.BufferGeometry {
  return gridSurface(144, 20, (u, v) => {
    const theta = u * TAU;
    const latitude = (v * 2 - 1) * LAND_HALF_LATITUDE;
    return {
      position: spherePoint(radius, theta, latitude),
      normal: spherePoint(1, theta, latitude).negate(),
      land: new THREE.Vector3(u, v, 0),
    };
  });
}

// ---------------------------------------------------------------------------
// Structure that turns with the sphere
// ---------------------------------------------------------------------------

/**
 * Lines of latitude and longitude over the hull — mullions where they cross the windows, and the
 * window ring's heavier frame — plus the axial spindles, the agricultural rings' spokes, and the
 * lampshade's rims and struts.
 */
function buildRotorFrame(R: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const skin = R * 1.006;

  for (let degrees = -80; degrees <= 80; degrees += 10) {
    const latitude = degrees * DEG;
    parts.push(horizontalRing(skin * Math.cos(latitude), skin * Math.sin(latitude), R * (degrees === 0 ? 0.016 : 0.007), 128));
  }
  for (const latitude of WINDOW_LATITUDES) {
    parts.push(horizontalRing(skin * Math.cos(latitude), skin * Math.sin(latitude), R * 0.014, 128));
  }
  const meridianCount = 24;
  for (let k = 0; k < meridianCount; k++) {
    // A half-circle from pole to pole: TorusGeometry's arc runs from +X over +Y; turned −90° about Z
    // it runs from −Y (south) through +X to +Y (north), then swung round to longitude θ.
    const meridian = new THREE.TorusGeometry(skin, R * 0.006, 5, 96, Math.PI);
    meridian.rotateZ(-Math.PI / 2);
    meridian.rotateY(-(k / meridianCount) * TAU);
    parts.push(meridian);
  }

  // Spindles: up through the agricultural stack on the Sun side, down to the bearing on the shadow side.
  const sunSpindleTop = LAMPSHADE_OUTER[1] + 0.08;
  parts.push(new THREE.CylinderGeometry(R * 0.07, R * 0.07, (sunSpindleTop - 0.98) * R, 16).translate(0, ((sunSpindleTop + 0.98) / 2) * R, 0));
  parts.push(new THREE.CylinderGeometry(R * 0.14, R * 0.14, R * 0.08, 24).translate(0, sunSpindleTop * R, 0));
  parts.push(new THREE.CylinderGeometry(R * 0.08, R * 0.08, (-0.98 - BEARING_Y) * R, 16).translate(0, ((BEARING_Y - 0.98) / 2) * R, 0));
  parts.push(new THREE.CylinderGeometry(R * 0.2, R * 0.2, R * 0.07, 24).translate(0, BEARING_Y * R, 0));

  // Agricultural rings' spokes.
  for (let ring = 0; ring < AGRICULTURAL_RING_COUNT; ring++) {
    const y = (AGRICULTURAL_RING_BASE_Y + ring * AGRICULTURAL_RING_SPACING) * R;
    for (let k = 0; k < 4; k++) {
      parts.push(radialCylinder((k / 4) * TAU + ring * 0.4, R * 0.07, AGRICULTURAL_RING_RADIUS_R * R, R * 0.016, 6, y));
    }
  }

  // The lampshade: rims at both edges, struts from its top rim to the spindle and from its bottom
  // rim back down to the hull.
  const [innerRadius, innerY] = LAMPSHADE_INNER;
  const [outerRadius, outerY] = LAMPSHADE_OUTER;
  parts.push(horizontalRing(innerRadius * R, innerY * R, R * LAMPSHADE_RIM_TUBE_R, 96));
  parts.push(horizontalRing(outerRadius * R, outerY * R, R * LAMPSHADE_RIM_TUBE_R, 96));
  const strutCount = 8;
  for (let k = 0; k < strutCount; k++) {
    const theta = (k / strutCount) * TAU;
    parts.push(radialCylinder(theta, R * 0.07, outerRadius * R, R * 0.014, 6, outerY * R));
    const footLatitude = 26 * DEG;
    parts.push(
      strut(
        spherePoint(R, theta, footLatitude),
        new THREE.Vector3(innerRadius * R * Math.cos(theta), innerY * R, innerRadius * R * Math.sin(theta)),
        R * 0.016,
      ),
    );
  }

  return mergeGeometries(parts.map(toNonIndexed));
}

/** The 60° cone of mirror panels round the Sun-side pole — faceted, like the torus's secondary ring. */
function buildLampshade(R: number): THREE.BufferGeometry {
  return new THREE.LatheGeometry(
    [new THREE.Vector2(LAMPSHADE_INNER[0] * R, LAMPSHADE_INNER[1] * R), new THREE.Vector2(LAMPSHADE_OUTER[0] * R, LAMPSHADE_OUTER[1] * R)],
    32,
  );
}

/** A stack of toroidal farms up the Sun-side axis, glazed and in their own sunlight. */
function buildAgriculturalRings(R: number): THREE.BufferGeometry {
  const rings: THREE.BufferGeometry[] = [];
  for (let ring = 0; ring < AGRICULTURAL_RING_COUNT; ring++) {
    rings.push(horizontalRing(AGRICULTURAL_RING_RADIUS_R * R, (AGRICULTURAL_RING_BASE_Y + ring * AGRICULTURAL_RING_SPACING) * R, AGRICULTURAL_RING_TUBE_R * R, 64));
  }
  return mergeGeometries(rings.map(toNonIndexed));
}

/** The solar annulus (model units² of panels) round the lampshade's top rim, in that rim's plane — still, while the lampshade turns inside it. */
function lampshadeSolarAnnulus(area: number, R: number, materials: HabitatMaterials, seed: number): THREE.Mesh[] {
  const [rimRadius, rimY] = LAMPSHADE_OUTER;
  const meshes = rimSolarAnnulus(area, rimRadius * R, LAMPSHADE_RIM_TUBE_R * 2 * R, materials, seed);
  for (const mesh of meshes) mesh.geometry.translate(0, rimY * R, 0);
  return meshes;
}

// ---------------------------------------------------------------------------
// The stationary docking module and radiators (shadow side)
// ---------------------------------------------------------------------------

/** The stationary docking module beyond the bearing (see dockingModule), with spars out to the radiator wings. */
function buildDockingModule(R: number): THREE.BufferGeometry {
  const parts = dockingModule(BEARING_Y * R, R, -1);
  const spanCentreY = (BEARING_Y - 0.32) * R;
  for (const side of [1, -1]) {
    parts.push(new THREE.BoxGeometry(R * 1.45, R * 0.04, R * 0.04).translate(side * R * 0.86, spanCentreY, 0));
  }
  return mergeGeometries(parts.map(toNonIndexed));
}

/** Two flat radiator wings, edge-on to the Sun so both faces see only cold sky. */
function buildRadiatorWings(R: number): THREE.BufferGeometry {
  const centreY = (BEARING_Y - 0.32) * R;
  return mergeGeometries(
    [1, -1].map((side) => toNonIndexed(new THREE.BoxGeometry(R * 1.35, R * 0.48, R * 0.012).translate(side * R * 0.88, centreY, 0))),
  );
}
