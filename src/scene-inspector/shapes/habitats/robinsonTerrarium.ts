import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { TerrariumDesign } from '../../../data/habitatDesign';
import { finishModel, gridSurface, horizontalRing, hullPlating, toNonIndexed, type HabitatModel } from './habitatModel';
import { habitatMaterials, type StructuralFinish } from './habitatMaterials';
import { placeholderRock, rockAppearance } from './hostRock';
import { withRockSurface } from '../rockSurface';
import { cloudCover, cloudDeck, hasClouds, INTERIOR_CLOUD_HEIGHT_M, landBiome, landLayout, landMaterial, type CloudCover } from './landscape';
import { HOST_ROCK_CLEARANCE, separatePowerGear, type PowerSupply } from './powerSource';
import { surfaceStructures, type SurfaceStructureKind } from './surfaceStructures';

/**
 * The Robinson terrarium — after Kim Stanley Robinson's *2312*: a solid asteroid, spun up, with a
 * cylindrical cavity excavated along its spin axis and landscaped inside. Its outside is simply the rock
 * it always was.
 *
 * So the model *is* the host asteroid: its own procedurally generated shape and colouring (see
 * AsteroidGeometry.ts), spun about the cavity's axis. That shape is generated asynchronously, so the
 * model starts with a plain stand-in and swaps the real one in when the viewer hands it over (see
 * HabitatModel.setHostShape). Built at the host's radius = 1 and normalised by finishModel. From the
 * design record:
 *  - the **cavity**, `cavityRadiusM` by `cavityLengthM` — half the host's radius across and 1.4 radii
 *    long, which keeps its corners well inside the rock — its wall covered in land at its real size;
 *  - spin at the design's own rate: as fast as the raw rock can take, so the cavity's gravity is
 *    whatever that gives rather than 1 g.
 *
 * Two **portals** open where the axis leaves the rock, glazed where they meet the cavity, so you can
 * look in down the axis. They're cut in the rock's shader rather than its geometry — nothing is drawn
 * within PORTAL_RADIUS of the axis — which opens a clean round hole wherever the axis comes out, whatever
 * shape the asteroid happens to be — and each hole is lined with a **shaft** bored down through the rock to
 * the cavity's end, its rim cut to the rock's actual surface all the way round (see buildPortalShafts),
 * so it reads as a tunnel rather than a hole in a painted-on skin. Down the axis runs a **lightline**, the terrarium's sun, glowing from
 * end to end.
 *
 * The cavity is **lined**: a plated hull just outside its wall and ends, facing out. Inside the rock it's
 * never seen; but a cavity cut to the design's proportions can break out through a lumpy rock's flank
 * or end, and there the liner shows as the built shell it would have to be — rather than the land's
 * one-sided surface, seen through from behind.
 *
 * The rock's outside is worked too — the cavity's spoil long since processed, and the surface given over
 * to the industry that keeps the interior going: solar arrays, tank farms, radiators, outposts, antennas
 * and landing pads scattered over it (see surfaceStructures.ts), clear of the portals.
 *
 * Its **power** (powerSource.ts) is too much for those: a rock turning its whole surface through the Sun
 * collects only a quarter of what the same panels would facing it. So a stationary axle runs out of the
 * far portal, on bearings, to wings that face the Sun; past SOLAR_POWER_MAX_AU, a fusion plant there
 * instead.
 */
