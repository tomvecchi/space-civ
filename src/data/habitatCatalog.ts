/**
 * The catalogue of what a minor planet can become — the type list from notes/types.md, plus the
 * per-type constants the distribution generator (proceduralHabitat.ts) and the sizing math
 * (habitatSizing.ts) both read. Nothing here depends on a particular asteroid; this is the static
 * table, and everything object-specific is derived from it elsewhere.
 */

export type HabitatType =
  // Rotating (spin gravity)
  | 'dumbbell'
  | 'stanfordTorus'
  | 'bernalSphere'
  | 'oneillClassic'
  | 'kalpana'
  | 'hempsell'
  | 'diskworld'
  | 'robinsonTerrarium'
  // Rotating megastructures — exotic-material, hand-authored only (see SYNTHETIC_ONLY_TYPES)
  | 'bishopRing'
  | 'mckendreeCylinder'
  // Zero-g
  | 'virgaSphere'
  | 'millennialSphere'
  | 'tentedCraters'
  | 'tentedAsteroid'
  | 'asteroidCaves'
  | 'modular'
  // Uninhabited
  | 'solarDatacenter'
  | 'beamedEnergyComplex'
  | 'miningComplex'
  | 'miningRemains'
  // A megastructure, but not a habitat: computronium rather than people (see ComputroniumDesign)
  | 'moonBrain'
  // Hovering solar sails rather than orbiting anything at all (see StatiteDesign)
  | 'dysonStatite'
  | 'undeveloped';

/**
 * The three vocations Layer 2 of notes/distribution.md rolls between: what the object is *for*,
 * decided before any specific geometry is. 'undeveloped' is not a vocation — it's decided earlier,
 * in Layer 0, and never reaches this step.
 */
export type HabitatVocation = 'habitat' | 'industrial' | 'mining';

/**
 * Within 'habitat', the two families notes/distribution.md holds at a roughly even split. This is
 * the deliberate setting decision that overrides the mass economics (zero-g wins by 10–12× on
 * population-per-tonne and would otherwise take over the map entirely) — see "The even split" in
 * that document. It's rolled *before* the specific type precisely so the balance can't drift as
 * the size/composition gates change which types are eligible on a given host.
 */
export type HabitatFamily = 'rotating' | 'zeroG';

export const HABITAT_FAMILY: Partial<Record<HabitatType, HabitatFamily>> = {
  dumbbell: 'rotating',
  bishopRing: 'rotating',
  mckendreeCylinder: 'rotating',
  stanfordTorus: 'rotating',
  bernalSphere: 'rotating',
  oneillClassic: 'rotating',
  kalpana: 'rotating',
  hempsell: 'rotating',
  diskworld: 'rotating',
  robinsonTerrarium: 'rotating',
  virgaSphere: 'zeroG',
  millennialSphere: 'zeroG',
  tentedCraters: 'zeroG',
  tentedAsteroid: 'zeroG',
  asteroidCaves: 'zeroG',
  modular: 'zeroG',
};

export const HABITAT_VOCATION: Record<Exclude<HabitatType, 'undeveloped'>, HabitatVocation> = {
  dumbbell: 'habitat',
  stanfordTorus: 'habitat',
  bernalSphere: 'habitat',
  oneillClassic: 'habitat',
  kalpana: 'habitat',
  hempsell: 'habitat',
  diskworld: 'habitat',
  robinsonTerrarium: 'habitat',
  bishopRing: 'habitat',
  mckendreeCylinder: 'habitat',
  virgaSphere: 'habitat',
  millennialSphere: 'habitat',
  tentedCraters: 'habitat',
  tentedAsteroid: 'habitat',
  asteroidCaves: 'habitat',
  modular: 'habitat',
  solarDatacenter: 'industrial',
  beamedEnergyComplex: 'industrial',
  miningComplex: 'mining',
  miningRemains: 'mining',
  // Industrial rather than a habitat: it is a computer, and the minds in it are not counted as
  // residents — the same call solarDatacenter already makes for the same reason.
  moonBrain: 'industrial',
  // A mirror. Nobody lives on a sail 1.5 grams per square metre thick.
  dysonStatite: 'industrial',
};

/**
 * Canonical order of the habitat types — **this is a wire format**. The index of a type in this
 * array is what gets written into public/data/minor-planets-habitats.bin as one byte per object
 * (see data-pipeline/build-habitat-types.ts), so entries may be appended but never reordered or
 * removed without regenerating that asset. Also the display order in the filter panel, which is
 * why it runs rotating → zero-g → industrial → mining → undeveloped rather than alphabetically.
 *
 * Two entries have been removed since that asset first shipped (the O'Neill end-windows and ceiling
 * subtypes, folded into `oneillClassic`), which shifted every index after it — so anything decoding
 * a `.bin` built before that change reads the wrong types. `npm run data:habitats` regenerates it,
 * and `verifyHabitatTypesAreCurrent` in loadMinorPlanets.ts warns in dev if it wasn't.
 */
export const HABITAT_TYPE_ORDER: HabitatType[] = [
  'dumbbell',
  'stanfordTorus',
  'bernalSphere',
  'oneillClassic',
  'kalpana',
  'hempsell',
  'diskworld',
  'robinsonTerrarium',
  'millennialSphere',
  'tentedCraters',
  'tentedAsteroid',
  'asteroidCaves',
  'solarDatacenter',
  'beamedEnergyComplex',
  'miningComplex',
  'miningRemains',
  'undeveloped',
  // Appended, not slotted in with the other rotating types: this array is a wire format (the byte
  // index in minor-planets-habitats.bin), so inserting anywhere but the end silently reinterprets
  // every object after the insertion point. Neither of these ever reaches that file — no asteroid can
  // be assigned one — but the rule holds regardless.
  'bishopRing',
  'mckendreeCylinder',
  'virgaSphere',
  'moonBrain',
  'dysonStatite',
  // Appended for the same reason, though unlike the five above it *is* assigned to asteroids — its
  // byte is 22, and slotting it in beside the other zero-g types would have renumbered every type
  // from 'tentedCraters' on.
  'modular',
];

/** Reverse of HABITAT_TYPE_ORDER — type to its stored byte value. */
export const HABITAT_TYPE_INDEX: Record<HabitatType, number> = Object.fromEntries(
  HABITAT_TYPE_ORDER.map((type, index) => [type, index]),
) as Record<HabitatType, number>;

/**
 * How the filter panel groups the types. One checkbox each is too many to scan, and these are the
 * same five groups the census and notes/distribution.md already reason in.
 */
export const HABITAT_GROUPS: { label: string; types: HabitatType[] }[] = [
  { label: 'Rotating', types: HABITAT_TYPE_ORDER.filter((type) => HABITAT_FAMILY[type] === 'rotating') },
  { label: 'Zero-g', types: HABITAT_TYPE_ORDER.filter((type) => HABITAT_FAMILY[type] === 'zeroG') },
  // Derived from the vocation rather than listed, so a new industrial or mining type cannot be added
  // to the catalogue and silently fall out of the filter panel — which is exactly what `moonBrain`
  // did while these two were hand-written arrays.
  { label: 'Industrial', types: HABITAT_TYPE_ORDER.filter((type) => vocationOf(type) === 'industrial') },
  { label: 'Mining', types: HABITAT_TYPE_ORDER.filter((type) => vocationOf(type) === 'mining') },
  { label: 'Unsettled', types: ['undeveloped'] },
];

