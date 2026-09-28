import { useEffect, useRef, useState } from 'react';
import { loadEpoch, loadMoons, loadPlanets, loadSyntheticBodies } from '../data/loadPlanets';
import { MapScene } from '../scene-map/MapScene';
import { FilterPanel } from './FilterPanel';
import { useAppStore } from './store';
import { ZoomSlider } from './ZoomSlider';

export function MapCanvas() {
  const containerRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<MapScene | null>(null);
  const [error, setError] = useState<string | null>(null);
  const selected = useAppStore((state) => state.selected);
  const cameraDistanceAU = useAppStore((state) => state.cameraDistanceAU);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let scene: MapScene | undefined;
    let cancelled = false;

    Promise.all([loadPlanets(), loadMoons(), loadSyntheticBodies(), loadEpoch()])
      .then(([planets, moons, synthetic, epoch]) => {
        if (cancelled) return;
        scene = new MapScene(container, [...planets, ...moons, ...synthetic], epoch.epochJD);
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
        <ZoomSlider distanceAU={cameraDistanceAU} onChange={(distanceAU) => sceneRef.current?.setZoomDistance(distanceAU)} />
        {selected && <p className="map-canvas__hotkey-hint">Hotkeys: F to focus, Z to zoom in</p>}
        <FilterPanel />
      </div>
    </div>
  );
}
