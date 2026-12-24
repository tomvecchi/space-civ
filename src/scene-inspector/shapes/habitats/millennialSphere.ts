import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { POWER_PER_RESIDENT_W } from '../../../data/habitatCatalog';
import type { MillennialSphereDesign } from '../../../data/habitatDesign';
import { buildFusionPlant } from './fusionPlant';
import { finishModel, gridSurface, horizontalRing, strut, toNonIndexed, type HabitatModel } from './habitatModel';
import { habitatMaterials, type StructuralFinish } from './habitatMaterials';
import { tileTint } from './solarCollectors';
import { builtVolume, glassShellMaterial } from './zeroGCommon';
import { buildZeroGInterior, type ZeroGRolls } from './zeroGInterior';

export { glassShellMaterial } from './zeroGCommon';

/**
 * The Millennial Sphere — after Savage's *The Millennial Project*: a weightless habitat, a transparent
 * sphere tinted gold against the Sun's ultraviolet, its whole volume shirtsleeve air.
 *
 * Inside, a city built in three dimensions, rolled per sphere (zeroGInterior.ts): one of eight layouts —
 * a foam of bubbles, a swarm of modules, a city lining the walls, nested shells, a coral reef, discs
 * on a spindle, a web of cables, or Savage's own fractal of spheres within spheres — lit from a core
 * sun, the poles, the walls or an axial light tube, in one of six climates. However it's laid out, it
 * holds as much city as the sphere's people need (zeroGCommon.ts's builtVolume), drawn in instanced
 * modules and painted surfaces rather than geometry that grows with them.
 *
 * A sphere loaded past what its own skin can radiate — over 1× its thermal load — carries a **radiator
 * belt** round its equator for the rest (`radiatorBelt`), as large as the design's `radiatorAreaM2`.
 *
 * Its **power**, to scale, on a mast through its poles, clear of any belt: inside SOLAR_POWER_MAX_AU,
 * two solar wings above and below it, facing the Sun, together the design's `solarArrayAreaM2` — at
 * 5 kW a resident, routinely wider than the sphere itself (`solarWings`); past it, a fusion plant on a
 * boom off its north pole (fusionPlant.ts), small beside the sphere.
 *
 * Built at the sphere's radius = 1 and normalised by finishModel. It doesn't spin. `rolls` overrides
 * what the sphere would roll — for showing a particular interior.
 */
export function buildMillennialSphere(
  design: MillennialSphereDesign,
  population: number,
  seed: number,
  finish?: StructuralFinish,
  rolls?: Partial<ZeroGRolls>,
): HabitatModel {
  const materials = habitatMaterials(finish);
  const content = new THREE.Group();
  const shell = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 5), glassShellMaterial(SHELL_OPACITY, SHELL_RIM, SHELL_GOLD, materials.frame.envMap));
  shell.name = 'outer shell';
  // After the interior, so the faint glass sits over what's in it.
  shell.renderOrder = 2;
  const interior = buildZeroGInterior({
    seed,
    radiusM: design.radiusM,
    population,
    volume: builtVolume(population, design.radiusM),
    frame: materials.frame,
    envMap: materials.frame.envMap,
    rolls,
  });
  content.add(shell, interior.group);
  if (design.radiatorAreaM2 !== undefined) content.add(...radiatorBelt(design.radiatorAreaM2 / design.radiusM ** 2, materials, seed));
  content.add(
    ...(design.solarArrayAreaM2 !== undefined
      ? solarWings(design.solarArrayAreaM2 / design.radiusM ** 2, materials, seed)
      : poleFusionPlant(population * POWER_PER_RESIDENT_W, design.radiusM, materials)),
  );

  const model = finishModel({
    content,
    kmPerUnit: design.radiusM / 1000,
    animate: (elapsedS, view) => {
      let camera: THREE.Vector3 | undefined;
      if (view) {
        content.updateMatrixWorld();
        camera = content.worldToLocal(view.camera.getWorldPosition(new THREE.Vector3()));
      }
      interior.update(camera, elapsedS);
    },
    // Obliquely, a little above.
    viewDirection: new THREE.Vector3(0.45, 0.35, 1),
    sunAlignment: 'azimuth',
  });
  model.object.userData.interior = interior.rolls;
  return model;
}

