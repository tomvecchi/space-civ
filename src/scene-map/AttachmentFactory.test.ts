import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { buildPlanets } from '../../data-pipeline/planets';
import type { ElevatorAttachment } from '../data/CelestialObject';
import { synchronousOrbitRadiusKm } from '../data/planetPhysics';
import { AU_KM } from '../orbital-mechanics/coordinates';
import { ringPlaneNormal } from '../orbital-mechanics/orientation';
import { buildAttachmentMesh, type AttachmentContext } from './AttachmentFactory';
import { toSceneVector } from './coordinateFrame';

/**
 * The space elevators, checked as geometry rather than by eye.
 *
 * Testable at all — unlike the rest of scene-map, which needs a canvas for its textures — because a
 * tether is a `LineSegments` over a plain position buffer: no texture, no renderer, no WebGL. Worth
 * doing because all three of the properties that make one *an elevator* are silent failures if wrong.
 * A tether rotated into the ecliptic instead of the equator, anchored at the wrong radius, or ending
 * short of synchronous orbit all look like perfectly plausible lines next to a planet.
 */
describe('space elevators', () => {
  const planets = buildPlanets();

  const elevatorsFor = (id: string) => {
    const planet = planets.find((candidate) => candidate.id === id);
    if (!planet) throw new Error(`no planet "${id}"`);
    const attachment = planet.attachments?.find(
      (candidate): candidate is ElevatorAttachment => candidate.kind === 'elevator',
    );
    if (!attachment) throw new Error(`no elevator attachment on "${id}"`);
    const radiusSceneUnits = (planet.physical.radiusKm ?? 0) / AU_KM;
    const context: AttachmentContext = {
      parentElements: planet.elements,
      axialTiltDeg: planet.axialTiltDeg ?? 0,
      pole: planet.pole,
      parentRadiusSceneUnits: radiusSceneUnits,
      sunDirectionScene: new THREE.Vector3(1, 0, 0),
      synchronousRadiusSceneUnits: synchronousOrbitRadiusKm(id)! / AU_KM,
    };
    const object = buildAttachmentMesh(attachment, context);
    const lines = object as THREE.LineSegments;
    const positions = lines.geometry.getAttribute('position') as THREE.BufferAttribute;
    // World-space endpoints, i.e. after the local-XY-to-equatorial rotation the factory applies.
    // Note these come back through a Float32Array, so comparisons below are to ~7 significant digits
    // rather than to double precision — tight enough that any real geometry error shows, since the
    // things that go wrong here (wrong plane, wrong radius, wrong length) are wrong by percent, not
    // by parts per billion.
    const points: THREE.Vector3[] = [];
    for (let i = 0; i < positions.count; i++) {
      points.push(new THREE.Vector3().fromBufferAttribute(positions, i).applyQuaternion(lines.quaternion));
    }
    return { planet, attachment, radiusSceneUnits, points };
  };

  it.each([
    ['earth', 6],
    ['mars', 3],
  ])('gives %s %d tethers', (id, expectedCount) => {
    const { attachment, points } = elevatorsFor(id);
    expect(attachment.count).toBe(expectedCount);
    // Two endpoints per tether — LineSegments draws each consecutive pair as its own line.
    expect(points).toHaveLength(expectedCount * 2);
  });

  it.each(['earth', 'mars'])('anchors each %s tether on the surface and ends it at synchronous orbit', (id) => {
    const { radiusSceneUnits, points } = elevatorsFor(id);
    const synchronousSceneUnits = synchronousOrbitRadiusKm(id)! / AU_KM;
    for (let i = 0; i < points.length; i += 2) {
      expect(points[i].length() / radiusSceneUnits).toBeCloseTo(1, 6);
      expect(points[i + 1].length() / synchronousSceneUnits).toBeCloseTo(1, 6);
    }
  });

  /**
   * The property that actually ties this feature to the rest of the model: a tether's tip and the
   * geosynchronous habitat ring are the same orbit, so they are read from one helper. 42,164 km at
   * Earth and 20,428 km at Mars are the textbook figures.
   */
  it.each([
    ['earth', 42_164.2],
    ['mars', 20_427.7],
  ])('reaches %s synchronous orbit, %d km', (id, expectedKm) => {
    const { points } = elevatorsFor(id);
    for (let i = 1; i < points.length; i += 2) {
      expect(points[i].length() * AU_KM).toBeCloseTo(expectedKm, 0);
    }
  });

  /**
   * Equatorial, not ecliptic. A synchronous tether has to hang over one spot on the surface, which
   * only works in the plane of the planet's own equator — 23.44° from the ecliptic at Earth. Checked
   * as "every endpoint is perpendicular to the pole", which is what being in that plane means.
   */
  it.each(['earth', 'mars'])("puts every %s tether in the planet's equatorial plane", (id) => {
    const { planet, points } = elevatorsFor(id);
    const normal = toSceneVector(
      ringPlaneNormal(planet.elements.iDeg, planet.elements.omDeg, planet.axialTiltDeg ?? 0, planet.pole),
    ).normalize();
    for (const point of points) {
      expect(normal.dot(point.clone().normalize())).toBeCloseTo(0, 6);
    }
    // And that plane is genuinely tilted, so a test passing because everything landed in the
    // ecliptic by accident would fail here.
    expect(Math.abs(normal.y)).toBeLessThan(0.999);
  });

  it.each(['earth', 'mars'])('spaces %s tethers evenly around the equator', (id) => {
    const { attachment, points } = elevatorsFor(id);
    const anchors = points.filter((_, index) => index % 2 === 0).map((point) => point.clone().normalize());
    const expectedCos = Math.cos((2 * Math.PI) / attachment.count);
    for (let i = 0; i < anchors.length; i++) {
      const next = anchors[(i + 1) % anchors.length];
      expect(anchors[i].dot(next)).toBeCloseTo(expectedCos, 6);
    }
  });

  /** Each tether is radial: its two ends share a direction, so it points straight out rather than slanting. */
  it.each(['earth', 'mars'])('runs each %s tether radially outward', (id) => {
    const { points } = elevatorsFor(id);
    for (let i = 0; i < points.length; i += 2) {
      expect(points[i].clone().normalize().dot(points[i + 1].clone().normalize())).toBeCloseTo(1, 6);
    }
  });

  /** A body with no known rotation period has no synchronous orbit to reach, so it must draw nothing rather than a line of some arbitrary length. */
  it('draws nothing when there is no synchronous radius to reach', () => {
    const earth = planets.find((candidate) => candidate.id === 'earth')!;
    const object = buildAttachmentMesh(
      { kind: 'elevator', count: 4 },
      {
        parentElements: earth.elements,
        axialTiltDeg: 23.44,
        parentRadiusSceneUnits: 6371 / AU_KM,
        sunDirectionScene: new THREE.Vector3(1, 0, 0),
        synchronousRadiusSceneUnits: undefined,
      },
    );
    expect(object).not.toBeInstanceOf(THREE.LineSegments);
    expect(object.children).toHaveLength(0);
  });
});

