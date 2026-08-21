import { mkdirSync, writeFileSync } from 'node:fs';
import type { CelestialObject, PhysicalProperties, ShapeType } from '../src/data/CelestialObject';
import { fetchMoonElements } from './fetch-horizons-moons';
import { MOON_SPECS, type MoonSpec } from './moons';

function physicalAndShapeFor(spec: MoonSpec): { physical: PhysicalProperties; shapeType: ShapeType } {
  if (spec.shape.type === 'sphere') {
    return { shapeType: 'sphere', physical: { radiusKm: spec.shape.radiusKm, diameterSource: 'measured' } };
  }
  return { shapeType: 'spheroid', physical: { dimensionsKm: spec.shape.dimensionsKm, diameterSource: 'measured' } };
}

async function main() {
  const objects: CelestialObject[] = [];
  for (const spec of MOON_SPECS) {
    console.log(`Fetching orbital elements for ${spec.name}...`);
    const elements = await fetchMoonElements(spec);
    const { physical, shapeType } = physicalAndShapeFor(spec);
    objects.push({
      id: spec.id,
      name: spec.name,
      kind: 'moon',
      parentId: spec.parentId,
      elements,
      physical,
      shapeType,
    });
  }

  mkdirSync('public/data', { recursive: true });
  writeFileSync('public/data/moons.json', JSON.stringify(objects, null, 2));
  console.log(`Wrote ${objects.length} moons -> public/data/moons.json`);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
