import { readFileSync, writeFileSync } from 'node:fs';
import { encodePopulationByte, MINOR_PLANET_STRIDE_FLOATS } from '../shared/minor-planet-schema';
import { HABITAT_TYPE_INDEX, HABITAT_TYPE_ORDER } from '../src/data/habitatCatalog';
import { classifyMinorPlanet } from '../src/data/minorPlanetClassification';
import { generateHabitat } from '../src/data/proceduralHabitat';
import { generateSpectralType, normalizeSpectralType } from '../src/data/proceduralSpectralType';

/**
 * Precomputes two per-object bytes, both in the same brightness-sorted order as every other
 * per-object array: the habitat type (public/data/minor-planets-habitats.bin, indices into
 * HABITAT_TYPE_ORDER) and the quantised population (public/data/minor-planets-population.bin, see
 * encodePopulationByte). They share one generation pass because they need the same expensive solve.
 *
 * Why precompute rather than derive at load: the assignment is fully deterministic from data the
 * client already has, so in principle the Worker could do it during decode and ship zero extra
 * bytes. Measured, that costs ~15 s for 1.56M objects — far too slow to sit in front of first
 * paint even off the main thread. One byte each is 1.5 MB raw and compresses to a fraction of
 * that, which is the cheaper trade by a wide margin.
 *
 * Reads only the local pre-built assets, never the live SBDB, so it's safe to re-run at will:
 * `npm run data:habitats`. **Re-run it after changing anything in proceduralHabitat.ts**, or the
 * shipped file drifts out of sync with what the inspector computes — loadMinorPlanets spot-checks
 * for exactly that and warns in the console.
 */
function main(): void {
  const binary = readFileSync('public/data/minor-planets.bin');
  const floats = new Float32Array(binary.buffer, binary.byteOffset, binary.byteLength / 4);
  const names: string[] = JSON.parse(readFileSync('public/data/minor-planets-names.json', 'utf8'));
  const rawSpectralTypes: (string | null)[] = JSON.parse(
    readFileSync('public/data/minor-planets-spectral-types.json', 'utf8'),
  );
  const count = floats.length / MINOR_PLANET_STRIDE_FLOATS;

  const out = new Uint8Array(count);
  // Population, quantised, for the map's "colour by population" mode — see encodePopulationByte.
  // Written alongside the type because both need the same per-object generation pass, and doing
  // that ~20 s pass twice to produce two byte arrays would be silly.
  const populations = new Uint8Array(count);
  const histogram = new Map<string, number>();
  for (let index = 0; index < count; index++) {
    const offset = index * MINOR_PLANET_STRIDE_FLOATS;
    const a = floats[offset];
    const e = floats[offset + 1];
    const category = classifyMinorPlanet(a, e);
    const name = names[index] ?? `Minor planet #${index}`;
    const raw = rawSpectralTypes[index];
    const spectralType = (raw ? normalizeSpectralType(raw) : undefined) ?? generateSpectralType(name, category, a);
    const habitat = generateHabitat(
      name,
      spectralType,
      Math.abs(floats[offset + 8]),
      a,
      e,
      floats[offset + 2],
      category,
    );
    out[index] = HABITAT_TYPE_INDEX[habitat.type];
    populations[index] = encodePopulationByte(habitat.metrics.population ?? 0);
    histogram.set(habitat.type, (histogram.get(habitat.type) ?? 0) + 1);
  }

  writeFileSync('public/data/minor-planets-habitats.bin', out);
  writeFileSync('public/data/minor-planets-population.bin', populations);
  console.log(`Wrote public/data/minor-planets-habitats.bin — ${count.toLocaleString()} bytes.`);
  for (const type of HABITAT_TYPE_ORDER) {
    const n = histogram.get(type) ?? 0;
    console.log(`  ${type.padEnd(22)} ${((n / count) * 100).toFixed(2).padStart(6)}%  ${n.toLocaleString().padStart(10)}`);
  }
}

main();
