import { describe, expect, it } from 'vitest';
import { hasBodyViewChoice, resolveBodyView } from './bodyView';
import type { HabitatDesign, HabitatGeometry } from './habitatDesign';
import { envelopeBoundingRadiusKm, habitatEnvelope } from './habitatEnvelope';
import type { HabitatAssignment } from './proceduralHabitat';

function design(geometry: HabitatGeometry, type: HabitatDesign['type'] = 'oneillClassic'): HabitatDesign {
  return { type, geometry };
}

const rotating = {
  kind: 'rotating',
  hullCount: 1,
  spinRadiusM: 3_000,
  spinRateRpm: 0.5,
  densityPerKm2: 1_000,
  shieldingMassKg: 1,
  structuralMassKg: 1,
} as const;

describe('habitatEnvelope', () => {
  it('sizes a cylinder from spin radius and length', () => {
    expect(habitatEnvelope(design({ ...rotating, lengthM: 30_000 }), 50)).toEqual({ radiusKm: 3, lengthKm: 30 });
  });

  it('gives a lengthless rotating type (torus, disk) a thin axial thickness', () => {
    const envelope = habitatEnvelope(design(rotating, 'stanfordTorus'), 50)!;
    expect(envelope.radiusKm).toBe(3);
    expect(envelope.lengthKm).toBeGreaterThan(0);
    expect(envelope.lengthKm).toBeLessThan(envelope.radiusKm);
  });

  it('spans the tether plus a sphere for a dumbbell', () => {
    const envelope = habitatEnvelope(
      design(
        {
          kind: 'dumbbell',
          sphereCount: 2,
          sphereRadiusM: 200,
          floorsPerSphere: 2,
          spinRadiusM: 2_000,
          spinRateRpm: 1,
          densityPerKm2: 1,
          shieldingMassKg: 1,
          deckMassKg: 1,
          tetherMassKg: 1,
        },
        'dumbbell',
      ),
      50,
    );
    expect(envelope).toEqual({ radiusKm: 2.2, lengthKm: 0.4 });
  });

  it('uses the sphere radius for the spherical types', () => {
    const envelope = habitatEnvelope(
      design(
        {
          kind: 'computronium',
          radiusM: 10_000,
          surfaceAreaM2: 1,
          operatingTemperatureK: 500,
          streamCount: 60,
          streamAreaM2: 1,
          streamLaunchTemperatureK: 1300,
          streamCatchTemperatureK: 900,
          streamPowerW: 1,
          powerW: 1,
          massKg: 1,
        },
        'moonBrain',
      ),
      50,
    );
    expect(envelope).toEqual({ radiusKm: 10, lengthKm: 20 });
  });

  it('turns a sheet area into a thin square-ish slab', () => {
    const envelope = habitatEnvelope(
      design({ kind: 'solarArray', panelAreaM2: 4e6, panelTemperatureK: 300, electricalPowerW: 1, radiatorAreaM2: 1 }, 'solarDatacenter'),
      50,
    )!;
    expect(envelope.radiusKm).toBe(1);
    expect(envelope.lengthKm).toBeLessThan(0.1);
  });

  it('takes the cavity dimensions for a terrarium', () => {
    const envelope = habitatEnvelope(
      design(
        { kind: 'terrarium', cavityRadiusM: 1_500, cavityLengthM: 8_000, cavityGravityMS2: 9, spinRateRpm: 1, densityPerKm2: 1 },
        'robinsonTerrarium',
      ),
      50,
    );
    expect(envelope).toEqual({ radiusKm: 1.5, lengthKm: 8 });
  });

  it('falls back to the host for types that are the host', () => {
    const envelope = habitatEnvelope(
      design({ kind: 'tented', enclosedFraction: 1, densityPerKm2: 1, surfaceGravityMS2: 0.01 }, 'tentedAsteroid'),
      7,
    );
    expect(envelope).toEqual({ radiusKm: 7, lengthKm: 14 });
  });

  it('has nothing to draw for an undeveloped body', () => {
    expect(habitatEnvelope(design({ kind: 'undeveloped' }, 'undeveloped'), 7)).toBeNull();
  });

  it('bounds the whole cylinder', () => {
    expect(envelopeBoundingRadiusKm({ radiusKm: 3, lengthKm: 8 })).toBeCloseTo(5);
  });
});

describe('resolveBodyView', () => {
  const habitat: HabitatAssignment = { type: 'oneillClassic', design: design({ ...rotating, lengthM: 30_000 }) };
  const undeveloped: HabitatAssignment = { type: 'undeveloped', design: design({ kind: 'undeveloped' }, 'undeveloped') };

  it('honours the toggle for a developed minor planet', () => {
    const object = { kind: 'minorPlanet', habitat } as const;
    expect(hasBodyViewChoice(object)).toBe(true);
    expect(resolveBodyView(object, 'habitat')).toBe('habitat');
    expect(resolveBodyView(object, 'natural')).toBe('natural');
  });

  it('keeps an undeveloped or habitat-less body natural', () => {
    for (const object of [{ kind: 'minorPlanet', habitat: undeveloped }, { kind: 'planet' }] as const) {
      expect(hasBodyViewChoice(object)).toBe(false);
      expect(resolveBodyView(object, 'habitat')).toBe('natural');
    }
  });

  it('always shows a synthetic body as its habitat', () => {
    const object = { kind: 'synthetic', habitat } as const;
    expect(hasBodyViewChoice(object)).toBe(false);
    expect(resolveBodyView(object, 'natural')).toBe('habitat');
  });
});
