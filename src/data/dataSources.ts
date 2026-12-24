/**
 * The external data the census is built from, shown at the foot of the Statistics page. The
 * population-estimate anchors aren't listed here: each completeness bucket carries its own `source`
 * in statistics.json (COMPLETENESS in data-pipeline/build-statistics.ts). See SOURCES.md at the
 * repository root for the full list.
 */
export interface DataSource {
  /** What the source supplies. */
  label: string;
  citation: string;
  url?: string;
}

export const CATALOGUE_SOURCES: DataSource[] = [
  {
    label: 'Asteroid orbits, sizes, albedos and spectral types',
    citation: 'JPL Small-Body Database query API',
    url: 'https://ssd-api.jpl.nasa.gov/sbdb_query.api',
  },
  { label: 'Moon orbits', citation: 'JPL Horizons', url: 'https://ssd.jpl.nasa.gov/horizons/' },
  { label: 'Satellite mean elements', citation: 'JPL Solar System Dynamics', url: 'https://ssd.jpl.nasa.gov/sats/elem/' },
  { label: 'Satellite physical parameters', citation: 'JPL Solar System Dynamics', url: 'https://ssd.jpl.nasa.gov/sats/phys_par/' },
  { label: 'Planet orbits', citation: 'Standish, JPL, “Keplerian Elements for Approximate Positions of the Major Planets”' },
];

export const MODEL_SOURCES: DataSource[] = [
  { label: 'Asteroid porosity against size', citation: 'Carry (2012), “Density of asteroids”' },
  { label: 'Main-belt spectral-type mix', citation: 'DeMeo & Carry (2014), “The taxonomic distribution of asteroids”' },
  { label: 'Jupiter Trojan spectral types', citation: 'Emery et al. (2011); Grav et al. (2012)' },
  { label: 'Centaur and Kuiper Belt colours', citation: 'Tegler & Romanishin, and later work' },
];
