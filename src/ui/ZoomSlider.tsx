import { useEffect, useState } from 'react';
import { AU_KM } from '../orbital-mechanics/coordinates';
import { CAMERA_MAX_DISTANCE_AU, CAMERA_MIN_DISTANCE_AU } from '../scene-map/CameraController';

const ZOOM_SLIDER_STEPS = 1000;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

// A dual-order-of-magnitude range (the camera's distance-to-focus spans from a few meters at a
// resolved asteroid to the far edge of the solar system, ~12 orders of magnitude) needs a
// log-scale track for the same reason the size filter's slider does (see FilterPanel.tsx) — a
// linear one would put nearly the whole useful range in an unusable sliver. Inverted from that
// slider's convention, though: left = zoomed all the way out (CAMERA_MAX_DISTANCE_AU), right =
// zoomed all the way in (CAMERA_MIN_DISTANCE_AU), matching how a map zoom control usually reads.
function toSliderStep(distanceAU: number): number {
  const logMin = Math.log10(CAMERA_MIN_DISTANCE_AU);
  const logMax = Math.log10(CAMERA_MAX_DISTANCE_AU);
  const logD = Math.log10(clamp(distanceAU, CAMERA_MIN_DISTANCE_AU, CAMERA_MAX_DISTANCE_AU));
  const t = (logMax - logD) / (logMax - logMin);
  return Math.round(clamp(t, 0, 1) * ZOOM_SLIDER_STEPS);
}

function fromSliderStep(step: number): number {
  const logMin = Math.log10(CAMERA_MIN_DISTANCE_AU);
  const logMax = Math.log10(CAMERA_MAX_DISTANCE_AU);
  const t = step / ZOOM_SLIDER_STEPS;
  return Math.pow(10, logMax - t * (logMax - logMin));
}

function formatDistanceAU(distanceAU: number): string {
  if (distanceAU >= 1) return `${distanceAU >= 100 ? Math.round(distanceAU) : distanceAU.toFixed(2)} AU`;
  const km = distanceAU * AU_KM;
  if (km >= 1) return `${km >= 100 ? Math.round(km) : km.toFixed(1)} km`;
  return `${Math.round(km * 1000)} m`;
}

interface ZoomSliderProps {
  /** The camera's current distance-to-focus, in AU (see useAppStore's cameraDistanceAU) — kept in sync with drags on this slider, but also with any other way the camera moves (scroll-wheel, the Zoom hotkey, "F" focus, floating-origin rebasing). */
  distanceAU: number;
  /** Called on every drag tick with the requested distance in AU — wire straight to MapScene.setZoomDistance. */
  onChange: (distanceAU: number) => void;
}

/**
 * Log-scale camera-zoom control for the map, so getting from a solar-system overview down to a
 * resolved asteroid doesn't take dozens of scroll-wheel ticks. Deliberately not debounced (unlike
 * the size filter's range inputs): setting the camera's distance is O(1), so every `input` event
 * can drive the camera live, immediately, the same way dragging the slider itself already feels
 * continuous — see MapScene.setZoomDistance/CameraController.setDistance for why that's safe.
 */
export function ZoomSlider({ distanceAU, onChange }: ZoomSliderProps) {
  const [step, setStep] = useState(() => toSliderStep(distanceAU));

  // Keeps the slider in sync when the camera moves for any reason other than dragging this slider
  // itself (scroll-wheel zoom, the Zoom/Focus hotkeys, a floating-origin rebase) — log/pow is
  // idempotent enough that a normal drag's own round-trip through `distanceAU` doesn't visibly jitter.
  useEffect(() => {
    setStep(toSliderStep(distanceAU));
  }, [distanceAU]);

  return (
    <div className="map-canvas__zoom">
      <div className="map-canvas__zoom-readout">Zoom: {formatDistanceAU(fromSliderStep(step))}</div>
      <input
        type="range"
        className="map-canvas__zoom-slider"
        min={0}
        max={ZOOM_SLIDER_STEPS}
        value={step}
        onChange={(event) => {
          const value = Number(event.target.value);
          setStep(value);
          onChange(fromSliderStep(value));
        }}
      />
    </div>
  );
}
