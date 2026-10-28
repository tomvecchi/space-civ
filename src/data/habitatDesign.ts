import type { HabitatType } from './habitatCatalog';

/**
 * The structured description of one habitat — what it is, in numbers.
 *
 * This is the layer between "how a habitat came to be" and "how it is shown". There are two ways to
 * arrive at a record and exactly one way to read one:
 *
 *   procedural (habitatSizing.habitatDesign)  ─┐
 *                                              ├─→ HabitatDesign ─→ habitatRows() ─→ inspector
 *   authored (data-pipeline/synthetic-bodies)  ─┘                 └─→ (later) habitat meshes
 *
 * Before this existed, the sizing pass computed a dozen numerics per habitat and immediately
 * formatted each into a display string, keeping only the population. That left nowhere for a
 * hand-authored object to plug in except at the very end, as strings — so authored habitats ended
 * up with an ad-hoc subset of the rows a generated one of the same type shows. Keeping the numbers
 * fixes that by construction: nothing downstream reads anything but this record, so there is no
 * longer a shape an authored habitat can take that a generated one can't, or vice versa.
 *
 * Two conventions keep the display layer free of physics, and are worth preserving:
 *
 *  - **An optional field's presence is its row's visibility condition.** `levelCount` is set iff
 *    stacking was on the table for this type and radius; `metalYieldKg` iff the host actually
 *    yields metal. `habitatRows` checks presence and never re-evaluates the predicate.
 *  - **Anything reconstructible from stored fields is derived when rendering, never stored.** The
 *    array span is √panelArea; the zero-g density is volume over population; the energy draw is a
 *    function of type, population and floor area. Storing them would let an authored record
 *    contradict itself, which is the whole failure mode this record exists to prevent.
 */
export interface HabitatDesign {
  /** Must agree with `geometry.kind` — see {@link GEOMETRY_KIND_FOR_TYPE}. */
  type: HabitatType;
  /** Residents. Absent for the uninhabited vocations (solar arrays, mining) and undeveloped rock. */
  population?: number;
  /**
   * Floor area the habitat has to light, m². Set by every type that has a floor; deliberately
   * absent for the weightless types (Millennial Sphere, Asteroid Caves, Modular), which have no landscape to
   * illuminate — that cost is already inside POWER_PER_RESIDENT_W. Rendered as "Habitable area",
   * or "Enclosed area" for the tented types.
   */
  habitableAreaM2?: number;
  /**
   * What the structure is built of, as displayed. The one genuinely non-numeric field: it is a
   * material *name* (see STRUCTURAL_MATERIAL, and the terrarium's raw-rock variants), not something
   * recoverable from the geometry once the host's composition is out of the picture.
   */
  structuralMaterial?: string;
  /** Which constraint actually bound this design — the row that reads as the block's conclusion. */
  limitingFactor?: LimitingFactor;
  geometry: HabitatGeometry;
}

/**
 * What bound the design. A code rather than a display string so the inspector, the validator and
 * any future consumer agree on the set — and so the eleven phrasings live in one table.
 */
export type LimitingFactor = keyof typeof LIMITING_FACTOR_LABEL;

export const LIMITING_FACTOR_LABEL = {
  /** The hull reached the radius past which structure outweighs the shielding it carries, leaving host mass unused. */
  structuralStrength: 'Structural strength',
  /** The host simply had no more mass to spend. */
  hostShieldingMass: 'Host shielding mass',
  /** Running at the limit of what the skin can radiate. */
  heatRejection: 'Heat rejection',
  /** Sitting well under the thermal ceiling — a decision about room per resident, not a constraint. */
  roomPerResident: 'Room per resident',
  /** The tether ate the budget that would otherwise have bought more sphere. */
  tetherMass: 'Tether mass',
  /** Past the crossover where holding the air in costs more than shielding it. */
  pressureWall: 'Pressure wall',
  /** Past the crossover where the air *itself* outweighs the shielding around it — 25 km for a fiber-tier sphere, where the wall only catches up at 458 km. */
  atmosphereMass: 'Atmosphere mass',
  /** A cave system's volume comes from the rubble pile's own void space, not a mass budget. */
  rubblePileVoidVolume: 'Rubble-pile void volume',
  /** A tent covers the ground there is, and that is that. */
  hostSurfaceArea: 'Host surface area',
  /** Nothing bound it: a full 1 g, with spin to spare. */
  hostDiameterFullG: 'Host diameter (full 1 g)',
  /** How hard the raw, unengineered rock can be spun. */
  rawRockStrength: 'Raw rock strength',
  /** The 2 rpm comfort ceiling, which binds on the smallest hosts. */
  spinComfort: 'Spin comfort (2 rpm)',
} as const;

