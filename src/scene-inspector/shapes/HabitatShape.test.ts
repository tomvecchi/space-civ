import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import syntheticBodiesSource from '../../../data-pipeline/synthetic-bodies.json';
import type { HabitatDesign } from '../../data/habitatDesign';
import { buildHabitatModel } from './HabitatShape';
import type { LandscapeParameters } from './habitats/landscape';

/** One of the authored Bishop ring variants — shared, design and all, by every member of its constellation. */
function bishopDesign(): HabitatDesign {
  const entries = syntheticBodiesSource as unknown as { id: string; constellation?: { variants?: { habitat?: HabitatDesign }[] } }[];
  return entries.find((entry) => entry.id === 'sel4-bishop-rings')!.constellation!.variants![0].habitat!;
}

function landSeeds(identity: string): number[] {
  const model = buildHabitatModel({ type: 'bishopRing', design: bishopDesign() }, 1, identity)!;
  const seeds: number[] = [];
  model.object.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    const parameters = (node.material as THREE.Material).userData.landscape as LandscapeParameters | undefined;
    if (parameters) seeds.push(parameters.seed);
  });
  model.dispose();
  return seeds;
}

describe('buildHabitatModel', () => {
  it('gives two bodies with the same design their own worlds', () => {
    const first = landSeeds('sel4-bishop-rings-0');
    expect(first.length).toBeGreaterThan(0);
    expect(landSeeds('sel4-bishop-rings-1')).not.toEqual(first);
  });

  it('gives the same body the same world every time', () => {
    expect(landSeeds('sel4-bishop-rings-0')).toEqual(landSeeds('sel4-bishop-rings-0'));
  });
});
