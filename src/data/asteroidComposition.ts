import type { SimplifiedSpectralType } from './proceduralSpectralType';
import { seededRandom } from './proceduralSeed';

/**
 * Bulk physical properties derived from an asteroid's spectral type and diameter — the shared
 * input both the habitat *distribution* generator (which gates on porosity and material tier) and
 * the habitat *sizing* math (which needs mass) read from. See notes/sizing.md, which this file
 * implements directly: bulk density is modeled as `grain_density × (1 − macroporosity)` rather
 * than a fixed density per type, because porosity ("how much rubble pile") is driven at least as
 * much by size as by composition.
 */

/** Standard gravity, m/s² — the target for every 1 g rotating habitat, and part of `r_max`. */
export const G0 = 9.81;

/**
 * Grain density (the solid material itself, no voids) in kg/m³, per notes/sizing.md. The metallic
 * pair scales with its Fe-Ni fraction — X at 40% metal sits at the bottom of the quoted 5.5–7.8
 * range, M at 70% at the top.
 */
const GRAIN_DENSITY_KG_M3: Record<SimplifiedSpectralType, number> = {
  S: 3300,
  Q: 3300,
  V: 3300,
  K: 3000,
  C: 2400,
  B: 2400,
  P: 2000,
  D: 2000,
  T: 2000,
  M: 7800,
  X: 5500,
};

/**
 * Which of notes/sizing.md's three porosity groups a type belongs to. Note this is *not* the same
 * split as `INDUSTRIAL_FAMILY` below: K groups with the stony types here (it's mechanically
 * S-like, 20–30% porosity) but with the volatile-rich types industrially (25% carbon, so it can
 * close a life-support loop). Keeping the two groupings separate is deliberate — collapsing them
 * would force one of the two to be wrong.
 */
type PorosityGroup = 'stony' | 'carbonaceous' | 'metallic';

const POROSITY_GROUP: Record<SimplifiedSpectralType, PorosityGroup> = {
  S: 'stony',
  Q: 'stony',
  V: 'stony',
  K: 'stony',
  C: 'carbonaceous',
  B: 'carbonaceous',
  P: 'carbonaceous',
  D: 'carbonaceous',
  T: 'carbonaceous',
  M: 'metallic',
  X: 'metallic',
};

/** Mid-range macroporosity in the rubble-pile regime, per notes/sizing.md's per-group figures (C/B/P/D/T 30–40%, S/Q/V/K 20–30%, M/X 30–50% — counter-intuitively high for metal, but real measured M-types like Kleopatra imply even those are often loose rubble at this scale). */
const PEAK_MACROPOROSITY: Record<PorosityGroup, number> = {
  carbonaceous: 0.35,
  stony: 0.25,
  metallic: 0.4,
};

/**
 * Macroporosity vs. diameter as a smooth curve through notes/sizing.md's three size regimes,
 * interpolated in log-diameter (the same "distance anchors" approach `generateSpectralType` uses
 * for composition) rather than jumping at each regime boundary: monolithic collision fragments
 * below ~0.2 km, the rubble-pile peak across the 0.2–200 km range most of this dataset falls in,
 * and self-gravity compacting the body back toward solid past ~200 km.
 */
function baseMacroporosity(diameterKm: number, group: PorosityGroup): number {
  const peak = PEAK_MACROPOROSITY[group];
  const anchors: [diameterKm: number, porosity: number][] = [
    [0.03, 0.02],
    [0.2, peak * 0.8],
    [1, peak],
    [100, peak],
    [200, peak * 0.55],
    [500, 0.05],
  ];
  if (diameterKm <= anchors[0][0]) return anchors[0][1];
  for (let i = 1; i < anchors.length; i++) {
    if (diameterKm <= anchors[i][0]) {
      const [prevD, prevP] = anchors[i - 1];
      const [currD, currP] = anchors[i];
      const t = (Math.log(diameterKm) - Math.log(prevD)) / (Math.log(currD) - Math.log(prevD));
      return prevP + (currP - prevP) * t;
    }
  }
  return anchors[anchors.length - 1][1];
}

/**
 * Spread of the per-object macroporosity draw, in absolute porosity points (1σ).
 *
 * `baseMacroporosity` gives the *centre* of the distribution for a size and composition group, not
 * the answer: two 10 km C-types are not both exactly 35% void. Real measurements scatter widely at
 * any given size — Carry (2012)'s compilation runs from near-solid to past 50% within a single
 * taxonomic class — because porosity records an individual body's collisional history, which is
 * the one thing a size-and-type curve cannot know.
 *
 * 0.08 puts ±2σ at ±16 points, so a nominally 35% rubble pile lands anywhere from ~19% to ~51%.
 * Drawn on its own seed stream so it can't desync anything that re-derives composition
 * independently, and clamped: below MIN it is a monolith by another name, and above MAX the body
 * has more void than rock and would not hold together.
 */
