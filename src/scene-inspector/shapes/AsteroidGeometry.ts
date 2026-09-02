import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { AsteroidShapeRequest, AsteroidShapeResponse } from './asteroidShape.worker';

/**
 * ~163,842 unique vertices after merging (20 * 4^7 faces, via Euler's formula — see mergeVertices
 * below for why "unique" matters) — high enough that even the smallest boulder/crater features
 * (down to a couple of degrees across) are resolved by many vertices rather than a handful of
 * facets, with headroom for habitat elements to anchor to the surface precisely later. Only ever
 * generated for a single object at a time (the ~1.5M-object point cloud stays GPU points — see
 * MinorPlanetField), but at this resolution the per-vertex displacement pass is no longer a "free"
 * few milliseconds — see AsteroidShapeGenerator for why that work is off the main thread.
 */
const ICOSPHERE_DETAIL = 7;

/**
 * Fallback composition for an 'irregular'-shaped body with no real spectral-classification concept
 * — currently just minor moons (see MinorMoonField.getInspectableAt), which never set
 * `physical.spectralType` at all. Defaults to icy rather than rocky: gas-giant satellites, even
 * captured/irregular ones, are predominantly volatile/ice-rich compared to the general
 * asteroid-belt population — see ShapeFactory.buildIrregularAsteroid and MapScene's minor-moon
 * selection handling, the two places this stands in for a real spectral type.
 */
export const DEFAULT_ICY_SPECTRAL_TYPE = 'D';

/**
 * Generates unique, deterministic, irregular/cratered asteroid shapes (see asteroidShapeMath.ts
 * for the actual generation logic and its full rationale) without blocking the main thread: the
 * expensive per-vertex displacement pass runs in a dedicated Worker, the same "batch work off the
 * main thread" pattern data/minorPlanets.worker.ts uses for Kepler-solving. Building the base
 * icosphere (cheap — no displacement yet) and reassembling the final THREE.BufferGeometry both
 * stay on the main thread, since only the *shape math* needs to be three.js-free to run in a
 * Worker.
 *
 * Crucially, `generate()` runs the base icosphere through `mergeVertices()` before doing anything
 * else with it: `IcosahedronGeometry` (like every `PolyhedronGeometry`) comes out *non-indexed* —
 * every triangle gets its own 3 unique position entries, even at edges shared with neighboring
 * triangles, so the raw buffer has 3x the face count in vertices (e.g. ~983,040 at
 * ICOSPHERE_DETAIL, not the ~163,842 actually-distinct positions). Besides tripling the amount of
 * data this has to displace and ship to/from the worker for nothing, leaving it non-indexed would
 * make `computeVertexNormals()` take three.js's "unconnected triangle soup" code path: each
 * triangle's *own flat face normal* gets assigned to its own 3 (unshared) vertices, with no
 * averaging against neighboring triangles at all — pure flat/faceted shading, at *any* mesh
 * resolution, however high `ICOSPHERE_DETAIL` goes. Indexed (after merging), the same call instead
 * accumulates and averages each shared vertex's adjacent face normals, giving the smooth,
 * resolution-dependent shading this whole feature is supposed to have.
 *
 * A dedicated instance belongs to whichever single consumer needs it (SelectedBodySphere for the
 * main map's selected-object sphere, InspectorScene for the sidebar) — not shared across them,
 * since each manages its own "which request is still current" state independently and each only
 * ever has one asteroid mesh in flight at a time anyway.
 *
 * Only the *latest* `generate()` call's promise ever resolves: if a newer request comes in before
 * an older one's worker round-trip completes (e.g. the user clicks through several asteroids
 * quickly), the older one's eventual result is silently discarded rather than resolving out of
 * order — a consumer only ever needs to react to whatever the user currently has selected.
 */
