import { create } from 'zustand';
import type { BodyView } from '../data/bodyView';
import type { InspectableObject } from '../data/CelestialObject';
import type { MinorPlanetFilterState } from '../data/minorPlanetFilters';
import { createDefaultMinorPlanetFilters, DEFAULT_MIN_DIAMETER_KM } from '../data/minorPlanetFilters';
import type { MinorPlanetColorMode } from '../data/minorPlanetColorModes';

/** Which top-level view is showing. The map stays mounted underneath the other pages rather than unmounting — rebuilding MapScene means re-loading and re-decoding the whole 1.5M-object dataset. */
export type AppView = 'map' | 'statistics' | 'habitats';

interface AppState {
  view: AppView;
  setView: (view: AppView) => void;

  selected: InspectableObject | null;
  /** Replaces the whole selection: sets `selected` and drops any comparison. The plain-click path. */
  select: (object: InspectableObject | null) => void;

  /**
   * The second of the (at most) two objects a transit can be measured between — see
   * orbital-mechanics/brachistochrone.ts and the inspector's transit table. Null whenever only one
   * thing is selected, which is the usual case; `selected` is always filled before this one is.
   */
  comparison: InspectableObject | null;
  /**
   * The shift-click path: adds `object` as the comparison, or removes it if it's already one of
   * the two. Two at a time is the cap, so shift-clicking a third replaces the comparison rather
   * than growing the set — the primary selection is the one the user is "at", and the second slot
   * is the one they're measuring against.
   */
  toggleComparison: (object: InspectableObject | null) => void;
  clearComparison: () => void;
  /** Exchanges the two slots, so the object being measured *against* becomes the one being inspected. The pair is symmetric — only which of the two the sidebar renders differs — so this is how you look at the other end without losing the measurement. No-op unless both slots are filled. */
  swapSelection: () => void;

  /**
   * Whether the inspector's viewport shows the natural body or the habitat built from it (the map's
   * to-scale selected body always shows the habitat). Global and sticky across selections, so you can click from
   * habitat to habitat; each object resolves it for itself via `resolveBodyView`, since not every
   * object has both faces.
   */
  bodyView: BodyView;
  setBodyView: (view: BodyView) => void;

  /** What the point cloud encodes with colour. Separate from the filters: changing it repaints every point but hides nothing, so MapScene reacts to it on its own subscription rather than through the (much heavier) filter path. */
  minorPlanetColorMode: MinorPlanetColorMode;
  setMinorPlanetColorMode: (mode: MinorPlanetColorMode) => void;

  minorPlanetFilters: MinorPlanetFilterState;
  /** [min, max] km across the loaded dataset, or null before minor planets finish loading — sizes the size-range filter's slider bounds. */
  minorPlanetDiameterBoundsKm: [number, number] | null;
  /** Total dataset size, or null before minor planets finish loading — for the "X of Y shown" count under the filter panel's size slider. */
  minorPlanetTotalCount: number | null;
  /** How many currently pass the active filters, or null before minor planets finish loading. Updated on load and on every filter change (MapScene calls this right after MinorPlanetField.applyFilters). */
  minorPlanetVisibleCount: number | null;
  /** Shallow-patches the active filter state — the single entry point new filter fields plug into rather than each needing a bespoke action. */
  patchMinorPlanetFilters: (patch: Partial<MinorPlanetFilterState>) => void;
  /** Resets every filter to defaults, re-opening the size range to the known dataset bounds (floored at DEFAULT_MIN_DIAMETER_KM). */
  resetMinorPlanetFilters: () => void;
  /** Called once by MapScene after the minor-planet dataset finishes loading — seeds the known bounds and opens the active size-range filter to match, floored at DEFAULT_MIN_DIAMETER_KM. */
  setMinorPlanetDiameterBoundsKm: (minKm: number, maxKm: number) => void;
  /** Called once by MapScene after the minor-planet dataset finishes loading. */
  setMinorPlanetTotalCount: (count: number) => void;
  /** Called by MapScene every time MinorPlanetField.applyFilters runs (initial load and every filter change). */
  setMinorPlanetVisibleCount: (count: number) => void;

