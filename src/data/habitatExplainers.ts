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
    'Two to ten pressurised spheres swung around a common hub on tethers, in a "bolo" or "asterisk" arrangement. A sphere encloses the most volume for the least skin, so it needs the least radiation shielding per cubic metre — which makes this the one spin-gravity design that still works on a small host rock, where every other rotating type is gated out.',
    'Each sphere is stacked with floors 100 m apart, an arcology\'s storeys rather than open landscape, and a ring road can link the spheres along the 1 g line so nobody has to cross the weightless hub. The tether is what sets the overall size: it can be tapered past its material\'s limit, space-elevator style, but its mass grows exponentially with reach, so the spheres self-limit rather than hitting a wall. At ten sphere-radii out, gravity across a sphere varies only between 1.0 and 0.8 g.',
  ],
  stanfordTorus: [
    'The classic space colony from NASA\'s 1975 study: a ring spun for 1 g at its rim, with three to seven spokes running in to a weightless central hub where ships dock. The tube is about a tenth of the ring\'s diameter across.',
    'Rather than the original round tube with a deck slung through its middle, the cross-section here is a glass arch over a shallow valley — level across the 1 g floor, curving up at the edges to meet the glazing. That keeps lakes and the river on the level ground and drops the enclosed void underneath, saving about a fifth of the shielding. Tori are small enough that they usually settle at city density.',
  ],
  bernalSphere: [
    'A single spinning sphere with its land wrapped around the equator. Spin gravity falls off toward the poles, so the land stops at 38° either side — where gravity has dropped to about 0.8 g, the same floor the stacked cylinders keep to — and on the sunward side the window ring begins beyond it.',
    'Because the valley tilts up toward its rims, it can\'t hold standing water; one river runs straight round the equator along the valley floor instead of any lakes. Rings of farming tori hang above and below the poles, keeping agriculture out of the living space.',
  ],
  oneillClassic: [
    'Gerard O\'Neill\'s cylinder, about four times as long as it is wide, and always built in counter-rotating pairs so that their spins cancel and the pair can be steered without fighting gyroscopic precession. Larger complexes of four, six or eight cylinders exist but are rarer.',
    'The interior alternates strips of land with strips of window, and huge angled mirrors outside fold sunlight in through the glass — so only half the 1 g surface is ground, and the floor stays single: a deck hung inward would shade the one beneath it. The result tends toward a mix of town and countryside rather than a dense city.',
  ],
  kalpana: [
    'A single short cylinder, only 1.3 times as long as its radius. Spinning a body about its shortest axis is stable on its own, so unlike an O\'Neill it needs no twin to cancel precession. There are no windows: the entire 1 g surface is land, lit artificially, with a sun mirror for the innermost level on all but the deepest stacks.',
    'That makes it the cleanest case for multiple levels. Extra floors hang inward of the 1 g surface down to the 0.8 g line, each separately pressurised, with ceiling heights drawn anywhere from 100 m (real storeys) to 1 km (a landscape with its own sky). Shielding is paid for once, on the outside, so every extra floor costs only its own structure — three to four times cheaper than extending the outer surface.',
  ],
  hempsell: [
    'Mark Hempsell\'s refinement of the Kalpana: the same windowless single cylinder, but with a transparent ceiling hung no more than 1 km (or a quarter of the radius) above the ground. Enclosing only that shallow layer cuts the mass of air and end-cap needed, and the reduced inertia lets it stay stable at a longer 1.6 radii.',
    'It stacks levels exactly as a Kalpana does and is the most common multi-level habitat on the map. The quarter-radius cap on its ceiling keeps the open core at least three-quarters of the radius across, so even a small one has a real view up the axis rather than a pinhole skylight.',
  ],
  diskworld: [
    'A Stanford torus filled in: a solid spinning disk, its surface divided into concentric terraces. Spin gravity falls toward the hub, so each band lives at a different weight — full gravity at the rim, near-weightlessness at the centre.',
    'Those levels partition one surface rather than stacking floors on top of each other; they\'re spaced 50 m or a tenth of the radius apart, whichever is smaller, so a large disk can have far more than ten. The whole face of the disk needs shielding, which is what makes it heavy for its area.',
  ],
  robinsonTerrarium: [
    'From Kim Stanley Robinson\'s 2312: rather than building a habitat out of an asteroid, hollow one out. A cylindrical cavern half the body\'s diameter is excavated along its axis, and the whole rock is spun up as fast as it can mechanically take.',
    'The surrounding rock is the shielding, for free. The catch is that it only works on a solid body — most asteroids are loose rubble piles that would fly apart at any useful spin — so terraria are rare. Window wells bored through the rock bring light into the cavern.',
  ],
  bishopRing: [
    'Forrest Bishop\'s open ring: 1,000 km in radius and 500 km wide, spinning once every 33 minutes for 1 g, built from carbon nanotube — no asteroid-derived material is strong enough. Its land is 3.1 million km², about 0.6% of Earth\'s surface.',
    'It has no roof. Walls along each edge hold in an atmosphere whose own weight — about ten tonnes per square metre — is as thick a radiation shield as any other habitat buys in rock, so the mass that would have been dead shielding is breathable air instead. Lying flat to the Sun its land never sees real daylight, so an artificial sun at the centre lights it. Some rings also hang sealed decks beneath the open surface.',
  ],
  mckendreeCylinder: [
    'Tom McKendree\'s nanotube cylinders: 460 km in radius and ten times as long, built in end-to-end pairs that counter-rotate so the pair carries no net spin. In effect a Bishop ring stretched along its axis.',
    'Like the ring it is open on the inside, its air the only shield, with the whole lateral wall as land and an end wall at each end. Ground that faces the axis all the way round can never see the real Sun, so a linear sun runs down the shared axis. Some stack sealed decks beneath the open surface at generous 1–5 km ceilings.',
  ],
  virgaSphere: [
    'From Karl Schroeder\'s Virga novels: a nanotube balloon 5,000 km across, filled with breathable air at no gravity at all, lit from inside by a central fusion sun and a dozen lesser ones scattered through the volume.',
    'Surprisingly, its skin isn\'t what limits its size — the air is. Past about 25 km of radius the atmosphere outweighs any shielding, and here it outweighs it a hundredfold, which is why these are sited out at 40 AU where ice is plentiful. People live in web cities, each a 20 km hub of cable orb-webs hung with buildings, clustered around the lesser suns.',
  ],
  millennialSphere: [
    'From Marshall Savage\'s The Millennial Project: a sphere that doesn\'t spin at all. Shielding of rock or water covers the outside; inside is a shirtsleeve, weightless environment. Zero-g habitats need around a tenth of the mass per resident that spin gravity does.',
    'The interior is packed with 13 smaller spheres, each subdivided the same way again — a fractal arrangement whose cells double as pressure boundaries, which cuts the wall mass and means one puncture can\'t empty the whole thing. The real limit is heat rather than room: a sphere can only radiate so much from its surface, so crowded ones carry a radiator belt round the equator, and power comes from solar wings at the poles (or a fusion plant beyond 5 AU).',
  ],
  tentedCraters: [
    'Savage again: an asteroid left mostly as it is, but with its craters roofed over by transparent tents anchored round their rims, and the floors beneath terraformed into low-gravity gardens and towns. About a fifth of the surface is enclosed.',
    'Landing pads, solar arrays and other infrastructure sit on the bare rock between the tents. It needs a body of at least 20 km to have a crater field worth roofing, and anything over 100 km is too large to convert into anything else, so it becomes either this or a tented asteroid. Settlement is sparse, in the low hundreds per square kilometre.',
  ],
  tentedAsteroid: [
    'The whole body enclosed in one membrane: a geodesic envelope of flat panels standing a few percent of the radius clear of the ground, with a cable along every seam, and the entire surface beneath terraformed.',
    'It\'s asteroid caves turned inside out — caves seal the voids inside a rubble pile, a tent seals its outside — so it needs no spin and no particular construction budget, and works on hosts down to 0.2 km. Small bodies rarely choose it, since a tent only gets you the surface where a sphere built from the same rock gets far more room; but on the largest bodies, too big to spin and too compacted to hollow, it\'s the only option left.',
  ],
  asteroidCaves: [
    'Rubble-pile asteroids can be up to half empty space — loose boulders with gaps between them. Seal and pressurise those gaps and you have a ready-made set of caverns: a weightless habitat with the asteroid\'s own bulk as its shielding.',
    'Inside, the cavern walls are terraformed into fields, woods and towns, though with no rivers or lakes since there\'s no "down" for water to flow. Small artificial suns float in the widest gaps, one per cavern, and up to four glazed window wells are bored through the rock from the surface. Like a Millennial sphere, it\'s limited by usable volume or waste heat, whichever binds first.',
  ],
  modular: [
    'What gets built on a host too small for a Millennial sphere worth the name — rocks of roughly 20–80 m. Instead of one big pressure vessel, it\'s an ISS-like station of identical modules, 8 m across and 16 m long, about Skylab\'s size, joined through spherical nodes on a cubic lattice. About one module in seven is a glowing green greenhouse.',
    'With 150 m³ of pressurised volume per person, a spacecraft\'s allowance, stations hold from a dozen to a few hundred residents. A truss across the top carries radiator wings held edge-on to the Sun, and solar wings (or, far out, a fusion reactor on a boom) supply 5 kW per resident.',
  ],
  solarDatacenter: [
    'An asteroid converted into a solar-powered computing complex, running the hardware that far-future AI and uploaded human minds live on. Nobody lives here in the ordinary sense, so it counts no residents.',
    'It looks like a vast square of solar cells facing the Sun, with a spine of radiators running out the back — shaded behind the array and held edge-on to the Sun, so it sheds the heat of computation without absorbing sunlight. Built only from silicon-rich rocks under a kilometre, in near-Earth and main-belt orbits.',
  ],
  beamedEnergyComplex: [
    'Power infrastructure rather than a home: a solar array like a datacenter\'s, but instead of computing with the energy it sends it on, via a laser emitter on its back that resembles a phased-array antenna.',
    'The beams supply other colonies and push lightsail spacecraft. Like the datacenters these are built from small silicon-rich rocks in the inner system — unglamorous utilities that don\'t compete with habitats for the prime large bodies.',
  ],
  miningComplex: [
    'An asteroid being taken apart, its resources shipped off to the colonies being built elsewhere. The surface is dotted with industrial plants — clusters of cylindrical tanks like an oil terminal, solar arrays for power and radiator panels glowing red-hot — and mass drivers: long straight rails on guy wires, flinging cargo off into space.',
    'How the rock is dug depends on what it\'s made of. A solid body is worked in terraced open-cut pits. A rubble pile, which is nearly every asteroid this size, has no cohesion to hold a pit wall and would scatter loose regolith with every scoop, so its workings are smooth bowls enclosed under tents that keep the dust in.',
  ],
  miningRemains: [
    'What\'s left when the mining is finished: a small drifting cloud of rubble, the dregs of a body that has been entirely taken apart.',
    'Unlike an undeveloped asteroid, this one was once worked and is now spent. In the inner system, fragments too small to build anything on usually end up as remains like these rather than staying pristine.',
  ],
  moonBrain: [
    'A moon rebuilt as a computer, after Bradbury\'s Jupiter brains and Sandberg\'s physics of computation. Sized by its name — the Moon\'s radius, 1,737 km — it comes out within 10% of the Moon\'s real mass. Nothing lives here except whatever runs on it.',
    'A computer turns all its power into heat, so throughput is capped by what it can radiate. Most of that heat leaves through 60 arcing sheets of molten-metal droplets, thrown up from twelve fountains and caught again downrange, radiating 16 times as much per square metre as the skin. The light-crossing time of 11.6 ms argues against building larger, and the brains sit at 0.1 AU, just close enough for sunlight to match everything they radiate.',
  ],
  dysonStatite: [
    'Robert Forward\'s statite: a sail so light that sunlight\'s push exactly cancels the Sun\'s pull, so it hovers in place rather than orbiting — and can hang over the Sun\'s poles, where no orbit can go. Because both forces fall off with the square of distance, the balance holds anywhere at the same 0.77 g/m².',
    'The sails are black graphene, about a thousand atoms thick — the strongest and most heat-resistant material known, and by coincidence just opaque at exactly the thickness that makes it hover. What limits them is how fast the film evaporates in the heat, which keeps them outside 0.053 AU. Two arrays of 1,050 sails, each 200 km across, hang over the poles as the very beginning of a Dyson swarm.',
  ],
};
