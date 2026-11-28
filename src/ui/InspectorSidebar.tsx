import { Fragment, useEffect, useRef, useState } from 'react';
import { hasBodyViewChoice, resolveBodyView, type BodyView } from '../data/bodyView';
import type { CelestialKind, InspectableObject } from '../data/CelestialObject';
import { generateDemographics } from '../data/demographics';
import { HABITAT_DESCRIPTION, HABITAT_LABEL } from '../data/habitatCatalog';
import { formatPopulation, habitatRows, populationRows, type HabitatParameter } from '../data/habitatRows';
import { classifyMinorPlanet, MINOR_PLANET_CATEGORY_LABEL } from '../data/minorPlanetClassification';
import type { SimplifiedSpectralType } from '../data/proceduralSpectralType';
import {
  brachistochroneTable,
  formatDeltaV,
  formatDuration,
  lightTimeS,
  RELATIVISTIC_FLAG_FRACTION_C,
  separationAU,
  SPEED_OF_LIGHT_M_S,
} from '../orbital-mechanics/brachistochrone';
import { AU_KM } from '../orbital-mechanics/coordinates';
import { orbitalPeriodDays } from '../orbital-mechanics/elements';
import { InspectorScene } from '../scene-inspector/InspectorScene';
import { useAppStore } from './store';

const KIND_LABELS: Record<CelestialKind, string> = {
  planet: 'Planet',
  moon: 'Moon',
  minorPlanet: 'Minor planet',
  synthetic: 'Synthetic body',
};

/** Meters below 10 km, km above — matches the size-range filter's scale (diameter, not radius). */
function formatDiameter(diameterKm: number): string {
  const diameterM = diameterKm * 1000;
  if (diameterM < 10_000) return `${Math.round(diameterM).toLocaleString()} m`;
  return `${Math.round(diameterKm).toLocaleString()} km`;
}

function formatAU(au: number): string {
  return `${au.toFixed(3)} AU`;
}

/** A parent-relative orbit (a moon, or a synthetic body built the same way) is around its parent, not the Sun — km reads far more naturally than a tiny fraction of an AU at that scale (e.g. Io's ~0.0028 AU vs. ~422,000 km). */
function formatOrbitDistance(au: number, hasParent: boolean): string {
  if (hasParent) return `${Math.round(au * AU_KM).toLocaleString()} km`;
  return formatAU(au);
}

function formatPeriod(days: number): string {
  const years = days / 365.25;
  if (years >= 2) return `${years.toFixed(1)} yr`;
  return `${Math.round(days)} d`;
}

/**
 * A short, plain-language composition hint for a spectral type. `physical.spectralType` is always
 * one of exactly these 11 letters by the time it reaches this component — a real classification
 * has already been collapsed down to this same alphabet (see data/proceduralSpectralType.ts's
 * `normalizeSpectralType`), the same one a procedurally-generated value already uses — so this
 * doesn't need to handle the ~123 distinct raw SMASSII/Tholen strings this dataset's real (0.14%-
 * coverage) classifications actually contain.
 */
const SPECTRAL_TYPE_DESCRIPTIONS: Record<SimplifiedSpectralType, string> = {
  B: 'Bright carbonaceous',
  C: 'Carbonaceous',
  D: 'Icy',
  K: 'Mixed',
  M: 'Metallic',
  P: 'Primitive',
  Q: 'Fresh stony',
  S: 'Stony',
  T: 'Transitional',
  V: 'Basaltic',
  X: 'Metallic',
};

function spectralTypeDescriptor(spectralType: string): string | undefined {
  return SPECTRAL_TYPE_DESCRIPTIONS[spectralType.trim().toUpperCase() as SimplifiedSpectralType];
}

/**
 * Widest the scale bar is allowed to get, px. The bar is then the largest 1/2/5×10ⁿ length that
 * fits inside it, so its actual drawn width lands somewhere between ~55% and 100% of this.
 */
const SCALE_BAR_MAX_PX = 110;

/** 1 / 2 / 5 / 10 / 20 / 50 … — the round numbers a reader can halve and eyeball by. */
function niceLengthM(maxM: number): number {
  const magnitude = 10 ** Math.floor(Math.log10(maxM));
  const mantissa = maxM / magnitude;
  return (mantissa >= 5 ? 5 : mantissa >= 2 ? 2 : 1) * magnitude;
}

function formatScaleLength(lengthM: number): string {
  if (lengthM >= 1000) return `${(lengthM / 1000).toLocaleString()} km`;
  return `${lengthM.toLocaleString()} m`;
}

