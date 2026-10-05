import * as THREE from 'three';
import { spectralTypeAppearance } from '../../../data/spectralTypeColor';

/**
 * The host rock, for the habitats that *are* their host (a Robinson terrarium, a mining complex): its
 * own generated shape arrives later (see HabitatModel.setHostShape), so a model starts with
 * `placeholderRock` and swaps the real one in.
 */

/** The rock's surface, coloured by its spectral type — as its natural view colours it. */
export function rockAppearance(spectralType: string): { color: number; roughness: number; metalness: number } {
  const appearance = spectralTypeAppearance(spectralType);
  return { color: appearance.color, roughness: appearance.roughness, metalness: appearance.metalness };
}

/** A plain unit sphere, standing in for the host's shape until it's generated. */
export function placeholderRock(): THREE.BufferGeometry {
  return new THREE.IcosahedronGeometry(1, 4);
}
