import type { SimplifiedSpectralType } from './proceduralSpectralType';

/**
 * PBR appearance (base color, plus roughness/metalness for the MeshStandardMaterial every to-scale
 * body uses) for one of the 11 simplified spectral types (see proceduralSpectralType.ts) — drives
 * both the main map's selected-object sphere (SelectedBodySphere) and the inspector sidebar's mesh
 * (ShapeFactory), so the same object looks the same composition in both places. Never applied to
 * the minor-planet point cloud's own per-point color (see MinorPlanetField.buildColorAttribute),
 * which is deliberately colored by *dynamical population* (NEO/MBO/Trojan/…) instead — a different
 * question ("where does this orbit live") than the one this file answers ("what is this made of").
 */
export interface SpectralTypeAppearance {
  color: number;
  roughness: number;
  metalness: number;
}

/**
 * Approximate real reflectance-spectrum colors per taxonomic complex — not exact (real spectra are
 * subtler and vary within a class), but the right *relative* character: bright and neutral to
 * warm-grey for rocky/silicate types, near-black and neutral-to-blue for carbonaceous types, and
 * distinctly reddish-brown for tholin-rich outer-system material, matching the well-established
 * "redder with distance from the Sun" trend (S-complex inner belt -> C-complex outer belt ->
 * D/P-dominated Trojans/Centaurs/KBOs — see proceduralSpectralType.ts's region model, which this
 * mirrors in color instead of just population weighting).
 *
 * roughness/metalness both matter here, not just color: X/M (metallic-leaning) get a genuine
 * metallic sheen (higher metalness, lower roughness — think 16 Psyche); the dark carbonaceous/icy
 * types (C/B/P/D/T) get near-zero metalness and very high roughness, reading as matte, powdery,
 * charcoal-like material, which is a real, well-documented property of those surfaces, not just
 * "dark colored rock."
 */
const SPECTRAL_TYPE_APPEARANCE: Record<SimplifiedSpectralType, SpectralTypeAppearance> = {
  // S-complex ("Stony"): moderate-albedo silicate, warm tan-grey — e.g. Eros, Itokawa.
  S: { color: 0x9c8a72, roughness: 0.9, metalness: 0.08 },
  // Q ("Fresh stony"): compositionally S-like but less space-weathered/reddened — a bit lighter and more neutral.
  Q: { color: 0xa89b86, roughness: 0.88, metalness: 0.06 },
  // V ("Basaltic", Vesta family): basaltic crust — grey with a brownish cast.
  V: { color: 0x8a7a68, roughness: 0.88, metalness: 0.08 },
  // C ("Carbonaceous"): very dark, neutral grey — e.g. Mathilde.
  C: { color: 0x4a4846, roughness: 0.97, metalness: 0.02 },
  // B ("Bright carbonaceous"): still dark, but with C-complex's characteristic blue-sloped spectrum — e.g. Bennu, Pallas.
  B: { color: 0x454a52, roughness: 0.97, metalness: 0.02 },
  // X-complex ("Metallic"): ambiguous without albedo in reality, but leans bright/neutral with a metallic sheen.
  X: { color: 0x9a938a, roughness: 0.55, metalness: 0.45 },
  // M ("Metallic"): the clearest metallic-core-remnant candidates — e.g. 16 Psyche — brighter, stronger sheen.
  M: { color: 0xa39c92, roughness: 0.5, metalness: 0.55 },
  // P ("Primitive"): dark, low-albedo, only mildly reddish — between C and D.
  P: { color: 0x473e36, roughness: 0.96, metalness: 0.02 },
  // D ("Icy"): the tholin-rich outer-system signature — distinctly dark reddish-brown, not just dark — e.g. Hektor, comet nuclei.
  D: { color: 0x5c3a2a, roughness: 0.95, metalness: 0.03 },
  // T ("Transitional"): dark and reddish like D, but less extreme.
  T: { color: 0x5a4a3d, roughness: 0.95, metalness: 0.03 },
  // K ("Mixed"): intermediate between S and C — a distinctive yellowish-olive tint.
  K: { color: 0x9c8654, roughness: 0.85, metalness: 0.1 },
};

/** A reasonable, deliberately unremarkable middle-of-the-road fallback (closest to C, the single most common real classification) — only used if `spectralType` somehow isn't one of the 11 keys above, which shouldn't happen given normalizeSpectralType/generateSpectralType always produce one. */
const FALLBACK_APPEARANCE: SpectralTypeAppearance = SPECTRAL_TYPE_APPEARANCE.C;

/** The realistic color/roughness/metalness to render a body of the given spectral type with. `spectralType` is expected to already be one of the 11 simplified letters (see proceduralSpectralType.ts) — case-insensitive as a safety margin, not because mixed case is expected. */
export function spectralTypeAppearance(spectralType: string): SpectralTypeAppearance {
  const key = spectralType.trim().toUpperCase() as SimplifiedSpectralType;
  return SPECTRAL_TYPE_APPEARANCE[key] ?? FALLBACK_APPEARANCE;
}
