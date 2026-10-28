import { G0 } from './asteroidComposition';
/** m/s, for the Moon Brain's internal signal-crossing time. */
const SPEED_OF_LIGHT_M_S = 299_792_458;
import {
  DECK_MIN_GRAVITY_FRACTION,
  DUMBBELL_FLOOR_SPACING_M,
  isRotatingGeometryType,
  ROTATING_GEOMETRY,
} from './habitatCatalog';
import {
  LIMITING_FACTOR_LABEL,
  type HabitatDesign,
} from './habitatDesign';
import {
  diskworldDepthM,
  diskworldLevelRadiiM,
  diskworldLevelSpacingM,
  designLightingW,
  designPowerW,
  isInhabited,
  powerMounting,
  type PowerMounting,
} from './habitatSizing';

/**
 * Turns a {@link HabitatDesign} into the inspector's rows. **The only place a habitat row is
 * produced** — which is the point: a hand-authored habitat and a procedurally generated one of the
 * same type come through here identically, so neither can end up with rows the other lacks.
 *
 * Everything here is presentation. No physics decision is re-made: a row is shown when its field is
 * present (see HabitatDesign's doc comment), and the few values that are reconstructed —
 * the array's span, the weightless types' volume-per-resident, the energy draw — are derived
 * rather than stored precisely so an authored record cannot state one that contradicts the
 * geometry it sits next to.
 */
export interface HabitatParameter {
  label: string;
  value: string;
}

export function habitatRows(design: HabitatDesign): HabitatParameter[] {
  const rows = variantRows(design);
  if (design.structuralMaterial !== undefined) {
    rows.push({ label: 'Structural material', value: design.structuralMaterial });
  }
  // One row every inhabited type shares: what it runs on. Emitted here rather than by each variant
  // so it can't drift between them, and ahead of the limiting factor, which reads as the
  // block's conclusion.
  if (design.population !== undefined && design.population > 0) {
    const lightingW = designLightingW(design);
    const totalW = designPowerW(design);
    const lightingShare = lightingW / totalW;
    rows.push({
      label: 'Energy use',
      // The lighting share is worth carrying: it is a rounding error on a dense habitat and a
      // quarter of the bill on a country-scale one, which is not obvious from the total alone.
      value: `${formatPowerW(totalW)}${lightingShare >= 0.005 ? ` (${Math.round(lightingShare * 100)}% lighting)` : ''}`,
    });
  }
  if (design.limitingFactor !== undefined) {
    rows.push({ label: 'Limiting factor', value: LIMITING_FACTOR_LABEL[design.limitingFactor] });
  }
  return rows;
}

