import { useEffect, useState } from 'react';
import type { HabitatType } from '../data/habitatCatalog';
import { HABITAT_GROUPS, HABITAT_LABEL, HABITAT_TYPE_ORDER } from '../data/habitatCatalog';
import type { MinorPlanetCategory } from '../data/minorPlanetClassification';
import {
  MINOR_PLANET_CATEGORY_COLOR,
  MINOR_PLANET_CATEGORY_LABEL,
  MINOR_PLANET_CATEGORY_ORDER,
} from '../data/minorPlanetClassification';
import {
  COLOR_MODE_LABEL,
  COLOR_MODE_ORDER,
  HABITAT_GROUP_COLOR,
  HABITAT_GROUP_LABEL,
  HABITAT_GROUP_ORDER,
  POPULATION_EMPTY_COLOR,
  POPULATION_RAMP,
  SIZE_RAMP,
  type MinorPlanetColorMode,
} from '../data/minorPlanetColorModes';
import { useDebouncedCallback } from './hooks/useDebouncedCallback';
import { useAppStore } from './store';

function hexColor(color: number): string {
  return `#${color.toString(16).padStart(6, '0')}`;
}

function formatDiameterKm(km: number): string {
  if (km >= 100) return `${Math.round(km)} km`;
  if (km >= 1) return `${km.toFixed(1)} km`;
  return `${Math.round(km * 1000)} m`;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

// A dual range slider needs a discrete integer domain; steps are mapped log-scale onto the
// dataset's real [min, max] km bounds since minor-planet diameters span sub-km to ~1000km — a
// linear slider would put almost every object in its first percent of travel.
const SIZE_SLIDER_STEPS = 1000;
// Only a fallback for log10(0)/log10(negative) — e.g. before the dataset's real bounds have
// loaded, when boundsMinKm defaults to 0 (see FilterPanel's boundsMinKm below). Must NOT act as a
// floor on genuinely small-but-positive values: it used to (via Math.max(minKm, ...)), silently
// capping the slider's reachable minimum at 10m even though real objects go down to ~0.5m — no
// slider position could ever show those, regardless of where either thumb was dragged.
const MIN_LOG_DOMAIN_KM = 0.01;

function safeLog10(km: number): number {
  return Math.log10(km > 0 ? km : MIN_LOG_DOMAIN_KM);
}

function toSliderStep(km: number, minKm: number, maxKm: number): number {
  const logMin = safeLog10(minKm);
  const logMax = Math.log10(Math.max(maxKm, minKm + 1));
  const logKm = safeLog10(km);
  const t = logMax > logMin ? (logKm - logMin) / (logMax - logMin) : 0;
  return Math.round(clamp(t, 0, 1) * SIZE_SLIDER_STEPS);
}

function fromSliderStep(step: number, minKm: number, maxKm: number): number {
  const logMin = safeLog10(minKm);
  const logMax = Math.log10(Math.max(maxKm, minKm + 1));
  const t = step / SIZE_SLIDER_STEPS;
  return Math.pow(10, logMin + t * (logMax - logMin));
}

/**
 * Filters the minor-planet point cloud by dynamical category, diameter range, and name — replaces
 * the old static category legend (the category checkboxes double as one, each still carrying its
 * color swatch). Reads/writes `minorPlanetFilters` in the shared store; MapScene reacts to that
 * state and re-applies it to MinorPlanetField, so this component only ever touches state, never
 * the renderer directly. Adding a new filter dimension later means adding a field to
 * MinorPlanetFilterState, a control here, and a check in MinorPlanetField.applyFilters.
 */
/**
 * The legend for whichever quantity colour currently encodes. Only shown for the modes the existing
 * controls don't already explain: in Region mode the category checkboxes below carry their own
 * swatches and are the legend, so a second one would just be duplication.
 */
function ColorLegend({ mode }: { mode: MinorPlanetColorMode }) {
  if (mode === 'category') return null;
  if (mode === 'habitat') {
    return (
      <ul className="map-canvas__legend-swatches">
        {HABITAT_GROUP_ORDER.map((group) => (
          <li key={group}>
            <span className="map-canvas__legend-swatch" style={{ backgroundColor: hexColor(HABITAT_GROUP_COLOR[group]) }} />
            {HABITAT_GROUP_LABEL[group]}
          </li>
        ))}
      </ul>
    );
  }
  const ramp = mode === 'size' ? SIZE_RAMP : POPULATION_RAMP;
  return (
    <div className="map-canvas__legend-ramp">
      <div className="map-canvas__legend-ramp-bar" aria-hidden="true">
        {mode === 'population' && (
          <span className="map-canvas__legend-ramp-step" style={{ backgroundColor: POPULATION_EMPTY_COLOR }} />
        )}
        {ramp.map((step) => (
          <span key={step} className="map-canvas__legend-ramp-step" style={{ backgroundColor: step }} />
        ))}
      </div>
      <div className="map-canvas__legend-ramp-labels">
        <span>{mode === 'size' ? '200 m' : 'none'}</span>
        <span>{mode === 'size' ? '200 km' : '10 B'}</span>
      </div>
    </div>
  );
}

export function FilterPanel() {
  const filters = useAppStore((state) => state.minorPlanetFilters);
  const colorMode = useAppStore((state) => state.minorPlanetColorMode);
  const setColorMode = useAppStore((state) => state.setMinorPlanetColorMode);
  const diameterBoundsKm = useAppStore((state) => state.minorPlanetDiameterBoundsKm);
  const totalCount = useAppStore((state) => state.minorPlanetTotalCount);
  const visibleCount = useAppStore((state) => state.minorPlanetVisibleCount);
  const patchFilters = useAppStore((state) => state.patchMinorPlanetFilters);
  const resetFilters = useAppStore((state) => state.resetMinorPlanetFilters);

  const [nameInput, setNameInput] = useState(filters.nameQuery);
  // Collapsed by default: the five groups hold 19 types between them, which pushes the size
  // slider off-screen on a short window. Session-local rather than persisted — it's a transient
  // view preference, and the group checkboxes already summarise what's inside each one.
  const [expandedGroups, setExpandedGroups] = useState<ReadonlySet<string>>(() => new Set());
  const commitNameQuery = useDebouncedCallback((query: string) => patchFilters({ nameQuery: query }), 150);

  const boundsMinKm = diameterBoundsKm?.[0] ?? 0;
  const boundsMaxKm = diameterBoundsKm?.[1] ?? 1000;

  const [minStep, setMinStep] = useState(() => toSliderStep(filters.minDiameterKm, boundsMinKm, boundsMaxKm));
  const [maxStep, setMaxStep] = useState(() => toSliderStep(filters.maxDiameterKm, boundsMinKm, boundsMaxKm));

  // Keeps the sliders in sync when filters change from outside this component (Reset, or the
  // dataset's real bounds arriving after load) — a normal drag's own debounced commit round-trips
  // back through here too, but log/pow is idempotent enough that it doesn't visibly jitter.
  useEffect(() => {
    setMinStep(toSliderStep(filters.minDiameterKm, boundsMinKm, boundsMaxKm));
    setMaxStep(toSliderStep(filters.maxDiameterKm, boundsMinKm, boundsMaxKm));
  }, [filters.minDiameterKm, filters.maxDiameterKm, boundsMinKm, boundsMaxKm]);

  const commitDiameterRange = useDebouncedCallback((minStepValue: number, maxStepValue: number) => {
    patchFilters({
      minDiameterKm: fromSliderStep(Math.min(minStepValue, maxStepValue), boundsMinKm, boundsMaxKm),
      maxDiameterKm: fromSliderStep(Math.max(minStepValue, maxStepValue), boundsMinKm, boundsMaxKm),
    });
  }, 120);

  const toggleCategory = (category: MinorPlanetCategory): void => {
    const next = new Set(filters.categories);
    if (next.has(category)) next.delete(category);
    else next.add(category);
    patchFilters({ categories: next });
  };

  const toggleHabitatType = (type: HabitatType): void => {
    const next = new Set(filters.habitatTypes);
    if (next.has(type)) next.delete(type);
    else next.add(type);
    patchFilters({ habitatTypes: next });
  };

  /** Group header toggle: selects the whole group, or clears it if it's already fully selected. */
  const toggleHabitatGroup = (types: HabitatType[]): void => {
    const next = new Set(filters.habitatTypes);
    const allOn = types.every((type) => next.has(type));
    for (const type of types) {
      if (allOn) next.delete(type);
      else next.add(type);
    }
    patchFilters({ habitatTypes: next });
  };

  /** "Only this group" — the shortcut that makes 19 checkboxes usable, since isolating one family is the common case. */
  const soloHabitatGroup = (types: HabitatType[]): void => {
    patchFilters({ habitatTypes: new Set(types) });
  };

  const toggleGroupExpanded = (label: string): void => {
    setExpandedGroups((current) => {
      const next = new Set(current);
      if (next.has(label)) next.delete(label);
      else next.add(label);
      return next;
    });
  };

  const isActive =
    filters.categories.size < MINOR_PLANET_CATEGORY_ORDER.length ||
    filters.habitatTypes.size < HABITAT_TYPE_ORDER.length ||
    filters.nameQuery.trim() !== '' ||
    !filters.showSynthetic ||
    !filters.showMegastructures ||
    (diameterBoundsKm !== null && (filters.minDiameterKm > boundsMinKm || filters.maxDiameterKm < boundsMaxKm));

  return (
    <div className="map-canvas__filters">
      <div className="map-canvas__filters-header">
        <h3>Minor planets</h3>
        {isActive && (
          <button
            type="button"
            className="map-canvas__filters-reset"
            onClick={() => {
              resetFilters();
              setNameInput('');
            }}
          >
            Reset
          </button>
        )}
      </div>

      <input
        type="text"
        className="map-canvas__filters-search"
        placeholder="Search by name…"
        value={nameInput}
        onChange={(event) => {
          setNameInput(event.target.value);
          commitNameQuery(event.target.value);
        }}
      />

      <div className="map-canvas__filters-section">
        <h4>Colour by</h4>
        <div className="map-canvas__color-modes" role="radiogroup" aria-label="Colour the map by">
          {COLOR_MODE_ORDER.map((mode) => (
            <button
              key={mode}
              type="button"
              role="radio"
              aria-checked={colorMode === mode}
              className="map-canvas__color-mode"
              onClick={() => setColorMode(mode)}
            >
              {COLOR_MODE_LABEL[mode]}
            </button>
          ))}
        </div>
        <ColorLegend mode={colorMode} />
      </div>

      <div className="map-canvas__filters-section">
        <h4>Category</h4>
        <ul className="map-canvas__filters-categories">
          {MINOR_PLANET_CATEGORY_ORDER.map((category) => (
            <li key={category}>
              <label>
                <input type="checkbox" checked={filters.categories.has(category)} onChange={() => toggleCategory(category)} />
                <span
                  className="map-canvas__legend-swatch"
                  style={{ backgroundColor: hexColor(MINOR_PLANET_CATEGORY_COLOR[category]) }}
                />
                {MINOR_PLANET_CATEGORY_LABEL[category]}
              </label>
            </li>
          ))}
          {/*
            Ruled off from the dynamical categories above because it isn't one: synthetic bodies are
            the hand-authored habitats, swarms and stations, and they sit on this legend only
            because they're drawn in the same style as the catalog dots. Its swatch is hollow for
            the same reason — each one is coloured by whichever category its own orbit falls in (see
            PlanetMarkers.markerStyleFor), so no single filled colour would be truthful.
          */}
          <li className="map-canvas__filters-category-extra">
            <label>
              <input
                type="checkbox"
                checked={filters.showSynthetic}
                onChange={() => patchFilters({ showSynthetic: !filters.showSynthetic })}
              />
              <span className="map-canvas__legend-swatch map-canvas__legend-swatch--outline" />
              Synthetic objects
            </label>
          </li>
          {/*
            Megastructures get their own switch rather than riding along with the synthetic bodies
            above: four objects against 2,411, one of which holds more residents than the entire rest
            of the authored fleet. Hollow swatch for the same reason as the row above — they take the
            dynamical colour of whatever orbit they sit in.
          */}
          <li>
            <label>
              <input
                type="checkbox"
                checked={filters.showMegastructures}
                onChange={() => patchFilters({ showMegastructures: !filters.showMegastructures })}
              />
              <span className="map-canvas__legend-swatch map-canvas__legend-swatch--outline" />
              Megastructures
            </label>
          </li>
        </ul>
      </div>

      <div className="map-canvas__filters-section">
        <div className="map-canvas__filters-subheader">
          <h4>Habitat</h4>
          {filters.habitatTypes.size < HABITAT_TYPE_ORDER.length && (
            <button
              type="button"
              className="map-canvas__filters-reset"
              onClick={() => patchFilters({ habitatTypes: new Set(HABITAT_TYPE_ORDER) })}
            >
              All
            </button>
          )}
        </div>
        {HABITAT_GROUPS.map((group) => {
          const selected = group.types.filter((type) => filters.habitatTypes.has(type)).length;
          const isPartial = selected > 0 && selected < group.types.length;
          // A one-type group's header checkbox *is* that type's checkbox, so there's nothing to
          // disclose — rendering a chevron would just reveal a duplicate of itself.
          const isCollapsible = group.types.length > 1;
          const isExpanded = isCollapsible && expandedGroups.has(group.label);
          return (
            <div key={group.label} className="map-canvas__filters-habitat-group">
              <div className="map-canvas__filters-subheader">
                <div className="map-canvas__filters-group-label">
                  <input
                    type="checkbox"
                    aria-label={`Show all ${group.label} habitats`}
                    checked={selected === group.types.length}
                    ref={(input) => {
                      // Mixed state when only part of the group is on — the checkbox reads as the
                      // group's summary, so it needs all three states, not two.
                      if (input) input.indeterminate = isPartial;
                    }}
                    onChange={() => toggleHabitatGroup(group.types)}
                  />
                  {isCollapsible ? (
                    <button
                      type="button"
                      className="map-canvas__filters-group-toggle"
                      aria-expanded={isExpanded}
                      onClick={() => toggleGroupExpanded(group.label)}
                    >
                      <span className="map-canvas__filters-chevron" data-expanded={isExpanded} aria-hidden="true" />
                      {group.label}
                      {/* Only when partial: the checkbox already says "all" or "none" on its own. */}
                      {isPartial && (
                        <span className="map-canvas__filters-group-count">
                          {selected}/{group.types.length}
                        </span>
                      )}
                    </button>
                  ) : (
                    <span className="map-canvas__filters-group-static">{group.label}</span>
                  )}
                </div>
                {isCollapsible && (
                  <button type="button" className="map-canvas__filters-solo" onClick={() => soloHabitatGroup(group.types)}>
                    only
                  </button>
                )}
              </div>
              {isExpanded && (
                <ul className="map-canvas__filters-habitat-types">
                  {group.types.map((type) => (
                    <li key={type}>
                      <label>
                        <input
                          type="checkbox"
                          checked={filters.habitatTypes.has(type)}
                          onChange={() => toggleHabitatType(type)}
                        />
                        {HABITAT_LABEL[type]}
                      </label>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          );
        })}
      </div>

      <div className="map-canvas__filters-section">
        <h4>Size</h4>
        {diameterBoundsKm === null ? (
          <p className="map-canvas__filters-hint">Loading…</p>
        ) : (
          <>
            <div className="map-canvas__filters-range-readout">
              {formatDiameterKm(fromSliderStep(minStep, boundsMinKm, boundsMaxKm))} –{' '}
              {formatDiameterKm(fromSliderStep(maxStep, boundsMinKm, boundsMaxKm))}
            </div>
            <label className="map-canvas__filters-range">
              <span>Min</span>
              <input
                type="range"
                min={0}
                max={SIZE_SLIDER_STEPS}
                value={minStep}
                onChange={(event) => {
                  const value = Number(event.target.value);
                  setMinStep(value);
                  commitDiameterRange(value, maxStep);
                }}
              />
            </label>
            <label className="map-canvas__filters-range">
              <span>Max</span>
              <input
                type="range"
                min={0}
                max={SIZE_SLIDER_STEPS}
                value={maxStep}
                onChange={(event) => {
                  const value = Number(event.target.value);
                  setMaxStep(value);
                  commitDiameterRange(minStep, value);
                }}
              />
            </label>
            {visibleCount !== null && totalCount !== null && (
              <p className="map-canvas__filters-count">
                {visibleCount.toLocaleString()} of {totalCount.toLocaleString()} shown
              </p>
            )}
          </>
        )}
      </div>
    </div>
  );
}
