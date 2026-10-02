export interface SettledWorld {
  population: number;
  note?: string;
}

export const SETTLED_WORLDS: Record<string, SettledWorld> = {
  // --- Planets ---------------------------------------------------------------
  mercury: { population: 2e9, note: "Domed craters, underground warrens, and mobile cities that permanently follow the terminator line." },
  venus: { population: 1.9e10, note: "Cities, arcologies and wilderness areas across the terraformed surface." },
  earth: { population: 3.1e10, note: "Earth has undergone significant climate change, but the planet's ecosystems have since been restored or relocated. Roughly 10 billion people inhabit legacy towns and cities, little changed since a thousand years ago. The remaining 20 billion live in thousands of arcologies scattered across the deserts, poles and oceans- each a self-sufficient colony, preserving the planet's restored wilderness." },
  mars: { population: 6e9, note: "Mars has been terraformed, but remains profoundly unlike Earth: the lowlands host oceans, forests, and large cities, while the highlands such as the Tharsis plateau remain a cold, near-airless desert resembling the planet's original state." },
  jupiter: { population: 0, note: "Jupiter's extreme gravity makes it uninhabitable for biologicals, though the planet's atmosphere is home to a number of gas mines, datacenters, and uncrewed research platforms." },
  saturn: { population: 1.040958e12, note: "Millions of kilometer-wide bubble habitats float in Saturn's atmosphere at the 1-bar layer. Its huge surface area, 85 times larger than Earth's, accounts for the high population." },
  uranus: { population: 2.064e11, note: "Floating bubble habitats exploit the Earth-like gravity and pressure found in Uranus' upper atmosphere." },
  neptune: { population: 3.012e10, note: "Neptune's smaller size and remoteness gives it a lower atmospheric population than the other inhabited gas giants." },

  // --- Major moons -----------------------------------------------------------
  'moon-luna': { population: 2.7e9, note: "Humanity's first off-planet foothold, now a low-gravity terraformed paradise." },
  'moon-phobos': { population: 8.1e6, note: "Anchor of Mars' first space elevator." },
  'moon-deimos': { population: 3.9e6, note: "Heavily mined during the early space age for its rich stocks of organics and volatiles." },
  'moon-io': { population: 1e5, note: "Geologically active and exposed to Jupiter's intense radiation belt, only a small number of researchers and colonists dare to make their home on this rocky moon." },
  'moon-europa': { population: 1.1e10, note: "Both the surface and the oceans host large populations of engineered humans, dolphins, and other species." },
  'moon-ganymede': { population: 4.9e8, note: "Jupiter's radiation belt forces colonies to be built underground." },
  'moon-callisto': { population: 3e9, note: "Callisto is the largest tented object in the solar system, located safely outside the Jovian radiation belt." },
  'moon-mimas': { population: 7e7, note: "Numerous tented craters and low-gravity arcologies." },
  'moon-enceladus': { population: 1.39234e9, note: "Similar to Europa, both the surface and sub-crust oceans are inhabited." },
  'moon-tethys': { population: 2.023e9, note: "Equatorial chasms are now a tented ecosystem, home to enormous kilometer-high engineered forests." },
  'moon-dione': { population: 2.5e9, note: "Many tented craters and industrial installations." },
  'moon-rhea': { population: 2.7e9, note: "An unremarkable moon, used as a source of volatiles for Martian and Lunar terraforming." },
  'moon-titan': { population: 5e9, note: "Titan's unique environment makes it a popular tourist destination." },
  'moon-iapetus': { population: 1.86e8, note: "The equatorial ridge has been converted into a vast arcology-city grown using engineered coral." },
  'moon-miranda': { population: 3.034e8, note: "Cliff-diving is a popular sport on this unique tented moon." },
  'moon-ariel': { population: 1.45e9, note: "A fairly generic outer-system moon known for its entertainment industry." },
  'moon-umbriel': { population: 2.09e9, note: "Low-gravity, sub-zero ecosystems beneath a tented surface." },
  'moon-titania': { population: 1.72e9, note: "Crater-arcologies scattered across the surface." },
  'moon-oberon': { population: 1.08e7, note: "Preserved in a near-pristine state." },
  'moon-triton': { population: 3.840e9, note: "Densely populated with numerous tented craters, arcologies, and underground cities. A popular tourist destination." },
};

/** The authored entry for a body, or undefined if it has none or is recorded as unsettled. */
/**
 * The worlds whose population lives *in an atmosphere* rather than on a surface — floating bubble
 * habitats at the 1-bar layer, not domes or arcologies. The statistics page reports them as their own
 * category, because averaging them in with the rocky worlds is actively misleading: Saturn alone holds
 * 1.04 T residents against the 60 B living on every rocky planet and major moon combined, so
 * "Planets & moons" was a number about Saturn wearing everything else as a rounding error.
 *
 * All four giants, Jupiter included, even though Jupiter's population is zero — the category is a
 * statement about *how a world is settled*, and Jupiter has no surface to stand on either. Keeping it
 * here means that if it is ever given a population (its note already describes gas mines and
 * datacenters) the number lands in the right bucket without anyone remembering to move it.
 */
export const ATMOSPHERIC_WORLD_IDS: ReadonlySet<string> = new Set(['jupiter', 'saturn', 'uranus', 'neptune']);

export function settledWorldFor(id: string): SettledWorld | undefined {
  const world = SETTLED_WORLDS[id];
  return world && world.population > 0 ? world : undefined;
}