function variantRows(design: HabitatDesign): HabitatParameter[] {
  const geometry = design.geometry;
  const rows: HabitatParameter[] = [];

  switch (geometry.kind) {
    case 'rotating': {
      // A cylinder's hulls are cylinders; a torus's, sphere's or disk's are just hulls.
      if (geometry.hullCount > 1) {
        const cylindrical = isRotatingGeometryType(design.type) && ROTATING_GEOMETRY[design.type].lengthCoefficient !== undefined;
        rows.push({ label: cylindrical ? 'Cylinders' : 'Hulls', value: geometry.hullCount.toLocaleString() });
      }
      rows.push({ label: 'Spin radius', value: formatLengthM(geometry.spinRadiusM) });
      // An open ring's span across is its *width*, not a length — it has no axis to run along. Read
      // off the catalogue's `openToSpace` rather than the type name, so any future unroofed geometry
      // gets the right word without touching this.
      const unroofed = isRotatingGeometryType(design.type) && ROTATING_GEOMETRY[design.type].openToSpace === true;
      if (geometry.lengthM !== undefined) {
        rows.push({ label: unroofed ? 'Width' : 'Length', value: formatLengthM(geometry.lengthM) });
      }
      rows.push({ label: 'Spin rate', value: `${geometry.spinRateRpm.toFixed(2)} rpm` });
      pushRimSpeed(rows, geometry.spinRadiusM, geometry.spinRateRpm);
      // Only for the types that draw a ceiling; on the four that can't stack it would read "1 km"
      // every time, which is a fact about the catalogue rather than about the habitat.
      //
      // An unroofed ring has no ceiling over its 1 g floor — the figure describes the sealed decks
      // *under* it, so it is named for them and suppressed entirely when there are none. Calling it a
      // "Ceiling" on a habitat whose selling point is the open sky would be exactly backwards.
      if (geometry.ceilingHeightM !== undefined && !(unroofed && (geometry.levelCount ?? 1) <= 1)) {
        rows.push({
          label: unroofed ? 'Deck height' : 'Ceiling',
          value: formatLengthM(geometry.ceilingHeightM),
        });
      }
      // A Diskworld's levels aren't in its design record — they follow from its radius alone (see
      // DISKWORLD_MAX_LEVELS) — so they're derived here, from the same functions the model draws with.
      if (design.type === 'diskworld') {
        rows.push({ label: 'Ceiling', value: formatLengthM(diskworldLevelSpacingM(geometry.spinRadiusM)) });
        rows.push({ label: 'Levels', value: `${diskworldLevelRadiiM(geometry.spinRadiusM).length} (to the hub)` });
        rows.push({ label: 'Depth', value: formatLengthM(diskworldDepthM(geometry.spinRadiusM)) });
      }
      // Present whenever stacking was on the table, including when this habitat turned it down: for
      // a type that could have stacked, one floor is a choice worth seeing. The spacing isn't
      // repeated here — it's the Ceiling row above, by construction.
      if (geometry.levelCount !== undefined) {
        rows.push({
          label: 'Levels',
          value:
            geometry.levelCount > 1
              ? `${geometry.levelCount} (to ${DECK_MIN_GRAVITY_FRACTION} g)`
              : '1 (single-level design)',
        });
      }
      // What the open sky is actually over. A stacked ring puts its 1 g deck outermost and runs the
      // rest inward, so the layer under the sky is the innermost one and sits *below* 1 g — derived
      // from the radius, spacing and level count rather than stored, so it cannot contradict them.
      if (unroofed) {
        const surfaceRadiusM =
          geometry.spinRadiusM - ((geometry.levelCount ?? 1) - 1) * (geometry.ceilingHeightM ?? 0);
        rows.push({ label: 'Surface gravity', value: `${(surfaceRadiusM / geometry.spinRadiusM).toFixed(2)} g` });
      }
      pushHabitableArea(rows, design, 'Habitable area');
      pushPowerSource(rows, design);
      if (geometry.radiatorAreaM2 !== undefined) rows.push({ label: 'Radiator ring', value: formatAreaM2(geometry.radiatorAreaM2) });
      // Zero is meaningful rather than missing: an unroofed ring carries no regolith at all, because
      // the 10,329 kg/m² of atmosphere standing on its floor *is* the shield. Saying so beats a bare
      // "0 t", which reads as absent data.
      rows.push({
        label: 'Shielding mass',
        value: unroofed && geometry.shieldingMassKg === 0 ? 'none — open to space' : formatMassKg(geometry.shieldingMassKg),
      });
      rows.push({ label: 'Structural mass', value: formatMassKg(geometry.structuralMassKg) });
      return rows;
    }

    case 'dumbbell': {
      rows.push({ label: 'Spheres', value: `${geometry.sphereCount}` });
      rows.push({ label: 'Sphere radius', value: formatLengthM(geometry.sphereRadiusM) });
      rows.push({
        label: 'Floors per sphere',
        value: `${geometry.floorsPerSphere.toLocaleString()} (${formatLengthM(DUMBBELL_FLOOR_SPACING_M)} apart)`,
      });
      rows.push({ label: 'Spin radius', value: formatLengthM(geometry.spinRadiusM) });
      rows.push({ label: 'Spin rate', value: `${geometry.spinRateRpm.toFixed(2)} rpm` });
      pushRimSpeed(rows, geometry.spinRadiusM, geometry.spinRateRpm);
      pushHabitableArea(rows, design, 'Habitable area');
      pushPowerSource(rows, design);
      rows.push({ label: 'Shielding mass', value: formatMassKg(geometry.shieldingMassKg) });
      rows.push({ label: 'Deck mass', value: formatMassKg(geometry.deckMassKg) });
      rows.push({ label: 'Tether mass', value: formatMassKg(geometry.tetherMassKg) });
      return rows;
    }

    case 'millennialSphere': {
      rows.push({ label: 'Radius', value: formatLengthM(geometry.radiusM) });
      rows.push({ label: 'Enclosed volume', value: formatVolumeM3(geometry.enclosedVolumeM3) });
      if (geometry.populationLimitedBy === 'thermal') {
        rows.push({ label: 'Thermal load', value: formatThermalLoad(geometry.thermalLoad) });
      }
      if (geometry.radiatorAreaM2 !== undefined) rows.push({ label: 'Radiator belt', value: formatAreaM2(geometry.radiatorAreaM2) });
      pushPowerSource(rows, design);
      rows.push({ label: 'Shielding mass', value: formatMassKg(geometry.shieldingMassKg) });
      rows.push({ label: 'Pressure wall', value: formatMassKg(geometry.pressureWallMassKg) });
      rows.push({ label: 'Atmosphere', value: formatMassKg(geometry.airMassKg) });
      return rows;
    }

    case 'computronium': {
      rows.push({ label: 'Radius', value: formatLengthM(geometry.radiusM) });
      rows.push({ label: 'Surface temperature', value: `${Math.round(geometry.operatingTemperatureK)} K` });
      rows.push({
        label: 'Radiator streams',
        value: `${geometry.streamCount}, ${Math.round(geometry.streamLaunchTemperatureK).toLocaleString()} → ${Math.round(geometry.streamCatchTemperatureK).toLocaleString()} K`,
      });
      rows.push({ label: 'Stream area', value: formatAreaM2(geometry.streamAreaM2) });
      rows.push({ label: 'Power', value: formatPowerW(geometry.powerW) });
      // Derived, not stored: light takes this long to cross the thing, which is the other constraint
      // the literature names on a computer this size — a brain 3,475 km across cannot have a thought
      // that spans it in under 11.6 ms.
      rows.push({
        label: 'Signal latency',
        value: `${((2 * geometry.radiusM) / SPEED_OF_LIGHT_M_S * 1000).toFixed(1)} ms across`,
      });
      rows.push({ label: 'Mass', value: formatMassKg(geometry.massKg) });
      return rows;
    }

    case 'statite': {
      rows.push({ label: 'Sail area', value: formatAreaM2(geometry.sailAreaM2) });
      // A presentation reading of the area, like the solar array's span — not a second stored
      // dimension that could disagree with it.
      rows.push({ label: 'Sail span', value: formatLengthM(Math.sqrt(geometry.sailAreaM2)) });
      // Derived, and the row that says why this is a statite at all: at 0.77 g/m² sunlight holds it
      // up against the Sun's gravity exactly, at any distance. See STATITE_AREAL_DENSITY_KG_PER_M2.
      rows.push({
        label: 'Areal density',
        value: `${((geometry.massKg / geometry.sailAreaM2) * 1000).toFixed(2)} g/m² (hovers)`,
      });
      rows.push({ label: 'Mass', value: formatMassKg(geometry.massKg) });
      rows.push({
        label: 'Intercepted power',
        value: `${formatPowerW(geometry.interceptedPowerW)} at ${geometry.referenceDistanceAU} AU`,
      });
      return rows;
    }

    case 'caves': {
      rows.push({ label: 'Macroporosity', value: `${Math.round(geometry.macroporosity * 100)}%` });
      rows.push({ label: 'Cavern volume', value: formatVolumeM3(geometry.cavernVolumeM3) });
      if (geometry.populationLimitedBy === 'thermal') {
        rows.push({ label: 'Thermal load', value: formatThermalLoad(geometry.thermalLoad) });
      }
      pushPowerSource(rows, design);
      return rows;
    }

    case 'modular': {
      rows.push({ label: 'Modules', value: `${geometry.moduleCount} (${formatLengthM(2 * geometry.moduleRadiusM)} × ${formatLengthM(geometry.moduleLengthM)})` });
      rows.push({ label: 'Pressurised volume', value: formatVolumeM3(geometry.pressurisedVolumeM3) });
      pushPowerSource(rows, design);
      rows.push({ label: 'Radiator area', value: formatAreaM2(geometry.radiatorAreaM2) });
      rows.push({ label: 'Shielding mass', value: formatMassKg(geometry.shieldingMassKg) });
      return rows;
    }

    case 'tented': {
      pushHabitableArea(rows, design, 'Enclosed area');
      rows.push({ label: 'Surface enclosed', value: `${Math.round(geometry.enclosedFraction * 100)}%` });
      rows.push({ label: 'Surface gravity', value: `${(geometry.surfaceGravityMS2 / G0).toExponential(1)} g` });
      pushPowerSource(rows, design);
      return rows;
    }

    case 'terrarium': {
      rows.push({ label: 'Cavity radius', value: formatLengthM(geometry.cavityRadiusM) });
      rows.push({ label: 'Cavity length', value: formatLengthM(geometry.cavityLengthM) });
      rows.push({ label: 'Cavity gravity', value: `${(geometry.cavityGravityMS2 / G0).toFixed(2)} g` });
      rows.push({ label: 'Spin rate', value: `${geometry.spinRateRpm.toFixed(2)} rpm` });
      pushRimSpeed(rows, geometry.cavityRadiusM, geometry.spinRateRpm);
      pushHabitableArea(rows, design, 'Habitable area');
      pushPowerSource(rows, design);
      return rows;
    }

    case 'solarArray': {
      rows.push({ label: 'Array area', value: formatAreaM2(geometry.panelAreaM2) });
      // A square array of that area — a presentation-level reading of panelAreaM2, not a second
      // stored dimension that could disagree with it.
      rows.push({ label: 'Array span', value: formatLengthM(Math.sqrt(geometry.panelAreaM2)) });
      rows.push({ label: 'Panel temperature', value: `${Math.round(geometry.panelTemperatureK)} K at perihelion` });
      rows.push({
        label: design.type === 'solarDatacenter' ? 'Compute power' : 'Beamed output',
        value: formatPowerW(geometry.electricalPowerW),
      });
      rows.push({ label: 'Radiator area', value: formatAreaM2(geometry.radiatorAreaM2) });
      return rows;
    }

    case 'mining': {
      rows.push({ label: 'Host mass', value: formatMassKg(geometry.hostMassKg) });
      if (geometry.metalYieldKg !== undefined) {
        rows.push({ label: 'Fe-Ni yield', value: formatMassKg(geometry.metalYieldKg) });
      }
      if (geometry.waterYieldKg !== undefined) {
        rows.push({ label: 'Water yield', value: formatMassKg(geometry.waterYieldKg) });
      }
      rows.push({ label: 'Extracted', value: `${Math.round(geometry.extractionFraction * 100)}%` });
      return rows;
    }

    case 'undeveloped':
      return rows;
  }
}

