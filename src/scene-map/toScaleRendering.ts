import * as THREE from 'three';

const SPHERE_SEGMENTS = 32;

/**
 * One shared unit-radius sphere, reused (via each mesh's own non-uniform `.scale`) by every
 * to-scale body the map view renders — planets, major moons, and the single selected minor
 * planet/minor moon (see PlanetSphereField, SelectedBodySphere). A sphere and a spheroid (e.g.
 * Phobos) both just scale this same geometry per-axis rather than each getting a separately
 * baked-and-scaled geometry (contrast ShapeFactory.buildSpheroid in the inspector, which bakes
 * scale into a fresh geometry per object — fine for one object at a time, wasteful here since
 * dozens of these can exist at once).
 *
 * Deliberately never disposed: it's a module-level singleton meant to outlive any one MapScene
 * instance (e.g. a dev-mode remount), the same way PLANET_COLORS/MOON_COLOR aren't "disposed"
 * either — disposing it in MapScene.dispose() would break a subsequent remount that reuses this
 * same import.
 */
export const UNIT_SPHERE_GEOMETRY = new THREE.SphereGeometry(1, SPHERE_SEGMENTS, SPHERE_SEGMENTS);

/**
 * Shared `renderOrder` for every to-scale mesh the map view renders — planet/moon spheres
 * (PlanetSphereField), the selected minor body's sphere (SelectedBodySphere), and ring
 * attachments (AttachmentFactory) — above OrbitPathRenderer's persistent lines (1) and
 * SelectedOrbitHighlight's line (500). Those lines render with `depthTest: false` (see their own
 * comments — avoiding logarithmic-depth-buffer flicker on thin/edge-on geometry), which means a
 * line drawn *after* a to-scale mesh paints straight over it regardless of which is actually
 * closer to the camera. `renderOrder` alone can't fix that, though: three.js always renders its
 * whole opaque list before its whole transparent list, and only sorts by renderOrder *within*
 * whichever list an object lands in — an opaque object never out-orders a transparent one no
 * matter its renderOrder. That's why every to-scale material also sets `transparent: true` (at
 * full, or attachment-specific, opacity — see each material's own comments): it moves them into
 * the same list the (transparent) orbit lines are in, where this renderOrder value can actually
 * place them after those lines, so they draw last and win the pixel, while still depth-testing
 * normally against each other (renderOrder only changes submission order, not whether
 * depthTest/depthWrite happen) — so a ring still correctly tucks behind its planet's own sphere.
 */
export const TO_SCALE_RENDER_ORDER = 600;
