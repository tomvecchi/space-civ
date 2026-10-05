import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { SolarArrayDesign, StatiteDesign } from '../../../data/habitatDesign';
import { finishModel, gridSurface, horizontalRing, strut, toNonIndexed, type HabitatModel } from './habitatModel';
import { habitatMaterials, type HabitatMaterials, type StructuralFinish } from './habitatMaterials';
import { hash } from './noise';

/**
 * The uninhabited collectors: flat sheets held square to the Sun, and nothing else to them.
 *
 *  - **Solar datacenter** — a square of photovoltaic panels, `panelAreaM2` of it, and behind it a
 *    **spine** of radiator fins carrying off the heat of the computers it powers, which sit in halls
 *    where the spine meets the array. The fins lie in planes containing the sunlight, so they're
 *    edge-on to it, and behind the array, in its shadow — as notes/types.md has it. Their area is the
 *    design's `radiatorAreaM2`: a sheet radiates from both faces, so it's the area of one.
 *  - **Beamed energy complex** — the same array, but most of its power leaves as a beam rather than
 *    staying home as heat, so its spine is far slighter (the sizing gives it 15% of the heat to shed).
 *    At the spine's end, a **phased-array emitter** on a gimbal, turned away from the Sun toward
 *    wherever the power is going.
 *  - **Dyson statite** — a disc of black graphene film, `sailAreaM2` of it, hovering on sunlight rather
 *    than orbiting: bowed a little away from the Sun by the light pressure that holds it up, held out
 *    by a hoop at its rim, with its payload at the centre.
 *
 * All three face +Y and take SunAlignment 'axis' (+Y → Sun), so the sheet is square-on to sunlight and
 * the spine runs straight back from it, away from the Sun. None of them spin. Each is built at its
 * sheet's own scale — the panel square's side, the sail's radius = 1 — and normalised by finishModel.
 * They share the tiled sheet itself (`tiledSheet`, `tileTint`): photovoltaic panels, an emitter's
 * tiles and a sail's gores are all one surface broken into slightly differing cells.
 */
export function buildSolarDatacenter(design: SolarArrayDesign, seed: number, finish?: StructuralFinish): HabitatModel {
  return buildSolarArray(design, seed, finish, 'datacenter');
}

/** The beamed energy complex — see buildSolarDatacenter. */
export function buildBeamedEnergyComplex(design: SolarArrayDesign, seed: number, finish?: StructuralFinish): HabitatModel {
  return buildSolarArray(design, seed, finish, 'beamed');
}

// ---------------------------------------------------------------------------
// Shared: the tiled sheet
// ---------------------------------------------------------------------------

/**
 * Per-cell shading for a tiled sheet: each cell a slightly different shade, every `seamEvery`th row
 * and column darker — the joins between panels, or a sail's gores. A multiplier on the material's own
 * colour, the same scheme hullPlating uses for hull plates.
 */
export function tileTint(seed: number, seamEvery: number, spread = 0.14): (i: number, j: number) => THREE.Color {
  return (i, j) => {
    let value = 1 - spread / 2 + spread * hash(i, j, seed);
    if (i % seamEvery === 0 || j % seamEvery === 0) value *= 0.72;
    return new THREE.Color().setScalar(value);
  };
}

/** A flat rectangular sheet, `width` × `depth`, centred in the y = 0 plane and facing +Y, in `columns` × `rows` cells — tinted, if `tint` is given. */
export function tiledSheet(width: number, depth: number, columns: number, rows: number, tint?: (i: number, j: number) => THREE.Color): THREE.BufferGeometry {
  return gridSurface(
    columns,
    rows,
    (u, v) => ({ position: new THREE.Vector3((u - 0.5) * width, 0, (v - 0.5) * depth), normal: new THREE.Vector3(0, 1, 0) }),
    tint,
  );
}