export function buildRobinsonTerrarium(
  design: TerrariumDesign,
  hostRadiusKm: number,
  spectralType: string,
  seed: number,
  finish?: StructuralFinish,
  power?: PowerSupply,
): HabitatModel {
  const hostRadiusM = hostRadiusKm * 1000;
  const cavityRadius = design.cavityRadiusM / hostRadiusM;
  const cavityLength = design.cavityLengthM / hostRadiusM;
  const portal = PORTAL_RADIUS * cavityRadius;
  const materials = habitatMaterials(finish);
  const rockMaterial = withRockSurface(buildRockMaterial(spectralType, portal), { radiusKm: hostRadiusKm, kmPerUnit: hostRadiusKm, seed });
  const rockLining = new THREE.MeshStandardMaterial({ ...rockAppearance(spectralType), side: THREE.DoubleSide });

  const rock = new THREE.Mesh<THREE.BufferGeometry, THREE.Material>(placeholderRock(), rockMaterial);
  const shafts = new THREE.Mesh(buildPortalShafts(rock.geometry, cavityLength, portal), rockLining);
  const structures = surfaceStructures(
    { seed, count: STRUCTURE_COUNT, size: STRUCTURE_SIZE, kinds: STRUCTURE_KINDS, avoid: (point) => Math.hypot(point.x, point.z) < portal * PORTAL_CLEARANCE },
    materials,
  );
  structures.fitTo(rock.geometry);
  // Clouds, if the cavity is wide enough — the wall far enough from the axis — for weather of its own.
  const strip = { lengthM: TAU * design.cavityRadiusM, widthM: design.cavityLengthM, periodic: true };
  const clouds = hasClouds(design.cavityRadiusM) ? cloudCover(strip, seed, { strips: [0, 0] }) : undefined;
  const rotor = new THREE.Group();
  rotor.add(
    rock,
    shafts,
    structures.group,
    new THREE.Mesh(buildCavityEnds(cavityRadius, cavityLength, portal), materials.artificialSky),
    buildCavityLand(cavityRadius, cavityLength, design, hostRadiusM, seed, clouds),
    new THREE.Mesh(buildCavityLiner(cavityRadius, cavityLength, portal, seed), materials.hull),
    new THREE.Mesh(buildPortalGlass(cavityLength, portal), materials.glass),
    new THREE.Mesh(buildPortalFrames(cavityLength, portal), materials.frame),
    buildLightline(cavityLength),
  );
  if (clouds) rotor.add(cloudDeck(cavityWall(cavityRadius - INTERIOR_CLOUD_HEIGHT_M / hostRadiusM, cavityLength), clouds));

  const content = new THREE.Group();
  content.add(rotor);
  // On an axle from the far end of the cavity, out through the portal.
  content.add(
    ...separatePowerGear(
      power,
      { unitM: hostRadiusM, anchorY: -HOST_ROCK_CLEARANCE, alignment: 'azimuth', axle: { fromY: -cavityLength / 2, radius: portal * 0.12 } },
      materials,
      seed,
    ),
  );
  return finishModel({
    content,
    kmPerUnit: hostRadiusKm,
    spinners: [{ object: rotor, direction: 1 }],
    spinRateRpm: design.spinRateRpm,
    // From above one end, looking in through its portal along the axis.
    viewDirection: new THREE.Vector3(0.35, 1, 0.45),
    sunAlignment: 'azimuth',
    animate: clouds ? (elapsedS) => clouds.update(elapsedS) : undefined,
    setHostShape(geometry) {
      rock.geometry.dispose();
      rock.geometry = geometry.clone();
      // The shafts are cut to the rock's surface, so they're re-cut to the new one.
      shafts.geometry.dispose();
      shafts.geometry = buildPortalShafts(rock.geometry, cavityLength, portal);
      structures.fitTo(rock.geometry);
    },
  });
}

// ---------------------------------------------------------------------------
// Layout
// ---------------------------------------------------------------------------

const TAU = 2 * Math.PI;

/** The portals' radius, as a fraction of the cavity's. */
const PORTAL_RADIUS = 0.36;
/** Structures scattered over the rock's outside: how many, how big (footprint, in host radii), and of what kinds. */
const STRUCTURE_COUNT = 22;
const STRUCTURE_SIZE = 0.05;
const STRUCTURE_KINDS: Partial<Record<SurfaceStructureKind, number>> = { solarArray: 4, tankFarm: 3, radiatorBank: 2, outpost: 2, antenna: 1, landingPad: 1 };
/** Ground kept clear round each portal, in portal radii. */
const PORTAL_CLEARANCE = 2.5;
/** The lightline's radius, in host radii. */
const LIGHTLINE_RADIUS = 0.012;
const LIGHTLINE_COLOUR = new THREE.Color(0xfff3dc);
/** Lights spaced along the lightline. */
const LIGHTLINE_LIGHTS = 3;
const LIGHTLINE_INTENSITY = 0.7;

