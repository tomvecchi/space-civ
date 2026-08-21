import type { CelestialObject, MinorMoonRecord } from './CelestialObject';

export async function loadPlanets(): Promise<CelestialObject[]> {
  const response = await fetch('/data/planets.json');
  if (!response.ok) {
    throw new Error(`Failed to load planets.json: ${response.status} ${response.statusText}`);
  }
  return response.json();
}

/** Major moons only (see data-pipeline/moons.ts) — small enough to load eagerly, same pattern as loadPlanets. */
export async function loadMoons(): Promise<CelestialObject[]> {
  const response = await fetch('/data/moons.json');
  if (!response.ok) {
    throw new Error(`Failed to load moons.json: ${response.status} ${response.statusText}`);
  }
  return response.json();
}

/** Every other satellite of a gas giant (see data-pipeline/build-minor-moons.ts) — hundreds of records but still small enough (no positions/binary encoding needed) to load eagerly, same pattern as loadMoons. */
export async function loadMinorMoons(): Promise<MinorMoonRecord[]> {
  const response = await fetch('/data/minor-moons.json');
  if (!response.ok) {
    throw new Error(`Failed to load minor-moons.json: ${response.status} ${response.statusText}`);
  }
  return response.json();
}

export interface EpochInfo {
  epochJD: number;
  label: string;
}

export async function loadEpoch(): Promise<EpochInfo> {
  const response = await fetch('/data/epoch.json');
  if (!response.ok) {
    throw new Error(`Failed to load epoch.json: ${response.status} ${response.statusText}`);
  }
  return response.json();
}