const MACROPOROSITY_SIGMA = 0.08;
const MACROPOROSITY_MIN = 0.02;
const MACROPOROSITY_MAX = 0.65;

/** Scatters a body's porosity around the curve's centre. Sum of three uniforms ≈ normal, the same cheap approximation the habitat draws use. */
function drawMacroporosity(identity: string, centre: number): number {
  const random = seededRandom(identity, 'macroporosity');
  const standardNormal = (random() + random() + random() - 1.5) / 0.5;
  return Math.min(Math.max(centre + MACROPOROSITY_SIGMA * standardNormal, MACROPOROSITY_MIN), MACROPOROSITY_MAX);
}

/**
 * How often an object in the rubble-pile size range comes out *solid* instead. notes/sizing.md
 * assumes these exist but are rare ("there are some in that 0.2-200 km size range that are solid,
 * just not many"), and this is the single dial controlling how many Robinson Terraria the map
 * ends up with — that type gates on `isMonolithic` and nothing else gates on it, so raising this
 * raises terrarium counts roughly proportionally. Deliberately a discrete roll rather than a tail
 * of the porosity distribution above: "solid enough to spin up" is a structural yes/no, and
 * making it explicit keeps the rarity tunable in one obvious place.
 */
const MONOLITHIC_PROBABILITY = 0.02;

/**
 * Which structural material tier a type builds with, per notes/sizing.md. This is the single most
 * consequential composition fact for habitat sizing: fiber-tier reaches `r_max ≈ 90 km` (polymer
 * ~152 km) and so keeps scaling with its host across this entire dataset, while metal-tier
 * plateaus at ~10.8 km and is past its ceiling on most hosts above ~1 km.
 *  - 'fiber': carbon fiber (C/B's carbon fraction) or basalt fiber (S/Q/V/K's majority
 *    silicate). Both land at effectively the same specific strength, so they're one tier here.
 *  - 'polymer': PBO fiber, for D/P/T. These are the organic-rich bodies — 30–35% carbon, with the
 *    nitrogen and oxygen PBO also needs in their organics and ices — and a rigid-rod polymer is the
 *    strongest fiber that feedstock can make, about 1.7× carbon fiber's r_max.
 *  - 'metal': M/X, metal-dominant enough (>= 40% Fe-Ni) that structure and shielding are the same
 *    material — refined to maraging steel, whose base alloy meteoritic metal already is.
 */
/**
 * The last two are **exotic tiers, and no asteroid can ever draw them** — `materialTier` below maps
 * spectral types and returns only 'fiber' or 'metal'. They exist for the hand-authored
 * megastructures (see the Bishop ring and McKendree cylinder in habitatCatalog), which are not built
 * from a host body at all: they are assumed to use the strongest materials physics permits rather
 * than whatever their neighbourhood happened to be made of.
 *
 * Keeping them out of `materialTier` is what makes the whole 1.5M-object catalogue provably
 * unaffected by adding them. It also reflects the setting: a civilisation that can spin 30 GPa fibre
 * does not use it to reinforce an ordinary 2 km torus, it builds something 1,000 km across.
 */
export type MaterialTier = 'metal' | 'fiber' | 'polymer' | 'nanotube' | 'graphene';

export function materialTier(spectralType: SimplifiedSpectralType): MaterialTier {
  if (spectralType === 'M' || spectralType === 'X') return 'metal';
  if (spectralType === 'D' || spectralType === 'P' || spectralType === 'T') return 'polymer';
  return 'fiber';
}

/**
 * What a rotating habitat's structure is actually spun or forged from. `materialTier` above fixes
 * the *strength* numbers; this names the specific feedstock inside a tier, which is a display
 * distinction rather than a structural one — notes/sizing.md puts carbon fiber and basalt fiber at
 * effectively the same specific strength, which is precisely why they share the 'fiber' tier. The
 * other two tiers have one feedstock each, so for them the name and the tier say the same thing.
 *
 * K is the boundary case: 25% carbon (enough to close a life-support loop, hence its industrial
 * grouping) but silicate-majority and mechanically S-like, so it draws basalt here — the same call
 * POROSITY_GROUP makes for the same reason.
 *
 * Note that no body here builds structure out of ice, even the types the inspector glosses as
 * "icy": D/P/T are organic-rich and spin their skeletons from that, and water ice at ~1 MPa
 * allowable stress could not hold a 1 g hull together at any useful radius.
 */
