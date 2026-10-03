import * as THREE from 'three';
import type { CelestialObject } from '../data/CelestialObject';
import { SYNTHETIC_ONLY_TYPES } from '../data/habitatCatalog';
import {
  HABITAT_GROUP_COLOR,
  habitatColorGroup,
  POPULATION_EMPTY_COLOR,
  POPULATION_RAMP,
  sampleRamp,
  SIZE_RAMP,
  SIZE_RAMP_LOG_MAX,
  SIZE_RAMP_LOG_MIN,
  type MinorPlanetColorMode,
} from '../data/minorPlanetColorModes';
import { classifyMinorPlanet, MINOR_PLANET_CATEGORY_COLOR } from '../data/minorPlanetClassification';
import type { MinorPlanetFilterState } from '../data/minorPlanetFilters';
import { addVectorsAU, type Vector3AU } from '../orbital-mechanics/coordinates';
import { computePosition } from '../orbital-mechanics/kepler';
import { toSceneVectorRelative } from './coordinateFrame';
import { makeSoftPointTexture } from './markers';

/** Same as MinorPlanetField's: a synthetic body is part of the small-body population visually, so it gets the same dot. */
const POINT_SIZE_PX = 3;

/** See MinorPlanetField's constant of the same name — a forgiveness margin in CSS pixels around the click, independent of the rendered point size. */
const PICK_SEARCH_RADIUS_CSS_PX = 6;

/** See MinorPlanetField's constant of the same name: past this much fog a point is too faint to be a plausible click target, so it is excluded from picking rather than merely dimmed. */
const FOG_PICK_DISCARD_THRESHOLD = 0.85;

/** Same grey ShapeFactory's minorPlanet fallback uses — only reachable if a body's `parentId` names something unknown, which the synthetic-bodies build already rejects. */
const ASTEROID_FALLBACK_COLOR = 0x8a7f6b;

/**
 * Every synthetic (non-catalogue) body as one GPU point cloud — the Lagrange swarms, the orbital
 * rings, the cyclers, the megastructures.
 *
 * **These used to be marker sprites in PlanetMarkers, and that was the wrong home.** The argument for
 * it was that there were only "a few hundred hand-authored objects", which stopped being true at
 * 5,700 — more than the planets and major moons that field exists for, and more than the minor moons
 * that already get a point cloud. The mismatch showed up as duplication rather than as a bug: a
 * `fogged` sprite variant so they would look like minor planets instead of planets, a second filter
 * method, a separate set of filtered-out ids, a pickability predicate, and a hit-skipping loop in
 * Picking — five pieces of machinery reimplementing what one `filterMask` attribute does. Meanwhile
 * OrbitPathRenderer and PlanetSphereField both had to exclude synthetic bodies explicitly, so two of
 * the three consumers of that pipeline did not want them in it.
 *
 * What the move buys, beyond deleting all of that:
 *  - **Filtering and pickability stop being separate concerns.** The pick pass multiplies
 *    `gl_PointSize` by the same `filterMask` the visible pass uses, so a hidden body has no pick
 *    footprint by construction. It is not possible to hide one and leave it clickable.
 *  - **Colour modes work on them.** Category, habitat, size and population all apply now; as sprites
 *    they were permanently category-coloured.
 *  - One draw call, and positions computed once at construction rather than every frame.
 *
 * Modelled on MinorMoonField rather than MinorPlanetField, because like a minor moon (and unlike a
 * minor planet) a synthetic body may be **parent-relative** — the geosynchronous rings, the
 * Earth–Moon swarms and the sun-synchronous datacenters all orbit a planet, so an absolute position
 * is the parent's plus the body's own. The epoch is fixed, so those are solved once here and only
 * rewritten on a floating-origin rebase.
 *
 * Ids stay the authored `synthetic-…` ones rather than becoming buffer indices the way
 * MinorPlanetField's and MinorMoonField's do. Those two have nothing better to key on; a synthetic
 * body already has a meaningful, stable id, and keeping it means the selection path, the inspector
 * and `handleSelectionChange`'s synthetic branch all go on working unchanged.
 */
