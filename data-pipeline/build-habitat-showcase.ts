import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { MINOR_PLANET_STRIDE_FLOATS } from '../shared/minor-planet-schema';
import type { CelestialObject } from '../src/data/CelestialObject';
import { HABITAT_TYPE_ORDER, SYNTHETIC_ONLY_TYPES, type HabitatType } from '../src/data/habitatCatalog';
import type { HabitatShowcaseEntry } from '../src/data/habitatShowcase';
import { classifyMinorPlanet } from '../src/data/minorPlanetClassification';
import { generateSpectralType, normalizeSpectralType } from '../src/data/proceduralSpectralType';
import { expandSyntheticBodies, type SyntheticBodySource } from '../src/data/syntheticBodies';
import { buildPlanets } from './planets';

/**
 * Picks one real example of every habitat type for the Habitats page (src/ui/HabitatsPage.tsx) and
 * writes them to public/data/habitat-showcase.json — a couple of KB, so the page can show a type
 * without loading the 1.5M-object dataset the map needs.
 *
 * A minor-planet type gets the *named* asteroid (one with a proper name, not just a provisional
 * designation) whose diameter is closest to the median host of that type, on a log scale — a typical
 * example rather than the largest or the strangest. A type whose hosts are all too small to have been
 * named (the modular station's 20–80 m rocks) falls back to the closest of any designation. Only the inputs are written, never the design:
 * the page re-derives it with the same habitatDesign call the map's inspector makes, so the two can't
 * disagree. The type itself comes from minor-planets-habitats.bin, as it does on the map.
 *
 * The hand-authored megastructures (SYNTHETIC_ONLY_TYPES) have no asteroid to come from, so each
 * takes the first member of the synthetic body that carries one, design and all.
 *
 * Reads only the local pre-built assets under public/data: `npm run data:showcase`. Re-run it after
 * `npm run data:habitats`, since that can move which asteroids are which type.
 */

/** Numbered and named — "433 Eros (A898 PA)" — rather than "356104 (2009 FC4)" or "(2025 MF397)". */
const NAMED_DESIGNATION = /^\d+ [^\s(]/;

interface Candidate {
  index: number;
  name: string;
  logDiameter: number;
}

function main(): void {
  const binary = readFileSync('public/data/minor-planets.bin');
  const floats = new Float32Array(binary.buffer, binary.byteOffset, binary.byteLength / 4);
  const names: string[] = JSON.parse(readFileSync('public/data/minor-planets-names.json', 'utf8'));
  const rawSpectralTypes: (string | null)[] = JSON.parse(readFileSync('public/data/minor-planets-spectral-types.json', 'utf8'));
  const habitatTypes = new Uint8Array(readFileSync('public/data/minor-planets-habitats.bin'));
  const objectCount = floats.length / MINOR_PLANET_STRIDE_FLOATS;
  if (habitatTypes.length !== objectCount) {
    throw new Error(`minor-planets-habitats.bin has ${habitatTypes.length} entries for ${objectCount} objects — run \`npm run data:habitats\` first.`);
  }

  const hosts = new Map<HabitatType, Candidate[]>();
  for (let index = 0; index < objectCount; index++) {
    const type = HABITAT_TYPE_ORDER[habitatTypes[index]];
    if (!hosts.has(type)) hosts.set(type, []);
    hosts.get(type)!.push({
      index,
      name: names[index] ?? `Minor planet #${index}`,
      logDiameter: Math.log(Math.abs(floats[index * MINOR_PLANET_STRIDE_FLOATS + 8])),
    });
  }

  const entries: HabitatShowcaseEntry[] = [];
  for (const type of HABITAT_TYPE_ORDER) {
    if (type === 'undeveloped' || SYNTHETIC_ONLY_TYPES.has(type)) continue;
    const all = hosts.get(type);
    if (!all) {
      console.warn(`  warning: no asteroid is a ${type} — it gets no example`);
      continue;
    }
    const sorted = all.map((candidate) => candidate.logDiameter).sort((left, right) => left - right);
    const median = sorted[Math.floor(sorted.length / 2)];
    const named = all.filter((candidate) => NAMED_DESIGNATION.test(candidate.name));
    const pool = named.length > 0 ? named : all;
    const pick = pool.reduce((best, candidate) =>
      Math.abs(candidate.logDiameter - median) < Math.abs(best.logDiameter - median) ? candidate : best,
    );

    const offset = pick.index * MINOR_PLANET_STRIDE_FLOATS;
    const a = floats[offset];
    const e = floats[offset + 1];
    const diameterSigned = floats[offset + 8];
    const albedo = floats[offset + 9];
    // Same resolution order as MinorPlanetField.getInspectableAt: a real classification when there is
    // one, otherwise the generated one.
    const raw = rawSpectralTypes[pick.index];
    const measured = raw ? normalizeSpectralType(raw) : undefined;
    entries.push({
      source: 'minorPlanet',
      type,
      index: pick.index,
      name: pick.name,
      a,
      e,
      diameterKm: Math.abs(diameterSigned),
      diameterSource: diameterSigned < 0 ? 'estimated' : 'measured',
      ...(albedo >= 0 ? { albedo } : {}),
      spectralType: measured ?? generateSpectralType(pick.name, classifyMinorPlanet(a, e), a),
      spectralTypeSource: measured ? 'measured' : 'estimated',
    });
  }

  const sources: SyntheticBodySource[] = JSON.parse(readFileSync('public/data/synthetic-bodies.json', 'utf8'));
  const epochJD: number = JSON.parse(readFileSync('public/data/epoch.json', 'utf8')).epochJD;
  const moons: CelestialObject[] = JSON.parse(readFileSync('public/data/moons.json', 'utf8'));
  const synthetic = expandSyntheticBodies(sources, [...buildPlanets(), ...moons], epochJD);
  for (const type of HABITAT_TYPE_ORDER) {
    if (!SYNTHETIC_ONLY_TYPES.has(type)) continue;
    const body = synthetic.find((candidate) => candidate.authoredHabitat?.type === type);
    if (!body?.authoredHabitat) {
      console.warn(`  warning: no synthetic body is a ${type} — it gets no example`);
      continue;
    }
    entries.push({
      source: 'synthetic',
      type,
      id: body.id,
      name: body.name,
      shapeType: body.shapeType,
      physical: body.physical,
      design: body.authoredHabitat.design,
    });
  }

  mkdirSync('public/data', { recursive: true });
  writeFileSync('public/data/habitat-showcase.json', `${JSON.stringify(entries, null, 2)}\n`);
  console.log(`Wrote ${entries.length} habitat examples -> public/data/habitat-showcase.json`);
  for (const entry of entries) console.log(`  ${entry.type.padEnd(20)} ${entry.name}`);
}

main();
