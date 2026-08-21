import { useEffect, useRef, useState } from 'react';
import { loadEpoch, loadMoons, loadPlanets } from '../data/loadPlanets';
import { MapScene } from '../scene-map/MapScene';
import { FilterPanel } from './FilterPanel';
import { useAppStore } from './store';

export function MapCanvas() {
  const containerRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<MapScene | null>(null);
  const [error, setError] = useState<string | null>(null);
  const selected = useAppStore((state) => state.selected);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let scene: MapScene | undefined;
    let cancelled = false;

    Promise.all([loadPlanets(), loadMoons(), loadEpoch()])
      .then(([planets, moons, epoch]) => {
        if (cancelled) return;
        scene = new MapScene(container, [...planets, ...moons], epoch.epochJD);
        sceneRef.current = scene;
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      });

    return () => {
      cancelled = true;
      sceneRef.current = null;
      scene?.dispose();
    };
  }, []);

  return (
    <div ref={containerRef} className="map-canvas">
      {error && <div className="map-canvas__error">Failed to load solar system data: {error}</div>}
      <div className="map-canvas__panel">
        <button
          type="button"
          className="map-canvas__legend-snap"
          disabled={!selected}
          onClick={() => sceneRef.current?.snapToSelection()}
        >
          Snap to selection{selected ? `: ${selected.name}` : ''}
        </button>
        <FilterPanel />
      </div>
    </div>
  );
}
