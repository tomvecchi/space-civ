import { mkdirSync, writeFileSync } from 'node:fs';
import type { MinorMoonRecord } from '../src/data/CelestialObject';
import type { OrbitalElements } from '../src/orbital-mechanics/elements';
import { fetchElementsForBody } from './fetch-horizons-moons';
import { fetchSatelliteCatalog, fetchSatelliteRadiusByHorizonsId } from './fetch-satellite-catalog';
import { MOON_SPECS } from './moons';

/** The 4 gas/ice giants this feature covers — matches parentId/CENTER conventions already used in moons.ts. Deliberately excludes Earth/Mars (no "minor" satellites worth this treatment) and Pluto (not a planet in this app's data model). */
const GAS_GIANTS: Record<string, { parentId: string; horizonsCenter: string }> = {
  Jupiter: { parentId: 'jupiter', horizonsCenter: '@599' },
  Saturn: { parentId: 'saturn', horizonsCenter: '@699' },
  Uranus: { parentId: 'uranus', horizonsCenter: '@799' },
  Neptune: { parentId: 'neptune', horizonsCenter: '@899' },
};

/**
 * No measured radius is published for the vast majority of small/recently-discovered irregular
 * satellites (most of the 2023-onward discovery batches only ever got a discovery announcement,
 * not a modeled size). Minor planets have absolute magnitude (H) to estimate diameter from in
 * that situation; JPL doesn't publish an equivalent brightness figure for satellites, so this is a
 * single order-of-magnitude placeholder rather than a per-body estimate — flagged as 'estimated'
 * either way so the inspector is honest about it.
 */
const DEFAULT_MINOR_MOON_RADIUS_KM = 3;

/**
 * Concurrent Horizons requests in flight at once — serial (as the 20 majors use) would take on
 * the order of half an hour for ~400+ bodies. Started at 5/300ms, which got about 40 requests in
 * before Horizons began returning 503 Service Temporarily Unavailable for the rest of that run —
 * backed off to this more conservative pace after that. Failed bodies aren't cached, so re-running
 * this script only ever retries what's still missing, never redoes a body that already succeeded.
 */
const CONCURRENCY = 2;
const BATCH_DELAY_MS = 1000;

async function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Runs `fn` over `items` with at most `limit` in flight at once, pausing briefly between batches. Failures are caught per-item by the caller (via `fn` itself), never aborting the whole run — with ~400+ individually-fetched bodies, some obscure/poorly-tracked ones failing is expected. */
async function mapWithConcurrency<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = [];
  for (let start = 0; start < items.length; start += limit) {
    const batch = items.slice(start, start + limit);
    results.push(...(await Promise.all(batch.map(fn))));
    if (start + limit < items.length) await sleep(BATCH_DELAY_MS);
  }
  return results;
}

async function main() {
  console.log('Fetching satellite catalog and physical parameters from JPL...');
  const [catalog, radiusByHorizonsId] = await Promise.all([fetchSatelliteCatalog(), fetchSatelliteRadiusByHorizonsId()]);

  const majorHorizonsIds = new Set(MOON_SPECS.map((spec) => spec.horizonsCommand));
  const candidates = catalog.filter((entry) => entry.planet in GAS_GIANTS && !majorHorizonsIds.has(entry.horizonsId));
  console.log(`${candidates.length} minor gas-giant moons to fetch orbital elements for (${CONCURRENCY} at a time)...`);

  let completed = 0;
  let failed = 0;
  const results = await mapWithConcurrency(candidates, CONCURRENCY, async (entry): Promise<MinorMoonRecord | null> => {
    const { parentId, horizonsCenter } = GAS_GIANTS[entry.planet];
    let elements: OrbitalElements;
    try {
      elements = await fetchElementsForBody(`minor-${entry.horizonsId}`, entry.name, entry.horizonsId, horizonsCenter);
    } catch (error) {
      failed++;
      console.warn(`  skipping ${entry.name} (${entry.horizonsId}): ${error instanceof Error ? error.message : error}`);
      return null;
    }
    completed++;

    // The Kepler solver (src/orbital-mechanics/kepler.ts) only handles elliptical orbits — same
    // guard as reduce-sbdb.ts. Seen once so far: a satellite discovered in 2025 whose observation
    // arc doesn't reach back to our J2000 reference epoch, so Horizons' J2000 osculating fit for it
    // is nonsense (e in the tens of thousands) rather than a real hyperbolic orbit.
    if (elements.e >= 1) {
      failed++;
      console.warn(`  skipping ${entry.name} (${entry.horizonsId}): non-elliptical fit at J2000 (e=${elements.e})`);
      return null;
    }
    if (completed % 25 === 0) console.log(`  ${completed}/${candidates.length} fetched...`);

    const radiusKm = radiusByHorizonsId.get(entry.horizonsId);
    return {
      name: entry.name,
      parentId,
      elements,
      radiusKm: radiusKm ?? DEFAULT_MINOR_MOON_RADIUS_KM,
      diameterSource: radiusKm !== undefined ? 'measured' : 'estimated',
    };
  });

  const records = results.filter((r): r is MinorMoonRecord => r !== null);
  console.log(`${records.length} succeeded, ${failed} skipped.`);

  mkdirSync('public/data', { recursive: true });
  writeFileSync('public/data/minor-moons.json', JSON.stringify(records));
  console.log(`Wrote ${records.length} minor moons -> public/data/minor-moons.json`);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