/** The shell: gold-tinted glass, this opaque face-on and this much more at its outline (see glassShellMaterial). */
const SHELL_OPACITY = 0.24;
const SHELL_RIM = 0.55;
const SHELL_GOLD = 0xe2bd62;

/**
 * At least `count` directions with the octahedral symmetry of a cube — lattice directions [h k l], each
 * with its opposite counted once — taken a whole symmetry set at a time, simplest first: the 3 axes, the 6
 * edge directions ([1 1 0]), the 4 body diagonals ([1 1 1]), then [1 2 0] (12), [1 1 2] (12), and on.
 */
export function octahedralAxes(count: number): THREE.Vector3[] {
  const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
  const orbits = new Map<string, { norm: number; directions: THREE.Vector3[] }>();
  const limit = 8;
  for (let h = -limit; h <= limit; h++) {
    for (let k = -limit; k <= limit; k++) {
      for (let l = -limit; l <= limit; l++) {
        if (h === 0 && k === 0 && l === 0) continue;
        if (gcd(gcd(Math.abs(h), Math.abs(k)), Math.abs(l)) !== 1) continue;
        // One of each opposite pair: its first non-zero component positive.
        const first = h !== 0 ? h : k !== 0 ? k : l;
        if (first < 0) continue;
        const key = [Math.abs(h), Math.abs(k), Math.abs(l)].sort((a, b) => a - b).join(',');
        let orbit = orbits.get(key);
        if (!orbit) orbits.set(key, (orbit = { norm: h * h + k * k + l * l, directions: [] }));
        orbit.directions.push(new THREE.Vector3(h, k, l).normalize());
      }
    }
  }
  const sorted = [...orbits.values()].sort((a, b) => a.norm - b.norm || a.directions.length - b.directions.length);
  const axes: THREE.Vector3[] = [];
  for (const orbit of sorted) {
    if (axes.length >= count) break;
    axes.push(...orbit.directions);
  }
  return axes;
}

// ---------------------------------------------------------------------------
// The radiator belt
// ---------------------------------------------------------------------------

/** Where the belt starts, clear of the shell, in sphere radii; its panelling, round and out; and its framing — a spar every so many panels, and pylons to the shell. */
const BELT_INNER = 1.03;
const BELT_PANELS_AROUND = 192;
const BELT_PANELS_OUT = 8;
const BELT_SPAR_EVERY = 8;
const BELT_PYLONS = 24;

/**
 * The radiator belt: a flat ring round the equator, `area` (sphere radii², one face — it radiates from
 * both) in panels, held edge-on to the Sun — the equator is the plane the Sun lies in, for this model's
 * alignment, as for a Kalpana's — with a rim at each edge, spars out across it, and pylons from its
 * inner rim to the shell.
 */
function radiatorBelt(area: number, materials: ReturnType<typeof habitatMaterials>, seed: number): THREE.Mesh[] {
  const outer = Math.sqrt(area / Math.PI + BELT_INNER ** 2);
  const at = (around: number, out: number) => {
    const angle = around * 2 * Math.PI;
    const radius = BELT_INNER + out * (outer - BELT_INNER);
    return new THREE.Vector3(radius * Math.cos(angle), 0, radius * Math.sin(angle));
  };
  const panels = gridSurface(BELT_PANELS_AROUND, BELT_PANELS_OUT, (u, v) => ({ position: at(u, v), normal: new THREE.Vector3(0, 1, 0) }), tileTint(seed, BELT_SPAR_EVERY, 0.16));
  const panelMaterial = materials.radiator.clone();
  panelMaterial.vertexColors = true;

  const member = (outer - BELT_INNER) * 0.012;
  const frame: THREE.BufferGeometry[] = [horizontalRing(BELT_INNER, 0, member * 1.5, BELT_PANELS_AROUND), horizontalRing(outer, 0, member * 1.5, BELT_PANELS_AROUND)];
  for (let k = 0; k < BELT_PANELS_AROUND; k += BELT_SPAR_EVERY) frame.push(strut(at(k / BELT_PANELS_AROUND, 0), at(k / BELT_PANELS_AROUND, 1), member, 4));
  for (let k = 0; k < BELT_PYLONS; k++) {
    const around = k / BELT_PYLONS;
    const foot = at(around, 0);
    for (const lift of [-1, 1]) frame.push(strut(foot, foot.clone().setLength(1).applyAxisAngle(new THREE.Vector3(-foot.z, 0, foot.x).normalize(), lift * 0.12), member, 4));
  }
  return [new THREE.Mesh(panels, panelMaterial), new THREE.Mesh(mergeGeometries(frame.map(toNonIndexed)), materials.frame)].map((mesh, k) => {
    mesh.name = k === 0 ? 'radiator belt' : 'radiator belt frame';
    return mesh;
  });
}