/** HABITAT_VOCATION, but safe to index with 'undeveloped' — which has no vocation (see that type). */
function vocationOf(type: HabitatType): HabitatVocation | undefined {
  return (HABITAT_VOCATION as Partial<Record<HabitatType, HabitatVocation>>)[type];
}

export const HABITAT_LABEL: Record<HabitatType, string> = {
  dumbbell: 'Dumbbell',
  stanfordTorus: 'Stanford torus',
  bernalSphere: 'Bernal sphere',
  oneillClassic: "O'Neill cylinder",
  kalpana: 'Kalpana cylinder',
  hempsell: 'Hempsell cylinder',
  diskworld: 'Diskworld',
  robinsonTerrarium: 'Robinson terrarium',
  bishopRing: 'Bishop ring',
  mckendreeCylinder: 'McKendree cylinder',
  virgaSphere: 'Virga sphere',
  moonBrain: 'Moon brain',
  dysonStatite: 'Dyson statite',
  millennialSphere: 'Millennial sphere',
  tentedCraters: 'Tented craters',
  tentedAsteroid: 'Tented asteroid',
  asteroidCaves: 'Asteroid caves',
  modular: 'Modular station',
  solarDatacenter: 'Solar datacenter',
  beamedEnergyComplex: 'Beamed energy complex',
  miningComplex: 'Mining complex',
  miningRemains: 'Mining remains',
  undeveloped: 'Undeveloped',
};

/** One-line plain-language gloss, shown as the inspector's hover tooltip on the habitat type — same role as the sidebar's spectral-type descriptors. */
export const HABITAT_DESCRIPTION: Record<HabitatType, string> = {
  dumbbell: 'Spheres on a spun tether',
  stanfordTorus: 'Spinning ring, dense city',
  bernalSphere: 'Spinning sphere, equatorial city',
  oneillClassic: 'Paired cylinders, land and window strips',
  kalpana: 'Single short cylinder, no windows',
  hempsell: 'Single cylinder under a transparent ceiling',
  diskworld: 'Spinning disk of tiered decks',
  robinsonTerrarium: 'Hollowed and spun-up solid rock',
  bishopRing: 'Open nanotube ring, roofed by its own sky',
  mckendreeCylinder: 'Nanotube cylinder, thousands of km long',
  virgaSphere: 'Weightless air-filled balloon, 5,000 km across',
  moonBrain: 'A moon rebuilt as a computer',
  dysonStatite: 'Sail hovering on sunlight, not orbiting',
  millennialSphere: 'Weightless city in a glass sphere',
  tentedCraters: 'Roofed-over craters, terraformed',
  tentedAsteroid: 'Whole body under a membrane',
  asteroidCaves: 'Sealed rubble-pile caverns',
  modular: 'Pressurised modules, solar arrays and radiators',
  solarDatacenter: 'Compute array for AI and uploaded minds',
  beamedEnergyComplex: 'Power array beaming to other colonies',
  miningComplex: 'Being disassembled for resources',
  miningRemains: 'Mined out — rubble and dregs',
  undeveloped: 'Untouched bare rock',
};

/**
 * The deepest stack of a Kalpana or Hempsell cylinder that still gets a sun mirror. Both are marked
 * artificially lit in HABITAT_SUNLIT because sunlight down the axis only ever reaches the innermost
 * level — the rest are lit by the artificial sky under the deck above — but up to this many levels
 * the mirror is built, and that innermost floor runs on it (see mirrorLitAreaM2 in habitatSizing.ts).
 * Its share of the floor falls as 1/levels; past ten it's under a tenth of the habitat, and the
 * mirror is left off.
 */
export const MIRROR_MAX_LEVELS = 10;

/**
 * The spun types that shed heat their hull can't through a radiator ring round the waist (see
 * `radiatorBelt` in habitatSizing.ts) — the two cylinders, whose axis lies across the sunlight so a ring in
 * the equatorial plane is always edge-on to it.
 */
export const RADIATOR_RING_TYPES: ReadonlySet<HabitatType> = new Set<HabitatType>(['kalpana', 'hempsell']);

/** The stacking cylinders that carry a sun mirror at their lit end, up to MIRROR_MAX_LEVELS levels. */
export const MIRRORED_CYLINDER_TYPES: ReadonlySet<HabitatType> = new Set<HabitatType>(['kalpana', 'hempsell']);

/**
 * Whether a type is lit through windows or runs on fusion/beamed power. Not a gate — notes/
 * distribution.md establishes that mirror *mass* never binds (0.008% of a habitat's mass budget
 * at 5.2 AU, ~0.6% even at 44 AU) — but a design-plausibility weight: past ~4 AU a mirror 10–30×
 * the habitat's own area becomes the dominant structure, so sunlit designs give way to artificially
 * lit ones. See `sunlightWeight` in proceduralHabitat.ts.
 */
export const HABITAT_SUNLIT: Partial<Record<HabitatType, boolean>> = {
  oneillClassic: true,
  bernalSphere: true,
  stanfordTorus: true,
  tentedCraters: true,
  tentedAsteroid: true,
  // Deliberately *not* tapered: notes/distribution.md lists the sphere on both sides, because its
  // shielding can be water (transparent) or regolith (opaque). It's the one type that simply
  // switches rather than losing out as windows stop making sense, so distance shouldn't select
  // against it — otherwise the most mass-efficient habitat there is would vanish from the outer
  // system, which is exactly where mass efficiency matters most.
  millennialSphere: false,
  kalpana: false,
  hempsell: false,
  diskworld: false,
  asteroidCaves: false,
  // Lit inside like any spacecraft. Its solar arrays are for power, not light (see ModularDesign).
  modular: false,
  robinsonTerrarium: false,
  dumbbell: false,
  // Lit from inside by its own fusion suns, as Candesce lights Virga — the sphere's skin is opaque.
  virgaSphere: false,
  // Open to the sky, but the sky is empty: lying flat to the Sun, the ring's land never sees it, so an
  // artificial sun at the centre lights it, and every floor — open surface and sealed decks alike — is
  // billed for its light like any other artificially lit floor.
  bishopRing: false,
  // Open to the axis like the Bishop ring, and lit the same way — by a linear sun down that axis, since
  // land facing the axis all the way round never sees the real one — so every floor is billed for it.
  mckendreeCylinder: false,
};

/**
 * The rotating geometries' area coefficients, as multiples of R² (spin radius), derived in
 * notes/sizing.md. `shielded` drives the mass budget (10 t/m² over that area); `habitable` times
 * the per-object sampled density (see ROTATING_DENSITY_MIN/MAX above) gives the population. Their
 * ratio reproduces notes/distribution.md's
 * habitable-area-per-shielded-area column exactly — e.g. the torus's 1.2566/3.9478 = 0.32, the
 * classic O'Neill's 25.13/31.42 = 0.80.
 *
 * `hullCount` is how many hulls one habitat of this type comprises: O'Neills are always built in
 * matched pairs to control precession, so their mass budget covers two (or a rarer 4/6/8-cylinder
 * complex — see `rollHullCount`), which is what pushes their minimum host diameter up by 2^(1/3).
 */
