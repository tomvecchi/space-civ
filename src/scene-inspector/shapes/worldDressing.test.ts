import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { worldDressing } from './worldDressing';

const names = (dressing: NonNullable<ReturnType<typeof worldDressing>>) => {
  const found: string[] = [];
  dressing.group.traverse((node) => {
    if (node instanceof THREE.Mesh) found.push(node.name);
  });
  return found.sort();
};

describe('worldDressing', () => {
  it('gives Earth, Venus and Mars a sky and clouds, the Moon a tent with its air under it, the giants and Titan a sky, and the airless nothing', () => {
    for (const id of ['earth', 'venus', 'mars']) expect(names(worldDressing(id, { fog: false })!)).toEqual(['atmosphere', 'clouds']);
    expect(names(worldDressing('moon-luna', { fog: false })!)).toEqual(['atmosphere', 'tent cables', 'tent membrane']);
    for (const id of ['jupiter', 'saturn', 'uranus', 'neptune', 'moon-titan']) expect(names(worldDressing(id, { fog: false })!)).toEqual(['atmosphere']);
    expect(worldDressing('mercury', { fog: false })).toBeUndefined();
  });

  it('reaches no further than its extent, so a camera framing that keeps all of it in view', () => {
    for (const id of ['earth', 'venus', 'mars', 'moon-luna', 'jupiter', 'moon-titan']) {
      const dressing = worldDressing(id, { fog: false })!;
      dressing.group.traverse((node) => {
        if (!(node instanceof THREE.Mesh)) return;
        node.geometry.computeBoundingSphere();
        expect(node.geometry.boundingSphere!.radius).toBeLessThanOrEqual(dressing.extent + 1e-6);
      });
    }
  });

  it('keeps the Moon’s air under its tent', () => {
    const dressing = worldDressing('moon-luna', { fog: false })!;
    const tent = (dressing.group.getObjectByName('tent membrane') as THREE.Mesh).geometry;
    const air = (dressing.group.getObjectByName('atmosphere') as THREE.Mesh).geometry;
    air.computeBoundingSphere();
    // Lowest anywhere on the membrane: the middle of each flat panel, where it sags furthest below its corners.
    const index = tent.index!;
    const positions = tent.getAttribute('position');
    const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    let lowest = Infinity;
    for (let triangle = 0; triangle < index.count; triangle += 3) {
      a.fromBufferAttribute(positions, index.getX(triangle));
      b.fromBufferAttribute(positions, index.getX(triangle + 1));
      c.fromBufferAttribute(positions, index.getX(triangle + 2));
      lowest = Math.min(lowest, a.add(b).add(c).divideScalar(3).length());
    }
    expect(air.boundingSphere!.radius).toBeLessThan(lowest);
  });

  it('hands the sky its camera and Sun in the body’s own frame, radius 1, wherever the body is', () => {
    const dressing = worldDressing('earth', { fog: false })!;
    // On the map: an AU-scale world, the body ~1 AU out, turned.
    const radius = 6371 / 1.496e8;
    dressing.group.scale.setScalar(radius);
    dressing.group.position.set(1, 0, 0);
    dressing.group.quaternion.setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2);
    const camera = new THREE.PerspectiveCamera();
    camera.position.set(1, 0, 3 * radius);
    camera.updateMatrixWorld();
    const sun = new THREE.Vector3(-1, 0, 0);
    dressing.update(0, camera, sun);
    const material = (dressing.group.getObjectByName('atmosphere') as THREE.Mesh).material as THREE.Material;
    // The uniforms are bound when the program compiles; read them back by compiling a stand-in shader.
    const shader = { uniforms: {} as Record<string, { value: unknown }>, vertexShader: '#include <common>\n#include <begin_vertex>', fragmentShader: '#include <common>\n#include <opaque_fragment>' };
    material.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, undefined as unknown as THREE.WebGLRenderer);
    const cameraLocal = shader.uniforms.uCameraLocal.value as THREE.Vector3;
    const sunLocal = shader.uniforms.uSunLocal.value as THREE.Vector3;
    expect(cameraLocal.length()).toBeCloseTo(3, 6);
    expect(sunLocal.length()).toBeCloseTo(1, 6);
    // Turned a quarter about z: world −x is the body's own +y.
    expect(sunLocal.y).toBeCloseTo(1, 6);
  });
});
