import type { HabitatType } from './habitatCatalog';
import { HABITAT_TYPE_ORDER } from './habitatCatalog';
import type { MinorPlanetCategory } from './minorPlanetClassification';
import { MINOR_PLANET_CATEGORY_ORDER } from './minorPlanetClassification';

/**
 * Filter criteria applied to the minor-planet point cloud (see MinorPlanetField.applyFilters).
 * Dimensions combine with AND; `categories` is itself an OR — the set of categories currently
 * allowed through. Lives here rather than in ui/store or scene-map so both the UI layer and the
 * renderer can depend on the shape without depending on each other. Adding a new filter dimension
 * (e.g. once the civilisation layer needs its own) means adding a field here, a matching UI
 * control, and a check in MinorPlanetField.applyFilters — no other wiring changes.
 */
export interface MinorPlanetFilterState {
  categories: Set<MinorPlanetCategory>;
  /** Allowed habitat types — same OR-within, AND-between semantics as `categories`. */
  habitatTypes: Set<HabitatType>;
  minDiameterKm: number;
  maxDiameterKm: number;
  /** Case-insensitive substring match against designation; empty string = no restriction. */
  nameQuery: string;
  /**
   * Whether the synthetic (non-catalog) bodies are drawn at all — the Lagrange swarms, the
   * sun-synchronous datacenter ring, the cyclers. Their own switch rather than a seventh dynamical
   * category, because they aren't minor planets: they're drawn in the same style and obey the
   * habitat-type and name filters alongside them (see SyntheticBodyField.applyFilters), but
   * they have no dynamical class of their own and no meaningful place on the size slider.
   */
  showSynthetic: boolean;
  /**
   * Whether the megastructures are drawn — the exotic-material, authored-only types (see
   * SYNTHETIC_ONLY_TYPES): Bishop rings, McKendree cylinders, Virga spheres, Moon Brains and the
   * polar Dyson statites. Synthetic bodies too, but of a different order entirely, so they get their
   * own switch.
   *
   * Two unrelated reasons for the split, and both still hold. The *habitats* among them behave like
   * landmarks rather than population — a stacked McKendree holds more residents than the whole rest
   * of the authored fleet put together. The rest hold none at all, and the statite arrays are
   * numerous enough (2,100 of 2,137 megastructures) that leaving them in with the ordinary bodies
   * would bury the Lagrange swarms this switch's counterpart exists to show.
   */
  showMegastructures: boolean;
}

/** Default lower bound for the size filter — hides the smallest (and most numerous) minor
 * planets by default so weaker machines aren't stuck rendering the full point cloud. */
export const DEFAULT_MIN_DIAMETER_KM = 5;

export function createDefaultMinorPlanetFilters(): MinorPlanetFilterState {
  return {
    categories: new Set(MINOR_PLANET_CATEGORY_ORDER),
    habitatTypes: new Set(HABITAT_TYPE_ORDER),
    minDiameterKm: DEFAULT_MIN_DIAMETER_KM,
    maxDiameterKm: Infinity,
    nameQuery: '',
    showSynthetic: true,
    showMegastructures: true,
  };
}