export interface RotatingGeometry {
  /** Shielded skin area as a multiple of R². */
  shieldedCoefficient: number;
  /** Habitable floor area as a multiple of R². */
  habitableCoefficient: number;
  /** Cylinder length as a multiple of R, for the types that have one — display only. */
  lengthCoefficient?: number;
  alwaysPaired?: boolean;
  /**
   * Whether this type stacks habitable levels inward of its 1 g floor (see DECK_SPACING_MIN_M). Set
   * only on the cylinders that don't need a clear radial light path: a Classic or end-windows
   * O'Neill lights its interior straight through the hull, and a floor hanging inward of that
   * surface would shade the one below it. HABITAT_SUNLIT is the existing record of which types
   * those are, and this is exactly its cylinder-shaped complement.
   */
  multiDeck?: boolean;
  /**
   * The ceiling heights this type draws between, m. Defaults to DECK_SPACING_MIN_M–MAX_M, the
   * 100 m arcology to 1 km landscape range an ordinary cylinder chooses from. Only the
   * megastructures override it, upward: a Bishop ring or McKendree cylinder is built to be
   * *spacious*, so its floor of 1 km is an ordinary cylinder's generous ceiling.
   */
  ceilingRangeM?: readonly [minM: number, maxM: number];
  /**
   * The tallest a ceiling may be, as a fraction of the spin radius — the drawn height is capped to it
   * once the radius is known (see `ceilingHeightAtRadiusM`). Only the Hempsell sets one: its ceiling
   * is the transparent one over the open vacuum core, so it fixes how wide that core is, and with the
   * full 1 km draw on a small hull the core all but closes and the habitat is a Kalpana with a
   * pinhole for a skylight. 0.25R leaves the core at least three-quarters of the radius across.
   *
   * It never decides whether a habitat stacks: levels only run inward to 0.8R, so a ceiling taller
   * than 0.2R had no second floor anyway. What it changes is a single-floor Hempsell's ceiling, and
   * with it the air standing on that floor (`internalLoadKgPerM2`).
   */
  maxCeilingFraction?: number;
  /**
   * No roof: the habitable surface is open to space, its air held in by rim walls and its own depth
   * rather than by a sealed hull. The Bishop ring, and the McKendree cylinder, which is the same thing
   * stretched along its axis.
   *
   * Two things follow, and together they are the whole argument for these types:
   *  - **It carries no shielding.** A full 1-atm column is `P/g₀` = 10,329 kg/m², which is
   *    SHIELDING_KG_PER_M2's 10 t/m² to within 3% — the atmosphere *is* the radiation shield. So
   *    `shieldedCoefficient: 0` is the physics rather than a fudge, and the mass that would have been
   *    dead regolith is breathable volume instead.
   *  - **Its air term is that full column**, not `ρ·h`. notes/sizing.md already named this case: "an
   *    open cylinder carrying a full atmospheric column would be 10.3 t/m² instead" of the sealed
   *    level's 1.2. See `internalLoadKgPerM2` and `rotatingMassBreakdownKg`.
   */
  openToSpace?: boolean;
}

/**
 * How densely a rotating habitat's interior is settled, residents per km². Sampled per object
 * (see `rotatingPopulationDensity` in habitatSizing.ts) rather than fixed per geometry.
 *
 * The per-type constants this replaces — 20,000/km² for the ring and sphere designs, ~3,000 for
 * the cylinders and disks — encoded an assumption that a habitat's shape decides how its residents
 * choose to live. It doesn't: the same torus can be an arcology or a parkland, and the interesting
 * version of this setting is one where a spacious O'Neill and a dense one both exist. Geometry
 * still decides how much *floor* there is; what goes on it is a separate draw.
 *
 * Not an *independent* draw, though — it slides with floor area, see below. These two are the
 * absolute bounds the result is clamped into, not the shape of the distribution: 30,000/km² is
 * Manhattan, about as dense as people have ever actually lived, and 25/km² is emptier than the
 * United States.
 */
export const ROTATING_DENSITY_MIN_PER_KM2 = 40;
export const ROTATING_DENSITY_MAX_PER_KM2 = 30_000;

/**
 * Density falls as a habitat gets bigger, as a power law on floor area decaying onto a floor:
 *
 *     median = FLOOR + (REFERENCE_PER_KM2 − FLOOR) × (area / REFERENCE_AREA)^−EXPONENT
 *
 * Without this, area and density were independent, so the largest habitats could roll the densest
 * interiors and a 135,000 km² cylinder could hold 4.1 billion people — a structure the size of
 * Bangladesh packed at the density of Manhattan, which nothing on Earth or in the literature
 * resembles. Past a certain size a habitat stops being a city and becomes a country, and countries
 * are not dense.
 *
 * The real world follows this law closely. Fitting Manhattan, Paris, Singapore, Hong Kong, London,
 * Tokyo, Belgium, the Netherlands, Bangladesh, the UK, Germany, Japan and France — four orders of
 * magnitude of area — gives `density ∝ area^−0.55` with R² = 0.93.
 *
 * The curve here departs from the terrestrial one in two ways, both from the same root cause:
 * **a habitat has no wasteland.** A country's density is dragged down by land nobody can live on
 * — mountain, desert, tundra, ice — and it accumulates more of that the bigger it gets. Every m²
 * of a habitat's floor was built on purpose and is habitable by construction.
 *
 *  - The exponent is *flatter* than 0.55, so it thins out with size more gently than Japan does.
 *  - It decays onto a **floor** rather than continuing down. This is the real difference: the
 *    terrestrial curve keeps falling because countries keep accumulating emptiness, and a habitat
 *    never does. Its "countryside" is inhabited parkland, not tundra. So a habitat of *any* size
 *    settles around garden-suburb density, and France- or Japan-like sparseness (120–330/km²) is
 *    reachable — about 2σ down, so uncommon but perfectly possible — rather than being where the
 *    largest habitats typically land.
 *
 * The reference point sits well below the terrestrial curve, read the other way round: a 50 km²
 * habitat is not a 50 km² slice of city, because it has to grow its own food, process its own air
 * and hold its own water inside that same 50 km². Manhattan is fed by a continent.
 */
export const ROTATING_DENSITY_REFERENCE_AREA_KM2 = 50;
export const ROTATING_DENSITY_REFERENCE_PER_KM2 = 4_000;
export const ROTATING_DENSITY_AREA_EXPONENT = 0.4;
export const ROTATING_DENSITY_FLOOR_PER_KM2 = 1_000;

/**
 * Spread of the draw around that median, in decades — unchanged from the size-independent version
 * this replaces, where it was derived from the old 500–30,000 bounds. Holding it constant in log
 * space keeps the *relative* variety identical at every size: roughly a factor of 8 either way at
 * 2.5σ, so a country-sized habitat has as much room to be unusually crowded or unusually empty as
 * a town-sized one, just around a different centre.
 */
export const ROTATING_DENSITY_LOG_SIGMA = 0.3556;

/**
 * The zero-g equivalent of the density range above, for every type whose population comes from the
 * volume-or-thermal rule (Millennial spheres, the Dumbbell's spheres, Asteroid caves). Expressed
 * as a multiple of what a *plain* sphere can radiate from its own skin, because that limit — not
 * the 1,000 m³/resident volume allowance — is what actually binds anything above ~450 m across.
 *
 * Above 1× the habitat has to shed heat through dedicated external radiator arrays rather than its
 * own surface, which caps out around 2× before the arrays dominate the structure. Below 1× it is
 * simply not filled to capacity, which needs no justification at all and is therefore where the
 * long tail sits. That asymmetry is why the draw is two-sided: exceeding the limit is an
 * engineering feat, falling short of it is just a choice.
 */
export const ZEROG_THERMAL_LOAD_MIN = 0.1;
export const ZEROG_THERMAL_LOAD_MAX = 2;

