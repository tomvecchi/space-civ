import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ROTATING_GEOMETRY } from '../../../data/habitatCatalog';
import type { RotatingDesign } from '../../../data/habitatDesign';
import { finishModel, horizontalRing, toNonIndexed, type HabitatModel } from './habitatModel';
import { habitatMaterials, type HabitatMaterials, type StructuralFinish } from './habitatMaterials';
import { buildOpenSection, TAU } from './openSection';

/**
 * The Bishop ring — after Forward, *Indistinguishable From Magic*: an open ring a thousand kilometres
 * in radius and five hundred wide, spinning for 1 g, with **no roof**. Its atmosphere, held in by
 * walls along both rims and by spin gravity alone, is deep enough to be its own radiation shield
 * (ROTATING_GEOMETRY's `openToSpace`), so the land lies open to the sky.
 *
 * Built at R = 1 (the spin radius) and normalised by finishModel. From the design record:
 *  - width from `lengthM` (the catalogue's 0.5R);
 *  - when the design stacks decks (`levelCount`, `ceilingHeightM`), they run inward from the 1 g
 *    floor, and the open surface is the innermost of them — at 0.8 g on a full stack — so that's
 *    where the land is drawn, with the deck stack hidden behind the walls;
 *  - spin at the design's own, stately rate: half an hour a turn.
 *
 * At this scale the pastoral landscape the smaller habitats use would average out into a green blur,
 * so the land is painted in landMaterial's **continental** style: oceans and continents, mountain
 * ranges climbing to the walls, deserts, steppe, forests, cities — and the familiar fields and towns as
 * its fine detail, down to the street grid.
 *
 * Its hull, rim walls, land, clouds and haze are an open section (openSection.ts), shared with the
 * McKendree cylinder.
 *
 * Lying flat to the sunlight (SunAlignment 'azimuth'), the ring would get none of it on its land: rays
 * running in the plane of the ring meet its near side's hull before they reach the far side's floor. So
 * it has an **artificial sun** at its centre, held there on station: a short glowing drum between two
 * wider shades, top and bottom — a hamburger — so that its light goes out sideways onto the ring and
 * none of it is wasted on the sky above and below. It lights every point of the land from straight
 * overhead, which is also why each cloud's shadow falls directly beneath it. There's no hub or spokes;
 * the sun keeps its own station.
 */
export function buildBishopRing(design: RotatingDesign, seed: number, finish?: StructuralFinish): HabitatModel {
  const R = 1;
  const width = (design.lengthM ?? (ROTATING_GEOMETRY.bishopRing.lengthCoefficient ?? 0.5) * design.spinRadiusM) / design.spinRadiusM;
  const materials = habitatMaterials(finish);
  const section = buildOpenSection({ design, seed, materials, width });

  const content = new THREE.Group();
  content.add(section.group, buildSun(R, materials));
  return finishModel({
    content,
    kmPerUnit: design.spinRadiusM / 1000 / R,
    spinners: [{ object: section.group, direction: 1 }],
    spinRateRpm: design.spinRateRpm,
    animate: (elapsedS) => section.clouds.update(elapsedS),
    // From above and to one side, looking across the open ring at the land on its far side.
    viewDirection: new THREE.Vector3(0.35, 0.85, 0.6),
    sunAlignment: 'azimuth',
  });
}

// ---------------------------------------------------------------------------
// The sun
// ---------------------------------------------------------------------------

/** The artificial sun: its glowing drum's radius and height, and its shades' radius and dome height, in R. */
const SUN_RADIUS_R = 0.03;
const SUN_HEIGHT_R = 0.024;
const SHADE_RADIUS_R = 0.045;
const SHADE_DOME_R = 0.018;
const SUN_COLOUR = new THREE.Color(0xfff3dc);
const SUN_INTENSITY = 1.8;

/**
 * The artificial sun, at the centre of the ring: a short drum glowing warm white, between two domed
 * shades wider than it is — the "hamburger" — so its light can only leave sideways, onto the ring's
 * land, and none goes up or down into space. A point light at its heart does the actual lighting; it
 * reaches the land square-on everywhere, since the land faces the axis all the way round.
 */
function buildSun(R: number, materials: HabitatMaterials): THREE.Group {
  const sun = new THREE.Group();
  const glow = new THREE.CylinderGeometry(SUN_RADIUS_R * R, SUN_RADIUS_R * R, SUN_HEIGHT_R * R, 64, 1, true);
  sun.add(new THREE.Mesh(glow, new THREE.MeshBasicMaterial({ color: SUN_COLOUR, side: THREE.DoubleSide })));

  const shades: THREE.BufferGeometry[] = [];
  for (const side of [1, -1]) {
    // A dome over each face, flattened, with a flat underside — the lip that overhangs the glow.
    const dome = new THREE.SphereGeometry(SHADE_RADIUS_R * R, 48, 8, 0, TAU, 0, Math.PI / 2);
    dome.scale(1, SHADE_DOME_R / SHADE_RADIUS_R, 1);
    if (side === -1) dome.rotateX(Math.PI);
    dome.translate(0, (side * SUN_HEIGHT_R * R) / 2, 0);
    const lip = new THREE.CircleGeometry(SHADE_RADIUS_R * R, 48);
    lip.rotateX(side === 1 ? Math.PI / 2 : -Math.PI / 2);
    lip.translate(0, (side * SUN_HEIGHT_R * R) / 2, 0);
    shades.push(toNonIndexed(dome), toNonIndexed(lip));
  }
  sun.add(new THREE.Mesh(mergeGeometries(shades), materials.mirrorBack));
  sun.add(new THREE.Mesh(mergeGeometries([1, -1].map((side) => toNonIndexed(horizontalRing(SHADE_RADIUS_R * R, (side * SUN_HEIGHT_R * R) / 2, R * 0.0015, 96)))), materials.frame));

  // No falloff: the ring is all one distance from the sun, and this is a light, not a physics model.
  const light = new THREE.PointLight(SUN_COLOUR, SUN_INTENSITY, 0, 0);
  sun.add(light);
  return sun;
}
