import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { asteroidComposition } from '../data/asteroidComposition';
import type { InspectableObject } from '../data/CelestialObject';
import { HABITAT_DESCRIPTION, HABITAT_GROUPS, HABITAT_LABEL, SYNTHETIC_ONLY_TYPES, type HabitatType } from '../data/habitatCatalog';
import { HABITAT_EXPLAINER } from '../data/habitatExplainers';
import { HABITAT_DESIGN_SOURCES, HABITAT_SIZING_SOURCES, type HabitatSource } from '../data/habitatSources';
import { habitatRows } from '../data/habitatRows';
import { loadHabitatShowcase, type HabitatShowcaseEntry } from '../data/habitatShowcase';
import { habitatDesign } from '../data/habitatSizing';
import { InspectorScene } from '../scene-inspector/InspectorScene';
import { MINOR_PLANET_ID_PREFIX } from '../scene-map/MinorPlanetField';
import { ScaleBar, ViewportSpinner } from './InspectorSidebar';

type ShowcaseType = Exclude<HabitatType, 'undeveloped'>;

/** The filter panel's groups, less 'Unsettled' — an undeveloped rock is the absence of a design, and has nothing to show. */
const GROUPS = HABITAT_GROUPS.map((group) => ({
  label: group.label,
  types: group.types.filter((type): type is ShowcaseType => type !== 'undeveloped'),
})).filter((group) => group.types.length > 0);

/** Every type in page order — what Previous/Next and the arrow keys step through. */
const ORDER: ShowcaseType[] = GROUPS.flatMap((group) => group.types);

/**
 * The megastructures — SYNTHETIC_ONLY_TYPES, the far-future builds no asteroid can become — cut across
 * the families rather than forming a group of their own, so they stay in their family's list and are
 * marked out there instead.
 */
function cardClassName(type: ShowcaseType, modifier?: string): string {
  return ['habitat-card', modifier, SYNTHETIC_ONLY_TYPES.has(type) && 'habitat-card--megastructure'].filter(Boolean).join(' ');
}

/** A card's name, with the megastructure badge beside it where it applies. */
function CardHeading({ type, id }: { type: ShowcaseType; id?: string }) {
  return (
    <span className="habitat-card__heading">
      <span id={id} className="habitat-card__title">
        {HABITAT_LABEL[type]}
      </span>
      {SYNTHETIC_ONLY_TYPES.has(type) && <span className="habitat-card__badge">Megastructure</span>}
    </span>
  );
}

/**
 * The example as the inspector would receive it from the map. A minor planet is rebuilt exactly the
 * way MinorPlanetField.getInspectableAt builds it — same id, same composition, same habitatDesign
 * call — so the model drawn here is the one a user finds by clicking that asteroid.
 */
function showcaseObject(entry: HabitatShowcaseEntry): InspectableObject {
  if (entry.source === 'synthetic') {
    return {
      id: entry.id,
      name: entry.name,
      kind: 'synthetic',
      shapeType: entry.shapeType,
      physical: entry.physical,
      habitat: { type: entry.type, design: entry.design },
    };
  }
  const composition = asteroidComposition(entry.name, entry.spectralType, entry.diameterKm);
  return {
    id: `${MINOR_PLANET_ID_PREFIX}${entry.index}`,
    name: entry.name,
    kind: 'minorPlanet',
    shapeType: 'irregular',
    physical: {
      radiusKm: entry.diameterKm / 2,
      diameterSource: entry.diameterSource,
      albedo: entry.albedo,
      spectralType: entry.spectralType,
      spectralTypeSource: entry.spectralTypeSource,
    },
    habitat: {
      type: entry.type,
      design: habitatDesign(entry.name, entry.type, composition, entry.a, entry.a * (1 - entry.e)),
      composition,
    },
  };
}

/** The open type's InspectorScene, created on mount and disposed on unmount. */
function HabitatViewport({ object }: { object: InspectableObject }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [kmPerPixel, setKmPerPixel] = useState<number | undefined>(undefined);
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const scene = new InspectorScene(container, setIsLoading, setKmPerPixel);
    scene.setObject(object, 'habitat');
    return () => scene.dispose();
  }, [object]);

  return (
    <div className="habitat-card__viewport-wrapper">
      <div ref={containerRef} className="habitat-card__viewport" />
      {isLoading && <ViewportSpinner />}
      {kmPerPixel !== undefined && <ScaleBar kmPerPixel={kmPerPixel} />}
    </div>
  );
}

/**
 * The open type, filling the right of the page. Its parent is keyed by type, so stepping to
 * another type remounts it — one InspectorScene, and one WebGL context, at a time.
 */
