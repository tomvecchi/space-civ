import type { MinorPlanetCategory } from './minorPlanetClassification';
import { seededRandom, weightedChoice } from './proceduralSeed';

/**
 * Simplified taxonomic alphabet for procedurally-generated spectral types — the broad Tholen-style
 * complexes (S, C, X, D, P, V, T, K, Q, M, B), not the ~100+ fine SMASSII subtypes (Sq, Xk, Cgh, …)
 * that appear among the small number of *real* classifications this dataset has (see this
 * feature's investigation: only 0.14% of the ~1.5M minor planets have one at all). A habitat's
 * eventual type only needs the broad composition signal (rocky / metallic / carbonaceous / icy /
 * basaltic), so the extra resolution real surveys report isn't worth reproducing here.
 */
export type SimplifiedSpectralType = 'S' | 'C' | 'X' | 'D' | 'P' | 'V' | 'T' | 'K' | 'Q' | 'M' | 'B';

/**
 * Maps every real Tholen/SMASSII parent letter this dataset's raw `spec_B`/`spec_T` values can
 * start with (plus the Mahlke taxonomy's Trojan-specific 'Z') down to the closest of the 11
 * simplified classes above, so a real classification collapses to exactly this alphabet the same
 * way a procedurally-generated one already is — see `normalizeSpectralType`.
 *  - F, G (Tholen sub-classes of the C-complex) collapse to C.
 *  - E (grouped with M/P into Tholen's X-class whenever albedo was unknown) collapses to X.
 *  - A, L, O ("S-like": olivine-rich, reddish silicate, ordinary-chondrite-like) collapse to S.
 *  - R (basaltic/olivine, like V) collapses to V.
 *  - Z (an ultra-red Trojan class) collapses to D, this dataset's stand-in for "icy/organic-rich".
 */
const PARENT_LETTER_TO_SIMPLIFIED: Partial<Record<string, SimplifiedSpectralType>> = {
  S: 'S',
  Q: 'Q',
  V: 'V',
  C: 'C',
  B: 'B',
  X: 'X',
  P: 'P',
  D: 'D',
  T: 'T',
  K: 'K',
  M: 'M',
  A: 'S',
  L: 'S',
  O: 'S',
  F: 'C',
  G: 'C',
  E: 'X',
  R: 'V',
  Z: 'D',
};

/**
 * Normalizes a real spectral-type string (Tholen or SMASSII) down to this app's 11-letter
 * simplified alphabet, so downstream code (the eventual habitat generator, but also the inspector
 * sidebar's descriptor lookup) only ever has to handle 11 cases rather than the ~123 distinct raw
 * strings this dataset's real (0.14%-coverage) classifications actually contain.
 *
 * Takes just the first letter — that alone handles every irregular form the raw data has without
 * enumerating them: uncertain-suffix markers (`S:`, `CD::`) and multi-class ambiguous combination
 * codes (`XC`, `CBU`, `DXCU`) all resolve correctly, since SBDB's own convention lists the most
 * likely class first even for an ambiguous multi-class string — this only ever loses the
 * *secondary* possibility, never the primary classification.
 *
 * Returns `undefined` for a value with no real letter to collapse (a bare `'U'`, "completely
 * unclassified", the one first-letter this dataset has that isn't a real taxonomic class at all)
 * or an unrecognized first letter — callers should treat that exactly like no classification
 * existing at all (see MinorPlanetField.getInspectableAt, which falls back to
 * `generateSpectralType` and marks the result 'estimated' in that case).
 */
export function normalizeSpectralType(rawSpectralType: string): SimplifiedSpectralType | undefined {
  const firstLetter = rawSpectralType.trim().charAt(0).toUpperCase();
  return PARENT_LETTER_TO_SIMPLIFIED[firstLetter];
}

type WeightTable = Record<SimplifiedSpectralType, number>;

const ZERO_WEIGHTS: WeightTable = { S: 0, C: 0, X: 0, D: 0, P: 0, V: 0, T: 0, K: 0, Q: 0, M: 0, B: 0 };

/**
 * NEOs are a dynamically-mixed grab-bag drawn from several source regions (mostly the inner/mid
 * main belt, some from the Jupiter-family-comet population) rather than sitting at one characteristic
 * distance, so real surveys report one aggregate distribution instead of one that varies with an
 * NEO's instantaneous `a` — unlike every other category below, this one isn't distance-interpolated.
 * Roughly follows combined-survey figures (MANOS, MITHNEOS): S-complex ~55% (split S/Q), C-complex
 * ~15% (split C/B), X ~10%, V ~5%, D ~3%, the remainder spread across T/K/M/P.
 */
const NEO_WEIGHTS: WeightTable = {
  ...ZERO_WEIGHTS,
  S: 45,
  Q: 10,
  C: 10,
  B: 5,
  X: 10,
  V: 5,
  D: 3,
  T: 4,
  K: 4,
  M: 2,
  P: 2,
};