/**
 * The computational shapes the habitat types reduce to. Several types share a shape
 * (the eight rotating geometries differ only by their area coefficients; the two tented types by
 * how much surface they enclose), which is why the geometry union is keyed on this rather than on
 * `HabitatType` directly.
 */
export type HabitatGeometryKind = HabitatGeometry['kind'];

export type HabitatGeometry =
  | RotatingDesign
  | DumbbellDesign
  | MillennialSphereDesign
  | CavesDesign
  | ModularDesign
  | TentedDesign
  | TerrariumDesign
  | SolarArrayDesign
  | MiningDesign
  | ComputroniumDesign
  | StatiteDesign
  | { kind: 'undeveloped' };

/** The eight spin-gravity geometries in ROTATING_GEOMETRY. Masses are complex totals, already multiplied by `hullCount`; per-hull is the total over that count. */
export interface RotatingDesign {
  kind: 'rotating';
  /** 1, or the 2/4/6/8 of an O'Neill complex. Shown only when more than one. */
  hullCount: number;
  spinRadiusM: number;
  /** Present only for the types with a length coefficient — a torus and a disk have no length. */
  lengthM?: number;
  spinRateRpm: number;
  /**
   * Sealed height above a floor, m — equally the level spacing when there is a stack, since a stack
   * is that one layer repeated inward. Present only for the types that draw it (the stacking
   * cylinders); absent means DEFAULT_CEILING_HEIGHT_M, which is what every non-stacking type has.
   */
  ceilingHeightM?: number;
  /** Floors including the 1 g surface. Present iff stacking was on the table (a multi-deck type above `minMultiLevelRadiusM` for its own ceiling), so `1` here means "chose not to stack" rather than "couldn't". */
  levelCount?: number;
  densityPerKm2: number;
  shieldingMassKg: number;
  structuralMassKg: number;
  /**
   * The solar arrays powering it, m² — present inside SOLAR_POWER_MAX_AU, absent past it — and on the open-to-space
   * megastructures, which are lit and powered by their own fusion suns — where it runs
   * on fusion (see `fusionPlant`). Where they're mounted isn't stored: it follows from this area and the
   * geometry (see `powerMounting`).
   */
  solarArrayAreaM2?: number;
  /**
   * A Kalpana or Hempsell's radiator ring, m² over every hull (one face; it radiates from both) —
   * present only when its residents and lighting make more heat than its hull can shed (see
   * `radiatorBelt`), as on a Millennial Sphere. Never on any other spun type.
   */
  radiatorAreaM2?: number;
}

/** Spheres on a spun tether. The spin radius is the tether, not any habitat dimension. */
export interface DumbbellDesign {
  kind: 'dumbbell';
  sphereCount: number;
  sphereRadiusM: number;
  /** The sphere's geometric capacity; fewer are fitted out when heat rejection binds first, which is what `habitableAreaM2` reports. */
  floorsPerSphere: number;
  spinRadiusM: number;
  spinRateRpm: number;
  densityPerKm2: number;
  shieldingMassKg: number;
  /** Landscape, buildings and air on every floor inside the spheres — the same load a cylinder's decks carry. Past a ~960 m sphere it outweighs the shells, which is what stops the type's floor area outrunning its host. */
  deckMassKg: number;
  tetherMassKg: number;
  /**
   * The solar arrays powering it, m² — present inside SOLAR_POWER_MAX_AU, absent past it, where it runs
   * on fusion (see `fusionPlant`). Where they're mounted isn't stored: it follows from this area and the
   * geometry (see `powerMounting`).
   */
  solarArrayAreaM2?: number;
}

export interface MillennialSphereDesign {
  kind: 'millennialSphere';
  radiusM: number;
  enclosedVolumeM3: number;
  /** Multiples of what a plain sphere can radiate from its own skin. Shown only when thermally limited. */
  thermalLoad: number;
  populationLimitedBy: ZeroGLimit;
  shieldingMassKg: number;
  pressureWallMassKg: number;
  /**
   * The enclosed atmosphere, `V·ρ`. A real import cost, and the one every other pressurised type was
   * already paying through its floors' `ρ·h` load while this one wasn't — see
   * `millennialSphereAirMassKg`. It outweighs the shielding from 25 km up, and the pressure wall by
   * 18× at fiber tier, so it is usually the largest number in this record.
   */
  airMassKg: number;
  /**
   * The radiator belt round its equator, m² (one face; it radiates from both) — present only when its
   * people make more heat than its skin can shed, past 1× its thermal load. See `radiatorBelt`.
   */
  radiatorAreaM2?: number;
  /**
   * The arrays powering it, m² — present for a sphere inside SOLAR_POWER_MAX_AU, absent past it, where it
   * runs on fusion (see `fusionPlant`). Absent too on an authored sphere that doesn't say, which reads
   * as fusion: a Virga sphere's suns are fusion suns.
   */
  solarArrayAreaM2?: number;
}

