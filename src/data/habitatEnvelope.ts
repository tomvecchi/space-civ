import type { HabitatDesign } from './habitatDesign';

/**
 * The bounding cylinder a habitat occupies, km — its spin axis along `lengthKm`. Coarse on purpose:
 * this is what sizes the placeholder model and frames the cameras, and what each type's real model
 * (see scene-inspector/shapes/HabitatShape.ts) can still lean on for its overall proportions.
 */
export interface HabitatEnvelope {
  radiusKm: number;
  lengthKm: number;
}

/** Axial thickness, as a fraction of radius, of a type with no length of its own — a torus or a disk, whose design records only the spin radius. */
const FLAT_ROTATING_LENGTH_FRACTION = 0.2;
/** Same, for the sheet-like types (solar arrays, statite sails) — nominal, just enough to read as a thin slab rather than vanish edge-on. */
const SHEET_LENGTH_FRACTION = 0.02;

const M_PER_KM = 1000;

/**
 * Derives a habitat's envelope from its design record — every dimension here is already stored on
 * the design, per habitatDesign.ts's "derive, never store" rule. `hostRadiusKm` covers the types
 * whose habitat *is* the host body (tented, caves, mining), whose designs carry no size of their own.
 * Null for an undeveloped body, which has no habitat to draw.
 */
export function habitatEnvelope(design: HabitatDesign, hostRadiusKm: number): HabitatEnvelope | null {
  const geometry = design.geometry;
  switch (geometry.kind) {
    case 'rotating': {
      const radiusKm = geometry.spinRadiusM / M_PER_KM;
      const lengthKm = geometry.lengthM !== undefined ? geometry.lengthM / M_PER_KM : radiusKm * FLAT_ROTATING_LENGTH_FRACTION;
      return { radiusKm, lengthKm };
    }
    case 'dumbbell':
      return {
        radiusKm: (geometry.spinRadiusM + geometry.sphereRadiusM) / M_PER_KM,
        lengthKm: (2 * geometry.sphereRadiusM) / M_PER_KM,
      };
    case 'millennialSphere':
    case 'computronium':
      return { radiusKm: geometry.radiusM / M_PER_KM, lengthKm: (2 * geometry.radiusM) / M_PER_KM };
    case 'statite':
      return sheet(Math.sqrt(geometry.sailAreaM2) / 2 / M_PER_KM);
    case 'solarArray':
      return sheet(Math.sqrt(geometry.panelAreaM2) / 2 / M_PER_KM);
    case 'terrarium':
      return { radiusKm: geometry.cavityRadiusM / M_PER_KM, lengthKm: geometry.cavityLengthM / M_PER_KM };
    case 'modular': {
      // Nominal until the model fixes the layout: the modules clustered about √n to a side, with the
      // arrays and radiators reaching out past them.
      const spanM = geometry.moduleLengthM * Math.max(1, Math.sqrt(geometry.moduleCount));
      return { radiusKm: spanM / M_PER_KM, lengthKm: spanM / M_PER_KM };
    }
    case 'tented':
    case 'caves':
    case 'mining':
      return { radiusKm: hostRadiusKm, lengthKm: 2 * hostRadiusKm };
    case 'undeveloped':
      return null;
  }
}

function sheet(halfSpanKm: number): HabitatEnvelope {
  return { radiusKm: halfSpanKm, lengthKm: halfSpanKm * SHEET_LENGTH_FRACTION };
}

/** Radius of the sphere enclosing an envelope — what the cameras frame on and the map's resolve check measures. */
export function envelopeBoundingRadiusKm(envelope: HabitatEnvelope): number {
  return Math.hypot(envelope.radiusKm, envelope.lengthKm / 2);
}
