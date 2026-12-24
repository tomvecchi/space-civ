import type { HabitatType } from './habitatCatalog';

/**
 * The Habitats page's longer account of each type — what it is and the design choices that make it
 * look the way it does. A plain-language digest of notes/types.md, which stays the source of truth:
 * where a figure here and that file disagree, the notes (and the code they describe) win.
 *
 * Keyed on every type but 'undeveloped', which is the absence of a design rather than one, so a new
 * type can't be added to the catalogue without the page's type-check asking for its text.
 */
export const HABITAT_EXPLAINER: Record<Exclude<HabitatType, 'undeveloped'>, string[]> = {
  dumbbell: [
    'Multiple pressurised spheres revolving around a common hub on tethers. Each one has landscaped decks spaced 100 m apart. A circumferential ring-road allows residents to cross between spheres without ascending into the zero-g region at the hub.',
    'A sphere is the shape with the smallest surface area for a given volume, so this habitat type requires the least shielding mass proportionately. However, the required tether mass grows exponentially with radius.',
  ],
  stanfordTorus: [
    'The classic revolving ring-shaped colony as depicted in NASA\'s 1975 study. The hub features an angled reflector which illuminates the ring\'s landscape.',
  ],
  bernalSphere: [
    'A spinning sphere with a band of habitable land running along its equator. One pole is transparent and features a reflector to bring sunlight into the inhabited area, along with a series of smaller rings used for agriculture.',
  ],
  oneillClassic: [
    'A revolving cylinder, divided into alternating strips of land area and windows. Angled reflectors on the outside bring sunlight into the habitat. O\'Neill cylinders are always built in multi-cylinder formations for stability.',
  ],
  kalpana: [
    'A single short cylinder. Unlike the O\'Neill cylinder, its squat aspect ratio (length of 1.3*radius) is stable without requiring a counter-rotating partner. Some colonies feature an external reflector, while others are artificially lit.',
  ],
  hempsell: [
    'Mark Hempsell\'s refinement of the Kalpana with an internal ceiling. The lower ceiling height reduces the mass of endwalls and atmosphere needed, allowing it to remain stable at a longer aspect ratio (length of 1.6*radius).',
  ],
  diskworld: [
    'Solid spinning disk, its surface divided into concentric terraces- like a filled-in Stanford torus. Levels closer to the hub have lower gravity.',
  ],
  robinsonTerrarium: [
    'A hollowed-out, spun-up asteroid as described in Kim Stanley Robinson\'s 2312. Size is set by the mechanical strength of raw asteroidal rock. This type of habitat requires a fully-solid asteroid, which are relatively rare.',
  ],
  bishopRing: [
    'Forrest Bishop\'s open ring: 1,000 km in radius and 500 km wide, 3.1 million km², about 0.6% of Earth\'s surface.',
    'Carbon nanotube is the only material strong enough for a megastructure of this size. It has no ceiling, relying on spin gravity to hold down its atmosphere. Since it is oriented edge-on to the sun, an artificial light source at the hub illuminates the landscape.',
  ],
  mckendreeCylinder: [
    'Tom McKendree\'s nanotube cylinders: 460 km in radius and ten times as long, built in counter-rotating pairs. Essentially a stretched Bishop ring.',
  ],
  virgaSphere: [
    'From Karl Schroeder\'s Virga: an air-filled nanotube balloon 5,000 km across, filled with clusters of floating cities around artificial suns.',
  ],
  millennialSphere: [
    'From Marshall Savage\'s The Millennial Project: an air-filled sphere housing zero-g cities, buildings, and gardens. The overall population is limited by heat rejection, which scales with surface area. This is why larger spheres are forced to have a lower population density. Even so, the 3D geometry of a zero-g habitat makes it possible to fit a very large number of colonists within a small physical space.',
  ],
  tentedCraters: [
    'From Marshall Savage\'s The Millennial Project: an asteroid whose craters have been roofed over and terraformed into a lush microgravity landscape.',
  ],
  tentedAsteroid: [
    'An entire asteroid enclosed in tenting, and its surface terraformed into a habitable environment.',
  ],
  asteroidCaves: [
    'Rubble pile asteroids can be up to half empty space by volume. These caverns can be sealed and transformed into a habitable environment, which gets all the radiation shielding it needs from the surrounding kilometres of rock. The cavern walls are a terraformed zero-g landscape.',
  ],
  modular: [
    'An ISS-like space station built from Skylab-sized modules.',
  ],
  solarDatacenter: [
    'An asteroid converted into a solar-powered computing complex, with a square of solar panels and a spine of radiators in the shaded area at the back. The actual computing hardware is tiny in comparison, fitting into four small boxes near the centre.',
  ],
  beamedEnergyComplex: [
    'A square of solar panels feeding a powerful laser emitter. Beams from these are used to power ships and more-distant colonies.',
  ],
  miningComplex: [
    'An asteroid in the process of disassembly by automated mining machines. Mass drivers launch packages of asteroidal material to customers elsewhere in the solar system. Solid asteroids are worked in terraced pits (like a terrestrial open-cut mine) while rubble piles instead have bubbles over the mining excavations, to keep the debris in.',
  ],
  miningRemains: [
    'A pile of rubble left over from an asteroid that has been completely mined out.',
  ],
  moonBrain: [
    'A moon-sized supercomputer, based on Bradbury\'s Jupiter brains and Sandberg\'s physics of computation. Home to vast numbers of AI and uploaded human minds. Overall computing power is limited by heat rejection, so the moon brain is equipped with liquid metal fountains which shed its heat into space. At a distance of 0.1 AU, the incoming sunlight provides sufficient power.',
  ],
  dysonStatite: [
    'Robert Forward\'s statite: a solar sail lightweight enough to hover above the surface of the sun by using photon pressure to counter gravity. Statites are made from graphene at about 1000 atoms thick.',
  ],
};