/** A square lattice of truss members just behind a unit sheet (at y = `y`), one each way at every line in `lines` (0–1 across). */
function backLattice(lines: number[], y: number, member: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const line of lines) {
    const offset = line - 0.5;
    const alongZ = new THREE.BoxGeometry(member, member, 1);
    alongZ.translate(offset, y, 0);
    const alongX = new THREE.BoxGeometry(1, member, member);
    alongX.translate(0, y, offset);
    parts.push(alongZ, alongX);
  }
  return mergeGeometries(parts.map(toNonIndexed));
}

/** A tinted copy of one of the palette's materials — the tiled sheets carry their cell shading as vertex colours. */
function tinted(material: THREE.MeshStandardMaterial, side: THREE.Side): THREE.MeshStandardMaterial {
  const copy = material.clone();
  copy.vertexColors = true;
  copy.side = side;
  return copy;
}

// ---------------------------------------------------------------------------
// The solar arrays
// ---------------------------------------------------------------------------

type ArrayVariant = 'datacenter' | 'beamed';

/**
 * The panel grid's three levels, at fixed real sizes so a bigger array shows more of them: 10 m
 * panels, 100 m sub-arrays and 1 km blocks. Each with its seam's width (a fraction of the cell), how
 * much one cell's shade varies, and how dark its seam is.
 */
const PANEL_LEVELS: readonly { sizeM: number; seam: number; spread: number; dark: number }[] = [
  { sizeM: 10, seam: 0.08, spread: 0.18, dark: 0.7 },
  { sizeM: 100, seam: 0.03, spread: 0.1, dark: 0.55 },
  { sizeM: 1000, seam: 0.02, spread: 0.06, dark: 0.3 },
];
/** At most this many truss bays across the back, however big the array. */
const MAX_LATTICE_BAYS = 64;
/**
 * The structure's members, sized in metres from what they span rather than as a fraction of the
 * array, so the frame is as slight against a 45 km array as it really would be. The back lattice's
 * members are LATTICE_SLENDERNESS times shorter than its bays, standing LATTICE_STANDOFF member
 * widths behind the panels; the spine's truss is SPINE_SLENDERNESS times shorter than the spine (an
 * ISS-style truss runs ~20, but a boom carrying nothing but its own fins in free fall can be far
 * slighter), and never under MIN_SPINE_MEMBER_M across.
 */
const LATTICE_SLENDERNESS = 80;
const LATTICE_STANDOFF = 3;
const SPINE_SLENDERNESS = 150;
const MIN_SPINE_MEMBER_M = 5;
/** The spine's nominal length behind the array, the gap before its first fin (where the halls hang, and which keeps the fins clear of the array's warm back), and its fins' widest and narrowest half-spans, in panel sides. */
const SPINE_LENGTH = 0.6;
const SPINE_ROOT_GAP = 0.06;
const MAX_FIN_HALF_SPAN = 0.42;
const MIN_FIN_HALF_SPAN = 0.06;
/** The emitter's side, and how far it stands off the spine's end, in panel sides; its tiles across; and how far it's turned on its gimbal from straight back. */
const EMITTER_SIDE = 0.24;
const EMITTER_STANDOFF = 0.09;
const EMITTER_TILES = 16;
const EMITTER_TILT = 0.6;
/** The datacenter's compute halls, in a ring round the spine's root. */
const COMPUTE_HALLS = 4;
/**
 * Electrical power per m³ of compute hall, W — which sizes the halls from the power the array
 * delivers. Today's densest liquid-cooled racks run ~60 kW/m³ of rack; this allows for aisles, power
 * conversion and the coolant plant feeding the spine. A 1 AU array ~45 km across makes ~0.8 TW, so
 * its halls are each ~150 m high: small against the array, which is the honest proportion.
 */
const COMPUTE_POWER_DENSITY_W_M3 = 20_000;

