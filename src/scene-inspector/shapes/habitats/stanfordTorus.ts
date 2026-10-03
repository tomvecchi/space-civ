import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ROTATING_GEOMETRY, ROTATING_DENSITY_MAX_PER_KM2, ROTATING_DENSITY_MIN_PER_KM2 } from '../../../data/habitatCatalog';
import type { RotatingDesign } from '../../../data/habitatDesign';
import {
  addVertexColorGlow,
  finishModel,
  gridSurface,
  habitatEnvironmentMap,
  hash,
  periodicNoise,
  SUN_DIRECTION,
  type HabitatModel,
} from './habitatModel';

/**
 * The Stanford torus, after the 1975 NASA/Stanford summer study (NASA SP-413): a ring-shaped tube
 * spun for gravity, joined to a central hub by spokes, lit by a stationary mirror overhead.
 *
 * Built at R = 1 (the spin radius) and normalised by finishModel. Every proportion comes from the
 * habitat catalogue or the design record, not the 1975 numbers, so the model is the habitat the sim
 * actually sized:
 *  - the tube's radius is r = 0.1R, from ROTATING_GEOMETRY's shielded area 4π²Rr;
 *  - the deck is 2r wide — the catalogue's habitable 2πR × 0.2R — so the floor runs across the
 *    tube's full diameter, through its middle, as in SP-413;
 *  - how much of that floor is town rather than parkland follows the design's population density;
 *  - and the rim turns at the design's own spin rate.
 *
 * The light path, which is most of what's visible from outside:
 *   sunlight (horizontal, from SUN_DIRECTION) → the **primary mirror**, stationary above the hub and
 *   tilted 45° → straight down the spin axis → the **secondary mirrors**, a 45° conical ring between
 *   hub and rim → radially outward → through the **window band** on the tube's axis-facing side →
 *   onto the floor. Everything outward of that band is opaque, shielded hull.
 *
 * Left out: SP-413's separate non-rotating radiation shield (a slag shell around the tube that would
 * hide everything else here), and individual buildings, which a ring of any real size would have
 * millions of.
 */
export function buildStanfordTorus(design: RotatingDesign, seed: number): HabitatModel {
  const R = 1;
  const r = (ROTATING_GEOMETRY.stanfordTorus.shieldedCoefficient / (4 * Math.PI * Math.PI)) * R;
  const env = habitatEnvironmentMap();

  const materials = {
    hull: new THREE.MeshStandardMaterial({
      color: 0xc3c7cf,
      roughness: 0.55,
      metalness: 0.35,
      vertexColors: true,
      side: THREE.DoubleSide,
      envMap: env,
      envMapIntensity: 0.8,
    }),
    frame: new THREE.MeshStandardMaterial({ color: 0x8e949e, roughness: 0.4, metalness: 0.7, envMap: env }),
    glass: new THREE.MeshStandardMaterial({
      color: 0xb4d6f2,
      roughness: 0.04,
      metalness: 0.1,
      transparent: true,
      opacity: 0.16,
      depthWrite: false,
      side: THREE.DoubleSide,
      envMap: env,
      envMapIntensity: 2.5,
    }),
    floor: new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0, vertexColors: true }),
    mirror: new THREE.MeshStandardMaterial({ color: 0xe9eef6, roughness: 0.07, metalness: 1, envMap: env, side: THREE.DoubleSide }),
    facetMirror: new THREE.MeshStandardMaterial({
      color: 0xdfe6f0,
      roughness: 0.1,
      metalness: 1,
      envMap: env,
      side: THREE.DoubleSide,
      flatShading: true,
    }),
    mirrorBack: new THREE.MeshStandardMaterial({ color: 0x30343c, roughness: 0.8, metalness: 0.2 }),
  };
  // The interior is lit by the mirrors, not by whichever way the viewer's key light happens to fall.
  addVertexColorGlow(materials.floor, 0.35);

  // The rotor turns; the primary mirror and its mast don't.
  const rotor = new THREE.Group();
  rotor.add(
    new THREE.Mesh(buildHull(R, r, seed), materials.hull),
    new THREE.Mesh(buildWindowBand(R, r), materials.glass),
    new THREE.Mesh(buildFloor(R, r, design, seed), materials.floor),
    new THREE.Mesh(buildRotorFrame(R, r), materials.frame),
    new THREE.Mesh(buildSecondaryMirror(r), materials.facetMirror),
  );
  const stator = buildPrimaryMirror(r, materials);

  const content = new THREE.Group();
  content.add(rotor, stator);
  return finishModel({
    content,
    kmPerUnit: design.spinRadiusM / 1000 / R,
    spinning: rotor,
    spinRateRpm: design.spinRateRpm,
    viewDirection: new THREE.Vector3(0.35, 0.6, 1),
  });
}