function pushHabitableArea(rows: HabitatParameter[], design: HabitatDesign, label: string): void {
  if (design.habitableAreaM2 === undefined) return;
  rows.push({ label, value: formatAreaM2(design.habitableAreaM2) });
}

/**
 * How fast the floor is moving, derived from the spin radius and rate rather than stored. Worth a
 * row of its own because it's what a resident actually notices: a train running spinward weighs more
 * than one running antispinward, and a dropped ball visibly curves — both scale with this speed.
 */
function pushRimSpeed(rows: HabitatParameter[], radiusM: number, spinRateRpm: number): void {
  const speedMS = ((2 * Math.PI * spinRateRpm) / 60) * radiusM;
  rows.push({ label: 'Tangential velocity', value: formatSpeedMS(speedMS) });
}

const POWER_SOURCE_LABEL: Record<Exclude<PowerMounting, 'fusion'>, string> = {
  hull: 'Hull-mounted solar',
  tetherDisk: 'Solar disk on tethers',
  array: 'Solar arrays',
};

/** What a habitat runs on, and where its panels are (see powerMounting): nothing for a design with no power to source. */
function pushPowerSource(rows: HabitatParameter[], design: HabitatDesign): void {
  const mounting = powerMounting(design);
  if (mounting === undefined) return;
  const areaM2 = (design.geometry as { solarArrayAreaM2?: number }).solarArrayAreaM2;
  if (mounting === 'fusion' || areaM2 === undefined) {
    rows.push({ label: 'Power source', value: 'Fusion reactor' });
    return;
  }
  // The area *installed*. Everywhere but the hull that's the sun-pointing area itself; a hull band wraps
  // the whole way round to show the Sun that much of it at once, which takes π times the panels.
  const installedM2 = mounting === 'hull' ? Math.PI * areaM2 : areaM2;
  rows.push({ label: 'Power source', value: `${POWER_SOURCE_LABEL[mounting]}, ${formatAreaM2(installedM2)}` });
}


