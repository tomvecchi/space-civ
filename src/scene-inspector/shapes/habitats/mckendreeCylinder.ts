import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ROTATING_GEOMETRY } from '../../../data/habitatCatalog';
import type { RotatingDesign } from '../../../data/habitatDesign';
import { finishModel, horizontalRing, toNonIndexed, type HabitatModel } from './habitatModel';
import { habitatMaterials, type HabitatMaterials, type StructuralFinish } from './habitatMaterials';
import { buildOpenSection, type OpenSection } from './openSection';

/**
 * The McKendree cylinder — after Tom McKendree's nanotube habitats, as Orion's Arm and its artists
 * draw them: two enormous cylinders, each hundreds of kilometres in radius and ten radii long, joined
 * **end to end on one axis** and spinning opposite ways, so the pair carries no net angular momentum.
 *
 * At that radius no roof is needed. The atmosphere is held down by spin gravity alone, deep enough to
 * be its own radiation shield, so each cylinder is a Bishop ring stretched along its axis: an open
 * section (openSection.ts) of continental land all the way round the inside, under drifting cloud,
 * closed at both ends by walls WALL_HEIGHT_M tall — and, when the design stacks decks, with the land on
 * the innermost of them. A stationary **bearing ring** joins the two at the middle.
 *
 * Land that faces the axis all the way round can't see the Sun, so the light is on the axis: a
 * stationary **linear sun**, a glowing rod running the full length of the pair, which lights every
 * point of the land from straight overhead. (Drawn with a row of lights along it — three has no line
 * light — LIGHTS_PER_CYLINDER to each cylinder, close enough that the land between them stays evenly lit.)
 *
 * Built at R = 1 (the spin radius) and normalised by finishModel. Lit from within, it has no need to
 * face the Sun; its axis is kept square to it (SunAlignment 'azimuth'), like the Bishop ring's.
 */
export function buildMcKendreeCylinder(design: RotatingDesign, seed: number, finish?: StructuralFinish): HabitatModel {
  const R = 1;
  const L = (design.lengthM ?? (ROTATING_GEOMETRY.mckendreeCylinder.lengthCoefficient ?? 10) * design.spinRadiusM) / design.spinRadiusM;
  const materials = habitatMaterials(finish);
  const gap = BEARING_GAP_R * R;

  // Two cylinders end to end, each its own continents and weather.
  const sections: OpenSection[] = [];
  const content = new THREE.Group();
  for (const [index, side] of [1, -1].entries()) {
    const section = buildOpenSection({ design, seed: seed + index, materials, width: L });
    section.group.position.y = side * (L / 2 + gap / 2);
    sections.push(section);
    content.add(section.group);
  }
  content.add(buildStator(R, L, gap, sections[0], materials));

  return finishModel({
    content,
    kmPerUnit: design.spinRadiusM / 1000 / R,
    spinners: sections.map((section, index) => ({ object: section.group, direction: index === 0 ? 1 : -1 })),
    spinRateRpm: design.spinRateRpm,
    animate: (elapsedS) => {
      for (const section of sections) section.clouds.update(elapsedS);
    },
    // Along the pair at a slant, looking into one cylinder's open end at the land wrapping round inside.
    viewDirection: new THREE.Vector3(0.5, 0.75, 0.55),
    sunAlignment: 'azimuth',
  });
}

// ---------------------------------------------------------------------------
// Layout
// ---------------------------------------------------------------------------

/** Gap between the two cylinders' facing end walls, spanned by the bearing ring, in R. */
const BEARING_GAP_R = 0.06;
/** The linear sun's radius, in R. */
const SUN_ROD_RADIUS_R = 0.006;
/** Lights spaced along the sun, per cylinder — see the file comment. */
const LIGHTS_PER_CYLINDER = 6;
const SUN_COLOUR = new THREE.Color(0xfff3dc);
/** Each light's intensity: with no falloff, the land takes light from several at once, so each is a share of what a single sun would give. */
const LIGHT_INTENSITY = 0.55;

// ---------------------------------------------------------------------------
// The stationary parts: the linear sun and the bearing ring
// ---------------------------------------------------------------------------

/**
 * Everything that holds still while the cylinders turn: the linear sun down the axis, braced by collars
 * along its length and anchored at both far ends, with its row of lights; and the bearing ring between
 * the cylinders.
 */
function buildStator(R: number, L: number, gap: number, section: OpenSection, materials: HabitatMaterials): THREE.Group {
  const stator = new THREE.Group();
  const span = 2 * L + gap;

  const rod = new THREE.CylinderGeometry(SUN_ROD_RADIUS_R * R, SUN_ROD_RADIUS_R * R, span, 24, 1, true);
  stator.add(new THREE.Mesh(rod, new THREE.MeshBasicMaterial({ color: SUN_COLOUR })));

  const frame: THREE.BufferGeometry[] = [];
  const collars = 20;
  for (let k = 0; k <= collars; k++) {
    frame.push(horizontalRing(SUN_ROD_RADIUS_R * R * 1.6, (k / collars - 0.5) * span, SUN_ROD_RADIUS_R * R * 0.5, 24));
  }
  for (const end of [1, -1]) {
    frame.push(new THREE.SphereGeometry(SUN_ROD_RADIUS_R * R * 4, 16, 8).translate(0, (end * span) / 2, 0));
  }
  // The bearing ring: a band round the gap, wider than either hull, lapping onto both.
  const bearingRadius = section.hullRadius * 1.012;
  frame.push(new THREE.CylinderGeometry(bearingRadius, bearingRadius, gap * 2.2, 192, 1, true));
  for (const y of [-gap * 1.1, gap * 1.1]) frame.push(horizontalRing(bearingRadius, y, R * 0.006, 192));
  stator.add(new THREE.Mesh(mergeGeometries(frame.map(toNonIndexed)), materials.frame));

  for (let k = 0; k < 2 * LIGHTS_PER_CYLINDER; k++) {
    const light = new THREE.PointLight(SUN_COLOUR, LIGHT_INTENSITY, 0, 0);
    light.position.y = ((k + 0.5) / (2 * LIGHTS_PER_CYLINDER) - 0.5) * span;
    stator.add(light);
  }
  return stator;
}