/**
 * How full a zero-g habitat is *typically built*, as a fraction of the thermal ceiling above —
 * declining with size, the zero-g counterpart to ROTATING_DENSITY_AREA_EXPONENT.
 *
 *     occupancy = FLOOR + (1 − FLOOR) × (radius / REFERENCE_RADIUS)^−EXPONENT
 *
 * The problem this solves is *not* overcrowding, which is worth being precise about because it is
 * the opposite of the rotating case. Population here is thermally limited, so it grows as R² while
 * volume grows as R³ — room per resident therefore rises linearly with radius all by itself, and
 * the largest spheres already sit near 10⁶ m³ per resident. That is the same room per person as a
 * country-scale rotating habitat at ROTATING_DENSITY_FLOOR_PER_KM2 under a 1 km ceiling. The two
 * families were already consistent on space.
 *
 * What was wrong is that the median habitat sat at *exactly* 1.0× its thermal ceiling. Two things
 * follow from that, and both are implausible:
 *  - Every habitat is engineered with no margin at all, its population landing precisely where its
 *    skin saturates.
 *  - Since a sphere's shielding mass and its radiating area are both 4πR², thermal population comes
 *    out exactly proportional to the host's mass — so the biggest rocks produced 115 billion people
 *    in a single object, each with 686,000 m³ to themselves. Nobody there is short of room; the
 *    number is large purely because the object is.
 *
 * So the ceiling stays a ceiling and stops being a target. A small sphere is built to house as many
 * as scarce material allows and runs near its limit; a 500 km one is built by people who wanted a
 * world, and is settled accordingly. That makes the largest habitat in the solar system hold
 * something on the order of Earth's population rather than fourteen times it.
 */
export const ZEROG_OCCUPANCY_REFERENCE_RADIUS_M = 1_000;
export const ZEROG_OCCUPANCY_EXPONENT = 0.5;
/** Floor on the decline, so a big sphere is thinly settled rather than pointless. */
export const ZEROG_OCCUPANCY_FLOOR = 0.02;

const PI = Math.PI;

/**
 * The Stanford torus's cross-section, as fractions — not the round tube of the 1975 study, but its
 * lower half flattened away into a **shallow valley**: level across the middle at the 1 g spin radius,
 * 2r wide, curving up at both edges by STANFORD_WALL_FRACTION of r (see `stanfordValleyRise`); and over
 * it a **semicircular glass arch** of radius r. The land lies in the valley, and the hull follows the
 * same curve beneath it, so the outside is a rounded bowl under a glass dome rather than a box.
 *
 * Why not the round tube: with the deck slung across the tube's middle, as SP-413 had it, everything
 * below the deck was enclosed, pressurised and shielded for nothing — fine at 830 m, where it held the
 * life support, but at a 45 km radius a 9 km-deep void. Pressure doesn't demand the round section at
 * that scale, either: 1 atm in a 4.5 km tube is ~0.5 t/m² of fibre in hoop tension, against the hull's
 * 10 t/m² of shielding. Flattening keeps the same land and sheds 13% of the shielding.
 */
export const STANFORD_TUBE_FRACTION = 0.1;
export const STANFORD_WALL_FRACTION = 0.3;

/**
 * How far the torus's valley has risen toward the axis at `b` (−1…1, edge to edge across it), as a
 * fraction of r: STANFORD_WALL_FRACTION·b⁴ — level across most of the floor, steepening only near the
 * edges, where it meets the arch's springline. The land and the hull both follow it.
 */
export function stanfordValleyRise(b: number): number {
  return STANFORD_WALL_FRACTION * b ** 4;
}

/**
 * Shielded area of the torus's profile swept round the spin axis, as a multiple of R²: the valley-
 * shaped bottom and the arch over it, each part at its own distance from the axis.
 */
function stanfordShieldedCoefficient(): number {
  const r = STANFORD_TUBE_FRACTION;
  const h = STANFORD_WALL_FRACTION * r;
  // The bottom: ∫ 2π·ρ(y)·√(1 + ρ'(y)²) dy across it, ρ = 1 − r·rise(y/r) — Simpson's rule, which is
  // exact well past any precision this needs for a quartic.
  const steps = 400;
  let bottom = 0;
  for (let step = 0; step <= steps; step++) {
    const b = (step / steps) * 2 - 1;
    const radius = 1 - r * stanfordValleyRise(b);
    const slope = 4 * STANFORD_WALL_FRACTION * b ** 3; // dρ/dy, ρ and y both in units of r
    const weight = step === 0 || step === steps ? 1 : step % 2 === 1 ? 4 : 2;
    bottom += weight * 2 * PI * radius * Math.sqrt(1 + slope * slope);
  }
  bottom *= (2 * r) / steps / 3;
  // ∫₀^π 2π(1 − h − r·sin t)·r dt — the arch, its crown nearest the axis.
  const arch = 2 * PI * r * (PI * (1 - h) - 2 * r);
  return bottom + arch;
}

/**
 * How far either side of the equator a Bernal sphere's land runs, degrees: out to where its window
 * ring begins on the sun side, and the same on the other. Spin gravity at that latitude is
 * cos 38° ≈ 0.79 g — the 0.8 g line DECK_MIN_GRAVITY_FRACTION draws for the stacked cylinders — so the
 * whole band counts as habitable by the same standard. It was ±20°, which left two thirds of the
 * usable interior bare.
 *
 * The land isn't level under its own gravity — at 38° it's tilted that far off — which is why its
 * model has no lakes and a straight river down the equator (see bernalSphere.ts).
 */
export const BERNAL_LAND_HALF_LATITUDE_DEG = 38;

export const ROTATING_GEOMETRY: Record<
  | 'stanfordTorus'
  | 'bernalSphere'
  | 'oneillClassic'
  | 'kalpana'
  | 'hempsell'
  | 'diskworld'
  | 'bishopRing'
  | 'mckendreeCylinder',
  RotatingGeometry