function buildSolarArray(design: SolarArrayDesign, seed: number, finish: StructuralFinish | undefined, variant: ArrayVariant): HabitatModel {
  const sideM = Math.sqrt(design.panelAreaM2);
  const materials = habitatMaterials(finish);

  // Front: the panels, facing the Sun, their grid painted at its real size (panelMaterial). Back: the
  // array's own backsheet, and its truss, lined up with the panels' kilometre blocks.
  const panels = tiledSheet(1, 1, 1, 1);
  const backsheet = tiledSheet(1, 1, 1, 1);
  const lattice = latticeLines(sideM);
  const latticeMember = lattice.spacingM / LATTICE_SLENDERNESS / sideM;
  const latticeDepth = latticeMember * LATTICE_STANDOFF;
  backsheet.rotateX(Math.PI);
  backsheet.translate(0, -latticeDepth / 2, 0);

  const content = new THREE.Group();
  content.add(
    new THREE.Mesh(panels, panelMaterial(materials.solarPanel, sideM, seed)),
    new THREE.Mesh(backsheet, Object.assign(materials.tank.clone(), { side: THREE.FrontSide })),
    new THREE.Mesh(backLattice(lattice.lines, -latticeDepth, latticeMember), materials.frame),
  );
  const spine = buildSpine({
    radiatorFraction: design.radiatorAreaM2 / design.panelAreaM2,
    variant,
    materials,
    powerPerUnitVolume: design.electricalPowerW / sideM ** 3,
    sideM,
    latticeDepth,
  });
  content.add(spine.group);
  if (variant === 'beamed') content.add(buildEmitter(spine.endY, spine.member, seed, materials));

  return finishModel({
    content,
    kmPerUnit: sideM / 1000,
    // From behind and to one side: the spine and what hangs off it, against the array's back.
    viewDirection: new THREE.Vector3(1, -0.45, 0.8),
    sunAlignment: 'axis',
  });
}

/**
 * The truss lines across the array's back, 0–1: along the panels' kilometre blocks on an array of a
 * few km or more, along its 100 m sub-arrays on a smaller one — whole blocks from one corner, as the
 * shader lays them out — plus the far edge, and coarser if they'd be more than MAX_LATTICE_BAYS.
 */
function latticeLines(sideM: number): { lines: number[]; spacingM: number } {
  const spacingM = Math.max(sideM >= 3_000 ? 1_000 : 100 * Math.max(1, Math.round(sideM / 800)), sideM / MAX_LATTICE_BAYS);
  const lines: number[] = [];
  for (let offsetM = 0; offsetM < sideM - spacingM * 0.25; offsetM += spacingM) lines.push(offsetM / sideM);
  lines.push(1);
  return { lines, spacingM };
}

/**
 * The panels' material: the palette's photovoltaic blue, with its grid painted per pixel at its real
 * size — PANEL_LEVELS, 10 m panels in 100 m sub-arrays in 1 km blocks, laid out from one corner. The
 * same approach as the land (landscape.ts): a level is drawn only while its cells span a few pixels,
 * and fades to its own average shade below that, so a distant array neither shimmers nor changes
 * brightness as it's zoomed — it just shows the coarser levels, and a bigger array more of them.
 */