/**
 * The population tab's rows: who lives here, and how closely packed. Kept apart from habitatRows
 * because they describe the people rather than the structure — though density is still read off the
 * same design record, so the two tabs can't disagree. Empty for anything nobody lives in.
 */
export function populationRows(design: HabitatDesign): HabitatParameter[] {
  const rows: HabitatParameter[] = [];
  if (!isInhabited(design.type) || design.population === undefined) return rows;
  rows.push({ label: 'Residents', value: formatPopulation(design.population) });
  const density = densityValue(design, design.population);
  if (density !== undefined) rows.push({ label: 'Density', value: density });
  return rows;
}

/** Per km² of floor where there's gravity to stand in, per resident's share of volume where there isn't. */
function densityValue(design: HabitatDesign, population: number): string | undefined {
  const geometry = design.geometry;
  switch (geometry.kind) {
    case 'rotating':
    case 'dumbbell':
    case 'tented':
    case 'terrarium':
      return formatDensity(geometry.densityPerKm2);
    case 'millennialSphere':
      return formatZeroGDensity(geometry.enclosedVolumeM3, population);
    case 'caves':
      return formatZeroGDensity(geometry.cavernVolumeM3, population);
    case 'modular':
      return formatZeroGDensity(geometry.pressurisedVolumeM3, population);
    default:
      return undefined;
  }
}