/**
 * Saturn's rings and the planet's shadow across them — drawn per pixel, so what's checkable without a
 * GPU is what the shader is handed: no baked colours, and the Sun in the ring's own frame.
 */
describe('planet shadow on a ring', () => {
  const saturn = buildPlanets().find((planet) => planet.id === 'saturn')!;
  const ring = saturn.attachments!.find((attachment) => attachment.kind === 'ring')!;
  const radiusSceneUnits = (saturn.physical.radiusKm ?? 0) / AU_KM;
  const sun = new THREE.Vector3(0.3, -0.5, 0.8).normalize();
  const mesh = buildAttachmentMesh(ring, {
    parentElements: saturn.elements,
    axialTiltDeg: saturn.axialTiltDeg ?? 0,
    pole: saturn.pole,
    parentRadiusSceneUnits: radiusSceneUnits,
    sunDirectionScene: sun,
    synchronousRadiusSceneUnits: undefined,
  }) as THREE.Mesh;

  /** The uniforms the material binds when its program compiles, read back from a stand-in shader. */
  function shadowUniforms() {
    const shader = {
      uniforms: {} as Record<string, { value: unknown }>,
      vertexShader: '#include <common>\n#include <begin_vertex>',
      fragmentShader: '#include <common>\n#include <color_fragment>',
    };
    const material = mesh.material as THREE.Material;
    material.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, undefined as unknown as THREE.WebGLRenderer);
    return shader.uniforms;
  }

  it('bakes nothing into the ring’s vertices, which drew the shadow’s edge as a sawtooth', () => {
    expect(mesh.geometry.getAttribute('color')).toBeUndefined();
    expect((mesh.material as THREE.MeshStandardMaterial).vertexColors).toBe(false);
  });

  it('hands the shader the Sun in the ring’s own frame, and the planet’s radius to measure the shadow in', () => {
    const uniforms = shadowUniforms();
    const sunLocal = uniforms.uShadowSun.value as THREE.Vector3;
    expect(sunLocal.clone().applyQuaternion(mesh.quaternion).distanceTo(sun)).toBeLessThan(1e-9);
    expect(uniforms.uShadowPlanetRadius.value).toBe(radiusSceneUnits);
    // The Sun's angular radius from Saturn, ~0.0005 rad: what softens the shadow's edge.
    expect(uniforms.uShadowSunAngle.value as number).toBeGreaterThan(0.0004);
    expect(uniforms.uShadowSunAngle.value as number).toBeLessThan(0.0006);
  });
});
