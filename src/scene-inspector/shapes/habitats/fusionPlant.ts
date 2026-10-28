import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { fusionPlant } from '../../../data/habitatSizing';
import { gridSurface, strut, toNonIndexed } from './habitatModel';
import type { HabitatMaterials } from './habitatMaterials';

/**
 * A fusion plant, to scale, for a weightless habitat too far out for solar power (SOLAR_POWER_MAX_AU):
 * a reactor — a drum as long as it is wide, ringed by its magnet — big enough for `powerW` at
 * FUSION_POWER_DENSITY_W_PER_M3, with a glowing radiator fin either side of it shedding the heat that
 * doesn't become electricity, at FUSION_RADIATOR_K (see `fusionPlant` in habitatSizing). Both follow
 * from the power alone, so the plant is drawn from the same numbers the sizing uses.
 *
 * Built in metres, out along +Y from its foot at the origin, at the end of a boom `boomM` long. The fins
 * lie in the XY plane, so whatever turns the plant into place should keep X in their plane: that's the
 * Sun's direction for a model aligned 'azimuth', and a radiator is held edge-on to it.
 */
export function buildFusionPlant(powerW: number, boomM: number, materials: HabitatMaterials): THREE.Mesh[] {
  const { reactorVolumeM3, radiatorAreaM2 } = fusionPlant(powerW);
  // A drum as long as it is wide: V = π·r²·2r.
  const radius = Math.cbrt(reactorVolumeM3 / (2 * Math.PI));
  const centreY = boomM + radius * 1.4;
  const body = [
    new THREE.CylinderGeometry(radius, radius, 2 * radius, 32).translate(0, centreY, 0),
    // The magnet ring round its waist, and a dome on its far end.
    new THREE.TorusGeometry(radius * 1.25, radius * 0.22, 12, 48).rotateX(Math.PI / 2).translate(0, centreY, 0),
    new THREE.SphereGeometry(radius * 0.7, 24, 12, 0, 2 * Math.PI, 0, Math.PI / 2).translate(0, centreY + radius, 0),
  ];

  // Two square fins, out along ±X from the reactor's side, sharing the radiator area.
  const side = Math.sqrt(radiatorAreaM2 / 2);
  const inner = radius * 1.6;
  const fins = [1, -1].map((direction) =>
    gridSurface(Math.max(1, Math.round(side / radius)), 2, (u, v) => ({
      position: new THREE.Vector3(direction * (inner + u * side), centreY + (v - 0.5) * side, 0),
      normal: new THREE.Vector3(0, 0, 1),
    })),
  );

  const member = Math.max(radius * 0.12, 0.1);
  const frame = [strut(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, centreY - radius, 0), member * 1.5, 8)];
  for (const direction of [1, -1]) {
    const root = new THREE.Vector3(direction * radius, centreY, 0);
    const finRoot = new THREE.Vector3(direction * inner, centreY, 0);
    frame.push(strut(root, finRoot, member, 6));
    // A spar along each fin's root edge.
    frame.push(strut(finRoot.clone().setY(centreY - side / 2), finRoot.clone().setY(centreY + side / 2), member * 0.7, 6));
  }

  const meshes = [
    new THREE.Mesh(mergeGeometries(body.map(toNonIndexed)), materials.tank),
    new THREE.Mesh(mergeGeometries(fins), materials.hotRadiator),
    new THREE.Mesh(mergeGeometries(frame.map(toNonIndexed)), materials.frame),
  ];
  meshes[0].name = 'fusion reactor';
  meshes[1].name = 'fusion radiators';
  meshes[2].name = 'fusion plant frame';
  return meshes;
}
