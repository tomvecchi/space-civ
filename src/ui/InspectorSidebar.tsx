import { useEffect, useRef } from 'react';
import type { CelestialKind } from '../data/CelestialObject';
import { classifyMinorPlanet, MINOR_PLANET_CATEGORY_LABEL } from '../data/minorPlanetClassification';
import { orbitalPeriodDays } from '../orbital-mechanics/elements';
import { InspectorScene } from '../scene-inspector/InspectorScene';
import { useAppStore } from './store';

const KIND_LABELS: Record<CelestialKind, string> = {
  planet: 'Planet',
  moon: 'Moon',
  minorPlanet: 'Minor planet',
};

function formatKm(km: number): string {
  if (km >= 1) return `${Math.round(km).toLocaleString()} km`;
  return `${Math.round(km * 1000).toLocaleString()} m`;
}

function formatAU(au: number): string {
  return `${au.toFixed(3)} AU`;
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
            {radiusKm !== undefined && (
              <>
                <dt>Radius</dt>
                <dd>{formatKm(radiusKm)}</dd>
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
                {/* Every current kind (planet, minor planet) orbits the Sun, so AU is always right here — a planet-orbiting moon would need a km-based branch. */}
                <dt>Periapsis</dt>
                <dd>{formatAU(selected.orbit.a * (1 - selected.orbit.e))}</dd>
                <dt>Apoapsis</dt>
                <dd>{formatAU(selected.orbit.a * (1 + selected.orbit.e))}</dd>
                <dt>Eccentricity</dt>
                <dd>{selected.orbit.e.toFixed(3)}</dd>
                <dt>Inclination</dt>
                <dd>{selected.orbit.iDeg.toFixed(2)}°</dd>
                <dt>Orbital period</dt>
                <dd>{formatPeriod(orbitalPeriodDays(selected.orbit.a))}</dd>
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
