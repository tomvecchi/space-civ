import * as THREE from 'three';

/**
 * The on-screen diameter (CSS px) below which a true-scale sphere isn't worth showing over its
 * flat marker/point stand-in — chosen well above a single pixel so the swap reads as "this grew
 * into a resolved disc" rather than a flicker between two things that look about the same size.
 * Shared by PlanetSphereField (planets/major moons) and SelectedBodySphere (the one selected minor
 * planet/minor moon), so "resolved" means the same thing everywhere in the map view.
 */
export const MIN_RESOLVED_DIAMETER_PX = 12;

/**
 * Projected on-screen diameter of a sphere of true `radiusSceneUnits`, at `distanceSceneUnits`
 * from the camera — a small-angle perspective-projection approximation (radius << distance always
 * holds here: even a moon at closest approach is orders of magnitude farther away than its own
 * radius). Same vertical-FOV/viewport-height relationship `screenSpaceScaleFactor` (markers.ts)
 * uses for constant-pixel sprites, but solving the opposite direction: there `pixelSize` is fixed
 * and it solves for world scale, here world radius is fixed and this solves for pixel size.
 */
export function projectedDiameterPx(
  radiusSceneUnits: number,
  distanceSceneUnits: number,
  cameraFovDeg: number,
  viewportHeightPx: number,
): number {
  if (distanceSceneUnits <= 0) return Infinity;
  const focalLengthPx = viewportHeightPx / (2 * Math.tan(THREE.MathUtils.degToRad(cameraFovDeg) / 2));
  return ((2 * radiusSceneUnits) / distanceSceneUnits) * focalLengthPx;
}
