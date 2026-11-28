import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { gridSurface, hullPlating } from './habitatModel';
import { habitatMaterials } from './habitatMaterials';
import { setHullDetail } from './hullDetail';

/** A cylinder's side, radius 2 and length 10, as a hull plates it. */
const side = (cellColor?: (i: number, j: number) => THREE.Color) =>
  gridSurface(
    32,
    8,
    (u, v) => {
      const angle = u * 2 * Math.PI;
      const normal = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle));
      return { position: normal.clone().multiplyScalar(2).setY((v - 0.5) * 10), normal };
    },
    cellColor,
  );

describe('gridSurface surfaceUV', () => {
  it('measures a plated surface by distance along it, both ways', () => {
    const geometry = side(hullPlating(1));
    const uv = geometry.getAttribute('surfaceUV');
    let maxAlong = 0;
    let maxDown = 0;
    for (let index = 0; index < uv.count; index++) {
      maxAlong = Math.max(maxAlong, uv.getX(index));
      maxDown = Math.max(maxDown, uv.getY(index));
      expect(uv.getZ(index)).toBe(1);
    }
    // Round the 32-gon's perimeter, and down its length.
    expect(maxAlong).toBeCloseTo(32 * 2 * 2 * Math.sin(Math.PI / 32), 4);
    expect(maxDown).toBeCloseTo(10, 4);
  });

  it('leaves an unplated surface — land, glass — without one', () => {
    expect(side().getAttribute('surfaceUV')).toBeUndefined();
  });
});

describe('hull detail', () => {
  it("patches the hull material only, and takes the model's scale", () => {
    const materials = habitatMaterials();
    expect(materials.hull.customProgramCacheKey()).toMatch(/\|hull-detail$/);
    expect(materials.frame.customProgramCacheKey()).not.toMatch(/hull-detail/);
    const shader = {
      uniforms: {} as Record<string, { value: number }>,
      vertexShader: '#include <common>\n#include <begin_vertex>',
      fragmentShader: '#include <common>\n#include <color_fragment>\n#include <emissivemap_fragment>',
    };
    materials.hull.onBeforeCompile(shader as never, undefined as never);
    setHullDetail(materials.hull, { metresPerUnit: 450, elapsedS: 3 });
    expect(shader.uniforms.uHullMetresPerUnit.value).toBe(450);
    expect(shader.uniforms.uHullTime.value).toBe(3);
    expect(shader.fragmentShader).toContain('totalEmissiveRadiance += hullGlow;');
  });
});
