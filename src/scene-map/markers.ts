import * as THREE from 'three';

/**
 * A billboarded circular sprite used for every object on the map view — planets, moons, and
 * (later) minor planets that are being highlighted. Deliberately not a mesh/3D geometry: the
 * map shows markers/points only, real 3D models only appear in the inspector sidebar. Uses the
 * same soft radial-gradient falloff as the minor-planet point cloud (see makeSoftPointTexture)
 * so the Sun, planets, and the selection marker read as the same visual family as the dots
 * they're drawn alongside, rather than standing out as flat, hard-edged discs.
 *
 * `pixelSize` is a constant on-screen size in CSS pixels, not a world-space size: the material
 * uses `sizeAttenuation: false` so the sprite doesn't grow as the camera zooms in, which is what
 * lets a moon's marker and orbit stay visible next to its parent planet's marker instead of
 * being swallowed by it at close range. The actual `sprite.scale` needed to hit that pixel size
 * depends on the camera's FOV and the viewport height, so it starts at zero here and must be set
 * via `applyScreenSpaceScale` once those are known (see PlanetMarkers.applyScreenScale and
 * MapScene's resize handling).
 */
/**
 * One material per colour, shared by every sprite drawn in it.
 *
 * The material depends on nothing but the colour — `pixelSize` rides on the sprite itself, and the
 * scale is applied per sprite — so a constellation of 500 identical markers has no reason to hold
 * 500 canvases and 500 GPU textures. Keyed on colour alone, and never evicted: nothing disposes a
 * marker material (see MapScene.dispose, which leaves them alone), so a shared one can't be pulled
 * out from under a sprite still using it, and the set of distinct marker colours is small and fixed.
 */
const materialByColor = new Map<string, THREE.SpriteMaterial>();

function circleMaterial(color: number, fogged: boolean): THREE.SpriteMaterial {
  const key = `${color}:${fogged}`;
  const cached = materialByColor.get(key);
  if (cached) return cached;

  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const hex = `#${color.toString(16).padStart(6, '0')}`;
  const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, hex);
  gradient.addColorStop(0.5, hex);
  gradient.addColorStop(1, `${hex}00`);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);

  const texture = new THREE.CanvasTexture(canvas);
  // Two treatments, and which one a marker gets says what it is.
  //
  // A *reference* marker (Sun, planets, moons, the selection highlight) stays crisp at any zoom:
  // `fog: false` and `depthTest: false`, so it is legible wherever the camera is. That is the point
  // of a reference point — you navigate by it.
  //
  // A *populated* marker is scenery, and scenery has to recede. `fogged` mirrors the minor-planet
  // point cloud exactly (see MinorPlanetField's PointsMaterial): fog on, depth tested, no depth
  // write. Without it a few thousand synthetic bodies stay at full brightness on top of everything
  // while the asteroids around them fade, so zooming into one corner of the system leaves the rest
  // of it shouting.
  //
  // sizeAttenuation: false is what makes both constant-pixel-size instead of growing on zoom-in —
  // see the class-level comment above and screenSpaceScaleFactor below.
  const material = new THREE.SpriteMaterial({
    map: texture,
    sizeAttenuation: false,
    fog: fogged,
    depthTest: fogged,
    depthWrite: false,
    transparent: true,
  });
  materialByColor.set(key, material);
  return material;
}

/** `fogged` markers recede with distance like the minor-planet point cloud; the default stays crisp as a reference point. See `circleMaterial`. */
export function makeCircleSprite(color: number, pixelSize: number, fogged = false): THREE.Sprite {
  const sprite = new THREE.Sprite(circleMaterial(color, fogged));
  sprite.userData.pixelSize = pixelSize;
  // Reference markers force themselves above everything; fogged scenery sorts normally, so it can
  // sit behind a planet's sphere the way an asteroid does.
  if (!fogged) sprite.renderOrder = 999;
  return sprite;
}

/**
 * The `sprite.scale` multiplier that makes a `sizeAttenuation: false` sprite (see
 * `makeCircleSprite`) render at a given size in CSS pixels, for the camera's current vertical
 * FOV and the viewport's CSS pixel height. Derived from the perspective projection matrix's
 * vertical term `1/tan(fov/2)`: screenPixels = spriteScale * viewportHeightPx / tan(fov/2), so
 * spriteScale = pixelSize * tan(fov/2) / viewportHeightPx.
 *
 * Deliberately camera-*distance*-independent (that's the whole point — a
 * `sizeAttenuation: false` sprite's projected size doesn't depend on distance, Three.js compensates
 * for it in the same vertex-shader step that would otherwise shrink it), so callers only need to
 * recompute this on resize or FOV change, never every frame.
 */
export function screenSpaceScaleFactor(camera: THREE.PerspectiveCamera, viewportHeightPx: number): number {
  return (Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) / viewportHeightPx) * 2;
}

/** Applies a `screenSpaceScaleFactor` to a sprite created by `makeCircleSprite`, using the pixel size it was created with. */
export function applyScreenSpaceScale(sprite: THREE.Sprite, scaleFactor: number): void {
  const pixelSize = sprite.userData.pixelSize as number;
  const scale = pixelSize * scaleFactor;
  sprite.scale.set(scale, scale, 1);
}

/**
 * A round, softly-edged dot texture for GPU point clouds (`THREE.Points`) — plain `gl.POINTS`
 * render as hard-edged squares, which reads as flat noise at the tens-of-thousands-of-points
 * scale of the minor planet field. White so it tints correctly when multiplied by per-vertex
 * color (`vertexColors: true`).
 */
export function makeSoftPointTexture(): THREE.Texture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, 'rgba(255, 255, 255, 1)');
  gradient.addColorStop(0.5, 'rgba(255, 255, 255, 0.85)');
  gradient.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);

  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;
  return texture;
}