export const STRUCTURAL_MATERIAL: Record<SimplifiedSpectralType, string> = {
  M: 'Maraging steel',
  X: 'Maraging steel',
  S: 'Basalt fiber',
  Q: 'Basalt fiber',
  V: 'Basalt fiber',
  K: 'Basalt fiber',
  C: 'Carbon fiber',
  B: 'Carbon fiber',
  P: 'PBO fiber',
  D: 'PBO fiber',
  T: 'PBO fiber',
};

/** Allowable working tensile stress (Pa) and density (kg/m³) per tier — together these fix `r_max = σ_allow / (ρ · g)`, which notes/sizing.md quotes as ~10.8 km (metal), ~90.6 km (fiber) and ~151.6 km (polymer). */
export const TIER_MATERIAL: Record<MaterialTier, { allowableStressPa: number; densityKgM3: number }> = {
  // Maraging steel (grade 250: Fe-18Ni-8Co-5Mo): 1.7 GPa yield over a safety factor of 2. Meteoritic
  // metal is already iron-nickel with a trace of cobalt, so it needs topping up rather than
  // alloying from scratch — a refinement step crude forged Fe-Ni (150 MPa, r_max 1.96 km) was
  // missing, and the reason every metal habitat used to plateau at the same ~2 km torus.
  metal: { allowableStressPa: 850e6, densityKgM3: 8000 },
  fiber: { allowableStressPa: 2.4e9, densityKgM3: 2700 },
  // PBO (poly-p-phenylene benzobisoxazole) fiber: 5.8 GPa ultimate over a safety factor of 2.5 — a
  // notch above everything else's 2, because a polymer loses strength under permanent load (stress
  // rupture) and to moisture, both of which a hull that holds for a century has to allow for.
  polymer: { allowableStressPa: 2.32e9, densityKgM3: 1560 },
  // The exotic pair, quoted the same way the two above are: a literature ultimate strength divided by
  // a safety factor of 2 (notes/sizing.md applies the same to Fe-Ni's 300 MPa yield and carbon
  // fibre's ~4.8 GPa). Both are measured figures, not speculation — which is the point of stopping
  // here rather than inventing something stronger.
  //  - nanotube: spun CNT fibre, 60 GPa ultimate at 1300 kg/m³ -> r_max 2,352 km.
  //  - graphene: monolayer intrinsic strength, 130 GPa (Lee et al. 2008) at graphite's 2200 kg/m³
  //    -> r_max 3,012 km. The strongest tier this project will have, because it is the strongest
  //    tensile material anyone has measured.
  nanotube: { allowableStressPa: 30e9, densityKgM3: 1300 },
  graphene: { allowableStressPa: 65e9, densityKgM3: 2200 },
};

/**
 * Maximum spin radius a tier can structurally sustain at 1 g, independent of the host asteroid
 * entirely — `r_max = σ_allow / (ρ · g)`. Metres. This is the radius at which a hull can only just
 * hold *itself* together, carrying no shielding, no soil and nobody: an asymptote the structural
 * mass diverges at, never a size anything is built to. See `maxUsefulSpinRadiusM`.
 */
export function maxSpinRadiusM(tier: MaterialTier): number {
  const { allowableStressPa, densityKgM3 } = TIER_MATERIAL[tier];
  return allowableStressPa / (densityKgM3 * G0);
}

/**
 * The largest spin radius actually worth building, metres — exactly half `r_max`, which is where a
 * hull's own structure first weighs as much as the shielding it is holding up (see
 * `ringStructuralMassKgPerM2`: the surcharge is `R/(r_max − R)`, which reaches 1 at `r_max/2`).
 *
 * This is a real cap, not a formality. Without it the sizing solve degenerates: spare host mass
 * has no competing use, so a rich host spends *everything* creeping toward the asymptote — a 13 km
 * metallic body was buying a 4.8 km² torus with 1.6×10¹² t of structure, ten thousand times its
 * own shielding, for a few extra metres of radius. notes/sizing.md names the same line for the
 * same reason: "past a certain size, the structure itself will require more than 10 t per m² of
 * material just to maintain mechanical strength. We don't want to go past this point, as then it
 * means material is being wasted — adding extra wall thickness instead of habitable area."
 */
export function maxUsefulSpinRadiusM(tier: MaterialTier): number {
  return maxSpinRadiusM(tier) / 2;
}