// ---------------------------------------------------------------------------
// Layout
// ---------------------------------------------------------------------------

/** Half-width of the window band, as an angle around the tube from its axis-facing side. ±55° gives a band 0.82r tall each way — what the secondary mirrors below light. */
const WINDOW_HALF_ANGLE = (55 * Math.PI) / 180;
const SPOKE_COUNT = 6;
/** Hoops around the tube — structure on the hull, mullions over the glass. A multiple of SPOKE_COUNT so every spoke lands on one. */
const HOOP_COUNT = 72;
const HUB_RADIUS_R = 1.3;
/** The secondary mirror ring spans this, in r, radially — inner edge high, outer edge low, at 45°. Its 2r height matches the window band it lights. */
const SECONDARY_INNER_R = 2.2;
const SECONDARY_OUTER_R = 4.2;
/** How deep the floor's valley is, in r, at its edges — the terraced sides rise toward the axis. */
const VALLEY_RISE_R = 0.2;

const TAU = 2 * Math.PI;

/** A point on the tube: θ around the ring, φ around the tube's cross-section from its outward (floor-side) point. */
function tubePoint(R: number, r: number, theta: number, phi: number): THREE.Vector3 {
  const radial = R + r * Math.cos(phi);
  return new THREE.Vector3(radial * Math.cos(theta), r * Math.sin(phi), radial * Math.sin(theta));
}

function tubeNormal(theta: number, phi: number): THREE.Vector3 {
  return new THREE.Vector3(Math.cos(phi) * Math.cos(theta), Math.sin(phi), Math.cos(phi) * Math.sin(theta));
}

// ---------------------------------------------------------------------------
// Hull and windows
// ---------------------------------------------------------------------------

/** The opaque, shielded part of the tube: everything but the window band. Plated — each panel a slightly different shade. */
function buildHull(R: number, r: number, seed: number): THREE.BufferGeometry {
  const start = Math.PI + WINDOW_HALF_ANGLE;
  const span = TAU - 2 * WINDOW_HALF_ANGLE;
  const around = 360;
  const across = 40;
  const shade = new THREE.Color();
  return gridSurface(
    around,
    across,
    (u, v) => ({ position: tubePoint(R, r, u * TAU, start + v * span), normal: tubeNormal(u * TAU, start + v * span) }),
    (i, j) => {
      // Panels of 3 × 4 cells, staggered row to row like real plating.
      const panelI = Math.floor((i + (Math.floor(j / 4) % 2) * 1.5) / 3);
      const panelJ = Math.floor(j / 4);
      let value = 0.9 + 0.12 * hash(panelI, panelJ, seed);
      // Seams: the first row of cells in every panel row, a touch darker.
      if (j % 4 === 0) value *= 0.9;
      return shade.setScalar(value).clone();
    },
  );
}