/**
 * Distance anchors for everything else, sorted by semi-major axis (AU) — `weightsForSemiMajorAxis`
 * linearly interpolates between the two bracketing anchors (clamping flat beyond the first/last),
 * giving one smooth curve across the whole main-belt-to-Kuiper-belt range rather than a hard jump
 * at each category boundary (a Hilda at the bottom of the "trojan" bucket blends continuously from
 * the outer main belt into true-Trojan-like territory, a Centaur blends from Trojan-like into
 * KBO-like as `a` grows, etc.). Sourced from region-specific literature rather than this app's own
 * data — the investigation behind this feature found the dataset's ~2,174 real classifications
 * cover only 0.14% of objects and essentially none beyond the main belt (5 of 8,339 objects with
 * a > 5.5 AU), so there's no real per-region sample here to calibrate against directly. The
 * *shape* below is what surveys report, not a guess:
 *  - Main belt: DeMeo & Carry (2014), "the taxonomic distribution of asteroids" — S-complex ~60%
 *    inner belt, primitive complex (C/P/D/B) rising to ~55% outer belt.
 *  - Jupiter Trojans: Emery et al. (2011) / Grav et al. (2012) — D-type dominant (~50-70%), most
 *    of the remainder P-type, only a trace of S/C/V.
 *  - Centaurs/KBOs: well-established bimodal grey/red surface-color split (e.g. Tegler & Romanishin
 *    and follow-ups) — approximated here as split between D (red) and P (grey/neutral) rather than
 *    modeling the real BB/BR/IR/RR color-class system, which isn't a Tholen/SMASS taxonomy anyway.
 *
 * **No X beyond Jupiter.** Tholen's X-class is an albedo-degenerate bucket — E (high), M (metal),
 * and P (low) collapse into it whenever albedo is unknown — so a real outer-system survey reporting
 * "X" is reporting a dark primitive body, i.e. this alphabet's P. But `materialTier` reads X as
 * metal-dominant (>= 40% Fe-Ni), which past the belt would put forged Fe-Ni hulls on bodies that
 * are ice, organics and silicate dust. There is no Kuiper-belt differentiated metal core to draw
 * from, so the X share folds into P from the Trojan anchor outward, and each anchor's P weight
 * carries it. This is why 174567 Varda came out metallic before.
 */
const DISTANCE_ANCHORS: { semiMajorAxisAU: number; weights: WeightTable }[] = [
  // Inner main belt (~2.2 AU): S-complex dominant.
  {
    semiMajorAxisAU: 2.2,
    weights: { ...ZERO_WEIGHTS, S: 55, Q: 3, V: 6, C: 10, B: 3, X: 12, P: 1, D: 1, T: 2, K: 4, M: 3 },
  },
  // Outer main belt (~3.3 AU): primitive complex (C/P/D/B) now the majority.
  {
    semiMajorAxisAU: 3.3,
    weights: { ...ZERO_WEIGHTS, S: 10, C: 30, B: 8, X: 14, P: 12, D: 10, T: 6, K: 5, M: 5 },
  },
  // Jupiter Trojans (~5.2 AU — this bucket's inner edge, around 4 AU, also covers the Hilda group).
  // Objects between 4 AU and here still blend in the outer belt's X/M, which is intended: that end
  // of the bucket is Hilda territory, not true Trojans.
  {
    semiMajorAxisAU: 5.2,
    weights: { ...ZERO_WEIGHTS, D: 50, P: 32, C: 8, T: 5, B: 3, K: 2 },
  },
  // Centaurs (~8 AU).
  {
    semiMajorAxisAU: 8.0,
    weights: { ...ZERO_WEIGHTS, D: 45, P: 40, C: 8, T: 5, K: 2 },
  },
  // Kuiper Belt and beyond (>= 30.1 AU) — overwhelmingly icy; D/P stand in for "icy body" flavor.
  // Clamping flat past this anchor also covers the scattered disk, whose surfaces are the same
  // population seen on more eccentric orbits.
  {
    semiMajorAxisAU: 30.1,
    weights: { ...ZERO_WEIGHTS, D: 50, P: 45, T: 5 },
  },
];

function lerpWeights(a: WeightTable, b: WeightTable, t: number): WeightTable {
  const result = { ...ZERO_WEIGHTS };
  for (const key of Object.keys(result) as SimplifiedSpectralType[]) {
    result[key] = a[key] + (b[key] - a[key]) * t;
  }
  return result;
}

function weightsForSemiMajorAxis(semiMajorAxisAU: number): WeightTable {
  if (semiMajorAxisAU <= DISTANCE_ANCHORS[0].semiMajorAxisAU) return DISTANCE_ANCHORS[0].weights;
  for (let i = 1; i < DISTANCE_ANCHORS.length; i++) {
    if (semiMajorAxisAU <= DISTANCE_ANCHORS[i].semiMajorAxisAU) {
      const prev = DISTANCE_ANCHORS[i - 1];
      const curr = DISTANCE_ANCHORS[i];
      const t = (semiMajorAxisAU - prev.semiMajorAxisAU) / (curr.semiMajorAxisAU - prev.semiMajorAxisAU);
      return lerpWeights(prev.weights, curr.weights, t);
    }
  }
  return DISTANCE_ANCHORS[DISTANCE_ANCHORS.length - 1].weights;
}

/**
 * Procedurally generates a plausible spectral type for a minor planet that has no real survey
 * classification — deterministic (see proceduralSeed.ts): the same `identity` always produces the
 * same result, so nothing needs to be stored for the ~99.86% of this dataset real surveys have
 * never classified. Weighted by category (NEOs get a fixed, distance-independent distribution —
 * see NEO_WEIGHTS) and continuously by semi-major axis for everything else, so e.g. a Main-Belt
 * object smoothly shifts from S-complex-dominated near 2.2 AU to primitive-dominated near 3.3 AU,
 * and Trojans/Centaurs/KBOs skew progressively more D/P-dominated ("icy") with distance.
 *
 * `identity` should be something stable per real-world object (a designation string, not a
 * buffer index that could shift across dataset regenerations) — see MinorPlanetField.getInspectableAt.
 */
export function generateSpectralType(
  identity: string,
  category: MinorPlanetCategory,
  semiMajorAxisAU: number,
): SimplifiedSpectralType {
  const weights = category === 'neo' ? NEO_WEIGHTS : weightsForSemiMajorAxis(semiMajorAxisAU);
  const random = seededRandom(identity, 'spectralType');
  return weightedChoice(weights, random);
}