/** Fe-Ni mass fraction, from notes/background.md's composition table — sets metal-tier shielding-eligible mass, and the value of a metallic body as a mining target. */
const METAL_FRACTION: Record<SimplifiedSpectralType, number> = {
  M: 0.7,
  X: 0.4,
  Q: 0.25,
  S: 0.2,
  K: 0.15,
  V: 0.05,
  B: 0.05,
  C: 0,
  P: 0,
  T: 0,
  D: 0,
};

/** Water-ice mass fraction, from notes/background.md — the outer system's most valuable export, and what makes C/P/D worth mining out past Jupiter where metal wouldn't repay the transit. */
const WATER_FRACTION: Record<SimplifiedSpectralType, number> = {
  D: 0.3,
  P: 0.25,
  T: 0.25,
  B: 0.15,
  C: 0.1,
  K: 0,
  S: 0,
  Q: 0,
  V: 0,
  M: 0,
  X: 0,
};

/** Carbon/organics mass fraction, from notes/background.md — biomass feedstock, and the carbon-fiber structural material for the volatile-rich family. */
const CARBON_FRACTION: Record<SimplifiedSpectralType, number> = {
  D: 0.35,
  P: 0.3,
  T: 0.3,
  K: 0.25,
  C: 0.2,
  B: 0.15,
  S: 0,
  Q: 0,
  V: 0,
  M: 0,
  X: 0,
};

export interface AsteroidComposition {
  spectralType: SimplifiedSpectralType;
  diameterKm: number;
  grainDensityKgM3: number;
  macroporosity: number;
  /** True for the rare solid body in the rubble-pile size range — the sole gate on Robinson Terraria (see MONOLITHIC_PROBABILITY). */
  isMonolithic: boolean;
  bulkDensityKgM3: number;
  volumeM3: number;
  massKg: number;
  tier: MaterialTier;
  /**
   * Mass usable as habitat shielding, per notes/sizing.md step 2: effectively all of it for
   * fiber-tier (the fiber skeleton's own feedstock need is a rounding error against the 10 t/m²
   * shielding budget), but only the Fe-Ni fraction for metal-tier, where the silicate gangue is a
   * separate byproduct rather than usable structure.
   */
  shieldingMassKg: number;
  metalFraction: number;
  waterFraction: number;
  carbonFraction: number;
}

/**
 * Derives an asteroid's bulk properties from the two things always known about it (diameter and
 * spectral type), plus one seeded roll for whether it came out solid. `identity` seeds that roll
 * the same way every other procedural property is seeded — a stable per-object designation, never
 * a buffer index (see proceduralSeed.ts).
 */
export function asteroidComposition(
  identity: string,
  spectralType: SimplifiedSpectralType,
  diameterKm: number,
): AsteroidComposition {
  const grainDensityKgM3 = GRAIN_DENSITY_KG_M3[spectralType];
  const group = POROSITY_GROUP[spectralType];
  // Only bodies in the rubble-pile size range get the monolithic roll at all: outside it,
  // notes/sizing.md already has them near-solid (small collision fragments) or self-compacted
  // (dwarf-planet-adjacent), so "solid" there is the norm rather than the rare exception.
  const inRubbleRegime = diameterKm >= 0.2 && diameterKm <= 200;
  const isMonolithic = inRubbleRegime && seededRandom(identity, 'monolithic')() < MONOLITHIC_PROBABILITY;
  // A monolith is solid by definition, so it skips the draw; everything else scatters around the
  // size-and-group curve rather than sitting exactly on it.
  const macroporosity = isMonolithic
    ? 0.03
    : drawMacroporosity(identity, baseMacroporosity(diameterKm, group));

  const bulkDensityKgM3 = grainDensityKgM3 * (1 - macroporosity);
  const radiusM = (diameterKm * 1000) / 2;
  const volumeM3 = (4 / 3) * Math.PI * radiusM ** 3;
  const massKg = volumeM3 * bulkDensityKgM3;
  const tier = materialTier(spectralType);
  const metalFraction = METAL_FRACTION[spectralType];

  return {
    spectralType,
    diameterKm,
    grainDensityKgM3,
    macroporosity,
    isMonolithic,
    bulkDensityKgM3,
    volumeM3,
    massKg,
    tier,
    shieldingMassKg: tier === 'metal' ? massKg * metalFraction : massKg,
    metalFraction,
    waterFraction: WATER_FRACTION[spectralType],
    carbonFraction: CARBON_FRACTION[spectralType],
  };
}
