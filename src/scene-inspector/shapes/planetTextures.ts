import * as THREE from 'three';
import arielUrl from '../../assets/planetTextures/ariel.jpg';
import callistoUrl from '../../assets/planetTextures/callisto.jpg';
import dioneUrl from '../../assets/planetTextures/dione.jpg';
import earthUrl from '../../assets/planetTextures/earth.jpg';
// The source map is 15,960 × 7,980 — 500 MB on the GPU, near every card's size limit — so this is a
// 4,096-wide copy of it (Lanczos); the original stays alongside, unimported.
import enceladusUrl from '../../assets/planetTextures/enceladus-4k.jpg';
import europaUrl from '../../assets/planetTextures/europa.jpg';
import ganymedeUrl from '../../assets/planetTextures/ganymede.jpg';
import iapetusUrl from '../../assets/planetTextures/iapetus.jpg';
import ioUrl from '../../assets/planetTextures/io.jpg';
import jupiterUrl from '../../assets/planetTextures/jupiter.jpg';
import marsUrl from '../../assets/planetTextures/mars.jpg';
import mercuryUrl from '../../assets/planetTextures/mercury.png';
import mimasUrl from '../../assets/planetTextures/mimas.jpg';
import mirandaUrl from '../../assets/planetTextures/miranda.jpg';
import moonUrl from '../../assets/planetTextures/moon.png';
import neptuneUrl from '../../assets/planetTextures/neptune.jpg';
import oberonUrl from '../../assets/planetTextures/oberon.jpg';
import rheaUrl from '../../assets/planetTextures/rhea.jpg';
import saturnUrl from '../../assets/planetTextures/saturn.jpg';
import tethysUrl from '../../assets/planetTextures/tethys.jpg';
import titanUrl from '../../assets/planetTextures/titan.jpg';
import titaniaUrl from '../../assets/planetTextures/titania.jpg';
import tritonUrl from '../../assets/planetTextures/triton.jpg';
import umbrielUrl from '../../assets/planetTextures/umbriel.jpg';
import uranusUrl from '../../assets/planetTextures/uranus.jpg';
import venusUrl from '../../assets/planetTextures/venus.jpg';

/**
 * Surface maps for the bodies that have one, by object id — equirectangular, north up, as
 * SphereGeometry's UVs expect. They show the settled solar system, not today's: Venus and the Moon
 * terraformed (see settledWorlds.ts).
 *
 * The outer moons' maps are public-domain NASA/JPL/USGS mosaics from Wikimedia Commons — sources in
 * src/assets/planetTextures/SOURCES.md. Voyager 2 only saw the southern hemispheres of the Uranian moons
 * and Triton, so the rest of each is that map's own mean colour, feathered into the imaged edge, rather
 * than the black the mosaics leave there. Titan's is its surface in the near infrared, which its haze
 * (worldDressing.ts) all but hides in visible light.
 *
 * A body wearing one, or an atmosphere (worldDressing.ts), is drawn on a finer sphere than a plain one
 * (FINE_SPHERE_SEGMENTS): a coarse sphere's facets sag below their corners by more than a gas giant's
 * whole visible atmosphere, which is drawn against a perfect one.
 */
const TEXTURE_URLS: Record<string, string> = {
  mercury: mercuryUrl,
  venus: venusUrl,
  earth: earthUrl,
  mars: marsUrl,
  jupiter: jupiterUrl,
  saturn: saturnUrl,
  uranus: uranusUrl,
  neptune: neptuneUrl,
  'moon-luna': moonUrl,
  'moon-io': ioUrl,
  'moon-ganymede': ganymedeUrl,
  'moon-callisto': callistoUrl,
  'moon-europa': europaUrl,
  'moon-mimas': mimasUrl,
  'moon-enceladus': enceladusUrl,
  'moon-tethys': tethysUrl,
  'moon-dione': dioneUrl,
  'moon-rhea': rheaUrl,
  'moon-titan': titanUrl,
  'moon-iapetus': iapetusUrl,
  'moon-miranda': mirandaUrl,
  'moon-ariel': arielUrl,
  'moon-umbriel': umbrielUrl,
  'moon-titania': titaniaUrl,
  'moon-oberon': oberonUrl,
  'moon-triton': tritonUrl,
};

/** Segments round a textured or dressed body's sphere: sagging 0.03% of its radius between corners, under a tenth of Jupiter's visible atmosphere. */
export const FINE_SPHERE_SEGMENTS = 128;

/**
 * Loaded once each and kept: a texture is shared by every mesh built for its body, so it outlives
 * them — the inspector disposes a body's geometry and material when it moves on, never its map.
 */
const loaded = new Map<string, THREE.Texture>();

/**
 * The surface map for the body with this id, or undefined if it has none. Loads asynchronously; the
 * texture can be put on a material straight away and fills in when the image arrives. Undefined outside
 * a browser, where there's nothing to load an image with.
 */
export function planetTexture(id: string): THREE.Texture | undefined {
  const url = TEXTURE_URLS[id];
  if (url === undefined || typeof document === 'undefined') return undefined;
  let texture = loaded.get(id);
  if (!texture) {
    texture = new THREE.TextureLoader().load(url, undefined, undefined, (error) => console.error(`Failed to load the ${id} texture:`, error));
    texture.colorSpace = THREE.SRGBColorSpace;
    // Clamped to what the GPU supports; it's what keeps the map sharp toward the limb.
    texture.anisotropy = 8;
    loaded.set(id, texture);
  }
  return texture;
}
