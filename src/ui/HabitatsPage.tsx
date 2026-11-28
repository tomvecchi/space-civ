import { useEffect, useRef, useState } from 'react';
import { asteroidComposition } from '../data/asteroidComposition';
import type { InspectableObject } from '../data/CelestialObject';
import { HABITAT_DESCRIPTION, HABITAT_GROUPS, HABITAT_LABEL, SYNTHETIC_ONLY_TYPES, type HabitatType } from '../data/habitatCatalog';
import { HABITAT_EXPLAINER } from '../data/habitatExplainers';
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

/**
 * The megastructures — SYNTHETIC_ONLY_TYPES, the far-future builds no asteroid can become — cut across
 * the families rather than forming a group of their own, so they stay in their family's grid and are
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

/**
 * One InspectorScene for the expanded card, created on mount and disposed on collapse — only one card
 * is ever open, so the page holds a single WebGL context however many types there are.
 */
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

function ExpandedCard({ type, entry, onClose }: { type: ShowcaseType; entry?: HabitatShowcaseEntry; onClose: () => void }) {
  const ref = useRef<HTMLElement>(null);
  // Built once per opening: the viewport rebuilds its whole scene whenever the object's identity changes.
  const [object] = useState(() => (entry ? showcaseObject(entry) : undefined));

  useEffect(() => {
    ref.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, []);

  return (
    <article ref={ref} className={cardClassName(type, 'habitat-card--expanded')} aria-labelledby={`habitat-${type}-title`}>
      <button type="button" className="habitat-card__header" aria-expanded="true" onClick={onClose}>
        <CardHeading type={type} id={`habitat-${type}-title`} />
        <span className="habitat-card__summary">{HABITAT_DESCRIPTION[type]}</span>
        <span className="habitat-card__close" aria-hidden="true">
          ×
        </span>
      </button>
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

/**
 * A browsable catalogue of the habitat types: a card per type, grouped as the filter panel groups
 * them. Opening one draws a real example of it (see data-pipeline/build-habitat-showcase.ts) in the
 * inspector's own viewer, beside an account of how the design works (habitatExplainers.ts).
 */
export function HabitatsPage() {
  const [entries, setEntries] = useState<Map<HabitatType, HabitatShowcaseEntry> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<ShowcaseType | null>(null);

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

  useEffect(() => {
    if (!selected) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSelected(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selected]);

  if (error) return <div className="habitats habitats--message">Failed to load habitat examples: {error}</div>;
  if (!entries) return <div className="habitats habitats--message">Loading habitats…</div>;

  return (
    <div className="habitats">
      <header className="habitats__header">
        <h1>Habitat types</h1>
        <p>
          Every kind of structure the solar system&rsquo;s small bodies have been turned into, and the handful built
          from scratch. Open a card to see a real example from the map, and how its design works.
        </p>
        <p>
          Cards marked <span className="habitat-card__badge">Megastructure</span> are a class of their own, cutting
          across the families: far-future builds on a scale no asteroid could supply, placed by hand rather than
          rolled for any body.
        </p>
      </header>
      {GROUPS.map((group) => (
        <section key={group.label} className="habitats__group">
          <h2>{group.label}</h2>
          <div className="habitats__grid">
            {group.types.map((type) =>
              type === selected ? (
                <ExpandedCard key={type} type={type} entry={entries.get(type)} onClose={() => setSelected(null)} />
              ) : (
                <button key={type} type="button" className={cardClassName(type)} aria-expanded="false" onClick={() => setSelected(type)}>
                  <CardHeading type={type} />
                  <span className="habitat-card__summary">{HABITAT_DESCRIPTION[type]}</span>
                </button>
              ),
            )}
          </div>
        </section>
      ))}
    </div>
  );
}
