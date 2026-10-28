import { G0 } from './asteroidComposition';
import {
  COMPUTRONIUM_DENSITY_KG_M3,
  DECK_SPACING_MAX_M,
  DECK_SPACING_MIN_M,
  DEFAULT_CEILING_HEIGHT_M,
  DUMBBELL_FLOOR_SPACING_M,
  ceilingHeightAtRadiusM,
  ROTATING_DENSITY_MAX_PER_KM2,
  ROTATING_DENSITY_MIN_PER_KM2,
  MODULAR_MIN_MODULES,
  MODULAR_VOLUME_PER_RESIDENT_M3,
  RADIATOR_RING_TYPES,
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
  computroniumFluxWPerM2,
  dropletSheetFluxWPerM2,
  moonBrainStreams,
  solarFluxWPerM2,
  STATITE_AREAL_DENSITY_KG_PER_M2,
  STATITE_MAX_TEMPERATURE_K,
  STATITE_MIN_DISTANCE_AU,
  dumbbellDeckMassKg,
  millennialSphereAirMassKg,
  NEAR_THERMAL_CEILING,
  PANEL_MAX_TEMPERATURE_K,
  rotatingFloorAreaM2,
  zeroGOccupancy,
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
    optional: ['lengthM', 'ceilingHeightM', 'levelCount', 'solarArrayAreaM2', 'radiatorAreaM2'],
  },
  dumbbell: {
    required: [
      'sphereCount', 'sphereRadiusM', 'floorsPerSphere', 'spinRadiusM',
      'spinRateRpm', 'densityPerKm2', 'shieldingMassKg', 'deckMassKg', 'tetherMassKg',
    ],
    optional: ['solarArrayAreaM2'],
  },
  millennialSphere: {
    required: ['radiusM', 'enclosedVolumeM3', 'thermalLoad', 'populationLimitedBy', 'shieldingMassKg', 'pressureWallMassKg', 'airMassKg'],
    optional: ['radiatorAreaM2', 'solarArrayAreaM2'],
  },
  caves: {
    required: ['macroporosity', 'cavernVolumeM3', 'thermalLoad', 'populationLimitedBy'],
    optional: ['solarArrayAreaM2'],
  },
  modular: {
    required: ['moduleCount', 'moduleRadiusM', 'moduleLengthM', 'pressurisedVolumeM3', 'shieldingMassKg', 'radiatorAreaM2'],
    optional: ['solarArrayAreaM2'],
  },
  tented: { required: ['enclosedFraction', 'densityPerKm2', 'surfaceGravityMS2'], optional: ['solarArrayAreaM2'] },
  terrarium: {
    required: ['cavityRadiusM', 'cavityLengthM', 'cavityGravityMS2', 'spinRateRpm', 'densityPerKm2'],
    optional: ['solarArrayAreaM2'],
  },
  solarArray: {
    required: ['panelAreaM2', 'panelTemperatureK', 'electricalPowerW', 'radiatorAreaM2'],
    optional: [],
  },
  computronium: {
    required: [
      'radiusM',
      'surfaceAreaM2',
      'operatingTemperatureK',
      'streamCount',
      'streamAreaM2',
      'streamLaunchTemperatureK',
      'streamCatchTemperatureK',
      'streamPowerW',
      'powerW',
      'massKg',
    ],
    optional: [],
  },
  statite: {
    required: ['sailAreaM2', 'massKg', 'interceptedPowerW', 'referenceDistanceAU'],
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
  modular: ['population', 'structuralMaterial', 'limitingFactor'],
  tented: ['population', 'habitableAreaM2', 'limitingFactor'],
  terrarium: ['population', 'habitableAreaM2', 'structuralMaterial', 'limitingFactor'],
  solarArray: [],
  // No population and no floor: a Moon Brain states what it dissipates and nothing about residents.
  computronium: ['limitingFactor'],
  statite: [],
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

  const checkThermalCoherence = (
    thermalLoad: number,
    limitedBy: 'volume' | 'thermal',
    /** Radiating area, when the record carries enough to recover it — see the band check below. */
    radiatingAreaM2?: number,
  ) => {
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
    // Against the load the generator can actually *realise*, not the raw variation bounds. The draw is
    // `occupancy × clamp(variation, MIN, MAX)` (see zeroGThermalLoad), and occupancy falls with size —
    // 0.04 on a 2,500 km sphere — so comparing a big sphere's load against [0.1, 2] flags a value the
    // generator produces routinely. It never surfaced because the only spheres this validator had seen
    // were small enough for occupancy to sit near 1.
    const occupancy = radiatingAreaM2 === undefined ? 1 : zeroGOccupancy(radiatingAreaM2);
    const minLoad = occupancy * ZEROG_THERMAL_LOAD_MIN;
    const maxLoad = Math.min(occupancy * ZEROG_THERMAL_LOAD_MAX, ZEROG_THERMAL_LOAD_MAX);
    if (thermalLoad < minLoad || thermalLoad > maxLoad) {
      warn(`thermalLoad ${thermalLoad} is outside the ${minLoad.toPrecision(3)}–${maxLoad.toPrecision(3)} a habitat this size can roll`);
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
        // Against the type's *own* range, not the global one: a megastructure's ceiling starts at
        // 1 km, where an ordinary cylinder's generous end stops (see RotatingGeometry.ceilingRangeM).
        const [drawnMinM, drawnMaxM] = catalogue.ceilingRangeM ?? [DECK_SPACING_MIN_M, DECK_SPACING_MAX_M];
        // A type with a ceiling cap (a Hempsell) can go below its drawn range on a small hull: the cap is
        // the bound there.
        const maxCeilingM = ceilingHeightAtRadiusM(catalogue, geometry.spinRadiusM, drawnMaxM);
        const minCeilingM = Math.min(drawnMinM, maxCeilingM);
        if (geometry.ceilingHeightM === undefined) {
          fail(`a ${design.type} must state a ceilingHeightM`);
        } else if (catalogue.maxCeilingFraction !== undefined && geometry.ceilingHeightM > catalogue.maxCeilingFraction * geometry.spinRadiusM * (1 + 1e-9)) {
          fail(`ceilingHeightM ${geometry.ceilingHeightM} is over the ${catalogue.maxCeilingFraction} × spinRadiusM a ${design.type} allows`);
        } else if (geometry.ceilingHeightM < minCeilingM || geometry.ceilingHeightM > maxCeilingM) {
          warn(`ceilingHeightM ${geometry.ceilingHeightM} is outside the ${minCeilingM}–${maxCeilingM} m a ${design.type} draws from`);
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

      // More hulls than the roll gives are how a host past the structural ceiling spends the rest of
      // its mass (see rotatingHullCount), so any count is possible — but an O'Neill's stay paired.
      if (!Number.isInteger(geometry.hullCount) || geometry.hullCount < 1) {
        fail(`hullCount ${geometry.hullCount} must be a whole number of hulls`);
      } else if (catalogue.alwaysPaired === true && geometry.hullCount % 2 !== 0) {
        fail(`a ${design.type} is built in matched pairs: hullCount must be even`);
      }

      if (geometry.solarArrayAreaM2 !== undefined && !(geometry.solarArrayAreaM2 > 0)) fail('solarArrayAreaM2 must be positive — or absent, for a habitat on fusion');
      if (catalogue.openToSpace === true && geometry.solarArrayAreaM2 !== undefined) fail(`a ${design.type} is powered by its own fusion sun — drop solarArrayAreaM2`);
      // Its area depends on where it orbits, which the record doesn't carry, so only its presence is checkable.
      if (geometry.radiatorAreaM2 !== undefined) {
        if (!RADIATOR_RING_TYPES.has(design.type)) fail(`a ${design.type} has no radiator ring — drop radiatorAreaM2`);
        else if (!(geometry.radiatorAreaM2 > 0)) fail('radiatorAreaM2 must be positive — or absent, when the hull sheds its own heat');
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
      if (geometry.solarArrayAreaM2 !== undefined && !(geometry.solarArrayAreaM2 > 0)) fail('solarArrayAreaM2 must be positive — or absent, for a habitat on fusion');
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
      const expectedAir = millennialSphereAirMassKg(geometry.radiusM);
      if (!isClose(geometry.airMassKg, expectedAir, 1e-6)) {
        fail(`airMassKg ${Math.round(geometry.airMassKg).toLocaleString()} should be ${Math.round(expectedAir).toLocaleString()} — the atmosphere filling a ${geometry.radiusM} m sphere`);
      }
      checkThermalCoherence(geometry.thermalLoad, geometry.populationLimitedBy, 4 * Math.PI * geometry.radiusM ** 2);
      // Its area depends on where it orbits, which the record doesn't carry, so only its presence is
      // checkable: a belt goes with a sphere loaded past what its skin sheds.
      if (geometry.radiatorAreaM2 !== undefined && !(geometry.radiatorAreaM2 > 0)) fail('radiatorAreaM2 must be positive — or absent, with no belt');
      if (geometry.solarArrayAreaM2 !== undefined && !(geometry.solarArrayAreaM2 > 0)) fail('solarArrayAreaM2 must be positive — or absent, for a sphere on fusion');
      if (geometry.radiatorAreaM2 !== undefined && geometry.thermalLoad <= 1) warn(`a radiator belt on a sphere at ${geometry.thermalLoad}× its thermal load, which its skin can shed unaided`);
      break;
    }

    case 'computronium': {
      if (design.population !== undefined) fail('a computronium sphere holds no residents — drop population');
      if (design.habitableAreaM2 !== undefined) fail('a computronium sphere has no floor — drop habitableAreaM2');
      const expectedArea = 4 * Math.PI * geometry.radiusM ** 2;
      if (!isClose(geometry.surfaceAreaM2, expectedArea, 1e-6)) {
        fail(`surfaceAreaM2 ${Math.round(geometry.surfaceAreaM2).toLocaleString()} should be ${Math.round(expectedArea).toLocaleString()} for a ${geometry.radiusM} m sphere`);
      }
      // Missing stream fields are already reported by the field check above; these compare the values.
      const streamFields = [geometry.streamAreaM2, geometry.streamPowerW, geometry.streamLaunchTemperatureK, geometry.streamCatchTemperatureK];
      if (streamFields.every((value) => typeof value === 'number')) {
        const streams = moonBrainStreams(geometry.radiusM);
        if (geometry.streamCount !== streams.count) fail(`streamCount ${geometry.streamCount} should be ${streams.count}`);
        if (!isClose(geometry.streamAreaM2, streams.areaM2, 1e-6)) {
          fail(`streamAreaM2 ${geometry.streamAreaM2.toExponential(3)} should be ${streams.areaM2.toExponential(3)} for a ${geometry.radiusM} m sphere`);
        }
        if (!(geometry.streamCatchTemperatureK < geometry.streamLaunchTemperatureK)) fail('a stream has to be caught cooler than it was launched');
        const expectedStreamPower = geometry.streamAreaM2 * dropletSheetFluxWPerM2(geometry.streamLaunchTemperatureK, geometry.streamCatchTemperatureK);
        if (!isClose(geometry.streamPowerW, expectedStreamPower, 1e-6)) {
          fail(`streamPowerW ${geometry.streamPowerW.toExponential(3)} should be ${expectedStreamPower.toExponential(3)} — its streams cooling from ${geometry.streamLaunchTemperatureK} K to ${geometry.streamCatchTemperatureK} K`);
        }
      }
      const expectedPower = geometry.surfaceAreaM2 * computroniumFluxWPerM2(geometry.operatingTemperatureK) + (geometry.streamPowerW ?? 0);
      if (!isClose(geometry.powerW, expectedPower, 1e-6)) {
        fail(`powerW ${geometry.powerW.toExponential(3)} should be ${expectedPower.toExponential(3)} — its skin radiating at ${geometry.operatingTemperatureK} K, plus its streams`);
      }
      const expectedMass = (4 / 3) * Math.PI * geometry.radiusM ** 3 * COMPUTRONIUM_DENSITY_KG_M3;
      if (!isClose(geometry.massKg, expectedMass, 1e-6)) {
        fail(`massKg ${geometry.massKg.toExponential(3)} should be ${expectedMass.toExponential(3)} at ${COMPUTRONIUM_DENSITY_KG_M3} kg/m³`);
      }
      break;
    }

    case 'statite': {
      if (design.population !== undefined) fail('nobody lives on a solar sail — drop population');
      if (design.habitableAreaM2 !== undefined) fail('a sail has no floor — drop habitableAreaM2');

      // The identity that *makes* it a statite. A sail at any other areal density does not hover: it
      // falls in, or it is blown out. See STATITE_AREAL_DENSITY_KG_PER_M2.
      const expectedMass = geometry.sailAreaM2 * STATITE_AREAL_DENSITY_KG_PER_M2;
      if (!isClose(geometry.massKg, expectedMass, 1e-6)) {
        fail(
          `massKg ${Math.round(geometry.massKg).toLocaleString()} should be ${Math.round(expectedMass).toLocaleString()} — ` +
            `a ${Math.round(geometry.sailAreaM2).toLocaleString()} m² sail only hovers at ` +
            `${(STATITE_AREAL_DENSITY_KG_PER_M2 * 1000).toFixed(2)} g/m²`,
        );
      }

      const expectedPower = geometry.sailAreaM2 * solarFluxWPerM2(geometry.referenceDistanceAU);
      if (!isClose(geometry.interceptedPowerW, expectedPower, 1e-6)) {
        fail(`interceptedPowerW ${geometry.interceptedPowerW.toExponential(3)} should be ${expectedPower.toExponential(3)} — its own area times the flux at ${geometry.referenceDistanceAU} AU`);
      }
      if (geometry.referenceDistanceAU <= 0) fail('referenceDistanceAU must be a real distance from the Sun');
      // The statite's one genuine constraint, and the only thing distance is *not* free to be. A
      // black sail 333 nm thick sublimes away inside this radius rather than melting — see
      // STATITE_MIN_DISTANCE_AU, where the rate rather than the sublimation point does the limiting.
      else if (geometry.referenceDistanceAU < STATITE_MIN_DISTANCE_AU * (1 - 1e-9)) {
        fail(
          `referenceDistanceAU ${geometry.referenceDistanceAU} is inside the ${STATITE_MIN_DISTANCE_AU.toFixed(4)} AU ` +
            `sublimation floor — a graphene sail there runs hotter than ${Math.round(STATITE_MAX_TEMPERATURE_K)} K and evaporates`,
        );
      }
      break;
    }

    case 'caves': {
      if (design.habitableAreaM2 !== undefined) fail('a cave system has no floor to light — drop habitableAreaM2');
      if (geometry.macroporosity <= 0 || geometry.macroporosity >= 1) fail(`macroporosity ${geometry.macroporosity} must be between 0 and 1`);
      checkThermalCoherence(geometry.thermalLoad, geometry.populationLimitedBy);
      break;
    }

    case 'modular': {
      if (design.habitableAreaM2 !== undefined) fail('a modular station has no floor to light — drop habitableAreaM2');
      if (!Number.isInteger(geometry.moduleCount) || geometry.moduleCount < 1) fail(`moduleCount ${geometry.moduleCount} must be a whole number of modules`);
      else if (geometry.moduleCount < MODULAR_MIN_MODULES) warn(`${geometry.moduleCount} modules is under the ${MODULAR_MIN_MODULES} a generated station starts at`);
      const expectedVolume = geometry.moduleCount * Math.PI * geometry.moduleRadiusM ** 2 * geometry.moduleLengthM;
      if (!isClose(geometry.pressurisedVolumeM3, expectedVolume)) {
        fail(`pressurisedVolumeM3 ${geometry.pressurisedVolumeM3} should be ${expectedVolume} — ${geometry.moduleCount} modules of ${geometry.moduleRadiusM} × ${geometry.moduleLengthM} m`);
      }
      const expectedPopulation = geometry.pressurisedVolumeM3 / MODULAR_VOLUME_PER_RESIDENT_M3;
      if (design.population !== undefined && !isClose(design.population, expectedPopulation)) {
        warn(`population ${design.population} is not the ${expectedPopulation} a generated station houses at ${MODULAR_VOLUME_PER_RESIDENT_M3} m³ each`);
      }
      // Both depend on where it orbits, which the record doesn't carry, so only their presence is checkable.
      if (!(geometry.radiatorAreaM2 > 0)) fail('radiatorAreaM2 must be positive — a station sheds its heat through radiators');
      if (geometry.solarArrayAreaM2 !== undefined && !(geometry.solarArrayAreaM2 > 0)) fail('solarArrayAreaM2 must be positive — or absent, for a station on fusion');
      break;
    }

    case 'tented': {
      checkPopulationFromArea(geometry.densityPerKm2);
      checkDensityBand(geometry.densityPerKm2, TENTED_DENSITY_MIN_PER_KM2, TENTED_DENSITY_MAX_PER_KM2);
      if (geometry.solarArrayAreaM2 !== undefined && !(geometry.solarArrayAreaM2 > 0)) fail('solarArrayAreaM2 must be positive — or absent, for a habitat on fusion');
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
      if (geometry.solarArrayAreaM2 !== undefined && !(geometry.solarArrayAreaM2 > 0)) fail('solarArrayAreaM2 must be positive — or absent, for a habitat on fusion');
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
