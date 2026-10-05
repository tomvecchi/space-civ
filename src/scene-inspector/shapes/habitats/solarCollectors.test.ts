import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { SolarArrayDesign, StatiteDesign } from '../../../data/habitatDesign';
import { buildBeamedEnergyComplex, buildDysonStatite, buildSolarDatacenter } from './solarCollectors';

/** A 20 km square of panels at about 1 AU, with the radiator fractions the sizing gives each variant there. */
function array(radiatorFraction: number): SolarArrayDesign {
  const panelAreaM2 = 20_000 ** 2;
  return { kind: 'solarArray', panelAreaM2, panelTemperatureK: 330, electricalPowerW: panelAreaM2 * 400, radiatorAreaM2: panelAreaM2 * radiatorFraction };
}

const STATITE: StatiteDesign = { kind: 'statite', sailAreaM2: Math.PI * 100_000 ** 2, massKg: 2.4e7, interceptedPowerW: 1.4e16, referenceDistanceAU: 0.053 };

function meshes(root: THREE.Object3D): THREE.Mesh[] {
  const found: THREE.Mesh[] = [];
  root.traverse((node) => {
    if (node instanceof THREE.Mesh) found.push(node);
  });
  return found;
}

/** Total area of a mesh's triangles, in its own (pre-normalisation) units. */
function area(mesh: THREE.Mesh): number {
  const positions = mesh.geometry.getAttribute('position');
  const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  let total = 0;
  for (let index = 0; index < positions.count; index += 3) {
    a.fromBufferAttribute(positions, index);
    b.fromBufferAttribute(positions, index + 1);
    c.fromBufferAttribute(positions, index + 2);
    total += b.sub(a).cross(c.sub(a)).length() / 2;
  }
  return total;
}

function radiator(model: ReturnType<typeof buildSolarDatacenter>): THREE.Mesh {
  return meshes(model.object).find((mesh) => mesh.material instanceof THREE.MeshStandardMaterial && mesh.material.color.getHex() === 0x3a3f47)!;
}

