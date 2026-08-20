import { encodeBinary } from './encode-binary';
import type { SbdbRow } from './fetch-sbdb';
import { fetchSbdbRows, NEO_OBJECT_CAP, OBJECT_CAP } from './fetch-sbdb';
import { reduceRows } from './reduce-sbdb';

/**
 * NEOs are such a small fraction of the solar system's asteroid population that the general
 * brightest-first query above barely samples any (see the `neo` classification undercount this
 * was written to fix) — a `sb-group=neo` query pulls the whole NEO population directly instead of
 * relying on it to surface via the global brightness ranking. `full_name` (row index 0, see
 * SBDB_FIELDS) is the dedup key for objects the general query already included.
 */
function mergeUniqueRows(primary: SbdbRow[], extra: SbdbRow[]): SbdbRow[] {
  const seenNames = new Set(primary.map((row) => row[0]));
  const merged = [...primary];
  for (const row of extra) {
    const fullName = row[0];
    if (fullName === null || seenNames.has(fullName)) continue;
    seenNames.add(fullName);
    merged.push(row);
  }
  return merged;
}

async function main() {
  console.log(`Fetching up to ${OBJECT_CAP} minor planets from JPL SBDB (sorted by absolute magnitude)...`);
  const generalRows = await fetchSbdbRows(OBJECT_CAP, 'all');
  console.log(`Fetched ${generalRows.length} raw rows.`);

  console.log('Fetching Near-Earth Objects from JPL SBDB (undersampled by the query above)...');
  const neoRows = await fetchSbdbRows(NEO_OBJECT_CAP, 'neo');
  console.log(`Fetched ${neoRows.length} raw NEO rows.`);

  const rows = mergeUniqueRows(generalRows, neoRows);
  console.log(`${rows.length} unique rows after merging (${generalRows.length + neoRows.length - rows.length} already present).`);

  const reduced = reduceRows(rows);
  console.log(`${reduced.length} objects have complete orbital elements.`);

  encodeBinary(reduced);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