// ---------------------------------------------------------------------------
// Formatting
// ---------------------------------------------------------------------------

/** m/s, with km/h alongside — the speed a reader has a feel for. */
function formatSpeedMS(metresPerSecond: number): string {
  const kmh = metresPerSecond * 3.6;
  // A low-gravity cavity on a small host can turn at walking pace, where whole numbers lose the detail.
  const digits = metresPerSecond < 10 ? 1 : 0;
  return `${metresPerSecond.toFixed(digits)} m/s (${kmh.toFixed(digits)} km/h)`;
}

function formatLengthM(metres: number): string {
  if (metres < 1000) return `${Math.round(metres).toLocaleString()} m`;
  const km = metres / 1000;
  return `${km.toFixed(km < 10 ? 2 : km < 100 ? 1 : 0)} km`;
}

function formatAreaM2(areaM2: number): string {
  const km2 = areaM2 / 1e6;
  if (km2 < 0.01) return `${Math.round(areaM2).toLocaleString()} m²`;
  return `${km2 < 10 ? km2.toFixed(2) : km2 < 1000 ? km2.toFixed(1) : Math.round(km2).toLocaleString()} km²`;
}

function formatVolumeM3(volumeM3: number): string {
  const km3 = volumeM3 / 1e9;
  if (km3 < 0.001) return `${Math.round(volumeM3).toLocaleString()} m³`;
  return `${km3 < 10 ? km3.toFixed(3) : km3 < 1000 ? km3.toFixed(1) : Math.round(km3).toLocaleString()} km³`;
}

const SUPERSCRIPT_DIGITS = ['⁰', '¹', '²', '³', '⁴', '⁵', '⁶', '⁷', '⁸', '⁹'];

/** Volume per resident, m³ — the zero-g analogue of residents/km², and the number that actually conveys what the interior feels like. */
function formatZeroGDensity(volumeM3: number, population: number): string {
  const perResident = volumeM3 / population;
  // Bands calibrated against the dataset's actual spread (p25 ~1,000, median ~6,800, p95 ~84,000).
  // The pile-up at 1,000 is the volume-limited case — a habitat small enough to fill to the
  // nominal allowance before heat rejection ever becomes the binding constraint.
  const descriptor =
    perResident <= 1200
      ? 'nominal'
      : perResident < 10_000
        ? 'spacious'
        : perResident < 50_000
          ? 'sparse'
          : perResident < 2_000_000
            ? 'near-empty'
            : 'open country';
  const rounded = perResident >= 1000 ? Math.round(perResident / 100) * 100 : Math.round(perResident / 10) * 10;
  return `${rounded.toLocaleString()} m³/resident (${descriptor})`;
}