> = {
  // Habitable deck 2πR × 0.2R; shielded, the flat-floored, glass-arched profile round it — see
  // STANFORD_TUBE_FRACTION. (It was a round tube, 4π²Rr, with the deck slung across its middle.)
  stanfordTorus: { shieldedCoefficient: stanfordShieldedCoefficient(), habitableCoefficient: 2 * PI * 2 * STANFORD_TUBE_FRACTION },
  // Full sphere shielded; habitable is the equatorial zone out to ±BERNAL_LAND_HALF_LATITUDE_DEG,
  // 4πR²·sin(38°) — the zone's area, 2πR·h with h = 2R·sin(38°).
  bernalSphere: {
    shieldedCoefficient: 4 * PI,
    habitableCoefficient: 4 * PI * Math.sin((BERNAL_LAND_HALF_LATITUDE_DEG * PI) / 180),
  },
  // 4:1 cylinder, L = 8R. Half the lateral area is window (unshielded, not habitable); both
  // endcaps are shielded but not counted as land.
  //
  // The one O'Neill. The end-windows and ceiling subtypes used to sit alongside this as separate
  // types (16π/16π and 18π/16π respectively, the latter stacking decks); they were folded into this
  // one, which took their distribution weight with them. Note what that gave up: the ceiling
  // subtype was the catalogue's longest-scaling geometry, so the largest hosts no longer have a
  // cylinder that keeps absorbing rock past ~16 km. Stacking deliberately does *not* transfer here
  // — a classic O'Neill lights its interior straight through the hull, and a floor hung inward of
  // that surface would shade the one below it (see HABITAT_SUNLIT, and `multiDeck` above).
  oneillClassic: {
    shieldedCoefficient: 10 * PI,
    habitableCoefficient: 8 * PI,
    lengthCoefficient: 8,
    alwaysPaired: true,
  },
  // Single hull, L = 1.3R, no windows.
  kalpana: {
    shieldedCoefficient: 4.6 * PI,
    habitableCoefficient: 2.6 * PI,
    lengthCoefficient: 1.3,
    multiDeck: true,
  },
  // Single hull, L = 1.6R (the transparent ceiling buys the extra stability).
  hempsell: {
    shieldedCoefficient: 5.2 * PI,
    habitableCoefficient: 3.2 * PI,
    lengthCoefficient: 1.6,
    multiDeck: true,
    maxCeilingFraction: 0.25,
  },
  // Solid disk: the full face is habitable, but *both* flat faces need shielding.
  diskworld: { shieldedCoefficient: 2 * PI, habitableCoefficient: PI },

  // --- Megastructures. Exotic materials, authored only (SYNTHETIC_ONLY_TYPES). ---

  // An open ring, R wide by 0.5R across: habitable area 2πR·0.5R = πR². No roof and no shielding —
  // its own 200 km-deep atmosphere is the shield, at 10,329 kg/m² against regolith's 10,000 (see
  // openToSpace). Forward's canonical design is 1,000 km in radius, 500 km wide, which is 85% of what
  // CNT's r_max/2 allows — so the published figure lands just inside this model's own ceiling.
  //
  // Unpaired, unlike the McKendree below: an open ring has no counter-rotating twin in the settings
  // this is drawn from, and nothing to cancel momentum against but itself.
  bishopRing: {
    shieldedCoefficient: 0,
    habitableCoefficient: PI,
    lengthCoefficient: 0.5,
    openToSpace: true,
    // It stacks exactly as a Kalpana does: the outermost deck sits at 1 g and the rest run inward from
    // it, down to the 0.8 g line. Inward is *toward the axis*, so each deck is at lower gravity than
    // the one outside it — and the innermost layer, the one under the open sky, is the ring's visible
    // "surface" at 0.8 g rather than 1 g.
    //
    // Which way round that runs is a mass argument, not a detail. The open surface carries a full
    // atmospheric column, 8.6x what a sealed deck carries, and `ringStructuralMassKgPerM2` charges a
    // floor by `r²/(r_max·R − r²)` — so putting the heaviest floor at the *smallest* radius is the
    // cheap arrangement. Hanging sealed decks inward of a 1 g open surface instead would put the
    // heavy one where structure costs most.
    //
    // The ceiling range tops out at the atmospheric scale height rather than the McKendree's 5 km: a
    // sealed deck taller than ~8.6 km cannot hold more air than the open surface already carries (see
    // internalLoadKgPerM2's clamp), so 8 km is the deepest that still means anything.
    multiDeck: true,
    ceilingRangeM: [2_000, 8_000],
  },

  // A Bishop ring stretched along its axis, as Orion's Arm draws it: L = 10R, open to the axis with
  // no roof, its land the whole lateral wall — 2πR·10R = 20πR² — held down by spin gravity and closed
  // at each end by a wall, its air its radiation shield exactly as the ring's is (see `openToSpace`),
  // so nothing is shielded. Lit by a linear sun along the axis. McKendree's canonical design is 460 km
  // by 4,600 km, 39% of CNT's r_max/2. Paired end to end on one axis, counter-rotating, which is what
  // `alwaysPaired` buys it: no net angular momentum.
  //
  // It stacks as the ring does — the open surface innermost, at 0.8 g on a full stack, its sealed decks
  // under it — but *spaciously*: its ceiling range starts where an ordinary cylinder's generous end
  // stops, because a structure built at this scale is built for room, not for floor count.
  mckendreeCylinder: {
    shieldedCoefficient: 0,
    habitableCoefficient: 20 * PI,
    lengthCoefficient: 10,
    alwaysPaired: true,
    openToSpace: true,
    multiDeck: true,
    ceilingRangeM: [1_000, 5_000],
  },
};

/**
 * The types no asteroid can ever be assigned — they exist only as hand-authored synthetic bodies.
 *
 * Enforced in proceduralHabitat's `isEligible`, **not** by omission from BASE_TYPE_WEIGHT: that table
 * is read as `BASE_TYPE_WEIGHT[type] ?? 1`, so leaving a type out gives it weight *one*, not zero,
 * and a Bishop ring would become one of the commonest habitats in the belt. Gating is also where this
 * belongs on principle — proceduralHabitat puts gates before weights precisely so an impossible
 * combination "falls out with nothing eligible rather than being talked into existence by a weight
 * table".
 *
 * Why they're impossible for a host: both are built from exotic materials no asteroid supplies (see
 * MaterialTier), and at radii two orders of magnitude past what any body under the 20 km
 * purpose-built cap could pay for.
 */
export const SYNTHETIC_ONLY_TYPES: ReadonlySet<HabitatType> = new Set([
  'bishopRing',
  'mckendreeCylinder',
  'virgaSphere',
  'moonBrain',
  'dysonStatite',
]);

/**
 * Bulk density of computronium, kg/m³ — taken as ordinary solid-state material rather than anything
 * exotic, since the mass of a Moon Brain is dominated by structure and coolant rather than by the
 * active logic. A 1,737 km sphere at this density comes out at 6.6×10²² kg, which is within 10% of
 * Luna's real mass: the name is the specification.
 */
export const COMPUTRONIUM_DENSITY_KG_M3 = 3_000;

/**
 * Surface temperature a Moon Brain runs its skin tier at, K — the computronium radiating from its own
 * surface, as against the hot tier its streams cool (see MOON_BRAIN_FOUNTAINS).
 *
 * It decided everything about the type before it had streams, and still sets the skin's share. A
 * computer turns all its input power into heat, so its throughput is capped by what it can radiate —
 * from the skin, `εσT⁴`, which at 500 K is 3,189 W/m² against the 376 W/m² a room-temperature
 * habitat manages. Running hotter wins twice over:
 * radiated power goes as `T⁴` while Landauer's bound makes the energy cost of erasing a bit go as
 * `T`, so useful computation scales as `T³`. 500 K is deliberately conservative — hot enough to be
 * clearly not a habitat, cool enough to need no exotic materials.
 */
export const COMPUTRONIUM_TEMPERATURE_K = 500;

/**
 * A Moon Brain's **droplet-stream radiators** — the liquid-metal fountains of Orion's Arm and of real
 * liquid-droplet radiator studies, at the scale of a moon. Sheets of molten-metal droplets are flung up
 * off the surface, radiate as they fly, and are caught again downrange; nothing holds them up, so they
 * can be far larger than any built radiator, and nothing solid is there for a meteoroid to hole.
 *
 * They're fed by a second, **hot tier** of computronium (MOON_BRAIN_HOT_TIER_K), separate from the
 * 500 K skin tier: the metal has to leave colder than the hardware it cools, and pumping heat from
 * 500 K up to a visibly glowing stream costs more work than it moves at any realistic efficiency.
 * Hotter hardware pays Landauer's price — each bit costs `kT·ln 2`, 2.7× the skin tier's — but buys
 * far more power, so far more thinking overall.
 *
 * The layout: MOON_BRAIN_FOUNTAINS fountains at the vertices of an icosahedron, each throwing
 * MOON_BRAIN_STREAMS_PER_FOUNTAIN streams in a five-fold fan, launched steeply — most of a stream's
 * length, and so its time to radiate, is in its climb and fall, not its travel downrange — to a height
 * of MOON_BRAIN_STREAM_HEIGHT_FRACTION of the radius. Each is a sheet MOON_BRAIN_STREAM_WIDTH_FRACTION
 * of the radius wide, optically thick (MOON_BRAIN_STREAM_EMISSIVITY), radiating from both faces as it
 * cools from MOON_BRAIN_STREAM_LAUNCH_K to MOON_BRAIN_STREAM_CATCH_K. See notes/types.md.
 */