export class SyntheticBodyField {
  readonly points: THREE.Points;
  private geometry: THREE.BufferGeometry;
  private objects: CelestialObject[];
  private count: number;
  private absolutePositionsAU: Float64Array;
  private indexById = new Map<string, number>();
  /** Dynamical class index per body, for 'category' colouring — computed once, since the orbits don't change. */
  private categoryColorByIndex: number[];
  private lowercaseNames: string[];
  private pickScene = new THREE.Scene();
  private pickPoints: THREE.Points;
  private pickMaterial: THREE.ShaderMaterial;
  private pickRenderTarget: THREE.WebGLRenderTarget | null = null;

  /** `bodies` is every planet and major moon, for resolving the parents of parent-relative members. */
  constructor(objects: CelestialObject[], bodies: CelestialObject[], targetEpochJD: number, pixelRatio: number) {
    this.objects = objects;
    this.count = objects.length;
    this.lowercaseNames = objects.map((object) => object.name.toLowerCase());

    const parentPositionAU = new Map<string, Vector3AU>();
    const elementsById = new Map<string, CelestialObject['elements']>();
    for (const body of bodies) {
      elementsById.set(body.id, body.elements);
      if (!body.parentId) parentPositionAU.set(body.id, computePosition(body.elements, targetEpochJD));
    }
    // A moon's own position is its planet's plus its own, so a body parented to a *moon* needs both
    // hops. Resolved by walking up rather than assuming one level, since Earth–Moon L4/L5 members are
    // parented to Earth while sharing the Moon's orbit, and nothing guarantees that stays the shape.
    const absolutePositionOf = (id: string): Vector3AU | undefined => {
      const known = parentPositionAU.get(id);
      if (known) return known;
      const elements = elementsById.get(id);
      if (!elements) return undefined;
      const parent = bodies.find((candidate) => candidate.id === id)?.parentId;
      const parentAU = parent ? absolutePositionOf(parent) : undefined;
      const own = computePosition(elements, targetEpochJD);
      const resolved = parentAU ? addVectorsAU(parentAU, own) : own;
      parentPositionAU.set(id, resolved);
      return resolved;
    };

    this.absolutePositionsAU = new Float64Array(this.count * 3);
    this.categoryColorByIndex = new Array<number>(this.count);
    for (let i = 0; i < this.count; i++) {
      const object = objects[i];
      this.indexById.set(object.id, i);
      const parentAU = object.parentId ? absolutePositionOf(object.parentId) : undefined;
      const own = computePosition(object.elements, targetEpochJD);
      const positionAU = parentAU ? addVectorsAU(parentAU, own) : own;
      this.absolutePositionsAU[i * 3] = positionAU.x;
      this.absolutePositionsAU[i * 3 + 1] = positionAU.y;
      this.absolutePositionsAU[i * 3 + 2] = positionAU.z;

      // Classified off the *parent's* heliocentric orbit for a parent-relative body — the same
      // substitution minorMoonHabitat makes, because a 42,000 km orbit around Earth says nothing
      // about where in the solar system the body is, which is what a dynamical class describes.
      const classifyFrom = (object.parentId ? elementsById.get(object.parentId) : undefined) ?? object.elements;
      const category = classifyMinorPlanet(classifyFrom.a, classifyFrom.e);
      this.categoryColorByIndex[i] = MINOR_PLANET_CATEGORY_COLOR[category] ?? ASTEROID_FALLBACK_COLOR;
    }

    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.count * 3), 3));
    this.geometry.setAttribute('color', new THREE.BufferAttribute(this.buildColorAttribute('category'), 3));
    this.geometry.setAttribute('filterMask', new THREE.BufferAttribute(new Float32Array(this.count).fill(1), 1));
    const pointIds = new Float32Array(this.count);
    for (let i = 0; i < this.count; i++) pointIds[i] = i;
    this.geometry.setAttribute('pointId', new THREE.BufferAttribute(pointIds, 1));

    const material = new THREE.PointsMaterial({
      size: POINT_SIZE_PX * pixelRatio,
      sizeAttenuation: false,
      vertexColors: true,
      map: makeSoftPointTexture(),
      transparent: true,
      opacity: 0.9,
      // No depth written, so overlapping soft-edged points still blend rather than sorting against
      // each other — the same call MinorPlanetField makes, for the same reason.
      //
      // This was briefly `true`, to stop a planet's sphere painting over the whole geosynchronous ring
      // instead of just its far side. That is now handled where it belongs: the spheres are opaque, so
      // they write depth before any cloud draws and a plain depth *test* puts each point on the right
      // side of the planet. See TO_SCALE_RENDER_ORDER.
      depthWrite: false,
    });
    // The same minimal patch MinorPlanetField makes, for the same reason: PointsMaterial has no
    // per-point exclusion, so point size and the fragment are both gated on `filterMask`.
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
    this.points.frustumCulled = false;

    // Shares the geometry with the visible points; only the material differs. Encodes each point's
    // buffer index as RGB so one small readback says which body is under the cursor — and gates on
    // the same `filterMask`, which is what makes "hidden" and "unclickable" the same condition.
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

  private buildColorAttribute(mode: MinorPlanetColorMode): Float32Array {
    const array = new Float32Array(this.count * 3);
    this.writeColors(array, mode);
    return array;
  }

  /** Repaints to encode a different quantity, in place — the same contract as MinorPlanetField.setColorMode. */
  setColorMode(mode: MinorPlanetColorMode): void {
    const attribute = this.geometry.getAttribute('color') as THREE.BufferAttribute;
    this.writeColors(attribute.array as Float32Array, mode);
    attribute.needsUpdate = true;
  }

  /**
   * Per-point RGB for one colour mode, read off each body's authored habitat record rather than off
   * the packed byte arrays MinorPlanetField uses — a synthetic body carries the whole design, so
   * population and diameter are there to be read directly.
   */
  private writeColors(array: Float32Array, mode: MinorPlanetColorMode): void {
    const tmpColor = new THREE.Color();
    const emptyColor = new THREE.Color(POPULATION_EMPTY_COLOR);
    const logSpan = SIZE_RAMP_LOG_MAX - SIZE_RAMP_LOG_MIN;
    for (let i = 0; i < this.count; i++) {
      const object = this.objects[i];
      const design = object.authoredHabitat?.design;
      let r: number;
      let g: number;
      let b: number;
      if (mode === 'category') {
        tmpColor.setHex(this.categoryColorByIndex[i]);
        ({ r, g, b } = tmpColor);
      } else if (mode === 'habitat') {
        // A body with no habitat at all (a bare relay marker) reads as undeveloped, which is what the
        // same case means in the catalogue's own byte table.
        tmpColor.setHex(HABITAT_GROUP_COLOR[habitatColorGroup(object.authoredHabitat?.type ?? 'undeveloped')]);
        ({ r, g, b } = tmpColor);
      } else if (mode === 'size') {
        const diameterKm = 2 * (object.physical.radiusKm ?? 0);
        const fraction = (Math.log10(Math.max(diameterKm, 1e-6)) - SIZE_RAMP_LOG_MIN) / logSpan;
        [r, g, b] = sampleRamp(SIZE_RAMP, fraction);
      } else {
        const population = design?.population ?? 0;
        // Reserved for "nobody lives here", exactly as in the catalogue's ramp: a different statement
        // from "few people do", and it must not take the ramp's dark end.
        if (population <= 0) ({ r, g, b } = emptyColor);
        else {
          // The catalogue ships a precomputed byte for this; here the population is to hand, so the
          // same 1..254 scale is reconstructed from it over the ramp's own 0–10 B span.
          const fraction = Math.log10(Math.max(population, 1)) / Math.log10(1e10);
          [r, g, b] = sampleRamp(POPULATION_RAMP, fraction);
        }
      }
      array[i * 3] = r;
      array[i * 3 + 1] = g;
      array[i * 3 + 2] = b;
    }
  }

  /**
   * Recomputes `filterMask` against the filter panel, and returns how many bodies passed.
   *
   * Only the filters that *describe* a body apply, which is the same call the sprite implementation
   * made: the megastructure and synthetic switches, the habitat types, and the name search. The size
   * slider is deliberately not one of them — its 5 km floor is a performance throttle on the 1.5M
   * point cloud (see DEFAULT_MIN_DIAMETER_KM), not a statement about an object, and it would hide
   * almost every synthetic body. Nor are the dynamical categories: these are not minor planets, so
   * unchecking "Near-Earth Object" has no business deleting the Venus Lagrange swarm.
   */
  applyFilters(filters: MinorPlanetFilterState): number {
    const attribute = this.geometry.getAttribute('filterMask') as THREE.BufferAttribute;
    const array = attribute.array as Float32Array;
    const query = filters.nameQuery.trim().toLowerCase();
    let visibleCount = 0;
    for (let i = 0; i < this.count; i++) {
      const habitatType = this.objects[i].authoredHabitat?.type;
      const isMegastructure = habitatType !== undefined && SYNTHETIC_ONLY_TYPES.has(habitatType);
      const visible =
        (isMegastructure ? filters.showMegastructures : filters.showSynthetic) &&
        (habitatType === undefined || filters.habitatTypes.has(habitatType)) &&
        (query === '' || this.lowercaseNames[i].includes(query));
      array[i] = visible ? 1 : 0;
      if (visible) visibleCount++;
    }
    attribute.needsUpdate = true;
    return visibleCount;
  }

  /** Whether the body at `index` currently passes the filters — the same attribute the visible and pick passes read, so it cannot disagree with either. */
  isVisibleAt(index: number): boolean {
    const array = (this.geometry.getAttribute('filterMask') as THREE.BufferAttribute).array as Float32Array;
    return array[index] !== 0;
  }

  /** Buffer index for an authored id, or undefined if it isn't one of these. */
  indexOf(id: string): number | undefined {
    return this.indexById.get(id);
  }

  /** The body at `index` — these are real CelestialObjects, so the inspector gets the authored record itself rather than a reconstruction. */
  objectAt(index: number): CelestialObject {
    return this.objects[index];
  }

  /** True heliocentric AU position at `index`, parent offset already applied. */
  getTruePositionAt(index: number): Vector3AU {
    return {
      x: this.absolutePositionsAU[index * 3],
      y: this.absolutePositionsAU[index * 3 + 1],
      z: this.absolutePositionsAU[index * 3 + 2],
    };
  }

  /** Recomputes every point's scene position for a new floating origin. Called on rebase, not per frame. */
  updateOrigin(originAU: Vector3AU): void {
    const positionAttribute = this.geometry.getAttribute('position') as THREE.BufferAttribute;
    const array = positionAttribute.array as Float32Array;
    for (let i = 0; i < this.count; i++) {
      const scenePosition = toSceneVectorRelative(
        {
          x: this.absolutePositionsAU[i * 3],
          y: this.absolutePositionsAU[i * 3 + 1],
          z: this.absolutePositionsAU[i * 3 + 2],
        },
        originAU,
      );
      array[i * 3] = scenePosition.x;
      array[i * 3 + 1] = scenePosition.y;
      array[i * 3 + 2] = scenePosition.z;
    }
    positionAttribute.needsUpdate = true;
  }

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
      });
    }
    return this.pickRenderTarget;
  }

  /**
   * Buffer index of the body nearest the click, or null. Same offscreen-id-buffer approach as
   * MinorPlanetField.pickAt — see that method; the point of using it here rather than a CPU raycast
   * is that `THREE.Points.raycast` knows nothing about `filterMask`, so a CPU sweep would need the
   * filtered-out check bolted back on by hand, which is the duplication this class exists to remove.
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
    renderer.setClearColor(0x000000, 0);
    renderer.clear(true, true, false);
    renderer.render(this.pickScene, camera);

    const canvasYTop = Math.max(0, centerY - radius);
    const canvasYBottom = Math.min(target.height - 1, centerY + radius);
    const readX = Math.max(0, centerX - radius);
    const readWidth = Math.min(target.width - 1, centerX + radius) - readX + 1;
    const readHeight = canvasYBottom - canvasYTop + 1;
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
          const index =
            buffer[bufferBase] + buffer[bufferBase + 1] * 256 + buffer[bufferBase + 2] * 65536;
          if (index >= this.count) continue;
          const dx = readX + col - centerX;
          const dy = canvasY - centerY;
          const distanceSq = dx * dx + dy * dy;
          if (distanceSq < bestDistanceSq) {
            bestDistanceSq = distanceSq;
            bestIndex = index;
          }
        }
      }
    }

    renderer.setRenderTarget(previousTarget);
    renderer.setClearColor(previousClearColor, previousClearAlpha);
    return bestIndex;
  }

  dispose(): void {
    this.geometry.dispose();
    (this.points.material as THREE.Material).dispose();
    this.pickMaterial.dispose();
    this.pickRenderTarget?.dispose();
  }
}