/**
 * A sphere of computronium — a Moon Brain. Not a habitat: it holds no residents, and what it holds
 * instead is not modelled beyond the power it runs at.
 *
 * Everything here follows from what it can radiate. A computer converts all its input power into heat,
 * so what it can think is capped by its radiators — its skin, and the liquid-metal streams it throws
 * up off that skin — and the interior is structure and coolant rather than active logic, which is why
 * `powerW` is a function of areas and temperatures and not of volume. The same reasoning is why nobody
 * proposes a *solid* planet-sized computer.
 */
export interface ComputroniumDesign {
  kind: 'computronium';
  radiusM: number;
  /** The radiating skin, 4πR². */
  surfaceAreaM2: number;
  /** What that skin is held at, K. See COMPUTRONIUM_TEMPERATURE_K for why hotter means more thinking. */
  operatingTemperatureK: number;
  /** The liquid-metal droplet streams that cool its hot tier (see MOON_BRAIN_FOUNTAINS): how many, and their radiating area — both faces of every sheet. */
  streamCount: number;
  streamAreaM2: number;
  /** The metal's temperature leaving the launchers and reaching the collectors, K. */
  streamLaunchTemperatureK: number;
  streamCatchTemperatureK: number;
  /** What the streams radiate, W — `streamAreaM2 · q`, see dropletSheetFluxWPerM2. */
  streamPowerW: number;
  /** Power dissipated, W — the skin's `surfaceAreaM2 · εσT⁴` plus `streamPowerW`. Equal to the power drawn, a computer being a perfectly efficient heater. */
  powerW: number;
  massKg: number;
}

/**
 * A Dyson-swarm statite: a black graphene membrane that **hovers** on sunlight instead of orbiting.
 *
 * The record is short because almost everything about one follows from a single ratio. A sail at
 * STATITE_AREAL_DENSITY_KG_PER_M2 — 0.77 g/m², about 1,000 layers of graphene — feels exactly as much
 * radiation pressure as the Sun's gravity, at *any* distance, so `massKg` is not an independent
 * quantity: it is `sailAreaM2` times that density, and the validator enforces it. Get it wrong and
 * the thing is a satellite, not a statite.
 *
 * `sailAreaM2` is then a free authoring choice, which makes this the one geometry in the catalogue
 * with no size limit at all — there is no `r_max`, no pressure wall, no thermal cap on *area*, since
 * both sides of a sail's heat balance scale with it. The single thing that is not free is how close
 * in it may sit: see STATITE_MIN_DISTANCE_AU, which the validator also enforces.
 *
 * There is deliberately no orbital period, altitude or station-keeping budget here, because a statite
 * has none of those. See the `statite` orbit kind in syntheticBodies.
 */
export interface StatiteDesign {
  kind: 'statite';
  sailAreaM2: number;
  /** Sail plus payload. Fixed by the area, not chosen — see the class comment. */
  massKg: number;
  /** Sunlight intercepted, W, at `referenceDistanceAU`. Intercepted rather than *delivered*: a black sail absorbs all of it and what the array then does with the heat is not modelled, the same call the Moon Brains make about computation. */
  interceptedPowerW: number;
  /** Where `interceptedPowerW` is quoted, AU. Hovering itself is distance-free, so the power figure is the only part of the record that needs a stated distance — which is why one authored entry is one shell. */
  referenceDistanceAU: number;
}

export interface CavesDesign {
  kind: 'caves';
  /** Void fraction of the host rubble pile, 0–1. */
  macroporosity: number;
  cavernVolumeM3: number;
  thermalLoad: number;
  populationLimitedBy: ZeroGLimit;
  /**
   * The solar arrays powering it, m² — present inside SOLAR_POWER_MAX_AU, absent past it, where it runs
   * on fusion (see `fusionPlant`). Always separate, stationary arrays (see `powerMounting`).
   */
  solarArrayAreaM2?: number;
}

/**
 * A modular station: identical pressurised cylinders (MODULE_RADIUS_M by MODULE_LENGTH_M), docked
 * together with solar arrays and radiators — for the smallest hosts, which can't afford a Millennial
 * Sphere worth the name (see MILLENNIAL_MIN_RADIUS_M). The host's mass buys shielded modules, and its
 * people fill them at MODULAR_VOLUME_PER_RESIDENT_M3.
 *
 * Unlike a sphere it isn't bounded by what its skin can radiate: a station carries radiators for all
 * of its heat, as every spacecraft does, so there is no thermal load to state.
 */
export interface ModularDesign {
  kind: 'modular';
  moduleCount: number;
  moduleRadiusM: number;
  moduleLengthM: number;
  /** All the modules together, `moduleCount · π·r²·L`. */
  pressurisedVolumeM3: number;
  shieldingMassKg: number;
  /**
   * The arrays powering it, m² — present for a station inside SOLAR_POWER_MAX_AU, absent past it,
   * where it runs on fusion instead.
   */
  solarArrayAreaM2?: number;
  /** Radiators shedding all its residents' heat, m² (one face; they radiate from both). */
  radiatorAreaM2: number;
}

