import * as THREE from 'three';
import type { InspectableObject } from '../data/CelestialObject';
import type { DecodedMinorPlanets } from '../data/loadMinorPlanets';
import { HABITAT_GROUP_BY_TYPE_INDEX, sampleRamp, SIZE_RAMP_LOG_MAX, SIZE_RAMP_LOG_MIN, type MinorPlanetColorMode } from '../data/minorPlanetColorModes';
import { classifyMinorPlanet, MINOR_PLANET_CATEGORY_ORDER } from '../data/minorPlanetClassification';
import type { MinorPlanetFilterState } from '../data/minorPlanetFilters';
import { HABITAT_TYPE_ORDER } from '../data/habitatCatalog';
import { habitatDesign } from '../data/habitatSizing';
import { asteroidComposition } from '../data/asteroidComposition';
import { generateSpectralType, normalizeSpectralType } from '../data/proceduralSpectralType';
import type { Vector3AU } from '../orbital-mechanics/coordinates';
import type { OrbitalElements } from '../orbital-mechanics/elements';
import { decodeRecord, MINOR_PLANET_STRIDE_FLOATS } from '../../shared/minor-planet-schema';
import { toSceneVectorRelative } from './coordinateFrame';
import { makeSoftPointTexture } from './markers';
import { HABITAT_GROUP_COLOR, MINOR_PLANET_CATEGORY_COLOR, POPULATION_EMPTY_COLOR, POPULATION_RAMP, SIZE_RAMP } from '../data/palette';

// A constant on-screen size in CSS pixels (converted to device pixels in the constructor via
// `pixelRatio` — raw gl.POINTS size is specified in device/framebuffer pixels, unlike the
// NDC-based sprite markers in markers.ts). sizeAttenuation: false below is what stops dots from
// growing without bound on zoom-in.
const POINT_SIZE_PX = 3;

/** How far (in CSS pixels) around the exact click position to search for a GPU-picked point — see pickAt. Independent of point render size, purely a forgiveness margin for imprecise clicking. */
const PICK_SEARCH_RADIUS_CSS_PX = 6;

/**
 * Fog factor (0 = unfogged, 1 = fully faded to the background color — see MapScene's scene.fog)
 * above which a point is excluded from picking entirely, not just visually faint. Points render at
 * a constant on-screen size regardless of distance (sizeAttenuation: false), so without this a
 * heavily fogged, barely-visible point on the far side of the solar system occupies exactly the
 * same pixel footprint as a bright, close one — and since picking otherwise only cares about which
 * rendered point is nearest the exact click position in screen space, a greyed-out point can easily
 * win over the clearly-visible one a click was actually aimed at. 0.85 leaves a point still
 * pickable while only lightly fogged (still clearly readable as a point), not once it's faded
 * enough to be hard to distinguish from empty space.
 */
const FOG_PICK_DISCARD_THRESHOLD = 0.85;

export const MINOR_PLANET_ID_PREFIX = 'minor-';

/** Extracts the point-cloud buffer index encoded in an id produced by {@link MinorPlanetField.getInspectableAt}, or null if `id` isn't a minor planet's. */
export function minorPlanetIndexFromId(id: string): number | null {
  if (!id.startsWith(MINOR_PLANET_ID_PREFIX)) return null;
  return Number(id.slice(MINOR_PLANET_ID_PREFIX.length));
}

/**
 * Renders every loaded minor planet as one GPU point cloud (one draw call regardless of count).
 * Distance-based dimming comes entirely from the scene's fog (set up in MapScene, which every
 * material here participates in by not opting out) — this class only controls which points are
 * excluded outright, via the filter panel's `filterMask` attribute (see `applyFilters` and
 * `onBeforeCompile` below). There used to also be a per-point real-apparent-magnitude LOD fade
 * layered on top of that, but it made whole filtered-in categories (e.g. "NEO only") stay
 * invisible whenever their true population skewed much fainter than the threshold it was tuned
 * against — removed in favor of relying on fog alone, which is simpler and doesn't fight filtering.
 *
 * Click-picking (see `pickAt`) is GPU-based rather than a CPU `Raycaster` sweep: at up to a few
 * hundred thousand points a per-click O(count) raycast is invisible, but it doesn't scale — this
 * dataset is headed toward the SBDB's full ~1.5M-object population, at which point an O(count)
 * synchronous JS loop on every click would start being felt. Rendering point IDs to an offscreen
 * buffer and reading back a handful of pixels is O(1) in point count instead: the cost is one
 * small extra render pass and a tiny readback, regardless of whether there are 100k or 10M points.
 */