  /** Live camera distance-to-focus in AU, pushed from MapScene's render loop (throttled to meaningful changes, not every frame) — drives the zoom slider's displayed position without it having to poll the scene directly. */
  cameraDistanceAU: number;
  /** Called by MapScene once on construction and then periodically while the camera moves. */
  setCameraDistanceAU: (distanceAU: number) => void;
}

/** Applies the default size-filter floor, but never past the dataset's own max (in case every
 * object in a filtered/test dataset is smaller than the default). */
function clampDefaultMinDiameterKm(datasetMinKm: number, datasetMaxKm: number): number {
  return Math.min(Math.max(datasetMinKm, DEFAULT_MIN_DIAMETER_KM), datasetMaxKm);
}

/**
 * Shared between React (the sidebar reads `selected`, the filter panel reads/writes
 * `minorPlanetFilters`) and the map's plain-Three.js render loop (which calls `select` on click
 * and reacts to filter changes) — Zustand lets both sides read/write state without forcing a
 * React re-render on every frame, unlike React state/context.
 */
export const useAppStore = create<AppState>((set, get) => ({
  view: 'map',
  setView: (view) => set({ view }),

  selected: null,
  select: (object) => set({ selected: object, comparison: null }),

  comparison: null,
  toggleComparison: (object) => {
    // Shift-clicking empty space is a miss, not a request to clear — the modifier says "also
    // this one", and there is no "this one".
    if (!object) return;
    const { selected, comparison } = get();
    if (!selected) return set({ selected: object, comparison: null });
    // Shift-clicking either of the current two removes it. Dropping the primary promotes the
    // comparison rather than leaving an empty slot behind a filled one.
    if (object.id === selected.id) return set({ selected: comparison, comparison: null });
    if (comparison && object.id === comparison.id) return set({ comparison: null });
    set({ comparison: object });
  },
  clearComparison: () => set({ comparison: null }),
  swapSelection: () => {
    const { selected, comparison } = get();
    if (!selected || !comparison) return;
    set({ selected: comparison, comparison: selected });
  },

  bodyView: 'natural',
  setBodyView: (view) => set({ bodyView: view }),

  minorPlanetColorMode: 'category',
  setMinorPlanetColorMode: (mode) => set({ minorPlanetColorMode: mode }),

  minorPlanetFilters: createDefaultMinorPlanetFilters(),
  minorPlanetDiameterBoundsKm: null,
  minorPlanetTotalCount: null,
  minorPlanetVisibleCount: null,
  patchMinorPlanetFilters: (patch) =>
    set((state) => ({ minorPlanetFilters: { ...state.minorPlanetFilters, ...patch } })),
  resetMinorPlanetFilters: () => {
    const bounds = get().minorPlanetDiameterBoundsKm;
    set({
      minorPlanetFilters: {
        ...createDefaultMinorPlanetFilters(),
        ...(bounds
          ? { minDiameterKm: clampDefaultMinDiameterKm(bounds[0], bounds[1]), maxDiameterKm: bounds[1] }
          : {}),
      },
    });
  },
  setMinorPlanetDiameterBoundsKm: (minKm, maxKm) =>
    set((state) => ({
      minorPlanetDiameterBoundsKm: [minKm, maxKm],
      minorPlanetFilters: {
        ...state.minorPlanetFilters,
        minDiameterKm: clampDefaultMinDiameterKm(minKm, maxKm),
        maxDiameterKm: maxKm,
      },
    })),
  setMinorPlanetTotalCount: (count) => set({ minorPlanetTotalCount: count }),
  setMinorPlanetVisibleCount: (count) => set({ minorPlanetVisibleCount: count }),

  // Placeholder matching MapScene's initial camera setup (~44 AU out) — overwritten immediately
  // once MapScene constructs, well before this could be seen as a wrong value.
  cameraDistanceAU: 44,
  setCameraDistanceAU: (distanceAU) => set({ cameraDistanceAU: distanceAU }),
}));
