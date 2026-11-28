import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { TentedDesign } from '../../../data/habitatDesign';
import { carveRock, cutAt, surfaceProbe, tentOver, type Hollow } from './excavation';
import { finishModel, type HabitatModel } from './habitatModel';
import { habitatMaterials, type StructuralFinish } from './habitatMaterials';
import { placeholderRock, rockAppearance } from './hostRock';
import { withRockSurface } from '../rockSurface';
import { landMaterial } from './landscape';
import { hash } from './noise';
import { HOST_ROCK_CLEARANCE, separatePowerGear, type PowerSupply } from './powerSource';
import { surfaceStructures, type SurfaceStructureKind } from './surfaceStructures';

/**
 * Tented craters — after Savage's *The Millennial Project*: an asteroid left much as it was, except that
 * its craters have been roofed over with transparent membranes and the insides terraformed into
 * low-gravity countryside (notes/types.md).
 *
 * The host is its own generated shape (see HabitatModel.setHostShape), with a field of natural craters
 * cut into it — bowls below the old surface, ringed by raised rims — that together cover the design's
 * `enclosedFraction` of the surface, the area its population is sized on. Each crater's floor and walls
 * are land (landscape.ts, its own seed each), and each is roofed by a shallow tent anchored round its
 * rim, a cable net over it and a ring of cables inside holding it down to the floor (excavation.ts, as a
 * rubble pile's mine workings are roofed). Outside the craters, on the
 * bare rock, what a settlement needs that doesn't need air: landing pads, solar arrays, antennas.
 *
 * Built at the host's radius = 1 and normalised by finishModel. It doesn't spin.
 *
 * Its **power** (powerSource.ts): stationary wings facing the Sun on an axle out of the rock's underside,
 * past SOLAR_POWER_MAX_AU a fusion plant there instead — never panels on the rock, whose craters are sunlit
 * land under glass.
 */
export function buildTentedCraters(design: TentedDesign, hostRadiusKm: number, spectralType: string, seed: number, finish?: StructuralFinish, power?: PowerSupply): HabitatModel {
  const materials = habitatMaterials(finish);
  const craters = craterLayout(seed, design.enclosedFraction);
  const hostRadiusM = hostRadiusKm * 1000;
  // One landscape strip for all of them, as wide as the largest crater; a smaller one uses its middle.
  const landSpanM = 2 * Math.max(...craters.map((crater) => crater.radius), 0.01) * hostRadiusM;
  const land = landMaterial({ lengthM: landSpanM, widthM: landSpanM, periodic: false }, { densityPerKm2: design.densityPerKm2, seed });
  const rockMaterial = withRockSurface(new THREE.MeshStandardMaterial({ ...rockAppearance(spectralType), vertexColors: true }), {
    radiusKm: hostRadiusKm,
    kmPerUnit: hostRadiusKm,
    seed,
  });

  const rock = new THREE.Mesh<THREE.BufferGeometry, THREE.Material[]>(new THREE.BufferGeometry(), [rockMaterial, land]);
  rock.name = 'host rock';
  const membrane = new THREE.Mesh(new THREE.BufferGeometry(), materials.glass);
  const cables = new THREE.Mesh(new THREE.BufferGeometry(), materials.frame);
  membrane.name = 'tent membranes';
  cables.name = 'tent cables';
  const fit = (host: THREE.BufferGeometry) => {
    const { geometry } = carveRock(host, craters);
    paintCraterLand(geometry, craters, hostRadiusM / landSpanM);
    const probe = surfaceProbe(host);
    const tents = craters.map((crater) =>
      tentOver(crater, probe, crater.radius * TENT_RISE_PER_RADIUS, { tieDowns: { ring: TIE_DOWN_RING, count: TIE_DOWNS, dip: TIE_DOWN_DIP } }),
    );
    probe.dispose();
    for (const mesh of [rock, membrane, cables]) mesh.geometry.dispose();
    rock.geometry = geometry;
    membrane.geometry = tents.length > 0 ? mergeGeometries(tents.map((tent) => tent.membrane)) : new THREE.BufferGeometry();
    cables.geometry = tents.length > 0 ? mergeGeometries(tents.map((tent) => tent.frame)) : new THREE.BufferGeometry();
  };

  const structures = surfaceStructures(
    {
      seed,
      count: STRUCTURE_COUNT,
      size: STRUCTURE_SIZE,
      kinds: STRUCTURE_KINDS,
      ground: (point) => {
        const cut = cutAt(craters, point.clone().normalize());
        return cut.footing ? cut.keep : null;
      },
    },
    materials,
  );
  const standIn = placeholderRock();
  fit(standIn);
  structures.fitTo(standIn);
  standIn.dispose();

  const content = new THREE.Group();
  content.add(rock, membrane, cables, structures.group);
  content.add(
    ...separatePowerGear(
      power,
      { unitM: hostRadiusKm * 1000, anchorY: -HOST_ROCK_CLEARANCE, alignment: 'azimuth', axle: { fromY: 0, radius: POWER_AXLE_RADIUS } },
      materials,
      seed,
    ),
  );
  return finishModel({
    content,
    kmPerUnit: hostRadiusKm,
    sunAlignment: 'azimuth',
    setHostShape(geometry) {
      fit(geometry);
      structures.fitTo(geometry);
    },
  });
}

// ---------------------------------------------------------------------------
// Layout
// ---------------------------------------------------------------------------