describe('solar arrays', () => {
  it('are sized by their panel square, which faces the Sun along +Y', () => {
    const model = buildSolarDatacenter(array(0.16), 1);
    // The square's half-diagonal, 14.1 km, is the farthest anything reaches from its centre.
    expect(model.boundingRadiusKm).toBeCloseTo(20 * Math.SQRT1_2, 0);
    const panels = meshes(model.object).find((mesh) => (mesh.material as THREE.MeshStandardMaterial).color.getHex() === 0x1d2f5c)!;
    const normals = panels.geometry.getAttribute('normal');
    expect(normals.getY(0)).toBe(1);
  });

  it('carry the design’s radiator area on their spine, edge-on to the Sun', () => {
    for (const fraction of [0.16, 0.4, 0.024, 0.004]) {
      const fins = radiator(buildSolarDatacenter(array(fraction), 1));
      expect(area(fins)).toBeCloseTo(fraction, 4);
      // Every fin vertex in the plane z = 0, which contains the Sun line.
      const positions = fins.geometry.getAttribute('position');
      for (let index = 0; index < positions.count; index++) expect(positions.getZ(index)).toBe(0);
    }
  });

  it('shortens a small radiator rather than thinning it to a hairline', () => {
    const fins = radiator(buildBeamedEnergyComplex(array(0.004), 1));
    fins.geometry.computeBoundingBox();
    const box = fins.geometry.boundingBox!;
    expect(box.max.x - box.min.x).toBeCloseTo(0.12, 5);
    expect(box.max.y - box.min.y).toBeCloseTo(0.004 / 0.12, 5);
  });

  it('sizes its compute halls from the power it delivers', () => {
    // Signed volume of a closed mesh, by the divergence theorem, in the model's (side = 1) units.
    const volume = (mesh: THREE.Mesh) => {
      const positions = mesh.geometry.getAttribute('position');
      const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
      let total = 0;
      for (let index = 0; index < positions.count; index += 3) {
        a.fromBufferAttribute(positions, index);
        b.fromBufferAttribute(positions, index + 1);
        c.fromBufferAttribute(positions, index + 2);
        total += a.dot(b.cross(c)) / 6;
      }
      return total;
    };
    const halls = (model: ReturnType<typeof buildSolarDatacenter>) =>
      meshes(model.object).find((mesh) => {
        const material = mesh.material as THREE.MeshStandardMaterial;
        return material.color.getHex() === 0xd8d3c6 && material.side !== THREE.FrontSide;
      })!;
    const design = array(0.36);
    const sideM = Math.sqrt(design.panelAreaM2);
    // At 20 kW/m³.
    expect(volume(halls(buildSolarDatacenter(design, 1))) * sideM ** 3).toBeCloseTo(design.electricalPowerW / 20_000, -3);
    // Four times the power, four times the volume.
    const brighter = { ...design, electricalPowerW: design.electricalPowerW * 4 };
    expect(volume(halls(buildSolarDatacenter(brighter, 1))) / volume(halls(buildSolarDatacenter(design, 1)))).toBeCloseTo(4, 6);
  });

  it('paints its panel grid at a fixed real size, from the array’s side in metres', () => {
    const model = buildSolarDatacenter(array(0.16), 1);
    const panels = meshes(model.object).find((mesh) => (mesh.material as THREE.Material).customProgramCacheKey() === 'solar-panels')!;
    const shader = { uniforms: {} as Record<string, { value: unknown }>, vertexShader: '#include <common>\n#include <begin_vertex>', fragmentShader: '#include <common>\n#include <color_fragment>' };
    (panels.material as THREE.Material).onBeforeCompile(shader as never, undefined as never);
    expect(shader.uniforms.uPanelSideM.value).toBe(20_000);
    expect(shader.fragmentShader).toContain('panelLevel(metres, footprintM, 10.0');
    expect(shader.fragmentShader).toContain('panelLevel(metres, footprintM, 1000.0');
  });

  it('sizes its structure in metres, not as a fraction of the array', () => {
    const frameMeshes = (model: ReturnType<typeof buildSolarDatacenter>) =>
      meshes(model.object).filter((mesh) => (mesh.material as THREE.MeshStandardMaterial).customProgramCacheKey() !== 'solar-panels' && mesh.geometry.getAttribute('position').count > 0);
    for (const sideM of [5_000, 20_000, 45_000]) {
      const design = { ...array(0.16), panelAreaM2: sideM ** 2, radiatorAreaM2: 0.16 * sideM ** 2 };
      const model = buildSolarDatacenter(design, 1);
      // The spine is 0.6 of the side long, so its truss is 0.6 × side / 150 across: the deep part of the
      // spine, near the axis, is the truss alone.
      let trussHalfWidth = 0;
      let latticeMember = Infinity;
      for (const mesh of frameMeshes(model)) {
        const positions = mesh.geometry.getAttribute('position');
        mesh.geometry.computeBoundingBox();
        const box = mesh.geometry.boundingBox!;
        // The back lattice: a full-width mesh no deeper than its members.
        if (box.max.x - box.min.x > 1 && box.max.y - box.min.y < 0.01) latticeMember = Math.min(latticeMember, box.max.y - box.min.y);
        for (let index = 0; index < positions.count; index++) {
          if (Math.abs(positions.getX(index)) < 0.01 && positions.getY(index) < -0.3) trussHalfWidth = Math.max(trussHalfWidth, Math.abs(positions.getZ(index)));
        }
      }
      expect(trussHalfWidth * 2 * sideM).toBeCloseTo((0.6 * sideM) / 150, -1);
      // Kilometre bays, members an 80th of that.
      expect(latticeMember * sideM).toBeCloseTo(1000 / 80, 3);
    }
  });

  it('gives only the beamed complex an emitter', () => {
    const gold = (model: ReturnType<typeof buildSolarDatacenter>) =>
      meshes(model.object).some((mesh) => (mesh.material as THREE.MeshStandardMaterial).color.getHex() === 0xc89a52);
    expect(gold(buildBeamedEnergyComplex(array(0.024), 1))).toBe(true);
    expect(gold(buildSolarDatacenter(array(0.16), 1))).toBe(false);
  });
});

describe('buildDysonStatite', () => {
  it('is a sail of the design’s area, as wide as its radius', () => {
    const model = buildDysonStatite(STATITE, 1);
    expect(model.boundingRadiusKm).toBeGreaterThan(100);
    expect(model.boundingRadiusKm).toBeLessThan(102);
    const sail = meshes(model.object).find((mesh) => (mesh.material as THREE.MeshStandardMaterial).color.getHex() === 0x1b1c20)!;
    // Polygonal and slightly bowed, so a shade over the flat disc's π.
    expect(area(sail)).toBeGreaterThan(Math.PI * 0.99);
    expect(area(sail)).toBeLessThan(Math.PI * 1.02);
  });
});
