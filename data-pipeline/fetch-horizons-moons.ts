import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import type { OrbitalElements } from '../src/orbital-mechanics/elements';
import type { MoonSpec } from './moons';

const HORIZONS_URL = 'https://ssd.jpl.nasa.gov/api/horizons.api';
const CACHE_DIR = 'data-pipeline/cache';
const REQUEST_DELAY_MS = 300;

/** Env var that must be set (to anything truthy) before a cache miss is allowed to hit the live JPL Horizons API — mirrors fetch-sbdb.ts's gate, kept as a separate name since this is a different API/dataset. */
const NETWORK_OPT_IN_ENV = 'HORIZONS_ALLOW_FETCH';

const DEG2RAD = Math.PI / 180;

function buildUrl(command: string, center: string): string {
  // Osculating elements at J2000.0, centered on the parent planet's body center (not its
  // barycenter), in the ecliptic-of-J2000 frame — the same frame/epoch convention the rest of the
  // dataset (planets.ts, minor-planets) already uses, so `computePosition` needs no per-kind
  // special-casing to combine a moon's position with its parent's. A single day's step is enough
  // since we only want the one osculating-elements snapshot at the start time.
  const params = new URLSearchParams({
    format: 'json',
    COMMAND: `'${command}'`,
    CENTER: `'${center}'`,
    EPHEM_TYPE: 'ELEMENTS',
    REF_PLANE: 'ECLIPTIC',
    REF_SYSTEM: 'J2000',
    OUT_UNITS: 'AU-D',
    CSV_FORMAT: 'YES',
    START_TIME: `'2000-01-01'`,
    STOP_TIME: `'2000-01-02'`,
    STEP_SIZE: `'1d'`,
  });
  return `${HORIZONS_URL}?${params.toString()}`;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Parses the single osculating-elements row out of Horizons' `$$SOE`/`$$EOE`-delimited CSV block.
 * Field order for `EPHEM_TYPE=ELEMENTS, CSV_FORMAT=YES`: JDTDB, Calendar Date, EC, QR, IN, OM, W,
 * Tp, N, MA, TA, A, AD, PR (verified against a live sample response — Horizons doesn't document
 * this order in machine-readable form, only as a human-readable header line in the response itself).
 * `N` (mean motion, deg/day) is what makes a moon's orbit usable by the same solver as everything
 * heliocentric — see `OrbitalElements.meanMotionRadPerDayOverride`.
 */
function parseElementsRow(resultText: string): OrbitalElements {
  const startIndex = resultText.indexOf('$$SOE');
  const endIndex = resultText.indexOf('$$EOE');
  if (startIndex === -1 || endIndex === -1) {
    throw new Error(`Horizons response missing $$SOE/$$EOE markers:\n${resultText.slice(0, 800)}`);
  }
  const firstLine = resultText.slice(startIndex + '$$SOE'.length, endIndex).trim().split('\n')[0];
  const fields = firstLine.split(',').map((field) => field.trim());
  const [jdtdbStr, , ecStr, , inStr, omStr, wStr, , nStr, maStr, , aStr] = fields;

  return {
    a: parseFloat(aStr),
    e: parseFloat(ecStr),
    iDeg: parseFloat(inStr),
    omDeg: parseFloat(omStr),
    wDeg: parseFloat(wStr),
    ma0Deg: parseFloat(maStr),
    epochJD: parseFloat(jdtdbStr),
    meanMotionRadPerDayOverride: parseFloat(nStr) * DEG2RAD,
  };
}

/**
 * Fetches (or reuses a cached copy of) one body's osculating orbital elements from JPL Horizons,
 * relative to `center`. `cacheKey` names the cache file — callers pick something stable and
 * collision-free across the whole cache directory (a Horizons body id is the natural choice).
 * `label` is only for error messages.
 */
export async function fetchElementsForBody(cacheKey: string, label: string, command: string, center: string): Promise<OrbitalElements> {
  mkdirSync(CACHE_DIR, { recursive: true });
  const cachePath = `${CACHE_DIR}/horizons-${cacheKey}.json`;

  let resultText: string;
  if (existsSync(cachePath)) {
    resultText = JSON.parse(readFileSync(cachePath, 'utf-8')).result;
  } else {
    if (!process.env[NETWORK_OPT_IN_ENV]) {
      throw new Error(
        `Cache miss for ${label} (${cachePath}) would require calling the live JPL Horizons API, ` +
          `but ${NETWORK_OPT_IN_ENV} isn't set. Re-run with ${NETWORK_OPT_IN_ENV}=1 to confirm you want to hit the API.`,
      );
    }
    const response = await fetch(buildUrl(command, center));
    if (!response.ok) {
      throw new Error(`Horizons query failed for ${label}: ${response.status} ${response.statusText}`);
    }
    const body = await response.json();
    if (typeof body.result !== 'string') {
      throw new Error(`Horizons query for ${label} returned no result: ${JSON.stringify(body).slice(0, 500)}`);
    }
    writeFileSync(cachePath, JSON.stringify(body));
    resultText = body.result;
    await sleep(REQUEST_DELAY_MS);
  }

  return parseElementsRow(resultText);
}

/** Fetches one of the 20 curated "major" moons' elements — thin wrapper over `fetchElementsForBody` so build-moons.ts's MoonSpec-based call sites don't need to change. */
export async function fetchMoonElements(spec: MoonSpec): Promise<OrbitalElements> {
  return fetchElementsForBody(spec.id, spec.name, spec.horizonsCommand, spec.horizonsCenter);
}