export class MinorPlanetField {
  readonly points: THREE.Points;
  private geometry: THREE.BufferGeometry;
  private positionsAU: Float64Array;
  private count: number;
  private decoded: DecodedMinorPlanets;
  /** Index into MINOR_PLANET_CATEGORY_ORDER per point — computed once since `a`/`e` don't change, reused by both the color attribute and filtering. */
  private categoryIndexByPoint: Uint8Array;
  /** Lowercased once at load rather than per `applyFilters` call — re-lowercasing ~100k+ strings on every filter-panel change (most of them not even touching the name filter) was the dominant cost of that pass. */
  private lowercaseDesignations: string[];
  private diameterRangeKm: [number, number];
  private pickScene = new THREE.Scene();
  private pickPoints: THREE.Points;
  private pickMaterial: THREE.ShaderMaterial;
  private pickRenderTarget: THREE.WebGLRenderTarget | null = null;

  constructor(decoded: DecodedMinorPlanets, pixelRatio: number) {
    this.decoded = decoded;
    this.positionsAU = decoded.positionsAU;
    this.count = decoded.count;
    this.categoryIndexByPoint = this.buildCategoryIndex();
    this.lowercaseDesignations = decoded.designations.map((name) => name.toLowerCase());
    this.diameterRangeKm = this.computeDiameterRangeKm();

    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.count * 3), 3));
    this.geometry.setAttribute('color', new THREE.BufferAttribute(this.buildColorAttribute('category'), 3));
    // Per-point filter pass/fail (1 = shown, 0 = hidden) — see applyFilters and onBeforeCompile
    // below. Starts all-visible so the field renders normally before the filter panel's first change.
    this.geometry.setAttribute('filterMask', new THREE.BufferAttribute(new Float32Array(this.count).fill(1), 1));
    // Buffer index per point, exactly representable as float32 well past any size this dataset will
    // reach (float32 holds integers exactly up to 2^24 ≈ 16.7M). Used only by the pick material below
    // to encode which point a given screen pixel belongs to — never read by the visible material.
    const pointIds = new Float32Array(this.count);
    for (let i = 0; i < this.count; i++) pointIds[i] = i;
    this.geometry.setAttribute('pointId', new THREE.BufferAttribute(pointIds, 1));
    this.geometry.setDrawRange(0, this.count);

    const material = new THREE.PointsMaterial({
      size: POINT_SIZE_PX * pixelRatio,
      sizeAttenuation: false,
      vertexColors: true,
      map: makeSoftPointTexture(),
      transparent: true,
      opacity: 0.9,
      // Overlapping soft-edged sprites depth-sorting against each other looks worse than not
      // sorting at all at this point count — same tradeoff particle systems generally make.
      // All three clouds agree on this. They briefly did not: the two sparse ones wrote depth to stop
      // a planet's sphere painting over the bodies in *front* of it, which the spheres being
      // transparent (and so drawn last) otherwise caused. Making them opaque fixed that at the source
      // and let all three go back to not writing — see TO_SCALE_RENDER_ORDER.
      depthWrite: false,
    });
    // The only thing PointsMaterial doesn't natively support is per-point exclusion, so this patch
    // is minimal: gate point size and (as a robustness backstop, since a size-0 point's rasterization
    // isn't guaranteed empty on every GPU/driver) the fragment on the filterMask attribute.
    material.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace(
          'uniform float size;',
          `uniform float size;
attribute float filterMask;
varying float vFilterMask;`,
        )
        .replace(
          'gl_PointSize = size;',
          `vFilterMask = filterMask;
gl_PointSize = size * filterMask;`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace('uniform float opacity;', 'uniform float opacity;\nvarying float vFilterMask;')
        .replace(
          'vec4 diffuseColor = vec4( diffuse, opacity );',
          `if ( vFilterMask < 0.5 ) discard;
vec4 diffuseColor = vec4( diffuse, opacity );`,
        );
    };

    this.points = new THREE.Points(this.geometry, material);
    // Positions get rewritten wholesale on every origin rebase (see updateOrigin), so keeping a
    // bounding sphere in sync would cost more than just always rendering the current draw range.
    this.points.frustumCulled = false;

    // Shares `this.geometry` (position/filterMask/pointId) with the visible points above — only
    // the material differs, so this costs no extra vertex data, just a second draw call issued
    // on-demand from `pickAt` rather than every frame. Encodes each point's buffer index as an
    // RGB color (see the fragment shader) so a single-pixel readback identifies which point, if
    // any, is under the cursor — see the class doc comment for why this replaces CPU raycasting.
    // Also replicates the *same* linear-fog math the visible material picks up implicitly from
    // scene.fog (this custom ShaderMaterial doesn't participate in scene.fog automatically the way
    // PointsMaterial does), discarding a fragment once it's faded past FOG_PICK_DISCARD_THRESHOLD —
    // see that constant's comment for why a greyed-out point needs to be excluded from picking
    // entirely, not just left visually faint. fogNear/fogFar are updated every pick, not baked in
    // at construction, since MapScene rewrites the real scene.fog's near/far every frame.
    this.pickMaterial = new THREE.ShaderMaterial({
      uniforms: {
        size: { value: POINT_SIZE_PX * pixelRatio },
        fogNear: { value: 0 },
        fogFar: { value: 1 },
      },
      vertexShader: `
        uniform float size;
        attribute float filterMask;
        attribute float pointId;
        varying float vFilterMask;
        varying float vPointId;
        varying float vFogDepth;
        void main() {
          vFilterMask = filterMask;
          vPointId = pointId;
          vec4 mvPosition = modelViewMatrix * vec4( position, 1.0 );
          vFogDepth = -mvPosition.z;
          gl_Position = projectionMatrix * mvPosition;
          gl_PointSize = size * filterMask;
        }
      `,
      fragmentShader: `
        uniform float fogNear;
        uniform float fogFar;
        varying float vFilterMask;
        varying float vPointId;
        varying float vFogDepth;
        void main() {
          if ( vFilterMask < 0.5 ) discard;
          float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
          if ( fogFactor > ${FOG_PICK_DISCARD_THRESHOLD} ) discard;
          float r = mod( vPointId, 256.0 );
          float g = mod( floor( vPointId / 256.0 ), 256.0 );
          float b = floor( vPointId / 65536.0 );
          gl_FragColor = vec4( r / 255.0, g / 255.0, b / 255.0, 1.0 );
        }
      `,
    });
    this.pickPoints = new THREE.Points(this.geometry, this.pickMaterial);
    this.pickPoints.frustumCulled = false;
    this.pickScene.add(this.pickPoints);
  }

  /** One-time per-point classification index from each object's `a`/`e` (see minorPlanetClassification) — never rewritten afterward since those don't change. */
  private buildCategoryIndex(): Uint8Array {
    const array = new Uint8Array(this.count);
    for (let i = 0; i < this.count; i++) {
      const offset = i * MINOR_PLANET_STRIDE_FLOATS;
      const a = this.decoded.recordFloats[offset];
      const e = this.decoded.recordFloats[offset + 1];
      array[i] = MINOR_PLANET_CATEGORY_ORDER.indexOf(classifyMinorPlanet(a, e));
    }
    return array;
  }

  /** Min/max diameter (km, absolute value — see decoded.diameterKmSigned) across the whole dataset, computed once to size the size-range filter's slider bounds. */
  private computeDiameterRangeKm(): [number, number] {
    let min = Infinity;
    let max = 0;
    for (let i = 0; i < this.count; i++) {
      const diameterKm = Math.abs(this.decoded.diameterKmSigned[i]);
      if (diameterKm < min) min = diameterKm;
      if (diameterKm > max) max = diameterKm;
    }
    return [Number.isFinite(min) ? min : 0, max];
  }

  /** Min/max diameter (km) across the loaded dataset — used by the UI to size the size-range filter's slider. */
  getDiameterRangeKm(): [number, number] {
    return this.diameterRangeKm;
  }

  /**
   * Repaints the point cloud to encode a different quantity. O(count) and allocation-free after the
   * first call — it rewrites the existing buffer in place rather than building a new attribute, so
   * switching modes on 1.5M points costs one array pass and one upload, not a reallocation.
   */
  setColorMode(mode: MinorPlanetColorMode): void {
    const attribute = this.geometry.getAttribute('color') as THREE.BufferAttribute;
    this.writeColors(attribute.array as Float32Array, mode);
    attribute.needsUpdate = true;
  }

  private buildColorAttribute(mode: MinorPlanetColorMode): Float32Array {
    const array = new Float32Array(this.count * 3);
    this.writeColors(array, mode);
    return array;
  }

  /**
   * Per-point RGB for one colour mode.
   *
   * The two sequential modes read *precomputed* bytes rather than deriving anything: population is
   * a byte per object from the data pipeline (deriving it here would mean a ~20 s solve on the main
   * thread), and diameter is positioned on a log scale because the dataset is so bottom-weighted
   * that a linear ramp paints all but a fraction of a percent with the single darkest step.
   */
  private writeColors(array: Float32Array, mode: MinorPlanetColorMode): void {
    const tmpColor = new THREE.Color();
    const emptyColor = new THREE.Color(POPULATION_EMPTY_COLOR);
    const logSpan = SIZE_RAMP_LOG_MAX - SIZE_RAMP_LOG_MIN;
    for (let i = 0; i < this.count; i++) {
      let r: number;
      let g: number;
      let b: number;
      if (mode === 'category') {
        tmpColor.setHex(MINOR_PLANET_CATEGORY_COLOR[MINOR_PLANET_CATEGORY_ORDER[this.categoryIndexByPoint[i]]]);
        ({ r, g, b } = tmpColor);
      } else if (mode === 'habitat') {
        tmpColor.setHex(HABITAT_GROUP_COLOR[HABITAT_GROUP_BY_TYPE_INDEX[this.decoded.habitatTypes[i]]]);
        ({ r, g, b } = tmpColor);
      } else if (mode === 'size') {
        const diameterKm = Math.abs(this.decoded.diameterKmSigned[i]);
        const fraction = (Math.log10(Math.max(diameterKm, 1e-6)) - SIZE_RAMP_LOG_MIN) / logSpan;
        [r, g, b] = sampleRamp(SIZE_RAMP, fraction);
      } else {
        const byte = this.decoded.populations[i];
        // Reserved 0: nobody lives here, which is a different statement from "few people do" and
        // must not be the ramp's dark end — that step belongs to the genuinely sparse.
        if (byte === 0) ({ r, g, b } = emptyColor);
        else [r, g, b] = sampleRamp(POPULATION_RAMP, (byte - 1) / 254);
      }
      array[i * 3] = r;
      array[i * 3 + 1] = g;
      array[i * 3 + 2] = b;
    }
  }

  /**
   * Recomputes the `filterMask` attribute against the given filter state — O(count), so cheap
   * enough for tens of thousands of points on every filter-panel change but deliberately not
   * something to call every frame. Returns how many points passed, for the filter panel's "X of Y
   * shown" count — cheap to tally in the same pass rather than a separate O(count) sum afterward.
   */
  applyFilters(filters: MinorPlanetFilterState): number {
    const attribute = this.geometry.getAttribute('filterMask') as THREE.BufferAttribute;
    const array = attribute.array as Float32Array;
    const query = filters.nameQuery.trim().toLowerCase();
    let visibleCount = 0;
    for (let i = 0; i < this.count; i++) {
      const category = MINOR_PLANET_CATEGORY_ORDER[this.categoryIndexByPoint[i]];
      const categoryOk = filters.categories.has(category);
      const habitatOk = filters.habitatTypes.has(HABITAT_TYPE_ORDER[this.decoded.habitatTypes[i]]);
      const diameterKm = Math.abs(this.decoded.diameterKmSigned[i]);
      const diameterOk = diameterKm >= filters.minDiameterKm && diameterKm <= filters.maxDiameterKm;
      const nameOk = query === '' || this.lowercaseDesignations[i].includes(query);
      const visible = categoryOk && habitatOk && diameterOk && nameOk;
      array[i] = visible ? 1 : 0;
      if (visible) visibleCount++;
    }
    attribute.needsUpdate = true;
    return visibleCount;
  }

  /**
   * Whether the point at `index` currently passes the filters.
   *
   * Reads the same `filterMask` attribute the visible and pick passes both multiply their point size
   * by, so this cannot disagree with either about what is on the map.
   *
   * Compares against 0 rather than 1 so that an index outside the buffer answers "visible": the only
   * caller drops a *selection* on a false, and refusing to claim a body is hidden when the question is
   * unanswerable is the safe direction to fail.
   */
  isVisibleAt(index: number): boolean {
    const array = (this.geometry.getAttribute('filterMask') as THREE.BufferAttribute).array as Float32Array;
    return array[index] !== 0;
  }

  /** Lazily (re)creates the offscreen ID render target to match the renderer's current drawing-buffer size — cheap to check on every pick since picks only happen on click, not every frame. */
  private ensurePickRenderTarget(renderer: THREE.WebGLRenderer): THREE.WebGLRenderTarget {
    const size = renderer.getSize(new THREE.Vector2());
    const pixelRatio = renderer.getPixelRatio();
    const width = Math.max(1, Math.round(size.x * pixelRatio));
    const height = Math.max(1, Math.round(size.y * pixelRatio));
    if (!this.pickRenderTarget || this.pickRenderTarget.width !== width || this.pickRenderTarget.height !== height) {
      this.pickRenderTarget?.dispose();
      this.pickRenderTarget = new THREE.WebGLRenderTarget(width, height, {
        minFilter: THREE.NearestFilter,
        magFilter: THREE.NearestFilter,
        type: THREE.UnsignedByteType,
        format: THREE.RGBAFormat,
        depthBuffer: true,
        generateMipmaps: false,
      });
    }
    return this.pickRenderTarget;
  }

  /**
   * GPU-based click hit-testing (see the class doc comment for why): renders every point's buffer
   * index as a color into an offscreen target, then reads back a small patch around the click and
   * returns whichever hit pixel is closest to the exact click position — a `PICK_SEARCH_RADIUS_CSS_PX`
   * forgiveness margin, the same role the old CPU raycaster's distance threshold played. Filtered-out
   * points never contribute a pixel (see the pick shader's filterMask discard), so this alone decides
   * pickability — no separate visibility check needed. Cost is one small extra render pass plus a
   * tiny readback, independent of point count.
   *
   * @param canvasPxX,canvasPxY Click position in CSS pixels relative to the canvas's top-left corner.
   * @param fogNear,fogFar The scene's *current* scene.fog.near/far (see MapScene, which rewrites
   * them every frame) — passed in fresh each call rather than cached, since a click can happen at
   * any zoom level and the fog range is distance-adaptive. Used to exclude greyed-out points from
   * picking (see FOG_PICK_DISCARD_THRESHOLD).
   */
  pickAt(
    renderer: THREE.WebGLRenderer,
    camera: THREE.PerspectiveCamera,
    canvasPxX: number,
    canvasPxY: number,
    fogNear: number,
    fogFar: number,
  ): number | null {
    const target = this.ensurePickRenderTarget(renderer);
    const pixelRatio = renderer.getPixelRatio();
    const centerX = Math.round(canvasPxX * pixelRatio);
    const centerY = Math.round(canvasPxY * pixelRatio);
    const radius = Math.round(PICK_SEARCH_RADIUS_CSS_PX * pixelRatio);
    this.pickMaterial.uniforms.fogNear.value = fogNear;
    this.pickMaterial.uniforms.fogFar.value = fogFar;

    const previousTarget = renderer.getRenderTarget();
    const previousClearColor = new THREE.Color();
    renderer.getClearColor(previousClearColor);
    const previousClearAlpha = renderer.getClearAlpha();

    renderer.setRenderTarget(target);
    // Alpha 0 = "no point here" (the pick fragment shader always outputs alpha 1), so an unpainted
    // background pixel is unambiguous from a real hit without needing a reserved sentinel color.
    renderer.setClearColor(0x000000, 0);
    renderer.clear(true, true, false);
    renderer.render(this.pickScene, camera);

    const canvasYTop = Math.max(0, centerY - radius);
    const canvasYBottom = Math.min(target.height - 1, centerY + radius);
    const readX = Math.max(0, centerX - radius);
    const readWidth = Math.min(target.width - 1, centerX + radius) - readX + 1;
    const readHeight = canvasYBottom - canvasYTop + 1;
    // WebGL reads pixels bottom-up; canvas coordinates count top-down. glYFirst is the GL row of
    // the bottom-most (canvasYBottom) pixel in our window, since readRenderTargetPixels's `y` is
    // the rectangle's lower edge.
    const glYFirst = target.height - 1 - canvasYBottom;

    let bestIndex: number | null = null;
    if (readWidth > 0 && readHeight > 0) {
      const buffer = new Uint8Array(readWidth * readHeight * 4);
      renderer.readRenderTargetPixels(target, readX, glYFirst, readWidth, readHeight, buffer);

      let bestDistanceSq = Infinity;
      for (let row = 0; row < readHeight; row++) {
        const canvasY = target.height - 1 - (glYFirst + row);
        for (let col = 0; col < readWidth; col++) {
          const bufferBase = (row * readWidth + col) * 4;
          if (buffer[bufferBase + 3] < 128) continue;
          const canvasX = readX + col;
          const dx = canvasX - centerX;
          const dy = canvasY - centerY;
          const distanceSq = dx * dx + dy * dy;
          if (distanceSq < bestDistanceSq) {
            bestDistanceSq = distanceSq;
            bestIndex = buffer[bufferBase] + buffer[bufferBase + 1] * 256 + buffer[bufferBase + 2] * 65536;
          }
        }
      }
    }

    renderer.setRenderTarget(previousTarget);
    renderer.setClearColor(previousClearColor, previousClearAlpha);

    return bestIndex !== null && bestIndex < this.count ? bestIndex : null;
  }

  /** Current scene-space position of the point at buffer index `index` (post floating-origin rebase) — used to re-focus the camera on a picked point, in place of the exact ray-hit point a CPU raycast would have given. */
  getScenePositionAt(index: number): THREE.Vector3 {
    const array = (this.geometry.getAttribute('position') as THREE.BufferAttribute).array as Float32Array;
    return new THREE.Vector3(array[index * 3], array[index * 3 + 1], array[index * 3 + 2]);
  }

  /** Recomputes every point's scene position relative to a new floating-origin offset. Called only on rebase (throttled elsewhere), not every frame — still cheap for tens of thousands of points. */
  updateOrigin(originAU: Vector3AU): void {
    const positionAttribute = this.geometry.getAttribute('position') as THREE.BufferAttribute;
    const array = positionAttribute.array as Float32Array;
    for (let i = 0; i < this.count; i++) {
      const scenePosition = toSceneVectorRelative(
        { x: this.positionsAU[i * 3], y: this.positionsAU[i * 3 + 1], z: this.positionsAU[i * 3 + 2] },
        originAU,
      );
      array[i * 3] = scenePosition.x;
      array[i * 3 + 1] = scenePosition.y;
      array[i * 3 + 2] = scenePosition.z;
    }
    positionAttribute.needsUpdate = true;
  }

  /** True heliocentric AU position of the object at buffer index `index` (used to re-focus the camera on click). */
  getTruePositionAt(index: number): Vector3AU {
    return {
      x: this.positionsAU[index * 3],
      y: this.positionsAU[index * 3 + 1],
      z: this.positionsAU[index * 3 + 2],
    };
  }

  /** Full orbital elements for the object at buffer index `index`, decoded on demand (used to draw its orbit path when selected). */
  getOrbitalElementsAt(index: number): OrbitalElements {
    return decodeRecord(this.decoded.recordFloats, index * MINOR_PLANET_STRIDE_FLOATS);
  }

  /** Radius in km for the object at buffer index `index` — for SelectedBodySphere's to-scale mesh, so it doesn't need a whole InspectableObject just to read this one field. */
  getRadiusKmAt(index: number): number {
    return Math.abs(this.decoded.diameterKmSigned[index]) / 2;
  }

  /** Stable display/seed name for the object at buffer index `index` — same fallback `getInspectableAt` uses, exposed separately for SelectedBodySphere's shape generation, which doesn't need a whole InspectableObject just to read this one field. */
  getDesignationAt(index: number): string {
    return this.decoded.designations[index] ?? `Minor planet #${index}`;
  }

  /** Real classification (normalized to the 11-letter alphabet) if this object has one, else a procedurally-generated one — same logic as getInspectableAt's, exposed separately for SelectedBodySphere's shape generation (an icy composition means fewer craters — see AsteroidGeometry.ts). `semiMajorAxisAU` is passed in rather than re-decoded here since callers already have it on hand from getOrbitalElementsAt. */
  getSpectralTypeAt(index: number, semiMajorAxisAU: number): string {
    const rawSpectralType = this.decoded.spectralTypes[index];
    const normalized = rawSpectralType ? normalizeSpectralType(rawSpectralType) : undefined;
    if (normalized) return normalized;
    const category = MINOR_PLANET_CATEGORY_ORDER[this.categoryIndexByPoint[index]];
    return generateSpectralType(this.getDesignationAt(index), category, semiMajorAxisAU);
  }

  getInspectableAt(index: number): InspectableObject {
    const diameterSigned = this.decoded.diameterKmSigned[index];
    const albedoRaw = this.decoded.albedo[index];
    const name = this.getDesignationAt(index);
    const orbit = this.getOrbitalElementsAt(index);
    const rawSpectralType = this.decoded.spectralTypes[index];
    // Collapses a real classification down to the same 11-letter alphabet a procedurally-generated
    // one uses (see normalizeSpectralType) — undefined for the ~0.14% with no real classification
    // at all, but also for the handful whose raw value has no real letter to collapse (a bare 'U',
    // "completely unclassified"), which is treated identically: fall through to generating one.
    const normalizedSpectralType = rawSpectralType ? normalizeSpectralType(rawSpectralType) : undefined;
    // Procedurally generated on demand (only ever for the single object currently
    // selected/inspected, never eagerly for the whole dataset) rather than storing a synthetic
    // value for 1.5M+ objects. `name` (not `index`) seeds it, so the same real-world object always
    // gets the same result even if the dataset gets re-sorted/rebuilt.
    const category = MINOR_PLANET_CATEGORY_ORDER[this.categoryIndexByPoint[index]];
    const spectralType = normalizedSpectralType ?? generateSpectralType(name, category, orbit.a);
    const diameterKm = Math.abs(diameterSigned);
    const habitatType = HABITAT_TYPE_ORDER[this.decoded.habitatTypes[index]];
    const composition = asteroidComposition(name, spectralType, diameterKm);
    return {
      id: `${MINOR_PLANET_ID_PREFIX}${index}`,
      name,
      kind: 'minorPlanet',
      // 'irregular': a real deformed, cratered shape (see AsteroidGeometry.ts) generated from this
      // same radius/spectral type — no longer the old "spheroid with all 3 dimensions equal" hack
      // that stood in for "just render it as a sphere" before that feature existed.
      shapeType: 'irregular',
      physical: {
        radiusKm: diameterKm / 2,
        diameterSource: diameterSigned < 0 ? 'estimated' : 'measured',
        albedo: albedoRaw < 0 ? undefined : albedoRaw,
        spectralType,
        spectralTypeSource: normalizedSpectralType ? 'measured' : 'estimated',
      },
      orbit,
      // The *type* comes from the precomputed per-object byte the filter panel also reads, rather
      // than being re-derived here: that guarantees the inspector can never disagree with what the
      // habitat filter just matched on, which would be a baffling thing for a user to hit. Only
      // the sizing math — which the filter has no use for — is computed on demand, and only ever
      // for this one selected object.
      habitat: {
        type: habitatType,
        design: habitatDesign(name, habitatType, composition, orbit.a, orbit.a * (1 - orbit.e)),
        composition,
      },
    };
  }
}
