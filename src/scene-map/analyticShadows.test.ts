import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { buildPlanets } from '../../data-pipeline/planets';
import { sunDirectionFrom } from '../orbital-mechanics/coordinates';
import { computePosition } from '../orbital-mechanics/kepler';
import { toSceneVector } from './coordinateFrame';
import { PlanetSphereField } from './PlanetSphereField';

/**
 * The rings' shadow across their planet — drawn per pixel, so what's checkable without a GPU is what
 * each planet's shader is handed, in its own sphere's frame.
 */
describe('ring shadow on a planet', () => {
  const planets = buildPlanets();
  const field = new PlanetSphereField(planets, 2780264);
  const spheres = field.group.children.filter((child): child is THREE.Mesh => child instanceof THREE.Mesh && child.geometry.type === 'SphereGeometry');

  /** The uniforms a sphere's material binds when its program compiles, read back from a stand-in shader. */
  function uniformsOf(mesh: THREE.Mesh): Record<string, { value: unknown }> {
    const shader = {
      uniforms: {} as Record<string, { value: unknown }>,
      vertexShader: '#include <common>\n#include <begin_vertex>',
      fragmentShader: '#include <common>\n#include <color_fragment>',
    };
    (mesh.material as THREE.Material).onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, undefined as unknown as THREE.WebGLRenderer);
    return shader.uniforms;
  }

  const shadowed = spheres.filter((mesh) => 'uRings' in uniformsOf(mesh));

  it('is cast on the four ringed planets, and baked into none of their vertices', () => {
    expect(shadowed).toHaveLength(4);
    for (const mesh of spheres) expect(mesh.geometry.getAttribute('color')).toBeUndefined();
  });

  it('measures each ring in planet radii and weights it by how opaque it is', () => {
    const saturn = planets.find((planet) => planet.id === 'saturn')!;
    const ring = saturn.attachments!.find((attachment) => attachment.kind === 'ring')!;
    if (ring.kind !== 'ring') throw new Error('not a ring');
    const casters = shadowed.map((mesh) => (uniformsOf(mesh).uRings.value as THREE.Vector3[])[0]);
    const saturnCaster = casters.find((caster) => Math.abs(caster.x - ring.innerRadiusKm / saturn.physical.radiusKm!) < 1e-9);
    expect(saturnCaster).toBeDefined();
    expect(saturnCaster!.y).toBeCloseTo(ring.outerRadiusKm / saturn.physical.radiusKm!, 9);
    expect(saturnCaster!.z).toBe(ring.opacity);
  });

  it('turns the Sun and the ring plane into the sphere’s own frame, where the ring plane is its equator', () => {
    const ringed = planets.filter((planet) => planet.attachments?.some((attachment) => attachment.kind === 'ring'));
    // Toward the Sun from each ringed planet, worked out independently from its orbit.
    const sunDirections = ringed.map((planet) => toSceneVector(sunDirectionFrom(computePosition(planet.elements, 2780264))).normalize());
    for (const mesh of shadowed) {
      const uniforms = uniformsOf(mesh);
      // The sphere is turned so its +Y is the pole, which is the ring plane's normal.
      expect((uniforms.uRingNormal.value as THREE.Vector3).distanceTo(new THREE.Vector3(0, 1, 0))).toBeLessThan(1e-9);
      const sun = uniforms.uRingSun.value as THREE.Vector3;
      expect(sun.length()).toBeCloseTo(1, 9);
      // Turned back into the scene, it's one of the planets' own directions to the Sun.
      const sceneSun = sun.clone().applyQuaternion(mesh.quaternion);
      expect(Math.max(...sunDirections.map((direction) => direction.dot(sceneSun)))).toBeGreaterThan(1 - 1e-9);
    }
  });
});
