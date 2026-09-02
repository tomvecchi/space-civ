import { useEffect, useRef, useState } from 'react';
import type { CelestialKind } from '../data/CelestialObject';
import { classifyMinorPlanet, MINOR_PLANET_CATEGORY_LABEL } from '../data/minorPlanetClassification';
import type { SimplifiedSpectralType } from '../data/proceduralSpectralType';
import { AU_KM } from '../orbital-mechanics/coordinates';
import { orbitalPeriodDays } from '../orbital-mechanics/elements';
import { InspectorScene } from '../scene-inspector/InspectorScene';
import { useAppStore } from './store';

const KIND_LABELS: Record<CelestialKind, string> = {
  planet: 'Planet',
  moon: 'Moon',
  minorPlanet: 'Minor planet',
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

/** A moon's orbit is around its planet, not the Sun — km reads far more naturally than a tiny fraction of an AU at that scale (e.g. Io's ~0.0028 AU vs. ~422,000 km). */
function formatOrbitDistance(au: number, kind: CelestialKind): string {
  if (kind === 'moon') return `${Math.round(au * AU_KM).toLocaleString()} km`;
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

/** A small "*" with a native tooltip — used in place of a separate source row (see Diameter/Spectral type below) so "this is an estimate" is available on hover without permanently taking up a row for every object. */
function EstimatedMarker({ title }: { title: string }) {
  return (
    <abbr className="inspector-sidebar__estimated" title={title}>
      *
    </abbr>
  );
}

export function InspectorSidebar() {
  const containerRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<InspectorScene | null>(null);
  const selected = useAppStore((state) => state.selected);
  // True while an 'irregular' object's shape is generating in a Worker (see InspectorScene,
  // AsteroidShapeGenerator) — a sphere/spheroid (planet, major moon) never sets this, since
  // ShapeFactory builds those synchronously either way.
  const [isGeneratingShape, setIsGeneratingShape] = useState(false);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const scene = new InspectorScene(container, setIsGeneratingShape);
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
      scene.setObject(selected);
    } else {
      scene.clear();
    }
  }, [selected]);

  const radiusKm = selected?.physical.radiusKm ?? selected?.physical.dimensionsKm?.[0];
  const diameterKm = radiusKm !== undefined ? radiusKm * 2 : undefined;
  const spectralDescriptor =
    selected?.physical.spectralType !== undefined ? spectralTypeDescriptor(selected.physical.spectralType) : undefined;

  return (
    <aside className="inspector-sidebar">
      <div className="inspector-sidebar__viewport-wrapper">
        <div ref={containerRef} className="inspector-sidebar__viewport" hidden={!selected} />
        {isGeneratingShape && (
          <div className="inspector-sidebar__shape-loading" aria-label="Generating shape…">
            <div className="inspector-sidebar__spinner" />
          </div>
        )}
      </div>
      {selected ? (
        <div className="inspector-sidebar__details">
          <h2>{selected.name}</h2>
          <dl>
            <dt>Kind</dt>
            <dd>{KIND_LABELS[selected.kind]}</dd>
            {selected.kind === 'minorPlanet' && selected.orbit && (
              <>
                <dt>Population</dt>
                <dd>{MINOR_PLANET_CATEGORY_LABEL[classifyMinorPlanet(selected.orbit.a, selected.orbit.e)]}</dd>
              </>
            )}
            {diameterKm !== undefined && (
              <>
                <dt>Diameter</dt>
                <dd>
                  {formatDiameter(diameterKm)}
                  {selected.physical.diameterSource === 'estimated' && (
                    <EstimatedMarker title="Estimated from absolute magnitude and an assumed albedo, not a directly measured size." />
                  )}
                </dd>
              </>
            )}
            {selected.physical.albedo !== undefined && (
              <>
                <dt>Albedo</dt>
                <dd>{selected.physical.albedo.toFixed(2)}</dd>
              </>
            )}
            {selected.physical.spectralType !== undefined && (
              <>
                <dt>Spectral type</dt>
                <dd>
                  {selected.physical.spectralType}
                  {spectralDescriptor && <> ({spectralDescriptor})</>}
                  {selected.physical.spectralTypeSource === 'estimated' && (
                    <EstimatedMarker title="Procedurally estimated from this object's dynamical population and distance from the Sun — not a real survey classification." />
                  )}
                </dd>
              </>
            )}
          </dl>
          {selected.orbit && (
            <>
              <h3>Orbit</h3>
              <dl>
                <dt>Periapsis</dt>
                <dd>{formatOrbitDistance(selected.orbit.a * (1 - selected.orbit.e), selected.kind)}</dd>
                <dt>Apoapsis</dt>
                <dd>{formatOrbitDistance(selected.orbit.a * (1 + selected.orbit.e), selected.kind)}</dd>
                <dt>Eccentricity</dt>
                <dd>{selected.orbit.e.toFixed(3)}</dd>
                <dt>Inclination</dt>
                <dd>{selected.orbit.iDeg.toFixed(2)}°</dd>
                <dt>Orbital period</dt>
                <dd>{formatPeriod(orbitalPeriodDays(selected.orbit))}</dd>
              </dl>
            </>
          )}
        </div>
      ) : (
        <div className="inspector-sidebar__empty">Click a planet, moon, or minor planet to inspect it.</div>
      )}
    </aside>
  );
}