/** Whether a weightless habitat's population ran out of sealed volume or of skin to radiate through. */
export type ZeroGLimit = 'volume' | 'thermal';

export interface TentedDesign {
  kind: 'tented';
  /** How much of the host's surface ends up under a membrane, 0–1: a crater field roofs a fraction, a tented asteroid all of it. */
  enclosedFraction: number;
  densityPerKm2: number;
  /** The host body's own surface gravity, m/s² — what residents actually stand in. */
  surfaceGravityMS2: number;
  /**
   * The solar arrays powering it, m² — present inside SOLAR_POWER_MAX_AU, absent past it, where it runs
   * on fusion (see `fusionPlant`). Always separate, stationary arrays (see `powerMounting`).
   */
  solarArrayAreaM2?: number;
}

/** A cylinder hollowed out of a solid monolith and spun up, so its size is the host's and what varies is the gravity inside. */
export interface TerrariumDesign {
  kind: 'terrarium';
  cavityRadiusM: number;
  cavityLengthM: number;
  cavityGravityMS2: number;
  spinRateRpm: number;
  densityPerKm2: number;
  /**
   * The solar arrays powering it, m² — present inside SOLAR_POWER_MAX_AU, absent past it, where it runs
   * on fusion (see `fusionPlant`). Where they're mounted isn't stored: it follows from this area and the
   * geometry (see `powerMounting`).
   */
  solarArrayAreaM2?: number;
}

/** Solar datacenters and beamed-energy complexes: the same array, differing in how much of its output stays home as heat. */
export interface SolarArrayDesign {
  kind: 'solarArray';
  panelAreaM2: number;
  /** At perihelion — the worst case the array has to survive. */
  panelTemperatureK: number;
  electricalPowerW: number;
  radiatorAreaM2: number;
}

export interface MiningDesign {
  kind: 'mining';
  hostMassKg: number;
  /** Present only when the host actually yields metal; absent rather than zero. */
  metalYieldKg?: number;
  waterYieldKg?: number;
  /** How far through the host the operation has got, 0–1. Always 1 for mining remains. */
  extractionFraction: number;
}

/**
 * Which geometry each type resolves to. Exhaustive over HabitatType by construction, which is what
 * lets the validator check an authored record's `type` against its `geometry.kind`.
 */
export const GEOMETRY_KIND_FOR_TYPE: Record<HabitatType, HabitatGeometryKind> = {
  dumbbell: 'dumbbell',
  stanfordTorus: 'rotating',
  bernalSphere: 'rotating',
  oneillClassic: 'rotating',
  kalpana: 'rotating',
  hempsell: 'rotating',
  diskworld: 'rotating',
  robinsonTerrarium: 'terrarium',
  bishopRing: 'rotating',
  mckendreeCylinder: 'rotating',
  virgaSphere: 'millennialSphere',
  moonBrain: 'computronium',
  dysonStatite: 'statite',
  millennialSphere: 'millennialSphere',
  tentedCraters: 'tented',
  tentedAsteroid: 'tented',
  asteroidCaves: 'caves',
  modular: 'modular',
  solarDatacenter: 'solarArray',
  beamedEnergyComplex: 'solarArray',
  miningComplex: 'mining',
  miningRemains: 'mining',
  undeveloped: 'undeveloped',
};

/**
 * Which limiting factors each geometry can legitimately report. Used by the validator, and worth
 * having as data rather than scattered through the sizing branches: it is the compact statement of
 * what can actually bind each design.
 */
export const LIMITING_FACTORS_FOR_KIND: Record<HabitatGeometryKind, readonly LimitingFactor[]> = {
  rotating: ['structuralStrength', 'hostShieldingMass'],
  dumbbell: ['heatRejection', 'tetherMass', 'hostShieldingMass'],
  millennialSphere: ['heatRejection', 'roomPerResident', 'atmosphereMass', 'pressureWall', 'hostShieldingMass'],
  caves: ['heatRejection', 'roomPerResident', 'rubblePileVoidVolume'],
  // Every module the host's mass can shield; nothing else gets a say.
  modular: ['hostShieldingMass'],
  tented: ['hostSurfaceArea'],
  terrarium: ['hostDiameterFullG', 'rawRockStrength', 'spinComfort'],
  solarArray: [],
  // The only thing that ever limits a computer of this scale is getting the heat back out.
  computronium: ['heatRejection'],
  // Nothing to name: a statite's size is a free choice, since the hover condition is a *ratio* and
  // holds at any area as long as the mass scales with it.
  statite: [],
  mining: [],
  undeveloped: [],
};
