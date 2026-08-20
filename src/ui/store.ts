import { create } from 'zustand';
import type { InspectableObject } from '../data/CelestialObject';
import type { MinorPlanetFilterState } from '../data/minorPlanetFilters';
import { createDefaultMinorPlanetFilters } from '../data/minorPlanetFilters';

interface AppState {
  selected: InspectableObject | null;
  select: (object: InspectableObject | null) => void;

  minorPlanetFilters: MinorPlanetFilterState;
  /** [min, max] km across the loaded dataset, or null before minor planets finish loading — sizes the size-range filter's slider bounds. */
  minorPlanetDiameterBoundsKm: [number, number] | null;
  /** Shallow-patches the active filter state — the single entry point new filter fields plug into rather than each needing a bespoke action. */
  patchMinorPlanetFilters: (patch: Partial<MinorPlanetFilterState>) => void;
  /** Resets every filter to "show everything", re-opening the size range to the full known dataset bounds. */
  resetMinorPlanetFilters: () => void;
  /** Called once by MapScene after the minor-planet dataset finishes loading — seeds the known bounds and opens the active size-range filter to match. */
  setMinorPlanetDiameterBoundsKm: (minKm: number, maxKm: number) => void;
}

/**
 * Shared between React (the sidebar reads `selected`, the filter panel reads/writes
 * `minorPlanetFilters`) and the map's plain-Three.js render loop (which calls `select` on click
 * and reacts to filter changes) — Zustand lets both sides read/write state without forcing a
 * React re-render on every frame, unlike React state/context.
 */
export const useAppStore = create<AppState>((set, get) => ({
  selected: null,
  select: (object) => set({ selected: object }),

  minorPlanetFilters: createDefaultMinorPlanetFilters(),
  minorPlanetDiameterBoundsKm: null,
  patchMinorPlanetFilters: (patch) =>
    set((state) => ({ minorPlanetFilters: { ...state.minorPlanetFilters, ...patch } })),
  resetMinorPlanetFilters: () => {
    const bounds = get().minorPlanetDiameterBoundsKm;
    set({
      minorPlanetFilters: {
        ...createDefaultMinorPlanetFilters(),
        ...(bounds ? { minDiameterKm: bounds[0], maxDiameterKm: bounds[1] } : {}),
      },
    });
  },
  setMinorPlanetDiameterBoundsKm: (minKm, maxKm) =>
    set((state) => ({
      minorPlanetDiameterBoundsKm: [minKm, maxKm],
      minorPlanetFilters: { ...state.minorPlanetFilters, minDiameterKm: minKm, maxDiameterKm: maxKm },
    })),
}));
