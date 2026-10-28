import * as THREE from 'three';
import { FINE_SPHERE_SEGMENTS } from '../scene-inspector/shapes/planetTextures';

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
 * The same, finer, for the bodies that wear a surface map or an atmosphere (see PlanetSphereField): a
 * gas giant's whole visible atmosphere is thinner than the coarse sphere's facets sag, and it's drawn
 * against a perfect sphere. A dozen or so bodies, so the cost stays small. Never disposed, likewise.
 */
export const FINE_UNIT_SPHERE_GEOMETRY = new THREE.SphereGeometry(1, FINE_SPHERE_SEGMENTS, FINE_SPHERE_SEGMENTS / 2);

/**
 * Shared `renderOrder` for every to-scale mesh the map view renders — planet/moon spheres
 * (PlanetSphereField), the selected minor body's sphere (SelectedBodySphere), and ring and elevator
 * attachments (AttachmentFactory).
 *
 * The map's draw order, in full, since no single file owns it. three.js renders its whole **opaque**
 * list before its whole **transparent** one whatever any renderOrder says, so that split comes first:
 *
 *   opaque       to-scale planet/moon spheres (PlanetSphereField)
 *   ──────────── everything below is transparent, ordered by renderOrder ────────────
 *   0            point clouds — minor planets, minor moons, synthetic bodies
 *   600  (this)  rings and elevators (AttachmentFactory), SelectionLink's measurement line
 *   700          OrbitPathRenderer's orbit loops          (ORBIT_LINE_RENDER_ORDER)
 *   710          SelectedOrbitHighlight's loop            (SELECTED_ORBIT_RENDER_ORDER)
 *   999          marker sprites — Sun, planets, moons, selection dots (markers.ts)
 *
 * **The spheres being opaque is what makes the rest of it work**, and it took two bugs to arrive at.
 * They lay down the depth of every resolved body before anything else draws, so every cloud, line,
 * ring and tether afterwards only has to depth-*test* to land on the correct side of a planet. For a
 * while they were `transparent: true` instead, purely so this renderOrder could place them *after* the
 * orbit lines, which were then `depthTest: false` and would otherwise have painted over them. Drawing
 * last is exactly what made a planet cover the near side of its own geosynchronous ring and the near
 * half of its moons' orbits. Both were first patched where they showed (clouds writing depth, lines
 * gaining a depth test and a higher order) and then properly fixed here, at which point the cloud
 * patch could be reverted.
 *
 * So depth does nearly all the work now, and renderOrder only settles the three things it cannot:
 *  - **The orbit lines test depth but never write it** (ORBIT_LINE_RENDER_ORDER), so a thin edge-on
 *    loop cannot z-fight its own other arc under the logarithmic depth buffer.
 *  - **SelectionLink opts out of depth entirely** — it is a measurement, not a thing in the scene.
 *  - **Marker sprites at 999 likewise**, being navigation reference points that must stay legible
 *    wherever the camera is.
 *
 * `transparent: true` remains on the rings and elevators, which genuinely have partial opacity.
 */
export const TO_SCALE_RENDER_ORDER = 600;



/**
 * `renderOrder` for the reference orbit lines — OrbitPathRenderer's persistent loops and, one step
 * above them, SelectedOrbitHighlight's. Both sit **after** the to-scale meshes, which is what lets a
 * planet occlude the far half of a moon's orbit while the near half passes in front of it.
 *
 * Those lines used to sit at 1 and 500 with `depthTest: false`, on the stated grounds that "there's
 * no solid 3D geometry anywhere in this scene for these reference lines to be meaningfully occluded
 * by". That was true when it was written and is not any more — PlanetSphereField's to-scale spheres
 * are exactly such geometry — and the symptom was that a planet painted over a moon's whole orbit,
 * near side and far side alike, instead of cutting it in half.
 *
 * The flicker that reasoning was protecting against is real, though, and the fix keeps protecting
 * against it: a thin, near-edge-on line loses depth precision under the logarithmic depth buffer this
 * scene needs for its dynamic range, and a moon's orbit viewed edge-on puts its near and far arcs on
 * nearly the same pixels. So the lines read depth but still never **write** it — `depthTest: true`,
 * `depthWrite: false`. Two line fragments can therefore never z-fight with each other, because
 * neither ever puts anything in the buffer; all they ever test against is the chunky, unambiguous
 * depth of a sphere. Depth participation is restored exactly where it is well conditioned and stays
 * out of where it wasn't.
 *
 * Drawing after the spheres is the other half: a line that merely depth-tested but drew *first* would
 * be painted over by the sphere regardless, since the line leaves no depth to stop it.
 */
export const ORBIT_LINE_RENDER_ORDER = 700;
export const SELECTED_ORBIT_RENDER_ORDER = 710;
