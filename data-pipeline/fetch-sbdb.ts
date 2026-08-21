import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const SBDB_QUERY_URL = 'https://ssd-api.jpl.nasa.gov/sbdb_query.api';

/**
 * Row field order requested from SBDB. No 'per' (period) — mean motion is derived from `a`
 * directly via Kepler's third law (see orbital-mechanics/elements.ts), so period isn't needed.
 * `spec_B`/`spec_T` are the SMASSII and Tholen taxonomic spectral-type classifications — appended
 * at the end so existing positional indices into earlier fields don't shift.
 */
export const SBDB_FIELDS = [
  'full_name',
  'epoch',
  'a',
  'e',
  'i',
  'om',
  'w',
  'ma',
  'H',
  'diameter',
  'albedo',
  'spec_B',
  'spec_T',
] as const;

// The full SBDB asteroid population under this query's scope (sb-kind=a, H defined) was ~1.56M
// as of the last check (see the `count` field any response reports) — set comfortably above that
// so the pipeline pulls everything available rather than an arbitrary top-N slice. Harmless if the
// real count is lower: fetchSbdbRows stops as soon as a batch returns fewer rows than requested.
export const OBJECT_CAP = 2_000_000;
/**
 * Upper bound on how many NEO rows `fetchSbdbRows` will paginate through when `group: 'neo'` —
 * the real known-NEO population is far smaller (tens of thousands), so this is just a loop
 * safety bound, not a meaningful truncation the way OBJECT_CAP is for the general query.
 */
export const NEO_OBJECT_CAP = 100_000;
const BATCH_SIZE = 20_000;
const CACHE_DIR = 'data-pipeline/cache';
const REQUEST_DELAY_MS = 300;

/** Env var that must be set (to anything truthy) before a cache miss is allowed to hit the live JPL API — see the opt-in check in fetchSbdbRows. Rebuilding from fully-cached batches never needs it. */
const NETWORK_OPT_IN_ENV = 'SBDB_ALLOW_FETCH';

export type SbdbRow = (string | null)[];

interface SbdbResponse {
  fields: string[];
  data: SbdbRow[];
  count: number;
}

/**
 * `'all'` is the existing brightest-first query across every asteroid, unrestricted by dynamical
 * class. `'neo'` restricts to Near-Earth Objects (`sb-group=neo`) — needed because NEOs are such
 * a small fraction of the solar system's asteroid population that the 'all' query's global
 * brightness ranking barely samples any (see build-minor-planets.ts, which fetches both and
 * merges them).
 */
export type SbdbGroup = 'all' | 'neo';

function buildUrl(limitFrom: number, limit: number, group: SbdbGroup): string {
  // sb-kind=a restricts to asteroids (excludes comets, out of scope for v1 — their near-parabolic
  // orbits need a different Kepler-solver branch). H|DF excludes the handful of objects with no
  // absolute-magnitude value, since we sort/rank by H and can't place them in that ordering.
  const constraint = encodeURIComponent(JSON.stringify({ AND: ['H|DF'] }));
  const params = new URLSearchParams({
    fields: SBDB_FIELDS.join(','),
    'sb-kind': 'a',
    sort: 'H',
    limit: String(limit),
    'limit-from': String(limitFrom),
  });
  if (group === 'neo') params.set('sb-group', 'neo');
  return `${SBDB_QUERY_URL}?${params.toString()}&sb-cdata=${constraint}`;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Fetches up to `cap` rows from JPL SBDB for the given `group`, sorted by absolute magnitude
 * (brightest first), paginating in batches. Raw responses are cached to disk — keyed by group, so
 * the 'all' and 'neo' queries don't collide — so repeated pipeline runs during development don't
 * re-hit the public API.
 */
export async function fetchSbdbRows(cap = OBJECT_CAP, group: SbdbGroup = 'all'): Promise<SbdbRow[]> {
  mkdirSync(CACHE_DIR, { recursive: true });
  const rows: SbdbRow[] = [];
  const cachePrefix = group === 'neo' ? 'neo-batch' : 'batch';

  for (let offset = 0; offset < cap; offset += BATCH_SIZE) {
    const limit = Math.min(BATCH_SIZE, cap - offset);
    const cachePath = `${CACHE_DIR}/${cachePrefix}-${offset}-${limit}.json`;

    let batch: SbdbResponse;
    if (existsSync(cachePath)) {
      batch = JSON.parse(readFileSync(cachePath, 'utf-8'));
    } else {
      if (!process.env[NETWORK_OPT_IN_ENV]) {
        throw new Error(
          `Cache miss at offset ${offset} for the '${group}' query (${cachePath}) would require calling ` +
            `the live JPL SBDB API, but ${NETWORK_OPT_IN_ENV} isn't set. Re-run with ${NETWORK_OPT_IN_ENV}=1 ` +
            `to confirm you want to hit the API (e.g. \`npm run data:minor-planets:fetch\`).`,
        );
      }
      const response = await fetch(buildUrl(offset, limit, group));
      if (!response.ok) {
        throw new Error(`SBDB '${group}' query failed at offset ${offset}: ${response.status} ${response.statusText}`);
      }
      batch = await response.json();
      writeFileSync(cachePath, JSON.stringify(batch));
      console.log(`  fetched ${batch.data.length} rows at offset ${offset} (${batch.count} total available)`);
      await sleep(REQUEST_DELAY_MS);
    }

    rows.push(...batch.data);
    if (batch.data.length < limit) break; // fewer rows than requested -> reached the end of the dataset
  }

  return rows;
}
