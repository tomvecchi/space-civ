import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { TentedDesign } from '../../../data/habitatDesign';
import { envelopeOver, surfaceProbe } from './excavation';
import { finishModel, type HabitatModel } from './habitatModel';
import { habitatMaterials, type StructuralFinish } from './habitatMaterials';
import { placeholderRock, rockAppearance } from './hostRock';
import { landMaterial } from './landscape';
import { HOST_ROCK_CLEARANCE, separatePowerGear, type PowerSupply } from './powerSource';

/**
 * The tented asteroid — the tented craters taken all the way: the *whole* body wrapped in a transparent
 * membrane standing above its surface, and every bit of that surface terraformed (notes/types.md).
 *
 * The host is its own generated shape (see HabitatModel.setHostShape), all of it land (landscape.ts) —
 * tinted toward the rock's own colour (GROUND_BLEND), since this is soil worked on a natural surface —
 * laid onto it by a cube projection: each triangle drawn on whichever of six faces it looks out through,
 * flat across that face, and each face its own strip with its own fields, towns and river. (A
 * latitude-longitude layout would pinch to nothing at two poles; this way the land keeps its real size
 * everywhere, at the price of its pattern not running on across the cube's edges.) Over it, the envelope
 * (excavation.ts's `envelopeOver`, the tents' membrane and cables closed right round): geodesic panels,
 * a cable along every seam, ENVELOPE_RISE of the radius clear of the ground.
 *
 * Built at the host's radius = 1 and normalised by finishModel. It doesn't spin.
 *
 * Its **power** (powerSource.ts): stationary wings facing the Sun on an axle out of the rock's underside,
 * past SOLAR_POWER_MAX_AU a fusion plant there instead — never panels on the rock, every bit of which is
 * sunlit land.
 */
export function buildTentedAsteroid(design: TentedDesign, hostRadiusKm: number, spectralType: string, seed: number, finish?: StructuralFinish, power?: PowerSupply): HabitatModel {
  const materials = habitatMaterials(finish);
  // A cube face is two rock radii across at its widest, as the projection lays it out.
  const faceM = 2 * hostRadiusKm * 1000;
  const land = landMaterial(
    { lengthM: faceM, widthM: faceM, periodic: false },
    { densityPerKm2: design.densityPerKm2, seed, ground: { color: new THREE.Color(rockAppearance(spectralType).color), blend: GROUND_BLEND } },
  );
  const ground = new THREE.Mesh(new THREE.BufferGeometry(), land);
  ground.name = 'host rock';
  const membrane = new THREE.Mesh(new THREE.BufferGeometry(), materials.glass);
  const cables = new THREE.Mesh(new THREE.BufferGeometry(), materials.frame);
  membrane.name = 'tent membranes';
  cables.name = 'tent cables';

  const fit = (host: THREE.BufferGeometry) => {
    const probe = surfaceProbe(host);
    const envelope = envelopeOver(probe, ENVELOPE_RISE);
    probe.dispose();
    for (const mesh of [ground, membrane, cables]) mesh.geometry.dispose();
    ground.geometry = landEverywhere(host);
    membrane.geometry = envelope.membrane;
    cables.geometry = envelope.frame;
  };
  const standIn = placeholderRock();
  fit(standIn);
  standIn.dispose();

  const content = new THREE.Group();
  content.add(ground, membrane, cables);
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
    setHostShape: fit,
  });
}

/** How much of the land's colour is the rock it was made on — enough to read as soil on this asteroid, not turf on a deck. */
const GROUND_BLEND = 0.4;
/** How far the envelope stands clear of the ground, in rock radii — room for a sky. */
const ENVELOPE_RISE = 0.06;

/**
 * The host's whole surface as land: smooth-shaded as the rock is, then split into separate triangles so
 * each can carry the `landUV` of its own cube face — the one its centre looks out through — with no
 * triangle smeared across two. Within a face, the land is laid out flat (gnomonic: the other two
 * coordinates over the face's own), 0–1 edge to edge, and the face's number is its strip.
 */
export function landEverywhere(host: THREE.BufferGeometry): THREE.BufferGeometry {
  const bare = new THREE.BufferGeometry().setAttribute('position', host.getAttribute('position'));
  bare.setIndex(host.index);
  const merged = mergeVertices(bare.index ? bare.toNonIndexed() : bare);
  merged.computeVertexNormals();
  const flat = merged.toNonIndexed();
  merged.dispose();

  const positions = flat.getAttribute('position');
  const landUV = new Float32Array(positions.count * 3);
  const [a, b, c, centre] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  for (let triangle = 0; triangle < positions.count; triangle += 3) {
    a.fromBufferAttribute(positions, triangle);
    b.fromBufferAttribute(positions, triangle + 1);
    c.fromBufferAttribute(positions, triangle + 2);
    centre.copy(a).add(b).add(c);
    const axis = cubeFace(centre);
    for (const [corner, point] of [a, b, c].entries()) {
      const [u, v] = faceCoordinates(point, axis);
      landUV.set([u, v, axis], (triangle + corner) * 3);
    }
  }
  flat.setAttribute('landUV', new THREE.BufferAttribute(landUV, 3));
  return flat;
}

/** Which of the cube's six faces a direction looks out through: 0–2 the +x, +y, +z faces, 3–5 their opposites. */
function cubeFace(direction: THREE.Vector3): number {
  const magnitudes = [Math.abs(direction.x), Math.abs(direction.y), Math.abs(direction.z)];
  const axis = magnitudes.indexOf(Math.max(...magnitudes));
  return axis + (direction.getComponent(axis) < 0 ? 3 : 0);
}

/** A point's place on a cube face, 0–1 each way: its other two coordinates over its distance along the face's axis. */
function faceCoordinates(point: THREE.Vector3, face: number): [number, number] {
  const axis = face % 3;
  const along = Math.max(Math.abs(point.getComponent(axis)), 1e-6);
  const [first, second] = [(axis + 1) % 3, (axis + 2) % 3];
  return [0.5 + (0.5 * point.getComponent(first)) / along, 0.5 + (0.5 * point.getComponent(second)) / along];
}

/** The power axle's radius, in host radii. */
const POWER_AXLE_RADIUS = 0.012;