/**
 * The rock: coloured by the host's spectral type, like its natural view, and with the portals cut out —
 * no fragment drawn within `portal` of the spin axis. Double-sided, so looking in through a portal shows
 * the rock's own inside rather than empty space.
 */
function buildRockMaterial(spectralType: string, portal: number): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ ...rockAppearance(spectralType), side: THREE.DoubleSide });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uPortal = { value: portal };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRockPosition;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvRockPosition = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRockPosition;\nuniform float uPortal;')
      .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n\tif (length(vRockPosition.xz) < uPortal) discard;');
  };
  material.customProgramCacheKey = () => 'terrarium-rock';
  return material;
}

// ---------------------------------------------------------------------------
// The cavity
// ---------------------------------------------------------------------------

/** The cavity's two end walls, from the portal out to the cavity wall: an artificial sky over each end of the valley. */
function buildCavityEnds(radius: number, length: number, portal: number): THREE.BufferGeometry {
  return mergeGeometries(
    [1, -1].map((end) =>
      gridSurface(96, 2, (u, v) => {
        const angle = u * TAU;
        const r = portal + v * (radius - portal);
        // Facing into the cavity.
        return { position: new THREE.Vector3(r * Math.cos(angle), (end * length) / 2, r * Math.sin(angle)), normal: new THREE.Vector3(0, -end, 0) };
      }),
    ),
  );
}

/** The cavity wall, facing the axis: land at its real size, the circumference round by the cavity's length across. */
function buildCavityLand(radius: number, length: number, design: TerrariumDesign, hostRadiusM: number, seed: number, clouds: CloudCover | undefined): THREE.Mesh {
  const material = landMaterial(
    { lengthM: TAU * radius * hostRadiusM, widthM: length * hostRadiusM, periodic: true },
    { densityPerKm2: design.densityPerKm2, seed, layout: landLayout(seed), biome: landBiome(seed), clouds },
  );
  return new THREE.Mesh(cavityWall(radius, length), material);
}

/** A cylinder of `radius` the cavity's length, facing the axis and carrying the land's `landUV` — the land itself, or a cloud deck over it. */
function cavityWall(radius: number, length: number): THREE.BufferGeometry {
  return gridSurface(144, 2, (u, v) => {
    const angle = u * TAU;
    return {
      position: new THREE.Vector3(radius * Math.cos(angle), (v - 0.5) * length, radius * Math.sin(angle)),
      normal: new THREE.Vector3(-Math.cos(angle), 0, -Math.sin(angle)),
      land: new THREE.Vector3(u, v, 0),
    };
  });
}

/** Points round each shaft's rim at which the rock's surface is sampled. */
const SHAFT_SEGMENTS = 96;

/**
 * The portal shafts: a tube lining each portal, from the cavity's end out to the rock's surface. The
 * surface is wherever the rock happens to be, so it's found by casting a ray down the shaft wall from
 * outside at each of SHAFT_SEGMENTS points round the rim — the same circle the rock's shader cuts its
 * hole on, so shaft and hole meet edge to edge. Where the rock comes no higher than the cavity's end,
 * the shaft has no length there.
 */