export class AsteroidShapeGenerator {
  private worker: Worker;
  private nextRequestId = 0;
  private latestRequestId = -1;
  private pending = new Map<
    number,
    { resolve: (geometry: THREE.BufferGeometry) => void; reject: (error: unknown) => void; baseGeometry: THREE.BufferGeometry }
  >();

  constructor() {
    this.worker = new Worker(new URL('./asteroidShape.worker.ts', import.meta.url), { type: 'module' });
    this.worker.onmessage = (event: MessageEvent<AsteroidShapeResponse>) => {
      const entry = this.pending.get(event.data.requestId);
      this.pending.delete(event.data.requestId);
      if (!entry) return; // already discarded (see dispose/a superseding request never applies here — see below)

      if (event.data.requestId !== this.latestRequestId) {
        // Superseded by a newer request before this one's round-trip finished — its base
        // geometry was never handed to anyone, safe to dispose outright.
        entry.baseGeometry.dispose();
        return;
      }

      const positionAttribute = entry.baseGeometry.getAttribute('position') as THREE.BufferAttribute;
      (positionAttribute.array as Float32Array).set(new Float32Array(event.data.positions));
      positionAttribute.needsUpdate = true;
      entry.baseGeometry.computeVertexNormals();
      // Neither Icosahedron/PolyhedronGeometry's constructor computes one, and displacement can
      // push vertices meaningfully past radius 1 (macro bumps especially) — without this, frustum
      // culling would use a stale/absent bounds check rather than this shape's actual extent.
      entry.baseGeometry.computeBoundingSphere();
      entry.resolve(entry.baseGeometry);
    };
    // Without this, a worker that fails to load/throws (e.g. a bundling issue) leaves every
    // pending generate() call permanently unresolved — the caller's placeholder sphere would just
    // sit there forever with no error anywhere to explain why. Rejecting instead means it shows up
    // as a console error/unhandled-rejection and callers can react (see SelectedBodySphere,
    // InspectorScene's .catch handlers).
    this.worker.onerror = (event: ErrorEvent) => {
      console.error('AsteroidShapeGenerator worker error:', event.message, event);
      for (const entry of this.pending.values()) {
        entry.baseGeometry.dispose();
        entry.reject(event);
      }
      this.pending.clear();
    };
  }

  /**
   * Requests a freshly-generated, unit-radius, irregular asteroid geometry — resolves once the
   * worker responds. Rejects only if the worker itself fails (see the `onerror` handler above);
   * being superseded by a newer request (see class doc comment) leaves the promise permanently
   * pending rather than rejecting it, since that's not an error, just moot — nothing awaits it.
   * Callers scale the result to the body's real size (see ShapeFactory, SelectedBodySphere).
   */
  generate(identity: string, diameterKm: number, spectralType: string): Promise<THREE.BufferGeometry> {
    // See class doc comment: indexed (deduplicated), not the raw non-indexed icosphere — both for
    // correct smooth shading later and so there's ~6x less data to displace/transfer (3x the face
    // count in vertices per triangle, vs. roughly half the face count once truly unique).
    const baseGeometry = mergeVertices(new THREE.IcosahedronGeometry(1, ICOSPHERE_DETAIL));
    const positionAttribute = baseGeometry.getAttribute('position') as THREE.BufferAttribute;
    // A copy, not the attribute's own array — that one gets transferred (detached) to the worker.
    const positions = new Float32Array(positionAttribute.array as Float32Array);

    const requestId = this.nextRequestId++;
    this.latestRequestId = requestId;

    return new Promise((resolve, reject) => {
      this.pending.set(requestId, { resolve, reject, baseGeometry });
      const request: AsteroidShapeRequest = { type: 'generate', requestId, positions: positions.buffer, identity, diameterKm, spectralType };
      this.worker.postMessage(request, [positions.buffer]);
    });
  }

  dispose(): void {
    this.worker.terminate();
    for (const entry of this.pending.values()) entry.baseGeometry.dispose();
    this.pending.clear();
  }
}