// ---------------------------------------------------------------------------
// Power
// ---------------------------------------------------------------------------

/** How far a wing starts from the shell, in sphere radii; its panelling across and along; and a cross spar every so many panels. */
const WING_GAP = 0.08;
const WING_PANELS_ACROSS = 16;
const WING_PANELS_ALONG = 32;
const WING_SPAR_EVERY = 4;

/**
 * The solar wings: `area` (sphere radii²) split between two, one above the north pole and one below the
 * south, each twice as long as it is wide and facing +X — the Sun, for this model's alignment — on a mast
 * from the pole, behind it, with a rim round each and a spar across every few panels.
 */
function solarWings(area: number, materials: ReturnType<typeof habitatMaterials>, seed: number): THREE.Mesh[] {
  const width = Math.sqrt(area / 4);
  const length = 2 * width;
  const member = width * 0.006;
  const panels: THREE.BufferGeometry[] = [];
  const frame: THREE.BufferGeometry[] = [];
  for (const side of [1, -1]) {
    const at = (across: number, along: number) => new THREE.Vector3(0, side * (1 + WING_GAP + along * length), (across - 0.5) * width);
    panels.push(gridSurface(WING_PANELS_ACROSS, WING_PANELS_ALONG, (u, v) => ({ position: at(u, v), normal: new THREE.Vector3(1, 0, 0) }), tileTint(seed + side, WING_SPAR_EVERY, 0.12)));
    // The mast, just behind the wing, from the pole to its tip.
    const behind = new THREE.Vector3(-member * 3, 0, 0);
    frame.push(strut(new THREE.Vector3(0, side, 0).add(behind), at(0.5, 1).add(behind), member * 2.5, 6));
    for (const [from, to] of [[at(0, 0), at(0, 1)], [at(1, 0), at(1, 1)], [at(0, 1), at(1, 1)], [at(0, 0), at(1, 0)]]) frame.push(strut(from.add(behind), to.add(behind), member, 4));
    for (let k = WING_SPAR_EVERY; k < WING_PANELS_ALONG; k += WING_SPAR_EVERY) {
      frame.push(strut(at(0, k / WING_PANELS_ALONG).add(behind), at(1, k / WING_PANELS_ALONG).add(behind), member * 0.7, 4));
    }
  }
  const panelMaterial = materials.solarPanel.clone();
  panelMaterial.vertexColors = true;
  const wings = new THREE.Mesh(mergeGeometries(panels), panelMaterial);
  wings.name = 'solar wings';
  const mast = new THREE.Mesh(mergeGeometries(frame.map(toNonIndexed)), materials.frame);
  mast.name = 'solar mast';
  return [wings, mast];
}

/** The fusion plant's boom, in sphere radii. */
const FUSION_BOOM = 0.08;

/** A fusion plant for `powerW`, to scale, on a boom up from the north pole — built in metres and brought to the sphere's radius = 1. Its fins stay in the XY plane, edge-on to the Sun. */
function poleFusionPlant(powerW: number, radiusM: number, materials: ReturnType<typeof habitatMaterials>): THREE.Mesh[] {
  return buildFusionPlant(powerW, FUSION_BOOM * radiusM, materials).map((mesh) => {
    mesh.geometry.scale(1 / radiusM, 1 / radiusM, 1 / radiusM).translate(0, 1, 0);
    return mesh;
  });
}