/** The axis-facing window band. Mullions come from the hoops in buildRotorFrame. */
function buildWindowBand(R: number, r: number): THREE.BufferGeometry {
  const start = Math.PI - WINDOW_HALF_ANGLE;
  const span = 2 * WINDOW_HALF_ANGLE;
  return gridSurface(360, 12, (u, v) => ({
    position: tubePoint(R, r, u * TAU, start + v * span),
    normal: tubeNormal(u * TAU, start + v * span),
  }));
}

// ---------------------------------------------------------------------------
// Floor
// ---------------------------------------------------------------------------

const FIELD_GREENS = [0x5d8c3c, 0x6b9a44, 0x4e7d35, 0x82a64e, 0x76973a, 0x5a8a48, 0x93ad5a].map((hex) => new THREE.Color(hex));
const FOREST_GREENS = [0x2f5a2c, 0x355f2f, 0x2a5030, 0x3d6a35].map((hex) => new THREE.Color(hex));
const BLOCK_GREYS = [0xa8a397, 0x9c978b, 0xb7ae9c, 0x8f8b84, 0xc2b8a3].map((hex) => new THREE.Color(hex));
const STREET = new THREE.Color(0xd2cdc0);
const WATER = new THREE.Color(0x3a6c8e);
const PARK = new THREE.Color(0x64a046);

/**
 * The deck: a cylindrical band around the spin axis (a "flat" floor, as spin gravity sees it) at the
 * tube's centre line, rising toward the axis at its edges into terraced valley sides that meet the
 * hull. Coloured cell by cell as land use — fields, woods on the terraces, a river, and patches of
 * town in proportion to the design's population density.
 */
function buildFloor(R: number, r: number, design: RotatingDesign, seed: number): THREE.BufferGeometry {
  // The valley's edge sits where the floor meets the hull: radial offset −rise·r at half-width w.
  const rise = VALLEY_RISE_R * r;
  const halfWidth = Math.sqrt(r * r - rise * rise);
  const offsetAt = (y: number): number => -rise * (y / halfWidth) ** 4;
  const slopeAt = (y: number): number => (-4 * rise * y ** 3) / halfWidth ** 4;

  // Cells roughly square: the floor is 2πR around by 2·halfWidth across.
  const across = 28;
  const around = Math.round((across * TAU * R) / (2 * halfWidth));

  const urbanFraction = townFraction(design.densityPerKm2);
  const townPeriod = Math.max(6, Math.round((TAU * R) / (3 * r)));
  const lakePeriod = Math.max(4, Math.round((TAU * R) / (5 * r)));
  const riverPhase = hash(seed, 1) * TAU;
  const riverPhase2 = hash(seed, 2) * TAU;

  const landUse = (i: number, j: number): THREE.Color => {
    const theta = ((i + 0.5) / around) * TAU;
    const across01 = (j + 0.5) / across;
    const b = across01 * 2 - 1; // −1 … 1 across the deck

    // Terraced valley sides: woods.
    if (Math.abs(b) > 0.78) return FOREST_GREENS[Math.floor(hash(i >> 2, j, seed, 3) * FOREST_GREENS.length)];

    // A river meandering the full circuit (integer frequencies, so it closes on itself), and lakes.
    const riverCentre = 0.42 * Math.sin(3 * theta + riverPhase) + 0.18 * Math.sin(7 * theta + riverPhase2);
    if (Math.abs(b - riverCentre) < 0.075) return WATER;
    if (periodicNoise((theta / TAU) * lakePeriod, across01 * 2.2, lakePeriod, seed + 17) > 0.86) return WATER;

    // Town, where the noise clears a threshold set by the design's density.
    const town = periodicNoise((theta / TAU) * townPeriod, across01 * 2.5 + 0.3, townPeriod, seed + 5);
    if (town > 1 - urbanFraction) {
      if (i % 6 === 0 || j % 5 === 0) return STREET;
      if (hash(Math.floor(i / 6), Math.floor(j / 5), seed, 9) < 0.12) return PARK;
      return BLOCK_GREYS[Math.floor(hash(i, j, seed, 4) * BLOCK_GREYS.length)];
    }

    // Fields: blocks of cells, offset row to row so the boundaries don't line up into a grid.
    const fieldRow = Math.floor(j / 4);
    const fieldColumn = Math.floor((i + Math.floor(hash(fieldRow, seed, 6) * 7)) / 7);
    return FIELD_GREENS[Math.floor(hash(fieldColumn, fieldRow, seed, 8) * FIELD_GREENS.length)];
  };

  return gridSurface(
    around,
    across,
    (u, v) => {
      const theta = u * TAU;
      const y = (v * 2 - 1) * halfWidth;
      const radialDirection = new THREE.Vector3(Math.cos(theta), 0, Math.sin(theta));
      const position = radialDirection
        .clone()
        .multiplyScalar(R + offsetAt(y))
        .setY(y);
      // Facing the axis (up, to whoever stands on it), tilted by the valley's slope.
      const normal = radialDirection.clone().negate().setY(slopeAt(y)).normalize();
      return { position, normal };
    },
    landUse,
  );
}

