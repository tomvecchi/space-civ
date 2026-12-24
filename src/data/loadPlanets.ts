import { dataUrl } from './dataUrl';
import type { CelestialObject, MinorMoonRecord } from './CelestialObject';
import type { SyntheticBodySource } from './syntheticBodies';

export async function loadPlanets(): Promise<CelestialObject[]> {
  const response = await fetch(dataUrl('planets.json'));
  if (!response.ok) {
    throw new Error(`Failed to load planets.json: ${response.status} ${response.statusText}`);
  }
  return response.json();
}

/** Major moons only (see data-pipeline/moons.ts) — small enough to load eagerly, same pattern as loadPlanets. */
export async function loadMoons(): Promise<CelestialObject[]> {
  const response = await fetch(dataUrl('moons.json'));
  if (!response.ok) {
    throw new Error(`Failed to load moons.json: ${response.status} ${response.statusText}`);
  }
  return response.json();
}

/** Every other satellite of a gas giant (see data-pipeline/build-minor-moons.ts) — hundreds of records but still small enough (no positions/binary encoding needed) to load eagerly, same pattern as loadMoons. */
export async function loadMinorMoons(): Promise<MinorMoonRecord[]> {
  const response = await fetch(dataUrl('minor-moons.json'));
  if (!response.ok) {
    throw new Error(`Failed to load minor-moons.json: ${response.status} ${response.statusText}`);
  }
  return response.json();
}

/**
 * The *parametric* descriptions of the user-defined, non-catalog bodies — a handful of entries that
 * expand into a few thousand objects. Hand them to `expandSyntheticBodies` along with the planets,
 * moons and epoch to get the bodies themselves; the expansion needs those, which is why this
 * returns the source rather than doing it here.
 */
export async function loadSyntheticBodies(): Promise<SyntheticBodySource[]> {
  const response = await fetch(dataUrl('synthetic-bodies.json'));
  if (!response.ok) {
    throw new Error(`Failed to load synthetic-bodies.json: ${response.status} ${response.statusText}`);
  }
  return response.json();
}

export interface EpochInfo {
  epochJD: number;
  label: string;
}

export async function loadEpoch(): Promise<EpochInfo> {
  const response = await fetch(dataUrl('epoch.json'));
  if (!response.ok) {
    throw new Error(`Failed to load epoch.json: ${response.status} ${response.statusText}`);
  }
  return response.json();
}
