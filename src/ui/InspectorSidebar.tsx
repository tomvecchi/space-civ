import { useEffect, useRef } from 'react';
import type { CelestialKind } from '../data/CelestialObject';
import { classifyMinorPlanet, MINOR_PLANET_CATEGORY_LABEL } from '../data/minorPlanetClassification';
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

export function InspectorSidebar() {
  const containerRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<InspectorScene | null>(null);
  const selected = useAppStore((state) => state.selected);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const scene = new InspectorScene(container);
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

  return (
    <aside className="inspector-sidebar">
      <div ref={containerRef} className="inspector-sidebar__viewport" hidden={!selected} />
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
                <dd>{formatDiameter(diameterKm)}</dd>
              </>
            )}
            <dt>Size source</dt>
            <dd>{selected.physical.diameterSource === 'measured' ? 'Measured' : 'Estimated (from brightness)'}</dd>
            {selected.physical.albedo !== undefined && (
              <>
                <dt>Albedo</dt>
                <dd>{selected.physical.albedo.toFixed(2)}</dd>
              </>
            )}
            {selected.physical.spectralType !== undefined && (
              <>
                <dt>Spectral type</dt>
                <dd>{selected.physical.spectralType}</dd>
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