/** How much of the deck is town: none at the emptiest density the catalogue allows, about half at the densest, on a log scale — the "dense city" torus at ~15,000/km² comes out around 45%. */
function townFraction(densityPerKm2: number): number {
  const span = Math.log(ROTATING_DENSITY_MAX_PER_KM2 / ROTATING_DENSITY_MIN_PER_KM2);
  const position = Math.log(densityPerKm2 / ROTATING_DENSITY_MIN_PER_KM2) / span;
  return 0.5 * THREE.MathUtils.clamp(position, 0, 1);
}

// ---------------------------------------------------------------------------
// Structure: hoops, spokes, hub
// ---------------------------------------------------------------------------

/** Everything structural that turns with the ring, merged into one geometry. */
function buildRotorFrame(R: number, r: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  // Hoops around the tube, heavier where a spoke joins.
  const spokeEvery = HOOP_COUNT / SPOKE_COUNT;
  for (let k = 0; k < HOOP_COUNT; k++) {
    const theta = (k / HOOP_COUNT) * TAU;
    const heavy = k % spokeEvery === 0;
    const hoop = new THREE.TorusGeometry(r * 1.01, r * (heavy ? 0.045 : 0.016), 6, 64);
    // TorusGeometry's ring lies in XY around Z; around the tube means in the plane of the radial
    // direction and Y, so turn its axis to the ring's tangent and push it out to the tube's centre.
    hoop.rotateY(-theta);
    hoop.translate(R * Math.cos(theta), 0, R * Math.sin(theta));
    parts.push(hoop);
  }

  // Longitudinal frames along the window band: its two edges and three mullions between.
  for (let k = 0; k <= 4; k++) {
    const phi = Math.PI - WINDOW_HALF_ANGLE + (k / 4) * 2 * WINDOW_HALF_ANGLE;
    const edge = k === 0 || k === 4;
    const frame = new THREE.TorusGeometry(R + r * 1.01 * Math.cos(phi), r * (edge ? 0.03 : 0.012), 6, 360);
    frame.rotateX(Math.PI / 2);
    frame.translate(0, r * 1.01 * Math.sin(phi), 0);
    parts.push(frame);
  }

  // Spokes, from inside the hub to inside the tube, with a collar at each end.
  const spokeStart = HUB_RADIUS_R * r * 0.8;
  const spokeEnd = R - r * 0.9;
  for (let k = 0; k < SPOKE_COUNT; k++) {
    const theta = (k / SPOKE_COUNT) * TAU;
    parts.push(radialCylinder(theta, spokeStart, spokeEnd, r * 0.12, 12));
    parts.push(radialCylinder(theta, R - r * 1.25, R - r * 0.85, r * 0.26, 16));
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
 * A flat elliptical mirror on the spin axis, tilted 45° so sunlight arriving horizontally from
 * SUN_DIRECTION leaves straight down the axis. Its footprint seen from above is a circle just
 * covering the secondary ring, which makes it √2 longer along the tilt. Held on a mast from the hub's
 * bearing, with a cross of trusses on its back.
 */
function buildPrimaryMirror(
  r: number,
  materials: { mirror: THREE.Material; mirrorBack: THREE.Material; frame: THREE.Material },
): THREE.Group {
  const footprint = SECONDARY_OUTER_R * r * 1.05;
  const thickness = r * 0.08;
  const height = footprint + r * 2.8;

  // Sun direction flattened onto the station's plane: the design assumes sunlight perpendicular to the spin axis.
  const sun = new THREE.Vector3(SUN_DIRECTION.x, 0, SUN_DIRECTION.z).normalize();
  // Reflecting −sun into −Y needs a normal halfway between them, i.e. along sun − Y.
  const normal = sun.clone().sub(new THREE.Vector3(0, 1, 0)).normalize();
  const along = sun.clone().add(new THREE.Vector3(0, 1, 0)).normalize();
  const across = new THREE.Vector3().crossVectors(along, normal);
  const orientation = new THREE.Matrix4().makeBasis(along, normal, across).setPosition(0, height, 0);

  const mirrorGroup = new THREE.Group();
  mirrorGroup.matrixAutoUpdate = false;
  mirrorGroup.matrix.copy(orientation);

  // CylinderGeometry's groups: 0 = side (rim), 1 = top cap (+Y, the reflecting face), 2 = bottom cap.
  const disc = new THREE.CylinderGeometry(1, 1, thickness, 96);
  disc.scale(footprint * Math.SQRT2, 1, footprint);
  mirrorGroup.add(new THREE.Mesh(disc, [materials.frame, materials.mirror, materials.mirrorBack]));

  const trusses = [
    new THREE.BoxGeometry(footprint * Math.SQRT2 * 2, r * 0.12, r * 0.16),
    new THREE.BoxGeometry(r * 0.16, r * 0.12, footprint * 2),
  ].map((truss) => truss.translate(0, -thickness / 2 - r * 0.06, 0));
  mirrorGroup.add(new THREE.Mesh(mergeGeometries(trusses), materials.frame));

  // The mast rises from the bearing to the mirror's centre.
  const mastBottom = r * 2.2;
  const mast = new THREE.CylinderGeometry(r * 0.13, r * 0.13, height - mastBottom, 12);
  mast.translate(0, (height + mastBottom) / 2, 0);

  const stator = new THREE.Group();
  stator.add(mirrorGroup, new THREE.Mesh(mast, materials.frame));
  return stator;
}

// ---------------------------------------------------------------------------
// Small geometry helpers
// ---------------------------------------------------------------------------

/** A cylinder lying along the radial direction at angle θ, from `from` to `to` out from the axis, at height `y`. */
function radialCylinder(theta: number, from: number, to: number, radius: number, segments: number, y = 0): THREE.BufferGeometry {
  const cylinder = new THREE.CylinderGeometry(radius, radius, to - from, segments);
  cylinder.rotateZ(-Math.PI / 2); // along +X
  cylinder.translate((from + to) / 2, y, 0);
  cylinder.rotateY(-theta); // +X → (cos θ, 0, sin θ)
  return cylinder;
}

/** A thin ring around the spin axis, radius `radius`, at height `y`. */
function horizontalRing(radius: number, y: number, tube: number): THREE.BufferGeometry {
  const ring = new THREE.TorusGeometry(radius, tube, 6, 96);
  ring.rotateX(Math.PI / 2);
  ring.translate(0, y, 0);
  return ring;
}

/** mergeGeometries needs every input indexed or every input not; normalise to the latter, and drop UVs, which nothing here uses. */
function toNonIndexed(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const flat = geometry.index ? geometry.toNonIndexed() : geometry;
  flat.deleteAttribute('uv');
  if (flat !== geometry) geometry.dispose();
  return flat;
}