function buildPortalShafts(rock: THREE.BufferGeometry, length: number, portal: number): THREE.BufferGeometry {
  const probe = new THREE.Mesh(rock, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  const raycaster = new THREE.Raycaster();
  rock.computeBoundingSphere();
  const outside = rock.boundingSphere!.center.length() + rock.boundingSphere!.radius + 1;
  const shafts = mergeGeometries(
    [1, -1].map((end) => {
      const rim: number[] = [];
      for (let k = 0; k < SHAFT_SEGMENTS; k++) {
        const angle = (k / SHAFT_SEGMENTS) * TAU;
        raycaster.set(new THREE.Vector3(portal * Math.cos(angle), end * outside, portal * Math.sin(angle)), new THREE.Vector3(0, -end, 0));
        const hit = raycaster.intersectObject(probe)[0];
        rim.push(Math.max(hit ? Math.abs(hit.point.y) : length / 2, length / 2));
      }
      return gridSurface(SHAFT_SEGMENTS, 1, (u, v) => {
        const angle = u * TAU;
        const y = end * (length / 2 + v * (rim[Math.round(u * SHAFT_SEGMENTS) % SHAFT_SEGMENTS] - length / 2));
        // Facing the axis, into the shaft.
        return { position: new THREE.Vector3(portal * Math.cos(angle), y, portal * Math.sin(angle)), normal: new THREE.Vector3(-Math.cos(angle), 0, -Math.sin(angle)) };
      });
    }),
  );
  probe.material.dispose();
  return shafts;
}

/** How far the liner sits outside the cavity's wall and ends, as a fraction of the cavity's radius — clear of them in depth. */
const LINER_OFFSET = 0.012;

/** The cavity's liner: a plated hull round its wall and over both ends, out to the portals, facing out into the rock. */
function buildCavityLiner(radius: number, length: number, portal: number, seed: number): THREE.BufferGeometry {
  const r = radius * (1 + LINER_OFFSET);
  const halfLength = length / 2 + radius * LINER_OFFSET;
  // Cells roughly square: 144 round the circumference, as many along the length as fit.
  const along = Math.max(4, Math.round((144 * length) / (TAU * radius)));
  const wall = gridSurface(
    144,
    along,
    (u, v) => {
      const angle = u * TAU;
      return { position: new THREE.Vector3(r * Math.cos(angle), (v - 0.5) * 2 * halfLength, r * Math.sin(angle)), normal: new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle)) };
    },
    hullPlating(seed),
  );
  const rings = Math.max(4, Math.round((144 * (r - portal)) / (TAU * radius)));
  const ends = [1, -1].map((end) =>
    gridSurface(
      144,
      rings,
      (u, v) => {
        const angle = u * TAU;
        const ringRadius = portal + v * (r - portal);
        return { position: new THREE.Vector3(ringRadius * Math.cos(angle), end * halfLength, ringRadius * Math.sin(angle)), normal: new THREE.Vector3(0, end, 0) };
      },
      hullPlating(seed + 1 + end),
    ),
  );
  return mergeGeometries([wall, ...ends]);
}

/** A glazed disc closing each portal where it meets the cavity. */
function buildPortalGlass(length: number, portal: number): THREE.BufferGeometry {
  return mergeGeometries(
    [1, -1].map((end) => {
      const disc = new THREE.CircleGeometry(portal, 48);
      disc.rotateX(end === 1 ? -Math.PI / 2 : Math.PI / 2);
      disc.translate(0, (end * length) / 2, 0);
      return toNonIndexed(disc);
    }),
  );
}

/** A frame round each portal's glazing, and glazing bars across it. */
function buildPortalFrames(length: number, portal: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const end of [1, -1]) {
    const y = (end * length) / 2;
    parts.push(horizontalRing(portal, y, portal * 0.06, 48));
    parts.push(horizontalRing(portal * 0.55, y, portal * 0.025, 48));
    for (let k = 0; k < 6; k++) {
      const bar = new THREE.BoxGeometry(portal * 2, portal * 0.03, portal * 0.03);
      bar.rotateY((k / 6) * Math.PI);
      bar.translate(0, y, 0);
      parts.push(bar);
    }
  }
  return mergeGeometries(parts.map(toNonIndexed));
}

/** The lightline down the axis, end to end of the cavity, with lights along it to make it shine on the land. */
function buildLightline(length: number): THREE.Group {
  const group = new THREE.Group();
  const rod = new THREE.CylinderGeometry(LIGHTLINE_RADIUS, LIGHTLINE_RADIUS, length * 0.98, 16, 1, true);
  group.add(new THREE.Mesh(rod, new THREE.MeshBasicMaterial({ color: LIGHTLINE_COLOUR })));
  for (let k = 0; k < LIGHTLINE_LIGHTS; k++) {
    // No falloff: these stand in for one continuous line of light, not three lamps.
    const light = new THREE.PointLight(LIGHTLINE_COLOUR, LIGHTLINE_INTENSITY, 0, 0);
    light.position.y = ((k + 0.5) / LIGHTLINE_LIGHTS - 0.5) * length;
    group.add(light);
  }
  return group;
}