/**
 * The only absolute-size cue in the viewport: framing is normalized (see FRAMING_DISTANCE_FACTOR
 * in InspectorScene), so Ceres and a 300 m rubble pile are drawn exactly the same size and nothing
 * but this bar distinguishes them. Measured across the object's centre and updated as the user
 * zooms.
 */
export function ScaleBar({ kmPerPixel }: { kmPerPixel: number }) {
  const lengthM = niceLengthM(kmPerPixel * 1000 * SCALE_BAR_MAX_PX);
  const widthPx = lengthM / (kmPerPixel * 1000);
  return (
    <div className="inspector-sidebar__scale" style={{ width: `${widthPx}px` }} aria-hidden="true">
      <span className="inspector-sidebar__scale-label">{formatScaleLength(lengthM)}</span>
      <span className="inspector-sidebar__scale-bar" />
    </div>
  );
}

/** Over an InspectorScene viewport while what it's showing is still on its way — see that class's `onLoadingChange`. */
export function ViewportSpinner() {
  return (
    <div className="inspector-sidebar__shape-loading" role="status" aria-label="Loading…">
      <div className="inspector-sidebar__spinner" />
    </div>
  );
}

/** A small "*" with a native tooltip — used in place of a separate source row (see Diameter/Spectral type below) so "this is an estimate" is available on hover without permanently taking up a row for every object. */
function EstimatedMarker({ title }: { title: string }) {
  return (
    <abbr className="inspector-sidebar__estimated" title={title}>
      *
    </abbr>
  );
}

/**
 * Two objects' separation at the map's epoch, in whichever unit reads: a pair of Saturnian moons
 * is a handful of AU's thousandths apart, while a Centaur and a Kuiper belt object are tens of AU.
 */
function formatSeparation(distanceAU: number): string {
  if (distanceAU < 0.01) return `${Math.round(distanceAU * AU_KM).toLocaleString()} km`;
  return `${distanceAU.toFixed(3)} AU`;
}

/** Speed at flip-over, as a fraction of c once that's the more telling number. */
function formatPeakSpeed(metersPerSecond: number): string {
  const fractionC = metersPerSecond / SPEED_OF_LIGHT_M_S;
  if (fractionC >= 0.01) return `${(fractionC * 100).toFixed(fractionC >= 0.1 ? 0 : 1)}% c`;
  return `${Math.round(metersPerSecond / 1000).toLocaleString()} km/s`;
}

/**
 * What it costs to get from the selected object to the one shift-clicked alongside it: the
 * straight-line gap, and a flip-and-burn crossing of it at four drive tiers — see
 * orbital-mechanics/brachistochrone.ts for the physics and for what this deliberately ignores
 * (the Sun's gravity, and the fact that both endpoints are in motion).
 */
