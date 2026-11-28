import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { boulderCover, withRockSurface } from './rockSurface';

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
    expect(shader.fragmentShader).toContain('regolithAlbedo(');
    expect(shader.vertexShader).toContain('vRegolithPosition = position;');
  });
});