function DetailPanel({ type, entry, onStep }: { type: ShowcaseType; entry?: HabitatShowcaseEntry; onStep: (type: ShowcaseType) => void }) {
  // Built once per type: the viewport rebuilds its whole scene whenever the object's identity changes.
  const [object] = useState(() => (entry ? showcaseObject(entry) : undefined));
  const index = ORDER.indexOf(type);
  const previous = ORDER[index - 1];
  const next = ORDER[index + 1];

  return (
    <article className={cardClassName(type, 'habitat-card--expanded')} aria-labelledby={`habitat-${type}-title`}>
      <header className="habitat-card__header">
        <div>
          <CardHeading type={type} id={`habitat-${type}-title`} />
          <span className="habitat-card__summary">{HABITAT_DESCRIPTION[type]}</span>
        </div>
        <div className="habitat-card__steps">
          <button type="button" disabled={!previous} onClick={() => previous && onStep(previous)} title={previous && `Previous: ${HABITAT_LABEL[previous]} (←)`}>
            ‹ Previous
          </button>
          <span className="habitat-card__position">
            {index + 1} / {ORDER.length}
          </span>
          <button type="button" disabled={!next} onClick={() => next && onStep(next)} title={next && `Next: ${HABITAT_LABEL[next]} (→)`}>
            Next ›
          </button>
        </div>
      </header>
      <div className="habitat-card__body">
        {object ? (
          <HabitatViewport object={object} />
        ) : (
          <div className="habitat-card__viewport habitat-card__viewport--empty">No example in the catalogue</div>
        )}
        <div className="habitat-card__text">
          {HABITAT_EXPLAINER[type].map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
          {object?.habitat && (
            <>
              <h3>
                Example: {object.name}
                {entry?.source === 'minorPlanet' && (
                  <span className="habitat-card__example-note"> — a typical {HABITAT_LABEL[type].toLowerCase()} host</span>
                )}
              </h3>
              <dl className="habitat-card__rows">
                {habitatRows(object.habitat.design).map((row) => (
                  <div key={row.label}>
                    <dt>{row.label}</dt>
                    <dd>{row.value}</dd>
                  </div>
                ))}
              </dl>
            </>
          )}
        </div>
      </div>
    </article>
  );
}

/** The sidebar: every type, grouped as the filter panel groups them, with the open one marked and kept in view. */
function NavList({ selected, onSelect }: { selected: ShowcaseType; onSelect: (type: ShowcaseType) => void }) {
  const currentRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    currentRef.current?.scrollIntoView({ block: 'nearest' });
  }, [selected]);

  return (
    <nav className="habitats__nav" aria-label="Habitat types">
      <h1>Habitat types</h1>
      <div className="habitats__nav-groups">
        {GROUPS.map((group) => (
          <section key={group.label}>
            <h2>{group.label}</h2>
            <ul>
              {group.types.map((type) => (
                <li key={type}>
                  <button
                    ref={type === selected ? currentRef : undefined}
                    type="button"
                    className={SYNTHETIC_ONLY_TYPES.has(type) ? 'habitats__nav-item habitats__nav-item--megastructure' : 'habitats__nav-item'}
                    aria-current={type === selected ? 'true' : undefined}
                    onClick={() => onSelect(type)}
                  >
                    {HABITAT_LABEL[type]}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </nav>
  );
}

function SourceItem({ source }: { source: HabitatSource }) {
  const citation = source.url ? (
    <a href={source.url} target="_blank" rel="noreferrer">
      {source.citation}
    </a>
  ) : (
    source.citation
  );
  return (
    <li>
      {source.types.length > 0 && <span className="habitats__source-types">{source.types.map((type) => HABITAT_LABEL[type]).join(', ')}: </span>}
      {citation}
      {source.via && (
        <>
          ; via{' '}
          <a href={source.via.url} target="_blank" rel="noreferrer">
            {source.via.label}
          </a>
        </>
      )}
    </li>
  );
}

/** The designs behind the open type (plus any that cover every type), and the references behind the sizing model. */
function SourcesSection({ type }: { type: ShowcaseType }) {
  const designSources = HABITAT_DESIGN_SOURCES.filter((source) => source.types.length === 0 || source.types.includes(type));
  return (
    <footer className="habitats__sources">
      <h2>Sources</h2>
      {designSources.length > 0 && <h3>Design</h3>}
      <ul>
        {designSources.map((source) => (
          <SourceItem key={source.citation} source={source} />
        ))}
      </ul>
      <h3>Sizing model</h3>
      <ul>
        {HABITAT_SIZING_SOURCES.map((source) => (
          <SourceItem key={source.citation} source={source} />
        ))}
      </ul>
    </footer>
  );
}

/**
 * A browsable catalogue of the habitat types: the list down the side, grouped as the filter panel
 * groups them, and the open type beside it — a real example of it (see
 * data-pipeline/build-habitat-showcase.ts) drawn in the inspector's own viewer, next to an account of
 * how the design works (habitatExplainers.ts) and the sources it draws on.
 */
export function HabitatsPage() {
  const [entries, setEntries] = useState<Map<HabitatType, HabitatShowcaseEntry> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<ShowcaseType>(ORDER[0]);
  const pageRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    loadHabitatShowcase()
      .then((list) => {
        if (!cancelled) setEntries(new Map(list.map((entry) => [entry.type, entry])));
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Each type opens at its top. (On a narrow screen it's the whole page that scrolls, not just the
  // keyed detail pane.)
  useLayoutEffect(() => {
    pageRef.current?.scrollTo(0, 0);
  }, [selected]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
      const index = ORDER.indexOf(selected);
      if (event.key === 'ArrowLeft' && index > 0) setSelected(ORDER[index - 1]);
      else if (event.key === 'ArrowRight' && index < ORDER.length - 1) setSelected(ORDER[index + 1]);
      else return;
      event.preventDefault();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selected]);

  if (error) return <div className="habitats habitats--message">Failed to load habitat examples: {error}</div>;
  if (!entries) return <div className="habitats habitats--message">Loading habitats…</div>;

  return (
    <div ref={pageRef} className="habitats">
      <NavList selected={selected} onSelect={setSelected} />
      {/* Keyed so each type starts scrolled to its top, with a fresh viewport. */}
      <div key={selected} className="habitats__detail">
        <DetailPanel type={selected} entry={entries.get(selected)} onStep={setSelected} />
        <SourcesSection type={selected} />
      </div>
    </div>
  );
}