export const MOON_BRAIN_FOUNTAINS = 12;
export const MOON_BRAIN_STREAMS_PER_FOUNTAIN = 5;
export const MOON_BRAIN_STREAM_HEIGHT_FRACTION = 0.5;
export const MOON_BRAIN_STREAM_ELEVATION_DEG = 80;
export const MOON_BRAIN_STREAM_WIDTH_FRACTION = 0.05;
/** Launched just under the hot tier's temperature, and caught still glowing — both past the Draper point (~800 K) where a body visibly glows. */
export const MOON_BRAIN_STREAM_LAUNCH_K = 1_300;
export const MOON_BRAIN_STREAM_CATCH_K = 900;
/** A droplet sheet's effective emissivity: liquid metal itself is a poor emitter, but a sheet several droplets deep is a near-black cavity. */
export const MOON_BRAIN_STREAM_EMISSIVITY = 0.7;
/** The stream tier's hardware, K — 50 K above the launch temperature, to drive heat into the metal. */
export const MOON_BRAIN_HOT_TIER_K = 1_350;

export type RotatingGeometryType = keyof typeof ROTATING_GEOMETRY;

export function isRotatingGeometryType(type: HabitatType): type is RotatingGeometryType {
  return type in ROTATING_GEOMETRY;
}

/**
 * Comfort ceiling on spin rate, rpm. notes/distribution.md fixes this at 2 rpm (tolerable per
 * comfort studies, vs. up to ~4 with adaptation), which sets `R >= 224 m` at 1 g and, through
 * each geometry's mass budget, every rotating type's minimum host diameter. Named here rather
 * than inlined because it remains the single most influential constant in the size gates.
 */
export const COMFORT_RPM = 2;

/** Spin radius (m) needed to reach `gravity` (m/s²) without exceeding COMFORT_RPM: R = g/ω². At 1 g this is the 224 m floor. */
export function comfortSpinRadiusM(gravity: number = 9.81): number {
  const omega = (COMFORT_RPM * 2 * PI) / 60;
  return gravity / (omega * omega);
}

/**
 * Population density for the tented types — "low hundreds per km²" (notes/types.md), over enclosed
 * crater area or the whole surface respectively. Drawn per object rather than fixed, on the same
 * shape the rotating types use: log-normal at ROTATING_DENSITY_LOG_SIGMA around a median that
 * decays with enclosed area onto a floor.
 *
 * It needs the size term for the same reason the rotating rule does — tented habitats span 7,900×
 * in enclosed area, from a 6,000 km² crater field to Pluto's 50 million km² — and the constants are
 * set so the whole range stays inside "low hundreds": ~410/km² at the small end, ~300 at the median
 * habitat, ~110 for the dwarf planets.
 *
 * The reference sits far below the rotating one, and should: a tent covers natural ground at a few
 * hundredths of a g, not an engineered floor. There is no soil to speak of until someone makes it,
 * the terrain is whatever the cratering left, and nothing tall gets built under a membrane.
 */
export const TENTED_DENSITY_REFERENCE_AREA_KM2 = 20_000;
export const TENTED_DENSITY_REFERENCE_PER_KM2 = 300;
export const TENTED_DENSITY_FLOOR_PER_KM2 = 100;
/**
 * Bounds on the draw. The minimum keeps a dwarf planet from reading as uninhabited; the maximum is
 * what a *small* tented body settles at, and it has to be well above "low hundreds" now that Tented
 * Asteroid reaches down to 0.2 km hosts.
 *
 * The curve is anchored on the 20 km-plus bodies notes/types.md was describing, so extrapolated down
 * to a 1 km rock it asks for thousands per km² — which is right. Three square kilometres of ground
 * under a single membrane is one settlement, built out, not a landscape with a village in it. The
 * cap lands it at a dense town rather than an arcology, since nobody is stacking towers in a tent.
 */
export const TENTED_DENSITY_MIN_PER_KM2 = 25;
export const TENTED_DENSITY_MAX_PER_KM2 = 10_000;

/** Fraction of a body's surface taken up by craters that get roofed over, per notes/types.md's ballpark. */
export const TENTED_CRATER_SURFACE_FRACTION = 0.2;

/**
 * A dumbbell's spin radius as a multiple of its sphere radius — which is what fixes the gravity
 * gradient across one sphere. With the sphere's outer face at 1 g, its inner face sits at
 * `1 − 2/ratio` g, so 10 puts the whole sphere inside the same 1.00–0.80 g band the multi-level
 * cylinders keep their floors within (see DECK_MIN_GRAVITY_FRACTION).
 *
 * It was 3, which spanned **0.67 g to 1.33 g across a single sphere** — a 2:1 range, and the reason
 * the type was given a weightless population rule in the first place: with that much variation
 * there is no coherent floor to stand on. At 10 there is.
 */
export const DUMBBELL_TETHER_RADIUS_RATIO = 10;

/**
 * Vertical spacing between a dumbbell sphere's floors, m.
 *
 * Its spheres are floored, not weightless — notes/types.md always said "each sphere is divided up
 * into floors", and once DUMBBELL_TETHER_RADIUS_RATIO put the whole sphere inside a 1.00–0.80 g band
 * there is a coherent floor to stand on. Level surfaces in a tethered sphere are cylinders about the
 * spin axis, near-flat at a 10:1 tether, so slicing at spacing `h` gives floors of area
 * `π(r² − x²)` and a total of exactly **`V / h`** — the same relation the cylinders have.
 *
 * 100 m, the bottom of the cylinders' DECK_SPACING_MIN_M–MAX range: a dumbbell sphere is a tall
 * arcology with real storeys, so it always sits at the arcology end of a range a cylinder draws
 * across. It keeps the type's character too — at 1 km spacing the biggest spheres would hand each
 * resident a million m³ and the type would lose two thirds of its population; at 100 m it loses
 * under a quarter and the small spheres read as the giant buildings they are.
 *
 * Tighter than ~10 m buys nothing: the floor area outruns what the shells can radiate for, and the
 * thermal ceiling takes over as the binding constraint anyway.
 */
export const DUMBBELL_FLOOR_SPACING_M = 100;

/**
 * Cabin pressure, Pa — one atmosphere. The only type this bites is the Millennial Sphere: see
 * MILLENNIAL_COMPARTMENT_WALL_FACTOR.
 *
 * Every other habitat holds its air down with spin gravity, so its hull carries the air's *weight*
 * (`internalLoadKgPerM2`'s air term, borne by `ringStructuralMassKgPerM2`) rather than
 * resisting static pressure. A weightless sphere has nothing holding the gas down at all.
 *
 * Worth knowing that everything downstream is linear in this: a 0.5 atm high-oxygen mix, which
 * Skylab's 0.34 atm shows is workable, would halve the pressure wall and double the radius at which
 * it overtakes the shielding.
 */
export const HABITAT_ATMOSPHERIC_PRESSURE_PA = 101_325;