/** How many craters (a range), how much bigger the biggest is than the smallest, how far apart their centres at least (in their radii summed), and how deep for their width. */
const CRATER_COUNT: readonly [number, number] = [7, 11];
const CRATER_SIZE_SPREAD = 2.5;
const CRATER_SPACING = 1.35;
const CRATER_DEPTH_PER_RADIUS = 0.4;
/**
 * How high a tent rises over its crater's rim, for the crater's width — shallow: a long, low membrane,
 * held down from inside by a ring of TIE_DOWNS cables TIE_DOWN_RING of the way out, which pull it down by
 * TIE_DOWN_DIP of its rise where they meet it (see TentOptions.tieDowns).
 */
const TENT_RISE_PER_RADIUS = 0.08;
const TIE_DOWNS = 16;
const TIE_DOWN_RING = 0.55;
const TIE_DOWN_DIP = 0.35;
/** Structures on the bare rock outside the craters. */
const STRUCTURE_COUNT = 14;
const STRUCTURE_SIZE = 0.035;
const STRUCTURE_KINDS: Partial<Record<SurfaceStructureKind, number>> = { landingPad: 2, solarArray: 3, outpost: 2, antenna: 1, tankFarm: 1, radiatorBank: 1 };

/**
 * The crater field: a handful of craters of mixed sizes, scaled together so their floors cover
 * `enclosedFraction` of the rock's surface (a cap of angular radius α is (1 − cos α)/2 of a sphere), and
 * scattered, largest first, without overlapping. One that can't find room is left out — the field is a
 * ballpark of the design's area, not an exact one.
 */
export function craterLayout(seed: number, enclosedFraction: number): Hollow[] {
  const random = (...values: number[]) => hash(seed, 8_101, ...values);
  const count = CRATER_COUNT[0] + Math.floor(random(0) * (CRATER_COUNT[1] - CRATER_COUNT[0] + 1));
  const weights = Array.from({ length: count }, (_, k) => 1 + (CRATER_SIZE_SPREAD - 1) * random(k, 1) ** 2).sort((a, b) => b - a);
  const covered = (scale: number) => weights.reduce((sum, weight) => sum + (1 - Math.cos(Math.min(scale * weight, Math.PI))) / 2, 0);
  let low = 0;
  let high = Math.PI / weights[0];
  for (let iteration = 0; iteration < 40; iteration++) {
    const middle = (low + high) / 2;
    if (covered(middle) < enclosedFraction) low = middle;
    else high = middle;
  }
  const craters: Hollow[] = [];
  weights.forEach((weight, k) => {
    const radius = low * weight;
    for (let attempt = 0; attempt < 80; attempt++) {
      const z = 2 * random(k, attempt, 2) - 1;
      const azimuth = random(k, attempt, 3) * 2 * Math.PI;
      const centre = new THREE.Vector3(Math.sqrt(1 - z * z) * Math.cos(azimuth), z, Math.sqrt(1 - z * z) * Math.sin(azimuth));
      if (craters.some((other) => other.centre.angleTo(centre) < (other.radius + radius) * CRATER_SPACING)) continue;
      craters.push({ centre, radius, depth: radius * CRATER_DEPTH_PER_RADIUS, profile: 'crater', terraces: 1 });
      return;
    }
  });
  return craters;
}

/**
 * Makes each crater's floor and walls land: a second material group on the carved rock — its triangles
 * wholly inside a crater, drawn with the landscape — and the `landUV` the landscape paints from. Each
 * crater is laid out flat across itself (no pinch at its middle, as a polar layout would have), centred
 * on the strip, and numbered as its own strip, so each has its own fields and towns. `metresScale` is the
 * rock's radius over the strip's width, in metres, so the land is drawn at its real size.
 */
function paintCraterLand(geometry: THREE.BufferGeometry, craters: Hollow[], metresScale: number): void {
  const positions = geometry.getAttribute('position');
  const landUV = new Float32Array(positions.count * 3);
  const inside = new Int16Array(positions.count).fill(-1);
  const bases = craters.map(({ centre }) => {
    const east = new THREE.Vector3(0, 1, 0).cross(centre);
    if (east.lengthSq() < 1e-8) east.set(1, 0, 0);
    east.normalize();
    return { east, north: centre.clone().cross(east) };
  });
  const direction = new THREE.Vector3();
  for (let vertex = 0; vertex < positions.count; vertex++) {
    direction.fromBufferAttribute(positions, vertex).normalize();
    craters.forEach((crater, k) => {
      if (direction.angleTo(crater.centre) >= crater.radius) return;
      inside[vertex] = k;
      landUV[vertex * 3] = 0.5 + direction.dot(bases[k].east) * metresScale;
      landUV[vertex * 3 + 1] = 0.5 + direction.dot(bases[k].north) * metresScale;
      landUV[vertex * 3 + 2] = k;
    });
  }
  geometry.setAttribute('landUV', new THREE.BufferAttribute(landUV, 3));

  // Land triangles first, as group 1; the rest of the rock after, as group 0.
  const index = geometry.index!;
  const landTriangles: number[] = [];
  const rockTriangles: number[] = [];
  for (let triangle = 0; triangle < index.count; triangle += 3) {
    const [a, b, c] = [index.getX(triangle), index.getX(triangle + 1), index.getX(triangle + 2)];
    const crater = inside[a];
    (crater >= 0 && inside[b] === crater && inside[c] === crater ? landTriangles : rockTriangles).push(a, b, c);
  }
  geometry.setIndex([...landTriangles, ...rockTriangles]);
  geometry.clearGroups();
  geometry.addGroup(0, landTriangles.length, 1);
  geometry.addGroup(landTriangles.length, rockTriangles.length, 0);
}

/** The power axle's radius, in host radii. */
const POWER_AXLE_RADIUS = 0.012;
