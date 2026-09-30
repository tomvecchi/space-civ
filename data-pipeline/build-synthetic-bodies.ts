import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import type { CelestialObject } from '../src/data/CelestialObject';
import { expandSyntheticBodies, type SyntheticBodySource } from '../src/data/syntheticBodies';
import { buildPlanets } from './planets';

/**
 * Validates the hand-authored source at data-pipeline/synthetic-bodies.json and publishes it to
 * public/data/ — user-defined, non-catalog objects (L4/L5 swarms, a sun-synchronous datacenter
 * ring, Earth–Mars cyclers, freestanding stations) whose orbits and habitat records are specified
 * outright rather than rolled from asteroid composition the way a minor planet's habitat is.
 *
 * **This step no longer expands constellations.** It used to, writing every member out, which cost
 * 93 KB gzipped by the time the set reached 1,711 bodies. The parametric form is a couple of KB and
 * does not grow with member count, so the client expands it on load instead — see
 * src/data/syntheticBodies.ts, which both the app and build-statistics.ts share so the map and the
 * census can't disagree about what exists.
 *
 * What stays here is the checking. Every authored habitat record is validated, and the whole set is
 * expanded once and thrown away purely to prove it resolves — so a bad entry fails the build rather
 * than the page.
 */

function main(): void {
  const sources: SyntheticBodySource[] = JSON.parse(readFileSync('data-pipeline/synthetic-bodies.json', 'utf8'));
  const epochJD: number = JSON.parse(readFileSync('public/data/epoch.json', 'utf8')).epochJD;
  // Major moons as well as planets, so a co-orbital body can sit at a *moon's* L4/L5 — Earth–Moon
  // L4/L5 needs the Moon's own orbit. Both written by earlier steps of `npm run data:build`.
  const moons: CelestialObject[] = JSON.parse(readFileSync('public/data/moons.json', 'utf8'));

  // Expanded here only to validate: every habitat record is checked, every orbit reference
  // resolved, every id proved unique. The result is deliberately discarded — the client rebuilds it
  // from the same code and the same inputs.
  const expanded = expandSyntheticBodies(sources, [...buildPlanets(), ...moons], epochJD, (warning) =>
    console.warn(`  warning: ${warning}`),
  );

  mkdirSync('public/data', { recursive: true });
  writeFileSync('public/data/synthetic-bodies.json', `${JSON.stringify(sources, null, 2)}\n`);

  const constellations = sources.filter((source) => (source.constellation?.count ?? 1) > 1).length;
  console.log(
    `Wrote ${sources.length} synthetic body sources (${constellations} constellations) -> public/data/synthetic-bodies.json`,
  );
  console.log(`  they expand to ${expanded.length} bodies; the client does that on load.`);
}

main();
