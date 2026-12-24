import { dataUrl } from './dataUrl';
import type { PhysicalProperties, ShapeType } from './CelestialObject';
import type { HabitatType } from './habitatCatalog';
import type { HabitatDesign } from './habitatDesign';
import type { SimplifiedSpectralType } from './proceduralSpectralType';

/**
 * One entry of public/data/habitat-showcase.json — the real example the Habitats page draws for a
 * type (see data-pipeline/build-habitat-showcase.ts for how each is picked).
 *
 * A minor planet is stored as its *inputs* only — exactly what MinorPlanetField.getInspectableAt reads
 * off the decoded dataset — so the page rebuilds its design with the same habitatDesign call the
 * map's inspector makes, and the two always show the same habitat. A synthetic body has no inputs to
 * rebuild from, so its authored design is stored outright.
 */
export type HabitatShowcaseEntry = MinorPlanetShowcaseEntry | SyntheticShowcaseEntry;

export interface MinorPlanetShowcaseEntry {
  source: 'minorPlanet';
  type: HabitatType;
  /** Buffer index in minor-planets.bin — what the map's id for this object is built from, and so what seeds its model's cosmetic variation. */
  index: number;
  name: string;
  a: number;
  e: number;
  diameterKm: number;
  diameterSource: PhysicalProperties['diameterSource'];
  albedo?: number;
  spectralType: SimplifiedSpectralType;
  spectralTypeSource: 'measured' | 'estimated';
}

export interface SyntheticShowcaseEntry {
  source: 'synthetic';
  type: HabitatType;
  id: string;
  name: string;
  shapeType: ShapeType;
  physical: PhysicalProperties;
  design: HabitatDesign;
}

/** Small enough to load whole, same pattern as loadPlanets. */
export async function loadHabitatShowcase(): Promise<HabitatShowcaseEntry[]> {
  const response = await fetch(dataUrl('habitat-showcase.json'));
  if (!response.ok) {
    throw new Error(
      `Failed to load habitat-showcase.json: ${response.status} ${response.statusText} — run \`npm run data:showcase\` to generate it.`,
    );
  }
  return response.json();
}
