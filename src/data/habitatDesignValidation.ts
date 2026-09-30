import { G0 } from './asteroidComposition';
import {
  DECK_SPACING_MAX_M,
  DECK_SPACING_MIN_M,
  DEFAULT_CEILING_HEIGHT_M,
  DUMBBELL_FLOOR_SPACING_M,
  ROTATING_DENSITY_MAX_PER_KM2,
  ROTATING_DENSITY_MIN_PER_KM2,
  ROTATING_GEOMETRY,
  TENTED_DENSITY_MAX_PER_KM2,
  TENTED_DENSITY_MIN_PER_KM2,
  ZEROG_THERMAL_LOAD_MAX,
  ZEROG_THERMAL_LOAD_MIN,
  isRotatingGeometryType,
} from './habitatCatalog';
import {
  GEOMETRY_KIND_FOR_TYPE,
  LIMITING_FACTORS_FOR_KIND,
  LIMITING_FACTOR_LABEL,
  type HabitatDesign,
} from './habitatDesign';
import {
  canStackAtRadiusM,
  dumbbellDeckMassKg,
  NEAR_THERMAL_CEILING,
  PANEL_MAX_TEMPERATURE_K,
  rotatingFloorAreaM2,
} from './habitatSizing';

/**
 * Checks a hand-authored habitat design (see data-pipeline/synthetic-bodies.json).
 *
 * A generated design satisfies all of this by construction — it comes out of one pass of the sizing
 * math. An authored one is typed by a person, so this is where a typo surfaces. The split matters:
 *
 *  - **Errors** are the record contradicting *itself* — a population that isn't its own area times
 *    its own density, a spin rate that doesn't match its own radius, a field that this geometry
 *    has no meaning for. Never intentional; these fail the build.
 *  - **Warnings** are the record disagreeing with what the *generator* would have produced — a
 *    density outside the band a roll can reach, a floor area that isn't what the geometry's
 *    coefficient gives for that radius. A hand-placed station is allowed to be an outlier (that is
 *    rather the point of placing one by hand), so these print and carry on.
 */
export interface HabitatDesignReport {
  errors: string[];
  warnings: string[];
}

/** Relative comparison, so the identities hold across the whole 14-order-of-magnitude mass range. */
function isClose(actual: number, expected: number, tolerance = 1e-9): boolean {
  if (expected === 0) return Math.abs(actual) <= tolerance;
  return Math.abs(actual / expected - 1) <= tolerance;
}

/**
 * Which fields each geometry must carry, and which it may. This is the check that catches the
 * original bug head-on: an authored record that simply *omits* something — the Dyson collector that
 * stated a collector area and nothing else — rather than stating it wrongly. TypeScript can't help
 * here, because an authored record arrives as parsed JSON and is only asserted to be a HabitatDesign.
 *
 * Anything present but unlisted is flagged too, which is what turns a misspelled key into an error
 * naming both the stray field and the one it failed to fill.
 */
const GEOMETRY_FIELDS: Record<string, { required: string[]; optional: string[] }> = {
  rotating: {
    required: ['hullCount', 'spinRadiusM', 'spinRateRpm', 'densityPerKm2', 'shieldingMassKg', 'structuralMassKg'],
    optional: ['lengthM', 'ceilingHeightM', 'levelCount'],
  },
  dumbbell: {
    required: [
      'sphereCount', 'sphereRadiusM', 'floorsPerSphere', 'spinRadiusM',
      'spinRateRpm', 'densityPerKm2', 'shieldingMassKg', 'deckMassKg', 'tetherMassKg',
    ],
    optional: [],
  },
  millennialSphere: {
    required: ['radiusM', 'enclosedVolumeM3', 'thermalLoad', 'populationLimitedBy', 'shieldingMassKg', 'pressureWallMassKg'],
    optional: [],
  },
  caves: {
    required: ['macroporosity', 'cavernVolumeM3', 'thermalLoad', 'populationLimitedBy'],
    optional: [],
  },
  tented: { required: ['enclosedFraction', 'densityPerKm2', 'surfaceGravityMS2'], optional: [] },
  terrarium: {
    required: ['cavityRadiusM', 'cavityLengthM', 'cavityGravityMS2', 'spinRateRpm', 'densityPerKm2'],
    optional: [],
  },
  solarArray: {
    required: ['panelAreaM2', 'panelTemperatureK', 'electricalPowerW', 'radiatorAreaM2'],
    optional: [],
  },
  mining: { required: ['hostMassKg', 'extractionFraction'], optional: ['metalYieldKg', 'waterYieldKg'] },
  undeveloped: { required: [], optional: [] },
};