function TransitSection({ from, to }: { from: InspectableObject; to: InspectableObject }) {
  const clearComparison = useAppStore((state) => state.clearComparison);
  const swapSelection = useAppStore((state) => state.swapSelection);

  const fromAU = from.heliocentricPositionAU;
  const toAU = to.heliocentricPositionAU;
  // Both ends are stamped with a position at pick time, so a missing one means the object came
  // from a field that hadn't finished loading — nothing to measure, and nothing worth saying.
  if (!fromAU || !toAU) return null;

  const distanceAU = separationAU(fromAU, toAU);
  const legs = brachistochroneTable(distanceAU);
  const isRelativistic = legs.some((leg) => leg.peakSpeedFractionC >= RELATIVISTIC_FLAG_FRACTION_C);

  return (
    <>
      <h3>Transit</h3>
      <div className="inspector-sidebar__transit-target">
        <button
          type="button"
          className="inspector-sidebar__transit-name"
          onClick={swapSelection}
          title={`Show ${to.name} in the inspector, keeping the pair`}
        >
          {to.name}
        </button>
        <button
          type="button"
          className="inspector-sidebar__transit-clear"
          onClick={clearComparison}
          aria-label={`Stop comparing with ${to.name}`}
          title="Clear the second selection"
        >
          ×
        </button>
      </div>
      <dl>
        <dt>Distance</dt>
        <dd>{formatSeparation(distanceAU)}</dd>
        <dt>Light-time</dt>
        <dd>{formatDuration(lightTimeS(distanceAU))}</dd>
      </dl>
      <table className="inspector-sidebar__transit-table">
        <thead>
          <tr>
            <th scope="col">Accel.</th>
            <th scope="col">Transit</th>
            <th scope="col">&Delta;v</th>
            <th scope="col">Peak</th>
          </tr>
        </thead>
        <tbody>
          {legs.map((leg) => (
            <tr key={leg.accelerationG}>
              <th scope="row">{leg.accelerationG} g</th>
              <td>{formatDuration(leg.travelTimeS)}</td>
              <td>{formatDeltaV(leg.deltaVMS)}</td>
              <td>{formatPeakSpeed(leg.peakSpeedMS)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="inspector-sidebar__transit-note">
        Constant-thrust brachistochrone: burn flat out to the midpoint, flip, decelerate the rest of
        the way, arriving at rest. Straight-line, at the map&rsquo;s fixed epoch &mdash; no launch
        window, and no help from either body&rsquo;s own orbital velocity.
        {isRelativistic && (
          <>
            {' '}
            This crossing is relativistic at the upper tiers: transit times are in the solar
            system&rsquo;s frame (shorter aboard), and &Delta;v is rapidity &mdash; the quantity the
            rocket equation is linear in, which can exceed c even though the ship never does.
          </>
        )}
      </p>
    </>
  );
}

/**
 * The natural ⇄ habitat switch over the viewport. Shown only when the object has both faces (see
 * hasBodyViewChoice); writes the global `bodyView`, so the choice carries to the next selection and
 * to the map's to-scale mesh too.
 */
function BodyViewToggle({ object, view }: { object: InspectableObject; view: BodyView }) {
  const setBodyView = useAppStore((state) => state.setBodyView);
  const options: [BodyView, string][] = [
    ['natural', object.kind === 'moon' ? 'Moon' : 'Asteroid'],
    ['habitat', 'Habitat'],
  ];
  return (
    <div className="inspector-sidebar__view-toggle" role="radiogroup" aria-label="Show">
      {options.map(([option, label]) => (
        <button
          key={option}
          type="button"
          role="radio"
          aria-checked={view === option}
          className="inspector-sidebar__view-option"
          onClick={() => setBodyView(option)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

/** The natural body's physical rows: what the rock (or moon) itself is. */
function NaturalBodyRows({ object }: { object: InspectableObject }) {
  const radiusKm = object.physical.radiusKm ?? object.physical.dimensionsKm?.[0];
  const diameterKm = radiusKm !== undefined ? radiusKm * 2 : undefined;
  const spectralDescriptor =
    object.physical.spectralType !== undefined ? spectralTypeDescriptor(object.physical.spectralType) : undefined;
  return (
    <>
      {object.kind === 'minorPlanet' && object.orbit && (
        <>
          {/* Not "Population": that's the tab of residents now, and this is the orbit's family. */}
          <dt>Dynamical group</dt>
          <dd>{MINOR_PLANET_CATEGORY_LABEL[classifyMinorPlanet(object.orbit.a, object.orbit.e)]}</dd>
        </>
      )}
      {diameterKm !== undefined && (
        <>
          <dt>Diameter</dt>
          <dd>
            {formatDiameter(diameterKm)}
            {object.physical.diameterSource === 'estimated' && (
              <EstimatedMarker title="Estimated from absolute magnitude and an assumed albedo, not a directly measured size." />
            )}
          </dd>
        </>
      )}
      {object.physical.albedo !== undefined && (
        <>
          <dt>Albedo</dt>
          <dd>{object.physical.albedo.toFixed(2)}</dd>
        </>
      )}
      {object.physical.spectralType !== undefined && (
        <>
          <dt>Spectral type</dt>
          <dd>
            {object.physical.spectralType}
            {spectralDescriptor && <> ({spectralDescriptor})</>}
            {object.physical.spectralTypeSource === 'estimated' && (
              <EstimatedMarker title="Procedurally estimated from this object's dynamical population and distance from the Sun — not a real survey classification." />
            )}
          </dd>
        </>
      )}
    </>
  );
}

/** The inspector's detail tabs — see InspectorTabs. */
type InspectorTab = 'body' | 'habitat' | 'population';

/** The body tab is named for what the body is, as the viewport's view toggle names it. */
function bodyTabLabel(object: InspectableObject): string {
  switch (object.kind) {
    case 'planet':
      return 'Planet';
    case 'moon':
      return 'Moon';
    case 'minorPlanet':
      return 'Asteroid';
    case 'synthetic':
      return 'Body';
  }
}

/** Who lives on the object: a habitat's residents and density, or a settled world's hand-authored headcount. */
function objectPopulationRows(object: InspectableObject): HabitatParameter[] {
  if (object.habitat) return populationRows(object.habitat.design);
  if (object.settlement) return [{ label: 'Residents', value: formatPopulation(object.settlement.population) }];
  return [];
}

/**
 * The tab strip over the details. Only the tabs the object has anything for are offered, and the
 * strip disappears altogether when that leaves just one. The choice lives in the sidebar, not per
 * object, so flicking between habitats keeps whichever tab was being compared.
 */
function InspectorTabs({
  tabs,
  active,
  onSelect,
}: {
  tabs: [InspectorTab, string][];
  active: InspectorTab;
  onSelect: (tab: InspectorTab) => void;
}) {
  if (tabs.length < 2) return null;
  return (
    <div className="inspector-sidebar__tabs" role="tablist">
      {tabs.map(([tab, label]) => (
        <button
          key={tab}
          type="button"
          role="tab"
          id={`inspector-tab-${tab}`}
          aria-selected={active === tab}
          aria-controls="inspector-tab-panel"
          className="inspector-sidebar__tab"
          onClick={() => onSelect(tab)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

function ParameterRows({ rows }: { rows: HabitatParameter[] }) {
  return rows.map((parameter) => (
    <Fragment key={parameter.label}>
      <dt>{parameter.label}</dt>
      <dd>{parameter.value}</dd>
    </Fragment>
  ));
}

/** The body tab: what the object is and where it goes — kind, physical properties, orbit. */
function BodyTab({ object }: { object: InspectableObject }) {
  return (
    <>
      <dl>
        <dt>Kind</dt>
        <dd>{KIND_LABELS[object.kind]}</dd>
        <NaturalBodyRows object={object} />
      </dl>
      {object.orbit && object.hovers && (
        <>
          <h3>Station</h3>
          <dl>
            <dt>Distance from Sun</dt>
            <dd>{formatOrbitDistance(object.orbit.a, object.parentId !== undefined)}</dd>
          </dl>
          <p className="inspector-sidebar__settlement-note">
            Holds this position on sunlight pressure alone, rather than orbiting &mdash; so it has no
            periapsis, eccentricity or period to quote.
          </p>
        </>
      )}
      {object.orbit && !object.hovers && (
        <>
          <h3>Orbit</h3>
          <dl>
            <dt>Periapsis</dt>
            <dd>{formatOrbitDistance(object.orbit.a * (1 - object.orbit.e), object.parentId !== undefined)}</dd>
            <dt>Apoapsis</dt>
            <dd>{formatOrbitDistance(object.orbit.a * (1 + object.orbit.e), object.parentId !== undefined)}</dd>
            <dt>Eccentricity</dt>
            <dd>{object.orbit.e.toFixed(3)}</dd>
            <dt>Inclination</dt>
            <dd>{object.orbit.iDeg.toFixed(2)}°</dd>
            <dt>Orbital period</dt>
            <dd>{formatPeriod(orbitalPeriodDays(object.orbit))}</dd>
          </dl>
        </>
      )}
    </>
  );
}

/** The habitat tab: the structure itself — its type, dimensions, masses and running costs. */
function HabitatTab({ habitat }: { habitat: NonNullable<InspectableObject['habitat']> }) {
  return (
    <dl>
      <dt>Type</dt>
      <dd>
        {/* The type's one-line gloss lives here as a tooltip rather than as a paragraph
            under the table — it's the same "what even is this?" role the spectral-type
            descriptor plays, and it reads once and then only gets in the way. */}
        <abbr className="inspector-sidebar__habitat-type" title={HABITAT_DESCRIPTION[habitat.type]}>
          {HABITAT_LABEL[habitat.type]}
        </abbr>
        {/* Only a rolled habitat is an estimate. A hand-authored one (no host composition
            to roll from — see HabitatAssignment.composition) is a stated fact about a
            place someone placed deliberately, so it carries no asterisk. */}
        {habitat.composition !== undefined && (
          <EstimatedMarker title="Procedurally assigned from this object's size, composition, and how costly it is to reach — see notes/distribution.md." />
        )}
      </dd>
      {/* Rendered from the habitat's design record by the one shared row builder, so an
          authored habitat and a generated one of the same type show the same rows. */}
      <ParameterRows rows={habitatRows(habitat.design)} />
    </dl>
  );
}

const DEMOGRAPHICS_ESTIMATE_NOTE =
  "Procedurally assigned, assuming the solar system's demographics are Earth's projected 2100 demographics scaled up — see data/colonies-2100.json.";

/** The population tab: who lives here — headcount and density, plus a rolled national origin and language. */
function PopulationTab({ object, rows }: { object: InspectableObject; rows: HabitatParameter[] }) {
  const residents = object.habitat?.design.population ?? object.settlement?.population ?? 0;
  // Nobody to have come from anywhere on a world like Jupiter, which is staffed only by machines.
  const demographics = residents > 0 ? generateDemographics(object.id) : undefined;
  return (
    <>
      <dl>
        <ParameterRows rows={rows} />
        {demographics && (
          <>
            <dt>National origin</dt>
            <dd>
              {demographics.nationalOrigin}
              <EstimatedMarker title={DEMOGRAPHICS_ESTIMATE_NOTE} />
            </dd>
            <dt>Language</dt>
            <dd>
              {demographics.language}
              <EstimatedMarker title={DEMOGRAPHICS_ESTIMATE_NOTE} />
            </dd>
          </>
        )}
      </dl>
      {object.settlement?.note && <p className="inspector-sidebar__settlement-note">{object.settlement.note}</p>}
    </>
  );
}

export function InspectorSidebar() {
  const containerRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<InspectorScene | null>(null);
  const selected = useAppStore((state) => state.selected);
  const comparison = useAppStore((state) => state.comparison);
  const requestedView = useAppStore((state) => state.bodyView);
  const view = selected ? resolveBodyView(selected, requestedView) : 'natural';
  // True while the face on show is still being built — an asteroid's shape generating in a Worker, a
  // habitat model building, shaders compiling (see InspectorScene's onLoadingChange).
  const [isLoading, setIsLoading] = useState(false);
  /** Viewport scale, km per rendered pixel — reported by InspectorScene as the camera moves, undefined while nothing is on screen. */
  const [kmPerPixel, setKmPerPixel] = useState<number | undefined>(undefined);
  /** The tab last picked — kept across selections, and fallen back from (see activeTab) when the new object hasn't got it. */
  const [requestedTab, setRequestedTab] = useState<InspectorTab>('body');

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const scene = new InspectorScene(container, setIsLoading, setKmPerPixel);
    sceneRef.current = scene;
    return () => {
      scene.dispose();
      sceneRef.current = null;
    };
  }, []);

  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    if (selected) {
      // The view as of this selection; later flips go through setView below without a rebuild.
      scene.setObject(selected, resolveBodyView(selected, useAppStore.getState().bodyView));
    } else {
      scene.clear();
    }
  }, [selected]);

  useEffect(() => {
    sceneRef.current?.setView(view);
  }, [view]);

  const peopleRows = selected ? objectPopulationRows(selected) : [];
  const tabs: [InspectorTab, string][] | undefined = selected
    ? [
        ['body', bodyTabLabel(selected)],
        ...(selected.habitat ? [['habitat', 'Habitat'] as [InspectorTab, string]] : []),
        ...(peopleRows.length > 0 ? [['population', 'Population'] as [InspectorTab, string]] : []),
      ]
    : undefined;
  const activeTab = tabs?.some(([tab]) => tab === requestedTab) ? requestedTab : 'body';

  return (
    <aside className="inspector-sidebar">
      <div className="inspector-sidebar__viewport-wrapper">
        <div ref={containerRef} className="inspector-sidebar__viewport" hidden={!selected} />
        {isLoading && <ViewportSpinner />}
        {selected && kmPerPixel !== undefined && <ScaleBar kmPerPixel={kmPerPixel} />}
        {selected && hasBodyViewChoice(selected) && <BodyViewToggle object={selected} view={view} />}
      </div>
      {selected && tabs ? (
        <div className="inspector-sidebar__details">
          <h2>{selected.name}</h2>
          <InspectorTabs tabs={tabs} active={activeTab} onSelect={setRequestedTab} />
          <div
            id="inspector-tab-panel"
            role="tabpanel"
            aria-labelledby={tabs.length > 1 ? `inspector-tab-${activeTab}` : undefined}
            className="inspector-sidebar__tab-panel"
          >
            {activeTab === 'body' && <BodyTab object={selected} />}
            {activeTab === 'habitat' && selected.habitat && <HabitatTab habitat={selected.habitat} />}
            {activeTab === 'population' && <PopulationTab object={selected} rows={peopleRows} />}
          </div>
          {comparison ? (
            <TransitSection from={selected} to={comparison} />
          ) : (
            <p className="inspector-sidebar__transit-hint">
              Shift-click a second object to measure the crossing between them.
            </p>
          )}
        </div>
      ) : (
        <div className="inspector-sidebar__empty">Click a planet, moon, or minor planet to inspect it.</div>
      )}
    </aside>
  );
}