/**
 * How much cheaper the Millennial Sphere's pressure wall gets from being built as nested
 * compartments rather than one shell.
 *
 * A thin-walled sphere needs `ρt = P·r / (2·g₀·r_max)` of wall — **linear in radius at constant
 * pressure**, so a big enough sphere spends more on holding its air in than on shielding. Single
 * shell, that crossover is at `1.936 · r_max`: 175 km fiber-tier, but only 3.8 km metal-tier.
 *
 * notes/types.md doesn't describe a single shell, though: "divided up into 13 smaller spheres in an
 * optimal packing arrangement. Each of these in turn is subdivided in the same way." Taking those
 * as pressure boundaries, `d` levels of 13-in-a-sphere packing (radius ratio 0.3624) give `13^d`
 * cells of radius `k^d·r`. Wall area rises as `(13k²)^d` while each wall thins as `k^d`, so total
 * wall mass scales as `(13k³)^d = 0.619^d` — **0.383 at the two levels the notes specify**, pushing
 * the crossover out to `5.06 · r_max`.
 *
 * Which is also what anyone would actually build: a single 1-atm volume 500 km across has one
 * failure mode and it is total.
 */
export const SPHERE_PACKING_RATIO_13 = 0.3624;
export const MILLENNIAL_COMPARTMENT_DEPTH = 2;
export const MILLENNIAL_COMPARTMENT_WALL_FACTOR =
  (13 * SPHERE_PACKING_RATIO_13 ** 3) ** MILLENNIAL_COMPARTMENT_DEPTH;

/** Zero-g volume allowance per resident, m³ (notes/types.md, Millennial Sphere) — also used by Asteroid Caves and the Dumbbell's spheres, which follow the same population rules. */
export const VOLUME_PER_RESIDENT_M3 = 1_000;

/**
 * Smallest Millennial Sphere worth building, m — 100 m across. Below it a sphere's compartments are
 * a third of that and the strand cities inside them tens of metres long, which is a building rather
 * than a city, so a host that can't afford one builds a **modular station** instead (see
 * MODULE_RADIUS_M). In the catalogue that band is hosts of roughly 45–80 m.
 */
export const MILLENNIAL_MIN_RADIUS_M = 50;

/**
 * A modular station's pressurised module: a cylinder this radius and length, m — 8 m across, twice an
 * ISS module's 4.2 m since nothing here has to fit a launch fairing, and about Skylab's size. Every
 * module is the same, so the station's size is how many there are.
 */
export const MODULE_RADIUS_M = 4;
export const MODULE_LENGTH_M = 16;
/**
 * Fewest modules a generated station has: a core and a node. Not a gate of its own — a station is
 * gated on the same host mass that has always been the floor below which no habitat of any kind is
 * possible (a 10 m sphere's worth; see proceduralHabitat), and that buys two modules.
 */
export const MODULAR_MIN_MODULES = 2;
/**
 * A modular station's volume allowance per resident, m³ — a spacecraft's, not a Millennial Sphere's
 * 1,000 m³ of open sky. The ISS gives each of its seven crew about 130 m³; a station people *live*
 * on, not a laboratory, rounds that up a little. At 1,000 m³ a module the size of the whole ISS
 * would house less than one person.
 */
export const MODULAR_VOLUME_PER_RESIDENT_M3 = 150;
/**
 * Out to here a weightless habitat — a modular station, a Millennial Sphere — runs on solar arrays, AU;
 * past it, on fusion. At Jupiter an array is already 27× the size it would be at 1 AU, and the taper on
 * sunlit habitats (see HABITAT_SUNLIT) is well under way.
 */
export const SOLAR_POWER_MAX_AU = 5;

/**
 * A fusion plant, for a habitat past SOLAR_POWER_MAX_AU: how much heat its reactor puts out per m³ of
 * itself, W — a mature compact design, some 40× ITER's ~25 kW/m³ — what share of that heat becomes
 * electricity, and how hot its radiators run, K. Hot radiators are what make it compact: at 950 K each
 * m² sheds 83 kW from its two faces, 100× what a habitat's 300 K belt does, so the plant's own waste
 * heat leaves through radiators a fraction the size of the solar array it replaces.
 */
export const FUSION_POWER_DENSITY_W_PER_M3 = 1e6;
export const FUSION_EFFICIENCY = 0.4;
export const FUSION_RADIATOR_K = 950;

/**
 * Per-person power draw, W — the compromise notes/types.md picks out of the 1–10 kW range quoted
 * for space colonies. Sets the thermal population ceiling, and the larger half of every habitat's
 * energy bill.
 *
 * It holds up against the biggest item inside it, which is **growing the food**. At a 30 mol/m²/day
 * light integral for staple crops and 3.5 µmol/J horticultural LED efficacy, crop lighting runs
 * 99 W/m² continuous; at 30 m² per person (CELSS-style high-yield multi-tier cropping) that is
 * **2.98 kW of the 5**, leaving ~2 kW for domestic use, industry and life support. Tight but not
 * implausible, which is the right place for a figure this load-bearing to sit.
 */
export const POWER_PER_RESIDENT_W = 5_000;

/**
 * Ambient lighting over a habitat's floor, W/m² averaged over the day — the part of the energy bill
 * that scales with *area* rather than with people, and therefore the part that dominates a large,
 * thinly settled habitat.
 *
 * Sized for **comfort, not for daylight**. There is no reason to reproduce the ~100,000 lux of
 * direct sun: 500 lux is a bright indoor level, comparable to an overcast day, and the crops are
 * lit separately and far harder inside POWER_PER_RESIDENT_W above. At 160 lm/W for good white LEDs
 * that is 3.13 W/m² while lit, and 1.82 W/m² averaged over a 14-hour lit day.
 *
 * Charged only to the types HABITAT_SUNLIT marks as artificially lit. A sunlit design pays nothing:
 * notes/distribution.md establishes that mirror *mass* never binds, so its light really is free —
 * which is a large part of why anyone still builds windows this far out.
 *
 * Small against a packed arcology (1.2% of its load at 30,000/km²) and substantial against a
 * country-scale habitat (26.7% at the 1,000/km² floor). That asymmetry is the point: floor area has
 * to be lit whether or not anyone is standing on it.
 */
export const AMBIENT_LIGHTING_W_PER_M2 = 1.82;

/** Shielding areal density, kg/m² — the 10 t/m² simplifying assumption every shielded type in notes/sizing.md is built on. */
export const SHIELDING_KG_PER_M2 = 10_000;

/**
 * The ceiling-independent part of what a floor carries on top of any shielding, kg/m² —
 * notes/sizing.md's "further load from internal buildings, equipment, etc":
 *  - 2,000 — landscape: ~1.3 m of soil at 1,500 kg/m³.
 *  - 1,000 — buildings and infrastructure, averaged over the whole floor rather than the built-up
 *    part of it.
 *
 * It applies to every floor, the outer 1 g surface included. Charging an inner level for its soil
 * while the 1 g surface gets soil for free would make multi-level habitats look worse than they
 * are, and would leave the two floors of a Hempsell costed differently for no physical reason.
 */
export const FLOOR_FIXED_LOAD_KG_PER_M2 = 3_000;

/** Cabin air density at one atmosphere and room temperature, kg/m³. */
export const CABIN_AIR_DENSITY_KG_PER_M3 = 1.2;

/**
 * What one floor carries on top of any shielding, kg/m² — the fixed landscape-and-buildings load
 * plus the air standing on it, which is the only part that depends on how high the ceiling is.
 *
 * The air term is `ρ·h`: the mass equivalent of the pressure drop across a sealed level, ~0.12 atm
 * for a 1 km ceiling and ~0.012 for a 100 m one. A level has to be its own pressure vessel for this
 * to be the figure rather than a full 10.3 t/m² column — see `deckPlanFor`.
 *
 * This was a flat 4,200 kg/m², the 1 km value, from when every cylinder's ceiling was 1 km. It has
 * to be a function of the height now that the ceiling is drawn per habitat: charging a 100 m level
 * for a 1 km air column would have overstated a shallow cylinder's mass by 1,080 kg/m² on every one
 * of its floors, which for a deep stack is most of the difference the finer spacing buys.
 */