/** The shared fields each geometry has to carry alongside its own. */
const TOP_LEVEL_REQUIRED: Record<string, string[]> = {
  rotating: ['population', 'habitableAreaM2', 'structuralMaterial', 'limitingFactor'],
  dumbbell: ['population', 'habitableAreaM2', 'structuralMaterial', 'limitingFactor'],
  millennialSphere: ['population', 'structuralMaterial', 'limitingFactor'],
  caves: ['population', 'limitingFactor'],
  tented: ['population', 'habitableAreaM2', 'limitingFactor'],
  terrarium: ['population', 'habitableAreaM2', 'structuralMaterial', 'limitingFactor'],
  solarArray: [],
  mining: [],
  undeveloped: [],
};

export function validateHabitatDesign(design: HabitatDesign): HabitatDesignReport {
  const errors: string[] = [];
  const warnings: string[] = [];
  const fail = (message: string) => errors.push(message);
  const warn = (message: string) => warnings.push(message);

  const expectedKind = GEOMETRY_KIND_FOR_TYPE[design.type];
  if (expectedKind === undefined) {
    fail(`unknown habitat type "${design.type}"`);
    return { errors, warnings };
  }
  const geometry = design.geometry;
  if (geometry?.kind !== expectedKind) {
    fail(`type "${design.type}" needs geometry.kind "${expectedKind}", got "${geometry?.kind}"`);
    return { errors, warnings };
  }

  for (const [path, value] of numericEntries(design)) {
    if (!Number.isFinite(value)) fail(`${path} is not a finite number (${value})`);
    else if (value < 0) fail(`${path} is negative (${value})`);
  }

  const shape = GEOMETRY_FIELDS[expectedKind];
  const present = Object.keys(geometry).filter((key) => key !== 'kind');
  for (const field of shape.required) {
    if ((geometry as Record<string, unknown>)[field] === undefined) {
      fail(`a ${expectedKind} habitat needs geometry.${field}`);
    }
  }
  for (const field of present) {
    if (!shape.required.includes(field) && !shape.optional.includes(field)) {
      fail(`geometry.${field} means nothing to a ${expectedKind} habitat`);
    }
  }
  for (const field of TOP_LEVEL_REQUIRED[expectedKind]) {
    if ((design as unknown as Record<string, unknown>)[field] === undefined) {
      fail(`a ${expectedKind} habitat needs ${field}`);
    }
  }

  if (design.limitingFactor !== undefined) {
    const allowed = LIMITING_FACTORS_FOR_KIND[expectedKind];
    if (!(design.limitingFactor in LIMITING_FACTOR_LABEL)) {
      fail(`unknown limitingFactor "${design.limitingFactor}"`);
    } else if (!allowed.includes(design.limitingFactor)) {
      fail(
        `limitingFactor "${design.limitingFactor}" cannot bind a ${expectedKind} habitat` +
          (allowed.length > 0 ? ` (expected one of: ${allowed.join(', ')})` : ' — it has no size constraint to name'),
      );
    }
  } else if (LIMITING_FACTORS_FOR_KIND[expectedKind].length > 0) {
    fail(`a ${expectedKind} habitat must say what limited it (limitingFactor)`);
  }

  /** population = area × density, exactly, for every type whose population is read off a floor. */
  const checkPopulationFromArea = (densityPerKm2: number) => {
    if (design.habitableAreaM2 === undefined) return fail('habitableAreaM2 is required for this geometry');
    if (design.population === undefined) return fail('population is required for this geometry');
    const expected = (design.habitableAreaM2 / 1e6) * densityPerKm2;
    if (!isClose(design.population, expected)) {
      fail(`population ${design.population} should be ${expected} (habitableAreaM2/1e6 × densityPerKm2)`);
    }
  };

  const checkSpinRate = (spinRateRpm: number, radiusM: number, gravity = G0) => {
    const expected = (Math.sqrt(gravity / radiusM) * 60) / (2 * Math.PI);
    if (!isClose(spinRateRpm, expected)) fail(`spinRateRpm ${spinRateRpm} should be ${expected} at that radius`);
  };

  const checkDensityBand = (densityPerKm2: number, min: number, max: number) => {
    if (densityPerKm2 < min || densityPerKm2 > max) {
      warn(`densityPerKm2 ${Math.round(densityPerKm2).toLocaleString()} is outside the ${min.toLocaleString()}–${max.toLocaleString()}/km² range the generator can roll`);
    }
  };

  const checkThermalCoherence = (thermalLoad: number, limitedBy: 'volume' | 'thermal') => {
    const thermalCodes = ['heatRejection', 'roomPerResident'];
    const isThermalCode = design.limitingFactor !== undefined && thermalCodes.includes(design.limitingFactor);
    if (isThermalCode !== (limitedBy === 'thermal')) {
      fail(`populationLimitedBy "${limitedBy}" disagrees with limitingFactor "${design.limitingFactor}"`);
    } else if (limitedBy === 'thermal') {
      const expected = thermalLoad >= NEAR_THERMAL_CEILING ? 'heatRejection' : 'roomPerResident';
      if (design.limitingFactor !== expected) {
        fail(`a thermal load of ${thermalLoad} means limitingFactor "${expected}", not "${design.limitingFactor}"`);
      }
    }
    if (thermalLoad < ZEROG_THERMAL_LOAD_MIN || thermalLoad > ZEROG_THERMAL_LOAD_MAX) {
      warn(`thermalLoad ${thermalLoad} is outside the ${ZEROG_THERMAL_LOAD_MIN}–${ZEROG_THERMAL_LOAD_MAX} range the generator can roll`);
    }
  };

  switch (geometry.kind) {
    case 'rotating': {
      if (!isRotatingGeometryType(design.type)) break;
      const catalogue = ROTATING_GEOMETRY[design.type];
      checkPopulationFromArea(geometry.densityPerKm2);
      checkSpinRate(geometry.spinRateRpm, geometry.spinRadiusM);
      checkDensityBand(geometry.densityPerKm2, ROTATING_DENSITY_MIN_PER_KM2, ROTATING_DENSITY_MAX_PER_KM2);
      if (design.structuralMaterial === undefined) fail('structuralMaterial is required for a rotating habitat');

      if (catalogue.lengthCoefficient === undefined) {
        if (geometry.lengthM !== undefined) fail(`a ${design.type} has no length — drop lengthM`);
      } else if (geometry.lengthM === undefined) {
        fail(`a ${design.type} needs a lengthM`);
      } else if (!isClose(geometry.lengthM, geometry.spinRadiusM * catalogue.lengthCoefficient)) {
        fail(`lengthM ${geometry.lengthM} should be ${geometry.spinRadiusM * catalogue.lengthCoefficient} (spinRadiusM × ${catalogue.lengthCoefficient})`);
      }

      // A drawn ceiling belongs to the types that can stack, and only they may state one; the rest
      // sit at DEFAULT_CEILING_HEIGHT_M implicitly (see RotatingDesign.ceilingHeightM).
      if (catalogue.multiDeck === true) {
        if (geometry.ceilingHeightM === undefined) {
          fail(`a ${design.type} must state a ceilingHeightM`);
        } else if (geometry.ceilingHeightM < DECK_SPACING_MIN_M || geometry.ceilingHeightM > DECK_SPACING_MAX_M) {
          warn(`ceilingHeightM ${geometry.ceilingHeightM} is outside the ${DECK_SPACING_MIN_M}–${DECK_SPACING_MAX_M} m the generator draws from`);
        }
      } else if (geometry.ceilingHeightM !== undefined) {
        fail(`a ${design.type} does not stack, so its ceiling is fixed — drop ceilingHeightM`);
      }

      const ceilingHeightM = geometry.ceilingHeightM ?? DEFAULT_CEILING_HEIGHT_M;
      const stacks = catalogue.multiDeck === true && canStackAtRadiusM(catalogue, geometry.spinRadiusM, ceilingHeightM);
      if (stacks && geometry.levelCount === undefined) {
        fail(`a ${design.type} at ${geometry.spinRadiusM} m must state a levelCount (1 if it chose not to stack)`);
      } else if (!stacks && geometry.levelCount !== undefined) {
        fail(`a ${design.type} at ${geometry.spinRadiusM} m cannot fit a level inside a ${ceilingHeightM} m ceiling — drop levelCount`);
      }

      if (catalogue.alwaysPaired === true) {
        if (![2, 4, 6, 8].includes(geometry.hullCount)) fail(`a ${design.type} is built in matched pairs: hullCount must be 2, 4, 6 or 8`);
      } else if (geometry.hullCount !== 1) {
        fail(`a ${design.type} is a single hull: hullCount must be 1`);
      }

      const geometricArea =
        rotatingFloorAreaM2(catalogue, geometry.spinRadiusM, {
          ceilingHeightM,
          stacked: (geometry.levelCount ?? 1) > 1,
        }) * geometry.hullCount;
      if (design.habitableAreaM2 !== undefined && !isClose(design.habitableAreaM2, geometricArea, 1e-6)) {
        warn(`habitableAreaM2 ${Math.round(design.habitableAreaM2).toLocaleString()} is not the ${Math.round(geometricArea).toLocaleString()} this geometry gives at ${geometry.spinRadiusM} m`);
      }
      break;
    }

    case 'dumbbell': {
      checkPopulationFromArea(geometry.densityPerKm2);
      checkSpinRate(geometry.spinRateRpm, geometry.spinRadiusM);
      checkDensityBand(geometry.densityPerKm2, ROTATING_DENSITY_MIN_PER_KM2, ROTATING_DENSITY_MAX_PER_KM2);
      if (design.structuralMaterial === undefined) fail('structuralMaterial is required for a dumbbell');
      const expectedFloors = Math.max(Math.round((2 * geometry.sphereRadiusM) / DUMBBELL_FLOOR_SPACING_M), 1);
      if (geometry.floorsPerSphere !== expectedFloors) {
        fail(`floorsPerSphere ${geometry.floorsPerSphere} should be ${expectedFloors} for a ${geometry.sphereRadiusM} m sphere`);
      }
      if (geometry.sphereCount < 2) fail('a dumbbell needs at least two spheres');
      const expectedDeckMass = dumbbellDeckMassKg(geometry.sphereRadiusM, geometry.sphereCount);
      if (!isClose(geometry.deckMassKg, expectedDeckMass, 1e-6)) {
        fail(`deckMassKg ${Math.round(geometry.deckMassKg).toLocaleString()} should be ${Math.round(expectedDeckMass).toLocaleString()} — the internal load over ${geometry.sphereCount} spheres of ${geometry.sphereRadiusM} m`);
      }
      break;
    }

    case 'millennialSphere': {
      if (design.habitableAreaM2 !== undefined) fail('a millennial sphere has no floor to light — drop habitableAreaM2');
      if (design.structuralMaterial === undefined) fail('structuralMaterial is required for a millennial sphere');
      const expectedVolume = (4 / 3) * Math.PI * geometry.radiusM ** 3;
      if (!isClose(geometry.enclosedVolumeM3, expectedVolume)) {
        fail(`enclosedVolumeM3 ${geometry.enclosedVolumeM3} should be ${expectedVolume} for a ${geometry.radiusM} m sphere`);
      }
      checkThermalCoherence(geometry.thermalLoad, geometry.populationLimitedBy);
      break;
    }

    case 'caves': {
      if (design.habitableAreaM2 !== undefined) fail('a cave system has no floor to light — drop habitableAreaM2');
      if (geometry.macroporosity <= 0 || geometry.macroporosity >= 1) fail(`macroporosity ${geometry.macroporosity} must be between 0 and 1`);
      checkThermalCoherence(geometry.thermalLoad, geometry.populationLimitedBy);
      break;
    }

    case 'tented': {
      checkPopulationFromArea(geometry.densityPerKm2);
      checkDensityBand(geometry.densityPerKm2, TENTED_DENSITY_MIN_PER_KM2, TENTED_DENSITY_MAX_PER_KM2);
      if (geometry.enclosedFraction <= 0 || geometry.enclosedFraction > 1) {
        fail(`enclosedFraction ${geometry.enclosedFraction} must be greater than 0 and at most 1`);
      }
      break;
    }

    case 'terrarium': {
      checkPopulationFromArea(geometry.densityPerKm2);
      checkSpinRate(geometry.spinRateRpm, geometry.cavityRadiusM, geometry.cavityGravityMS2);
      checkDensityBand(geometry.densityPerKm2, ROTATING_DENSITY_MIN_PER_KM2, ROTATING_DENSITY_MAX_PER_KM2);
      if (design.structuralMaterial === undefined) fail('structuralMaterial is required for a terrarium');
      if (geometry.cavityGravityMS2 > G0) warn(`cavityGravityMS2 ${geometry.cavityGravityMS2} exceeds 1 g, which no terrarium reaches`);
      const expectedArea = 2 * Math.PI * geometry.cavityRadiusM * geometry.cavityLengthM;
      if (design.habitableAreaM2 !== undefined && !isClose(design.habitableAreaM2, expectedArea)) {
        fail(`habitableAreaM2 ${design.habitableAreaM2} should be ${expectedArea} (2π × cavityRadiusM × cavityLengthM)`);
      }
      break;
    }

    case 'solarArray': {
      for (const field of ['population', 'habitableAreaM2', 'structuralMaterial'] as const) {
        if (design[field] !== undefined) fail(`a solar array houses nobody — drop ${field}`);
      }
      if (geometry.panelTemperatureK > PANEL_MAX_TEMPERATURE_K) {
        warn(`panelTemperatureK ${geometry.panelTemperatureK} is above the ${PANEL_MAX_TEMPERATURE_K} K the panels can hold`);
      }
      break;
    }

    case 'mining': {
      for (const field of ['population', 'habitableAreaM2'] as const) {
        if (design[field] !== undefined) fail(`a mining site houses nobody — drop ${field}`);
      }
      if (geometry.extractionFraction <= 0 || geometry.extractionFraction > 1) {
        fail(`extractionFraction ${geometry.extractionFraction} must be greater than 0 and at most 1`);
      }
      if (design.type === 'miningRemains' && geometry.extractionFraction !== 1) {
        fail('mining remains are mined out: extractionFraction must be 1');
      }
      if (geometry.metalYieldKg === 0 || geometry.waterYieldKg === 0) {
        fail('a yield of zero should be left out rather than stated as 0');
      }
      break;
    }

    case 'undeveloped': {
      for (const field of ['population', 'habitableAreaM2', 'structuralMaterial', 'limitingFactor'] as const) {
        if (design[field] !== undefined) fail(`undeveloped rock has no ${field}`);
      }
      break;
    }
  }

  return { errors, warnings };
}

/** Every number in the record, with the path that reaches it, so a bad value names itself. */
function numericEntries(value: unknown, path = ''): [string, number][] {
  if (typeof value === 'number') return [[path || 'value', value]];
  if (value === null || typeof value !== 'object') return [];
  return Object.entries(value).flatMap(([key, child]) => numericEntries(child, path ? `${path}.${key}` : key));
}
