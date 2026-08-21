/**
 * The "major moons" this app renders — round (or, for Phobos/Deimos, well-characterized triaxial)
 * satellites of the planets that have them, picked by the same "well-established, individually
 * distinguishable" criterion used elsewhere (e.g. the minor-planet dataset's brightness cutoff):
 * skips the dozens of tiny irregular/recently-discovered moons every gas giant also has, which
 * would need their own LOD/visibility system to render sanely and add little at this scale.
 *
 * Horizons body IDs follow the standard JPL numbering (301=Moon, 4xx=Mars system, 5xx=Jupiter
 * system, 6xx=Saturn system, 7xx=Uranus system, 8xx=Neptune system).
 */

export type MoonShape =
  | { type: 'sphere'; radiusKm: number }
  /** Semi-axes [a, b, c] km — only Phobos/Deimos are triaxial enough here to bother modeling. */
  | { type: 'spheroid'; dimensionsKm: [number, number, number] };

export interface MoonSpec {
  id: string;
  name: string;
  parentId: string;
  /** Horizons COMMAND value for this satellite. */
  horizonsCommand: string;
  /** Horizons CENTER value — the parent planet's body center (not barycenter). */
  horizonsCenter: string;
  shape: MoonShape;
}

// Physical dimensions are well-established published constants (IAU/JPL fact sheets), not derived
// from anything fetched — only the orbital elements below need a live ephemeris query (see
// fetch-horizons-moons.ts), since those are what actually require real orbital-dynamics data.
export const MOON_SPECS: MoonSpec[] = [
  { id: 'moon-luna', name: 'Moon', parentId: 'earth', horizonsCommand: '301', horizonsCenter: '@399', shape: { type: 'sphere', radiusKm: 1737.4 } },

  { id: 'moon-phobos', name: 'Phobos', parentId: 'mars', horizonsCommand: '401', horizonsCenter: '@499', shape: { type: 'spheroid', dimensionsKm: [13.4, 11.2, 9.2] } },
  { id: 'moon-deimos', name: 'Deimos', parentId: 'mars', horizonsCommand: '402', horizonsCenter: '@499', shape: { type: 'spheroid', dimensionsKm: [7.5, 6.1, 5.2] } },

  { id: 'moon-io', name: 'Io', parentId: 'jupiter', horizonsCommand: '501', horizonsCenter: '@599', shape: { type: 'sphere', radiusKm: 1821.6 } },
  { id: 'moon-europa', name: 'Europa', parentId: 'jupiter', horizonsCommand: '502', horizonsCenter: '@599', shape: { type: 'sphere', radiusKm: 1560.8 } },
  { id: 'moon-ganymede', name: 'Ganymede', parentId: 'jupiter', horizonsCommand: '503', horizonsCenter: '@599', shape: { type: 'sphere', radiusKm: 2634.1 } },
  { id: 'moon-callisto', name: 'Callisto', parentId: 'jupiter', horizonsCommand: '504', horizonsCenter: '@599', shape: { type: 'sphere', radiusKm: 2410.3 } },

  { id: 'moon-mimas', name: 'Mimas', parentId: 'saturn', horizonsCommand: '601', horizonsCenter: '@699', shape: { type: 'sphere', radiusKm: 198.2 } },
  { id: 'moon-enceladus', name: 'Enceladus', parentId: 'saturn', horizonsCommand: '602', horizonsCenter: '@699', shape: { type: 'sphere', radiusKm: 252.1 } },
  { id: 'moon-tethys', name: 'Tethys', parentId: 'saturn', horizonsCommand: '603', horizonsCenter: '@699', shape: { type: 'sphere', radiusKm: 531.1 } },
  { id: 'moon-dione', name: 'Dione', parentId: 'saturn', horizonsCommand: '604', horizonsCenter: '@699', shape: { type: 'sphere', radiusKm: 561.4 } },
  { id: 'moon-rhea', name: 'Rhea', parentId: 'saturn', horizonsCommand: '605', horizonsCenter: '@699', shape: { type: 'sphere', radiusKm: 763.8 } },
  { id: 'moon-titan', name: 'Titan', parentId: 'saturn', horizonsCommand: '606', horizonsCenter: '@699', shape: { type: 'sphere', radiusKm: 2574.7 } },
  { id: 'moon-iapetus', name: 'Iapetus', parentId: 'saturn', horizonsCommand: '608', horizonsCenter: '@699', shape: { type: 'sphere', radiusKm: 734.5 } },

  { id: 'moon-miranda', name: 'Miranda', parentId: 'uranus', horizonsCommand: '705', horizonsCenter: '@799', shape: { type: 'sphere', radiusKm: 235.8 } },
  { id: 'moon-ariel', name: 'Ariel', parentId: 'uranus', horizonsCommand: '701', horizonsCenter: '@799', shape: { type: 'sphere', radiusKm: 578.9 } },
  { id: 'moon-umbriel', name: 'Umbriel', parentId: 'uranus', horizonsCommand: '702', horizonsCenter: '@799', shape: { type: 'sphere', radiusKm: 584.7 } },
  { id: 'moon-titania', name: 'Titania', parentId: 'uranus', horizonsCommand: '703', horizonsCenter: '@799', shape: { type: 'sphere', radiusKm: 788.9 } },
  { id: 'moon-oberon', name: 'Oberon', parentId: 'uranus', horizonsCommand: '704', horizonsCenter: '@799', shape: { type: 'sphere', radiusKm: 761.4 } },

  { id: 'moon-triton', name: 'Triton', parentId: 'neptune', horizonsCommand: '801', horizonsCenter: '@899', shape: { type: 'sphere', radiusKm: 1353.4 } },
];