export function internalLoadKgPerM2(ceilingHeightM: number): number {
  // Clamped at a full column, because `ρ·h` is a constant-density approximation and air is not
  // incompressible: a real atmosphere thins with height on a ~8.4 km scale, so the mass standing on
  // a floor tends to ρ₀H ≈ 10.1 t/m² however high the ceiling goes, not to infinity. The two
  // expressions cross at h ≈ 8.6 km. Below that — every ceiling an ordinary cylinder or a McKendree
  // draws — the clamp never binds and this is exactly what it always was; it exists so that a deeper
  // ceiling can't be charged more air than a floor open to the sky carries (see
  // FULL_AIR_COLUMN_KG_PER_M2), which would be strictly impossible.
  return FLOOR_FIXED_LOAD_KG_PER_M2 + Math.min(CABIN_AIR_DENSITY_KG_PER_M3 * ceilingHeightM, FULL_AIR_COLUMN_KG_PER_M2);
}

/**
 * Areal mass of a full atmospheric column at 1 g, kg/m² — `P/g₀`, 10,329.
 *
 * What an *unroofed* floor carries instead of a sealed level's `ρ·h`: with no ceiling there is no
 * pressure drop to take, so the floor holds the whole atmosphere up. That is 8.6× a 1 km sealed
 * level, and it is also — to within 3% — SHIELDING_KG_PER_M2, which is why an open ring needs no
 * separate radiation shield. See `RotatingGeometry.openToSpace`.
 */
// 9.81 inline rather than asteroidComposition's G0, the same call `comfortSpinRadiusM` makes above:
// this module has no imports at all, and is the leaf every other data module depends on.
export const FULL_AIR_COLUMN_KG_PER_M2 = HABITAT_ATMOSPHERIC_PRESSURE_PA / 9.81;

/**
 * Bounds on a multi-level cylinder's ceiling height — equally its level spacing, since a stack is
 * that same sealed layer repeated inward. Drawn per habitat by `deckPlanFor`.
 *
 * The 1 km top of the range is the sourced figure: notes/types.md gives the Hempsell and
 * O'Neill-ceiling subtypes "a transparent ceiling at approximately 1 km height above the 1 g
 * surface". The 100 m floor is the dumbbell's DUMBBELL_FLOOR_SPACING_M, and opening the range down
 * to it is what lets a cylinder be an arcology with real storeys instead of only an open landscape
 * under a sky. Both readings are legitimate builds of the same rock — the same argument
 * MULTI_LEVEL_PROBABILITY makes about stacking at all — so which one got built is a draw.
 *
 * Tighter than ~10 m buys nothing, for the same reason it buys the dumbbell nothing: the floor area
 * outruns what the hull can radiate for and the thermal ceiling takes over.
 *
 * Note what the range does to the stacking threshold. Levels run from R in to 0.8R, so the smallest
 * radius with room for one is `5 × spacing` (see `minMultiLevelRadiusM`) — 5 km at a 1 km ceiling,
 * but only 500 m at 100 m. That is the larger effect of this range: at a flat 1 km only the largest
 * 23% of cylinders could stack at all, and 97% can somewhere in this range.
 */
export const DECK_SPACING_MIN_M = 100;
export const DECK_SPACING_MAX_M = 1_000;

/** The ceiling a habitat of this geometry actually has at `spinRadiusM`, given the height it drew: capped at the type's `maxCeilingFraction` of the radius, if it has one. */
export function ceilingHeightAtRadiusM(geometry: RotatingGeometry, spinRadiusM: number, drawnM: number): number {
  return geometry.maxCeilingFraction === undefined ? drawnM : Math.min(drawnM, geometry.maxCeilingFraction * spinRadiusM);
}

/**
 * Ceiling height for the rotating types that don't draw one, m — the torus, sphere, disk and
 * classic O'Neill, none of which stack (see `multiDeck`). They keep the 1 km figure the whole
 * catalogue used before the spacing became a draw, so their masses are exactly as they were; only
 * the types that can actually stack are affected by the range above.
 */
export const DEFAULT_CEILING_HEIGHT_M = 1_000;

/**
 * How often a cylinder that *could* stack levels does. Rolled per habitat, because both answers
 * are legitimate builds of the same rock and which one got built is a decision rather than a
 * derivation — the same reasoning as the rotating/zero-g family split.
 *
 * The alternative is one tall floor at a larger spin radius: the mass that would have gone into
 * inner levels buys hull instead. On a 6 km host a Kalpana is either a 26.4 km-radius single floor
 * of 5,708 km², or a 21.5 km-radius stack of 5 floors totalling 17,040 km². Stacking wins on area
 * every time — by 1.6× at the small end and 9× at the ceiling — so left to the mass economics it
 * would simply always happen, and every large Kalpana on the map would look the same. A habitat
 * built for the view from one enormous 1 g floor, spending its host on radius and leaving the
 * surplus unused, is the more interesting neighbour.
 */
export const MULTI_LEVEL_PROBABILITY = 0.5;

/**
 * Where the stack stops, as a fraction of the outer floor's 1 g. Spin gravity is linear in radius
 * at fixed ω, so this is equally a fraction of the spin radius — levels run from R inward to
 * 0.8R. Two reasons for stopping there rather than continuing toward the axis: the floors stop
 * feeling terrestrial, which is the whole point of a cylinder, and a structure tiered the whole
 * way down is a Diskworld, which is already a separate type.
 */
export const DECK_MIN_GRAVITY_FRACTION = 0.8;

/**
 * The Diskworld's levels: concentric floors from the rim all the way in to the hub — no 0.8 g stop,
 * which is what distinguishes it from a stacked cylinder — DECK_SPACING_MIN_M apart, or wider on a
 * large disk so there are never more than DISKWORLD_MAX_LEVELS of them.
 *
 * Each level's roof is a conical reflector tilted DISKWORLD_REFLECTOR_TILT_DEG from the spin axis,
 * catching the sunlight that comes in through the disk's glazed face and throwing it across the floor
 * like a sun 60° up the sky. Leaning out by tan(30°) per unit of depth, that roof would meet the floor
 * below it at a depth of spacing / tan(30°); stopping DISKWORLD_HEADROOM of the spacing short of it, as
 * room at the bottom of the level, fixes the disk's depth at about 1.3 spacings (see `diskworldDepthM`).
 */
export const DISKWORLD_MAX_LEVELS = 100;
export const DISKWORLD_REFLECTOR_TILT_DEG = 30;
export const DISKWORLD_HEADROOM = 0.25;
/** Where the outermost floor sits, and the hub the innermost stops short of, as fractions of the radius. */
export const DISKWORLD_OUTER_FLOOR_FRACTION = 0.998;
export const DISKWORLD_HUB_FRACTION = 0.03;

/** Fraction of a rubble pile's void volume that ends up as usable cavern, per notes/distribution.md's porosity gate. */
export const CAVE_USABLE_VOID_FRACTION = 0.3;

/** Minimum macroporosity for Asteroid Caves — they need an actual rubble pile to hollow out. */
export const CAVE_MIN_MACROPOROSITY = 0.25;
