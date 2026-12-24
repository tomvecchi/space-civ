import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { boulderCover, setRockRelief, setRockSurface, withRockSurface } from './rockSurface';

describe('boulderCover', () => {
  it('strews a small rubble pile with boulders, and thins them out on a large body', () => {
    expect(boulderCover(0.25)).toBe(1);
    expect(boulderCover(100)).toBeCloseTo(0.15);
    expect(boulderCover(10)).toBeLessThan(boulderCover(2));
  });
});

describe('withRockSurface', () => {
  it("runs the material's own patch first, and keys its program apart from the unpatched one", () => {
    const material = new THREE.MeshStandardMaterial();
    let ran = false;
    material.onBeforeCompile = () => {
      ran = true;
    };
    material.customProgramCacheKey = () => 'own-rock';
    withRockSurface(material, { radiusKm: 5, kmPerUnit: 5, seed: 3 });
    const shader = {
      uniforms: {} as Record<string, { value: unknown }>,
      vertexShader: '#include <common>\n#include <begin_vertex>',
      fragmentShader: '#include <common>\n#include <color_fragment>\n#include <normal_fragment_maps>',
    };
    material.onBeforeCompile(shader as never, undefined as never);
    expect(ran).toBe(true);
    expect(material.customProgramCacheKey()).toBe('own-rock|rock-surface');
    expect(shader.uniforms.uRegolithRadiusKm.value).toBe(5);
    expect(shader.fragmentShader).toContain('regolithSurface(');
    expect(shader.fragmentShader).toContain('regolithNormal(');
    expect(shader.vertexShader).toContain('vRegolithPosition = position;');
  });
});

describe('relief', () => {
  const compiled = (material: THREE.MeshStandardMaterial) => {
    const shader = {
      uniforms: {} as Record<string, { value: number }>,
      vertexShader: '#include <common>\n#include <begin_vertex>',
      fragmentShader: '#include <common>\n#include <color_fragment>\n#include <normal_fragment_maps>',
    };
    material.onBeforeCompile(shader as never, undefined as never);
    return shader.uniforms;
  };

  it('is on by default — the inspector — and off when asked, as for the map', () => {
    const material = withRockSurface(new THREE.MeshStandardMaterial(), { radiusKm: 5, kmPerUnit: 5, seed: 3 });
    const uniforms = compiled(material);
    expect(uniforms.uRegolithRelief.value).toBe(1);
    setRockSurface(material, { radiusKm: 5, kmPerUnit: 5, seed: 3, relief: false });
    expect(uniforms.uRegolithRelief.value).toBe(0);
  });

  it("turns off for every rock in a model's tree, and leaves other materials alone", () => {
    const rock = withRockSurface(new THREE.MeshStandardMaterial(), { radiusKm: 5, kmPerUnit: 5, seed: 3 });
    const uniforms = compiled(rock);
    const root = new THREE.Group();
    root.add(new THREE.Mesh(new THREE.BufferGeometry(), rock), new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial()));
    setRockRelief(root, false);
    expect(uniforms.uRegolithRelief.value).toBe(0);
  });
});