function panelMaterial(base: THREE.MeshStandardMaterial, sideM: number, seed: number): THREE.MeshStandardMaterial {
  const material = base.clone();
  material.side = THREE.FrontSide;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uPanelSideM = { value: sideM };
    shader.uniforms.uPanelSeed = { value: seed % 997 };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uPanelSideM;\nvarying vec2 vPanelM;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvPanelM = (position.xz + 0.5) * uPanelSideM;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${PANEL_GLSL}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n\tdiffuseColor.rgb *= panelShade(vPanelM);`);
  };
  material.customProgramCacheKey = () => 'solar-panels';
  return material;
}

const glslFloat = (value: number) => (Number.isInteger(value) ? value.toFixed(1) : String(value));

const PANEL_GLSL = `
uniform float uPanelSeed;
varying vec2 vPanelM;

float panelHash(vec2 cell) {
  vec3 p = fract(vec3(cell.xyx + uPanelSeed * vec3(0.137, 0.271, 0.137)) * 0.1031);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}

// One level of the grid: cells size metres across, each shaded up to ±spread/2, with seams seam
// (a fraction of a cell) wide and dark as dark as the panel. Drawn while a cell spans more than a few
// pixels; below that, faded to the level's own average, seams included, so it never shimmers.
float panelLevel(vec2 metres, float footprintM, float size, float seam, float spread, float dark) {
  vec2 cellCoord = metres / size;
  float px = max(footprintM / size, 1e-6);
  float detail = 1.0 - smoothstep(0.15, 0.5, px);
  vec2 f = fract(cellCoord);
  vec2 edge = min(f, 1.0 - f);
  vec2 line = 1.0 - smoothstep(vec2(seam * 0.5 - px), vec2(seam * 0.5 + px), edge);
  float seamMask = mix(2.0 * seam - seam * seam, max(line.x, line.y), detail);
  float shade = 1.0 + spread * (panelHash(floor(cellCoord) + size) - 0.5) * detail;
  return shade * mix(1.0, dark, seamMask);
}

float panelShade(vec2 metres) {
  vec2 footprint = fwidth(metres);
  float footprintM = max(footprint.x, footprint.y);
  return ${PANEL_LEVELS.map((level) => `panelLevel(metres, footprintM, ${glslFloat(level.sizeM)}, ${glslFloat(level.seam)}, ${glslFloat(level.spread)}, ${glslFloat(level.dark)})`).join('\n    * ')};
}
`;

/**
 * The spine: a truss straight back from the array's centre, and a radiator fin either side of it in
 * one plane through the sunlight — so edge-on to it, and in the array's shadow. `radiatorFraction` is
 * the radiator's area over the panels'. The fins run the spine's nominal length and widen to carry it,
 * up to MAX_FIN_HALF_SPAN, past which the spine lengthens instead. A small radiator — the main belt's
 * weak sunlight, or a beamed complex sending its power away — keeps MIN_FIN_HALF_SPAN of width and gets
 * *shorter*, so it still reads as a radiator rather than a hairline, and the bare truss carries on past
 * it to the spine's full length. A datacenter's compute halls sit on the spine at the array.
 */
function buildSpine(options: {
  radiatorFraction: number;
  variant: ArrayVariant;
  materials: HabitatMaterials;
  /** The array's electrical power over its side cubed — W per unit volume, in the model's units. */
  powerPerUnitVolume: number;
  sideM: number;
  /** How far behind the panels the back lattice stands, in panel sides — where the spine and halls attach. */
  latticeDepth: number;
}): { group: THREE.Group; endY: number; member: number } {
  const { radiatorFraction, variant, materials, powerPerUnitVolume, sideM, latticeDepth } = options;
  const nominalLength = SPINE_LENGTH - SPINE_ROOT_GAP;
  const halfSpan = THREE.MathUtils.clamp(radiatorFraction / (2 * nominalLength), MIN_FIN_HALF_SPAN, MAX_FIN_HALF_SPAN);
  const finLength = radiatorFraction / (2 * halfSpan);
  const top = -latticeDepth - SPINE_ROOT_GAP;
  const endY = top - Math.max(finLength, nominalLength);
  const member = Math.max(MIN_SPINE_MEMBER_M, ((-latticeDepth - endY) * sideM) / SPINE_SLENDERNESS) / sideM;

  const group = new THREE.Group();
  const fins = new THREE.PlaneGeometry(2 * halfSpan, finLength);
  fins.translate(0, top - finLength / 2, 0);
  group.add(new THREE.Mesh(toNonIndexed(fins), materials.radiator));

  const frame: THREE.BufferGeometry[] = [];
  const truss = new THREE.BoxGeometry(member, -latticeDepth - endY, member);
  truss.translate(0, (endY - latticeDepth) / 2, 0);
  frame.push(truss);
  // Ribs across the fins, and the fins' outer edges.
  const ribs = 8;
  for (let k = 0; k <= ribs; k++) {
    const rib = new THREE.BoxGeometry(2 * halfSpan, member * 0.35, member * 0.6);
    rib.translate(0, top - (k / ribs) * finLength, 0);
    frame.push(rib);
  }
  for (const side of [1, -1]) frame.push(strut(new THREE.Vector3(side * halfSpan, top, 0), new THREE.Vector3(side * halfSpan, top - finLength, 0), member * 0.3));
  // Braces from the spine's root out to the array's truss, so it reads as hung off the array rather than floating behind it.
  for (const [x, z] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    frame.push(strut(new THREE.Vector3(0, top, 0), new THREE.Vector3(x * 0.25, -latticeDepth, z * 0.25), member * 0.3));
  }
  group.add(new THREE.Mesh(mergeGeometries(frame.map(toNonIndexed)), materials.frame));

  if (variant === 'datacenter') {
    // The halls in a ring round the spine's root, hung on the array's back — the computers the array
    // powers and the spine cools, as big as that power needs at COMPUTE_POWER_DENSITY_W_M3. Each is
    // 2h long, 1.5h deep and h high, 3h³ apiece.
    const volume = powerPerUnitVolume / COMPUTE_POWER_DENSITY_W_M3;
    const h = Math.cbrt(volume / (3 * COMPUTE_HALLS));
    const ringRadius = member / 2 + h * 1.6;
    const halls: THREE.BufferGeometry[] = [];
    for (let k = 0; k < COMPUTE_HALLS; k++) {
      const angle = ((k + 0.5) / COMPUTE_HALLS) * 2 * Math.PI;
      // Long side tangential to the ring.
      const hall = new THREE.BoxGeometry(1.5 * h, h, 2 * h);
      hall.rotateY(-angle);
      hall.translate(ringRadius * Math.cos(angle), -latticeDepth - h / 2, ringRadius * Math.sin(angle));
      halls.push(hall);
    }
    group.add(new THREE.Mesh(mergeGeometries(halls.map(toNonIndexed)), materials.tank));
  }
  return { group, endY, member };
}

/**
 * The beamed-energy emitter: a square phased array of tiles at the spine's end, on a gimbal — a fork
 * from the spine holding it by two pivots — turned EMITTER_TILT off straight back from the Sun, toward
 * whatever it's powering.
 */
function buildEmitter(spineEndY: number, spineMember: number, seed: number, materials: HabitatMaterials): THREE.Group {
  const emitter = new THREE.Group();
  const face = tiledSheet(EMITTER_SIDE, EMITTER_SIDE, EMITTER_TILES, EMITTER_TILES, tileTint(seed + 1, 4, 0.3));
  // Facing away from the Sun, down the spine.
  face.rotateX(Math.PI);
  const housing = new THREE.BoxGeometry(EMITTER_SIDE * 1.04, EMITTER_SIDE * 0.08, EMITTER_SIDE * 1.04);
  housing.translate(0, EMITTER_SIDE * 0.045, 0);

  const head = new THREE.Group();
  head.add(new THREE.Mesh(face, tinted(emitterMaterial(materials), THREE.FrontSide)), new THREE.Mesh(toNonIndexed(housing), materials.frame));
  head.rotation.x = EMITTER_TILT;
  head.position.y = spineEndY - EMITTER_STANDOFF;
  emitter.add(head);

  // The gimbal fork: from the spine's end out to pivots either side of the head.
  const pivotX = EMITTER_SIDE * 0.6;
  const fork = [
    strut(new THREE.Vector3(0, spineEndY, 0), new THREE.Vector3(pivotX, spineEndY - EMITTER_STANDOFF * 0.4, 0), spineMember * 0.5),
    strut(new THREE.Vector3(0, spineEndY, 0), new THREE.Vector3(-pivotX, spineEndY - EMITTER_STANDOFF * 0.4, 0), spineMember * 0.5),
    strut(new THREE.Vector3(pivotX, spineEndY - EMITTER_STANDOFF * 0.4, 0), new THREE.Vector3(pivotX, spineEndY - EMITTER_STANDOFF, 0), spineMember * 0.5),
    strut(new THREE.Vector3(-pivotX, spineEndY - EMITTER_STANDOFF * 0.4, 0), new THREE.Vector3(-pivotX, spineEndY - EMITTER_STANDOFF, 0), spineMember * 0.5),
  ];
  emitter.add(new THREE.Mesh(mergeGeometries(fork.map(toNonIndexed)), materials.frame));
  return emitter;
}

/** The emitter's tiles: gold-toned, glinting — each a radiating element of the phased array. */
function emitterMaterial(materials: HabitatMaterials): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color: 0xc89a52, roughness: 0.3, metalness: 0.85, envMap: materials.frame.envMap });
}

// ---------------------------------------------------------------------------
// The statite
// ---------------------------------------------------------------------------

/** The sail's gores round, rings out, and how many of each to a seam. */
const SAIL_GORES = 96;
const SAIL_RINGS = 24;
const SAIL_SEAM_EVERY = 4;
/** How far the sail's centre is bowed back from its rim by light pressure, in sail radii. */
const SAIL_BILLOW = 0.05;
/** The rim hoop's tube radius, and the payload hub's radius and height, in sail radii. */
const RIM_TUBE = 0.004;
const HUB_RADIUS = 0.035;
const HUB_HEIGHT = 0.03;
/** Black graphene: dark, with a faint graphite sheen. */
const FILM_COLOUR = 0x1b1c20;

/** The Dyson statite — see buildSolarDatacenter. */
export function buildDysonStatite(design: StatiteDesign, seed: number, finish?: StructuralFinish): HabitatModel {
  const radiusM = Math.sqrt(design.sailAreaM2 / Math.PI);
  const materials = habitatMaterials(finish);
  const film = new THREE.MeshStandardMaterial({ color: FILM_COLOUR, roughness: 0.35, metalness: 0.55, envMap: materials.frame.envMap, vertexColors: true, side: THREE.DoubleSide });

  // Polar, but the same tinted cells as the arrays: a gore every column, a seam every few.
  const sail = gridSurface(
    SAIL_GORES,
    SAIL_RINGS,
    (u, v) => {
      const angle = u * 2 * Math.PI;
      // Bowed back from the Sun, the centre deepest: y = −b(1 − ρ²).
      const x = v * Math.cos(angle);
      const z = v * Math.sin(angle);
      return {
        position: new THREE.Vector3(x, -SAIL_BILLOW * (1 - v * v), z),
        normal: new THREE.Vector3(-2 * SAIL_BILLOW * x, 1, -2 * SAIL_BILLOW * z).normalize(),
      };
    },
    tileTint(seed, SAIL_SEAM_EVERY, 0.22),
  );

  const hub = new THREE.CylinderGeometry(HUB_RADIUS, HUB_RADIUS * 0.8, HUB_HEIGHT, 24);
  hub.translate(0, -SAIL_BILLOW - HUB_HEIGHT / 2, 0);
  const hubParts = [toNonIndexed(hub)];
  // Its antenna, aimed back down the Sun line at whoever it reports to.
  const mast = new THREE.CylinderGeometry(HUB_RADIUS * 0.08, HUB_RADIUS * 0.08, HUB_HEIGHT * 1.5, 6);
  mast.translate(0, -SAIL_BILLOW - HUB_HEIGHT * 1.75, 0);
  hubParts.push(toNonIndexed(mast));

  const content = new THREE.Group();
  content.add(
    new THREE.Mesh(sail, film),
    new THREE.Mesh(toNonIndexed(horizontalRing(1, 0, RIM_TUBE, 256)), materials.frame),
    new THREE.Mesh(mergeGeometries(hubParts), materials.tank),
  );
  return finishModel({
    content,
    kmPerUnit: radiusM / 1000,
    // Obliquely, from the sunlit side, so the sheen across the film shows.
    viewDirection: new THREE.Vector3(0.6, 0.8, 0.9),
    sunAlignment: 'axis',
  });
}
