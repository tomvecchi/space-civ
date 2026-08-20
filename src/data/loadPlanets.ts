import type { CelestialObject } from './CelestialObject';

export async function loadPlanets(): Promise<CelestialObject[]> {
  const response = await fetch('/data/planets.json');
  if (!response.ok) {
    throw new Error(`Failed to load planets.json: ${response.status} ${response.statusText}`);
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