/** The thermal-load draw, as displayed: anything above 1× is running on dedicated radiator arrays rather than its own skin. */
function formatThermalLoad(load: number): string {
  return `${load.toFixed(2)}× plain-sphere limit`;
}

/**
 * A plain-language read on a sampled density, so the variety is legible in the inspector rather
 * than being just another number. Absolute bands, not relative to the habitat's size class: what
 * matters is what the place feels like to stand in, and 200/km² is open country whether it got
 * there by being enormous or by being empty.
 */
function densityDescriptor(densityPerKm2: number): string {
  if (densityPerKm2 < 100) return 'wilderness';
  if (densityPerKm2 < 400) return 'rural';
  if (densityPerKm2 < 1200) return 'parkland';
  if (densityPerKm2 < 3000) return 'garden suburb';
  if (densityPerKm2 < 8000) return 'town';
  if (densityPerKm2 < 18000) return 'dense urban';
  return 'arcology';
}

/** Two significant figures rather than a flat round-to-100: the range runs down to 25/km², where rounding to the nearest hundred would report every sparse habitat as either 0 or 100. */
function formatDensity(densityPerKm2: number): string {
  const step = 10 ** Math.max(Math.floor(Math.log10(densityPerKm2)) - 1, 0);
  return `${(Math.round(densityPerKm2 / step) * step).toLocaleString()}/km² (${densityDescriptor(densityPerKm2)})`;
}

/**
 * Masses here span ~14 orders of magnitude — a 50 m fragment's shielding budget against a 200 km
 * body's bulk — so the prefixed units run out well before the range does. Anything past a
 * teratonne switches to scientific notation rather than inventing units nobody reads.
 */
function formatMassKg(massKg: number): string {
  const tonnes = massKg / 1000;
  if (tonnes >= 1e12) {
    const exponent = Math.floor(Math.log10(tonnes));
    const mantissa = tonnes / 10 ** exponent;
    const exponentText = String(exponent)
      .split('')
      .map((digit) => SUPERSCRIPT_DIGITS[Number(digit)])
      .join('');
    return `${mantissa.toFixed(1)} × 10${exponentText} t`;
  }
  if (tonnes >= 1e9) return `${(tonnes / 1e9).toFixed(1)} Gt`;
  if (tonnes >= 1e6) return `${(tonnes / 1e6).toFixed(1)} Mt`;
  if (tonnes >= 1e3) return `${(tonnes / 1e3).toFixed(1)} kt`;
  return `${Math.round(tonnes).toLocaleString()} t`;
}

function formatPowerW(watts: number): string {
  // Petawatts and exawatts exist for exactly one type: a stream-cooled Moon Brain runs at ~1.1 EW,
  // which reads as "1112345.6 TW" without these and is unreadable.
  if (watts >= 1e18) return `${(watts / 1e18).toFixed(2)} EW`;
  if (watts >= 1e15) return `${(watts / 1e15).toFixed(1)} PW`;
  if (watts >= 1e12) return `${(watts / 1e12).toFixed(1)} TW`;
  if (watts >= 1e9) return `${(watts / 1e9).toFixed(1)} GW`;
  if (watts >= 1e6) return `${(watts / 1e6).toFixed(1)} MW`;
  return `${Math.round(watts / 1e3).toLocaleString()} kW`;
}

/** Rounds to three significant figures before localizing — a procedurally-generated population implying seven exact digits would overstate the precision of the whole model. */
export function formatPopulation(population: number): string {
  if (population < 1000) return Math.round(population).toLocaleString();
  const magnitude = 10 ** Math.floor(Math.log10(population) - 2);
  return (Math.round(population / magnitude) * magnitude).toLocaleString();
}
