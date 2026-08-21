import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const CACHE_DIR = 'data-pipeline/cache';
/** Same gate as fetch-horizons-moons.ts — both pull from JPL SSD, sharing one opt-in is fine since a run that needs one almost always needs the other too. */
const NETWORK_OPT_IN_ENV = 'HORIZONS_ALLOW_FETCH';

export interface SatelliteCatalogEntry {
  planet: string;
  name: string;
  horizonsId: string;
}

async function fetchCachedPage(url: string, cacheName: string): Promise<string> {
  mkdirSync(CACHE_DIR, { recursive: true });
  const cachePath = `${CACHE_DIR}/${cacheName}`;
  if (existsSync(cachePath)) return readFileSync(cachePath, 'utf-8');
  if (!process.env[NETWORK_OPT_IN_ENV]) {
    throw new Error(
      `Cache miss for ${cacheName} would require fetching ${url}, but ${NETWORK_OPT_IN_ENV} isn't set. ` +
        `Re-run with ${NETWORK_OPT_IN_ENV}=1 to confirm you want to hit the API.`,
    );
  }
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Failed to fetch ${url}: ${response.status} ${response.statusText}`);
  const text = await response.text();
  writeFileSync(cachePath, text);
  return text;
}

/** Splits one `<tr>...</tr>` row's inner HTML into per-cell plain text, tolerant of the page's malformed/unclosed `<td>` tags (splitting on each `<td` open instead of matching `<td>...</td>` pairs, which silently drops cells on this particular page). */
function parseRowCells(rowHtml: string): string[] {
  return rowHtml
    .split(/<td[^>]*>/)
    .slice(1)
    .map((cell) => cell.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
}

function parseTableRows(html: string, tableId: string): string[][] {
  const tableMatch = html.match(new RegExp(`<table id="${tableId}"[\\s\\S]*?</table>`));
  if (!tableMatch) throw new Error(`<table id="${tableId}"> not found in fetched JPL page`);
  const tbody = tableMatch[0].slice(tableMatch[0].indexOf('</thead>') + '</thead>'.length);

  const rows: string[][] = [];
  const rowRe = /<tr>([\s\S]*?)<\/tr>/g;
  let rowMatch: RegExpExecArray | null;
  while ((rowMatch = rowRe.exec(tbody))) {
    rows.push(parseRowCells(rowMatch[1]));
  }
  return rows;
}

/**
 * Parses JPL's satellite mean-elements table (https://ssd.jpl.nasa.gov/sats/elem/) — a
 * server-rendered table with one row per known natural satellite — purely to enumerate which
 * satellites exist and their Horizons body IDs. We deliberately don't use this table's orbital
 * elements themselves: they're referenced to each satellite's Laplace plane, not the ecliptic
 * frame the rest of this app assumes, and reconciling the two would need the Laplace plane's own
 * orientation, which this table doesn't give. Real elements come from a live per-body Horizons
 * ELEMENTS query instead (fetch-horizons-moons.ts's `fetchElementsForBody`, REF_PLANE=ECLIPTIC).
 */
export async function fetchSatelliteCatalog(): Promise<SatelliteCatalogEntry[]> {
  const html = await fetchCachedPage('https://ssd.jpl.nasa.gov/sats/elem/', 'sats-elem.html');
  const rows = parseTableRows(html, 'sat_elem');
  // Columns: [row index, Planet, Satellite, Code, Ephemeris, Frame, Epoch, a, e, w, M, i, node, P, ...].
  const entries: SatelliteCatalogEntry[] = [];
  for (const cells of rows) {
    const [, planet, name, horizonsId] = cells;
    if (planet && name && horizonsId) entries.push({ planet, name, horizonsId });
  }
  return entries;
}

/**
 * Parses JPL's satellite physical-parameters table for whichever bodies have a published mean
 * radius — most satellites discovered from ~2023 onward don't (no size published beyond the
 * discovery announcement), and get an estimated default instead (see build-minor-moons.ts).
 */
export async function fetchSatelliteRadiusByHorizonsId(): Promise<Map<string, number>> {
  const html = await fetchCachedPage('https://ssd.jpl.nasa.gov/sats/phys_par/', 'sats-phys-par.html');
  const rows = parseTableRows(html, 'sat_phys_par');
  // Columns: [Planet, Satellite, Code, GM value, GM sigma, GM ref, Radius value, Radius sigma, Radius ref, ...].
  const radiusByHorizonsId = new Map<string, number>();
  for (const cells of rows) {
    const [, , horizonsId, , , , radiusKmStr] = cells;
    const radiusKm = parseFloat(radiusKmStr);
    if (horizonsId && Number.isFinite(radiusKm)) radiusByHorizonsId.set(horizonsId, radiusKm);
  }
  return radiusByHorizonsId;
}
