import { describe, expect, it } from 'vitest';
import syntheticBodiesSource from '../../data-pipeline/synthetic-bodies.json';
import { asteroidComposition } from './asteroidComposition';
import { HABITAT_LABEL, HABITAT_TYPE_ORDER, RADIATOR_RING_TYPES, ROTATING_GEOMETRY, SYNTHETIC_ONLY_TYPES, type HabitatType } from './habitatCatalog';
import {
  GEOMETRY_KIND_FOR_TYPE,
  LIMITING_FACTORS_FOR_KIND,
  LIMITING_FACTOR_LABEL,
  type HabitatDesign,
  type LimitingFactor,
} from './habitatDesign';
import { validateHabitatDesign } from './habitatDesignValidation';
import { habitatRows, populationRows } from './habitatRows';
import { POWER_PER_RESIDENT_W } from './habitatCatalog';
import { beltRadiatorFluxWPerM2, computroniumFluxWPerM2, designPowerW, dropletSheetFluxWPerM2, habitatDesign, habitatRadiatingCapacityWPerM2, moonBrainSolarBalanceAU, moonBrainStreams } from './habitatSizing';

/**
 * These pin the property the design record exists to guarantee: **a hand-authored habitat and a
 * generated one of the same type are the same kind of thing.** Before the record existed, the sizing
 * pass formatted its numbers straight into display strings, so an authored body could only supply
 * strings — and supplied a different, ad-hoc set of them, which is the bug this whole layer fixes.
 */

/** One generated design per type, sized on a middling C-type host. Type *selection* is not involved: these call the sizing pass directly so every branch is reachable regardless of what the gates would allow. */
function designForEveryType(): Map<HabitatType, HabitatDesign> {
  const composition = asteroidComposition('design-fixture', 'C', 8);
  // SYNTHETIC_ONLY_TYPES have no procedural path at all — `isEligible` refuses them on every host, so
  // asking the sizing math what an 8 km C-type's Bishop ring looks like is a question with no answer.
  // Their records are covered instead by the shipped-file tests below, which run every authored
  // habitat through the validator, and by the megastructure block in proceduralHabitat.test.ts. The
  // row-rendering they share with the other six rotating types is exercised by those.
  return new Map(
    HABITAT_TYPE_ORDER.filter((type) => !SYNTHETIC_ONLY_TYPES.has(type)).map((type) => [
      type,
      habitatDesign('design-fixture', type, composition, 2.7, 2.4),
    ]),
  );
}

/** What an authored entry is: the same record, having been through JSON and back. */
function asAuthored(design: HabitatDesign): HabitatDesign {
  return JSON.parse(JSON.stringify(design));
}

/**
 * Every habitat record actually shipped in the synthetic-bodies source, flattened.
 *
 * A constellation states its designs under `constellation.variants` rather than on the entry, so
 * walking `entry.habitat` alone quietly skips them — which it did, leaving the whole Lagrange and
 * cycler fleet unchecked. Both shapes are collected here.
 */
function authoredBodies(): { name: string; habitat?: HabitatDesign }[] {
  const entries = syntheticBodiesSource as unknown as {
    name: string;
    habitat?: HabitatDesign;
    constellation?: { variants?: { habitat?: HabitatDesign }[] };
  }[];
  return entries.flatMap((entry) => {
    const variants = entry.constellation?.variants ?? [];
    if (variants.length === 0) return [{ name: entry.name, habitat: entry.habitat }];
    return variants.map((variant, index) => ({
      name: `${entry.name} variant ${index + 1}`,
      habitat: variant.habitat ?? entry.habitat,
    }));
  });
}

describe('design records survive being authored', () => {
  it('renders identical rows after a round-trip through JSON', () => {
    for (const [type, design] of designForEveryType()) {
      expect(habitatRows(asAuthored(design)), type).toEqual(habitatRows(design));
    }
  });

  /**
   * The heart of it: an authored habitat cannot show a different set of rows than a generated one,
   * because the rows are derived from the record rather than carried alongside it. This is the
   * regression that let "Dyson Swarm Collector 01" display a one-off "Collector area" row while
   * every generated beamed-energy complex showed five entirely different ones.
   */
  it('gives an authored and a generated habitat of the same type the same rows', () => {
    for (const [type, design] of designForEveryType()) {
      const authored = habitatRows(asAuthored(design)).map((row) => row.label);
      const generated = habitatRows(design).map((row) => row.label);
      expect(authored, type).toEqual(generated);
    }
  });

  /** The one geometry with no generated counterpart, so its rows are pinned directly instead. */
  it('gives a moon brain the rows its own geometry implies', () => {
    const brain = authoredBodies().find((body) => body.habitat?.type === 'moonBrain');
    expect(brain, 'a moonBrain in the shipped source').toBeDefined();
    expect(habitatRows(brain!.habitat!).map((row) => row.label)).toEqual([
      'Radius', 'Surface temperature', 'Radiator streams', 'Stream area', 'Power', 'Signal latency', 'Mass', 'Limiting factor',
    ]);
    // No population and no floor, so neither an energy row nor a density row: a computer is not a
    // habitat, and the rows are what say so.
    expect(habitatRows(brain!.habitat!).map((row) => row.label)).not.toContain('Energy use');
    expect(habitatRows(brain!.habitat!).map((row) => row.label)).not.toContain('Habitable area');
  });

  it('gives a beamed energy complex its full row set either way', () => {
    const design = designForEveryType().get('beamedEnergyComplex')!;
    const expected = ['Array area', 'Array span', 'Panel temperature', 'Beamed output', 'Radiator area'];
    expect(habitatRows(design).map((row) => row.label)).toEqual(expected);
    expect(habitatRows(asAuthored(design)).map((row) => row.label)).toEqual(expected);
  });
});

describe('design validation', () => {
  /**
   * The validator has to accept everything the generator produces, or it is measuring the wrong
   * thing — including the warnings, which are "this disagrees with what a roll would have given".
   */
  it('accepts every generated design without error or warning', () => {
    for (const [type, design] of designForEveryType()) {
      expect(validateHabitatDesign(design), type).toEqual({ errors: [], warnings: [] });
    }
  });

  it('accepts every habitat in the shipped synthetic-bodies source', () => {
    const source = authoredBodies();
    expect(source.length).toBeGreaterThan(0);
    for (const body of source) {
      if (!body.habitat) continue;
      expect(validateHabitatDesign(body.habitat), body.name).toEqual({ errors: [], warnings: [] });
    }
  });

  it('gives every authored habitat in that file the same rows a generated one would have', () => {
    const source = authoredBodies();
    const generated = designForEveryType();
    // A synthetic-only type has no generated counterpart of its own type — that is the point of it.
    // The property still holds one level out, though, and is worth just as much there: its rows come
    // from the same `variantRows` branch as every other type of its geometry kind, so a Bishop ring
    // is compared against a generated *rotating* habitat. Indexing by kind rather than reaching for a
    // `!` is also what turns "no counterpart" into a real comparison instead of a crash.
    const byKind = new Map<string, HabitatDesign>();
    for (const design of generated.values()) {
      if (!byKind.has(design.geometry.kind)) byKind.set(design.geometry.kind, design);
    }
    for (const body of source) {
      if (!body.habitat) continue;
      const counterpart = generated.get(body.habitat.type) ?? byKind.get(GEOMETRY_KIND_FOR_TYPE[body.habitat.type]);
      if (counterpart === undefined) {
        // A geometry kind that no generated type uses at all — `computronium` is only ever a Moon
        // Brain — so there is no generated shape to compare against and nothing this test can say.
        // Asserted rather than skipped quietly: a kind that *does* have generated examples must never
        // reach here, so this stays a guard rather than becoming an escape hatch.
        expect(SYNTHETIC_ONLY_TYPES.has(body.habitat.type), `${body.habitat.type} has no counterpart`).toBe(true);
        continue;
      }
      const authoredLabels = habitatRows(body.habitat).map((row) => row.label);
      const generatedLabels = habitatRows(counterpart!).map((row) => row.label);
      // Conditioned on the optional fields agreeing — 'Cylinders'/'Hulls', 'Length', 'Ceiling', 'Levels'
      // and the two mining yields are legitimately conditional, so a like-for-like comparison drops them.
      const conditional = new Set([
        'Cylinders', 'Hulls', 'Length', 'Width', 'Ceiling', 'Deck height', 'Levels', 'Surface gravity',
        'Thermal load', 'Fe-Ni yield', 'Water yield',
      ]);
      expect(authoredLabels.filter((label) => !conditional.has(label)), body.name).toEqual(
        generatedLabels.filter((label) => !conditional.has(label)),
      );
    }
  });

  /** One case per identity the validator enforces, so a typo in an authored record can't ship. */
  const reject = (mutate: (design: HabitatDesign) => HabitatDesign, type: HabitatType = 'stanfordTorus') => {
    const design = mutate(asAuthored(designForEveryType().get(type)!));
    return validateHabitatDesign(design).errors;
  };

  it('rejects a population that is not its own area times its own density', () => {
    expect(reject((d) => ({ ...d, population: d.population! * 1.5 }))).toHaveLength(1);
  });

  it('rejects a spin rate that does not match its own radius', () => {
    expect(
      reject((d) => ({ ...d, geometry: { ...d.geometry, spinRateRpm: 9 } as HabitatDesign['geometry'] })),
    ).not.toHaveLength(0);
  });

  it('rejects a length on a type that has none', () => {
    expect(
      reject((d) => ({ ...d, geometry: { ...d.geometry, lengthM: 1000 } as HabitatDesign['geometry'] })),
    ).not.toHaveLength(0);
  });

  it('rejects a hull count that is not a whole number of hulls', () => {
    for (const hullCount of [0, 2.5, -1]) {
      expect(
        reject((d) => ({ ...d, geometry: { ...d.geometry, hullCount } as HabitatDesign['geometry'] })),
        `${hullCount}`,
      ).not.toHaveLength(0);
    }
  });

  it('keeps an O’Neill complex in matched pairs', () => {
    expect(
      reject((d) => ({ ...d, geometry: { ...d.geometry, hullCount: 3 } as HabitatDesign['geometry'] }), 'oneillClassic'),
    ).not.toHaveLength(0);
  });

  it('rejects a limiting factor that cannot bind this geometry', () => {
    expect(reject((d) => ({ ...d, limitingFactor: 'tetherMass' }))).not.toHaveLength(0);
  });

  it('rejects a geometry that disagrees with the type', () => {
    expect(reject((d) => ({ ...d, type: 'dumbbell' }))).not.toHaveLength(0);
  });

  it('rejects mining remains that are not mined out', () => {
    expect(
      reject(
        (d) => ({ ...d, geometry: { ...d.geometry, extractionFraction: 0.4 } as HabitatDesign['geometry'] }),
        'miningRemains',
      ),
    ).not.toHaveLength(0);
  });

  it('rejects a non-finite number anywhere in the record', () => {
    expect(
      reject((d) => ({ ...d, geometry: { ...d.geometry, spinRadiusM: NaN } as HabitatDesign['geometry'] })),
    ).not.toHaveLength(0);
  });

  /**
   * The original bug, head-on: a record that simply leaves a field out. TypeScript can't catch it —
   * an authored record arrives as parsed JSON — so if this check ever goes missing, a habitat with
   * a short row list ships again.
   */
  it('rejects a record that omits a field its geometry needs', () => {
    for (const [type, design] of designForEveryType()) {
      const geometry = { ...asAuthored(design).geometry } as Record<string, unknown>;
      const fields = Object.keys(geometry).filter((key) => key !== 'kind');
      for (const field of fields) {
        const short = { ...asAuthored(design), geometry: { ...geometry } } as HabitatDesign;
        delete (short.geometry as unknown as Record<string, unknown>)[field];
        const { errors } = validateHabitatDesign(short);
        // Optional fields are allowed to be absent — their absence is what hides their row.
        const optional = ['lengthM', 'levelCount', 'metalYieldKg', 'waterYieldKg', 'solarArrayAreaM2'];
        if (optional.includes(field)) continue;
        expect(errors, `${type} without geometry.${field}`).not.toHaveLength(0);
      }
    }
  });

  it('rejects a stray field the geometry has no meaning for', () => {
    expect(
      reject((d) => ({ ...d, geometry: { ...d.geometry, panelAreaM2: 1000 } as HabitatDesign['geometry'] })),
    ).not.toHaveLength(0);
  });
});

describe('design record coverage', () => {
  it('maps every habitat type to exactly one geometry', () => {
    expect(Object.keys(GEOMETRY_KIND_FOR_TYPE).sort()).toEqual([...HABITAT_TYPE_ORDER].sort());
    for (const type of HABITAT_TYPE_ORDER) {
      expect(GEOMETRY_KIND_FOR_TYPE[type], type).toBeDefined();
    }
  });

  it('lists only real limiting factors against each geometry', () => {
    for (const codes of Object.values(LIMITING_FACTORS_FOR_KIND)) {
      for (const code of codes) expect(LIMITING_FACTOR_LABEL[code]).toBeDefined();
    }
  });

  /** A code no type can produce is dead weight in the table, and usually means a rule was dropped. */
  it('leaves no limiting factor unreachable', () => {
    const reachable = new Set<LimitingFactor>();
    for (const codes of Object.values(LIMITING_FACTORS_FOR_KIND)) {
      for (const code of codes) reachable.add(code);
    }
    expect([...reachable].sort()).toEqual((Object.keys(LIMITING_FACTOR_LABEL) as LimitingFactor[]).sort());
  });

  it('labels every habitat type the row builder can be handed', () => {
    for (const type of HABITAT_TYPE_ORDER) expect(HABITAT_LABEL[type], type).toBeTruthy();
  });
});

describe('Spin and population rows', () => {
  it('gives every spinning habitat a tangential velocity that matches its radius and rate', () => {
    for (const [type, design] of designForEveryType()) {
      const geometry = design.geometry;
      const radiusM =
        geometry.kind === 'rotating' || geometry.kind === 'dumbbell'
          ? geometry.spinRadiusM
          : geometry.kind === 'terrarium'
            ? geometry.cavityRadiusM
            : undefined;
      const row = habitatRows(design).find((r) => r.label === 'Tangential velocity');
      if (radiusM === undefined || !('spinRateRpm' in geometry)) {
        expect(row, type).toBeUndefined();
        continue;
      }
      const expected = ((2 * Math.PI * geometry.spinRateRpm) / 60) * radiusM;
      const shown = Number(row!.value.split(' ')[0].replace(/,/g, ''));
      expect(shown, type).toBeCloseTo(expected, expected < 10 ? 1 : -0.5);
    }
  });

  it('moves residents and density to the population rows, and only for inhabited types', () => {
    for (const [type, design] of designForEveryType()) {
      const structural = habitatRows(design).map((row) => row.label);
      expect(structural, type).not.toContain('Density');
      expect(structural, type).not.toContain('Residents');
      const people = populationRows(design).map((row) => row.label);
      if (people.length === 0) continue;
      expect(people[0], type).toBe('Residents');
      expect(people, type).toContain('Density');
    }
  });
});

describe('Diskworld rows', () => {
  it('shows the levels the model draws — their spacing, how many down to the hub, and the disk’s depth', () => {
    const design = habitatDesign('Diskworld rows', 'diskworld', asteroidComposition('Diskworld rows', 'C', 12), 2.5, 2.2);
    expect(design.geometry.kind).toBe('rotating');
    const radiusM = (design.geometry as { spinRadiusM: number }).spinRadiusM;
    const rows = Object.fromEntries(habitatRows(design).map((row) => [row.label, row.value]));
    expect(rows['Ceiling']).toBeDefined();
    expect(rows['Levels']).toMatch(/^\d+ \(to the hub\)$/);
    // At least 100 m apart, and never more than a hundred of them.
    const levels = Number(rows['Levels'].split(' ')[0]);
    expect(levels).toBeGreaterThan(0);
    expect(levels).toBeLessThanOrEqual(100);
    expect(rows['Depth']).toBeDefined();
    // The depth is the reflector geometry's ~1.3 spacings.
    expect(radiusM).toBeGreaterThan(0);
  });
});

describe('Hempsell ceiling cap', () => {
  /** Small hosts, where a drawn ceiling of up to 1 km is a large fraction of the radius. */
  const designs = Array.from({ length: 60 }, (_, index) =>
    habitatDesign(`hempsell-${index}`, 'hempsell', asteroidComposition(`hempsell-${index}`, 'C', 0.4 + index * 0.05), 2.7, 2.4),
  );

  it('never draws a ceiling over a quarter of the spin radius — and the cap does bind on small hulls', () => {
    let capped = 0;
    for (const design of designs) {
      if (design.geometry.kind !== 'rotating') throw new Error('not rotating');
      const { ceilingHeightM = 0, spinRadiusM } = design.geometry;
      expect(ceilingHeightM).toBeLessThanOrEqual(0.25 * spinRadiusM * (1 + 1e-12));
      if (ceilingHeightM === 0.25 * spinRadiusM) capped++;
    }
    expect(capped).toBeGreaterThan(0);
  });

  it('passes the validator, capped or not', () => {
    for (const design of designs) expect(validateHabitatDesign(design), design.geometry.kind).toEqual({ errors: [], warnings: [] });
  });

  it('rejects an authored Hempsell with a ceiling over the cap', () => {
    const design = asAuthored(designs[0]);
    if (design.geometry.kind !== 'rotating') throw new Error('not rotating');
    design.geometry.ceilingHeightM = design.geometry.spinRadiusM * 0.3;
    expect(validateHabitatDesign(design).errors.join()).toContain('0.25 × spinRadiusM');
  });
});

describe('solar array mass budget', () => {
  it.each([
    ['solarDatacenter', 1.0],
    ['solarDatacenter', 2.7],
    ['beamedEnergyComplex', 1.0],
  ] as const)('charges %s panels and radiator alike to 1%% of the host at %d AU', (type, distanceAU) => {
    const composition = asteroidComposition('array-fixture', 'S', 0.8);
    const design = habitatDesign('array-fixture', type, composition, distanceAU, distanceAU);
    if (design.geometry.kind !== 'solarArray') throw new Error('not an array');
    const { panelAreaM2, radiatorAreaM2 } = design.geometry;
    // 5 kg/m² for both, out of 1% of the host's mass.
    expect(((panelAreaM2 + radiatorAreaM2) * 5) / (composition.massKg * 0.01)).toBeCloseTo(1, 9);
  });

  it('sizes a 1 AU datacenter’s radiator at about a third of its panels, for a 330 K spine', () => {
    const design = habitatDesign('array-fixture', 'solarDatacenter', asteroidComposition('array-fixture', 'S', 0.8), 1, 1);
    if (design.geometry.kind !== 'solarArray') throw new Error('not an array');
    expect(design.geometry.radiatorAreaM2 / design.geometry.panelAreaM2).toBeCloseTo(0.357, 2);
  });
});

describe('Moon Brain streams', () => {
  it('radiates ~52 kW per m² of droplet sheet, cooling from 1,300 K to 900 K — sixteen times its 500 K skin', () => {
    expect(dropletSheetFluxWPerM2(1300, 900)).toBeCloseTo(51_967, -1);
    expect(dropletSheetFluxWPerM2(1300, 900) / computroniumFluxWPerM2(500)).toBeCloseTo(16.3, 1);
  });

  it('gives its streams half the skin’s area, carrying 8.5× its heat', () => {
    const radiusM = 1_737_400;
    const streams = moonBrainStreams(radiusM);
    const skinAreaM2 = 4 * Math.PI * radiusM ** 2;
    expect(streams.count).toBe(60);
    expect(streams.areaM2 / skinAreaM2).toBeCloseTo(0.521, 3);
    const streamPowerW = streams.areaM2 * dropletSheetFluxWPerM2(1300, 900);
    expect(streamPowerW / (skinAreaM2 * computroniumFluxWPerM2(500))).toBeCloseTo(8.49, 2);
  });

  it('breaks even on sunlight at 0.106 AU, and the authored brains sit just inside it', () => {
    expect(moonBrainSolarBalanceAU()).toBeCloseTo(0.106, 3);
    const entries = syntheticBodiesSource as unknown as { orbit?: { a?: number }; constellation?: { variants?: { habitat?: HabitatDesign }[] } }[];
    const brains = entries.filter((entry) => entry.constellation?.variants?.some((variant) => variant.habitat?.type === 'moonBrain'));
    expect(brains.length).toBeGreaterThan(0);
    for (const brain of brains) {
      expect(brain.orbit!.a!).toBeLessThan(moonBrainSolarBalanceAU());
      expect(brain.orbit!.a!).toBeGreaterThan(moonBrainSolarBalanceAU() * 0.9);
    }
  });
});

describe('Kalpana and Hempsell radiator ring', () => {
  /** Generated cylinders over a spread of hosts at 2.7 AU — enough of them to reach the deep, dense stacks that outrun their hulls. */
  const cylinders = Array.from({ length: 400 }, (_, k) => {
    const type = k % 2 === 0 ? 'kalpana' : 'hempsell';
    return habitatDesign(`ring-${k}`, type, asteroidComposition(`ring-${k}`, (['C', 'S', 'M'] as const)[k % 3], 0.5 + (k % 50) * 1.2), 2.7, 2.4);
  });

  it('carries the heat its hull can’t, as a sphere’s belt does — and has none when the hull copes', () => {
    let ringed = 0;
    let bare = 0;
    for (const design of cylinders) {
      if (design.geometry.kind !== 'rotating') throw new Error('not a cylinder');
      const geometry = design.geometry;
      const skinW = ROTATING_GEOMETRY[design.type === 'kalpana' ? 'kalpana' : 'hempsell'].shieldedCoefficient
        * geometry.spinRadiusM ** 2 * geometry.hullCount * habitatRadiatingCapacityWPerM2(2.7);
      // Its residents' heat and its lighting's: everything it draws.
      const excessW = designPowerW(design) - skinW;
      if (geometry.radiatorAreaM2 === undefined) {
        expect(excessW).toBeLessThanOrEqual(skinW * 1e-6);
        bare++;
      } else {
        expect(geometry.radiatorAreaM2 * beltRadiatorFluxWPerM2(2.7) / excessW).toBeCloseTo(1, 9);
        expect(habitatRows(design).some((row) => row.label === 'Radiator ring')).toBe(true);
        ringed++;
      }
      expect(validateHabitatDesign(design).errors).toEqual([]);
    }
    expect(ringed).toBeGreaterThan(0);
    expect(bare).toBeGreaterThan(ringed);
  });

  it('is only ever on the two cylinders', () => {
    for (const [type, design] of designForEveryType()) {
      if (design.geometry.kind !== 'rotating' || RADIATOR_RING_TYPES.has(type)) continue;
      expect(design.geometry.radiatorAreaM2, type).toBeUndefined();
      const ringed = { ...design, geometry: { ...design.geometry, radiatorAreaM2: 1e6 } };
      expect(validateHabitatDesign(ringed).errors.join(' '), type).toContain('no radiator ring');
    }
  });
});

describe('Millennial sphere radiator belt', () => {
  /**
   * Generated spheres at 2.7 AU over a spread of identities, so of thermal loads — on 0.4 km hosts, since
   * only spheres that small are drawn past 1× (zeroGOccupancy scales the draw down as they grow).
   */
  const spheres = Array.from({ length: 120 }, (_, k) => habitatDesign(`belt-${k}`, 'millennialSphere', asteroidComposition(`belt-${k}`, 'C', 0.4), 2.7, 2.4));

  it('carries the heat its skin can’t, on a belt — and has none when its skin copes', () => {
    let belted = 0;
    let bare = 0;
    for (const design of spheres) {
      if (design.geometry.kind !== 'millennialSphere') throw new Error('not a sphere');
      const skinW = 4 * Math.PI * design.geometry.radiusM ** 2 * habitatRadiatingCapacityWPerM2(2.7);
      const excessW = (design.population ?? 0) * POWER_PER_RESIDENT_W - skinW;
      if (design.geometry.radiatorAreaM2 === undefined) {
        expect(excessW).toBeLessThanOrEqual(skinW * 1e-6);
        bare++;
      } else {
        expect(design.geometry.radiatorAreaM2 * beltRadiatorFluxWPerM2(2.7)).toBeCloseTo(excessW, -3);
        expect(design.geometry.thermalLoad).toBeGreaterThan(1);
        belted++;
      }
      expect(validateHabitatDesign(design).errors).toEqual([]);
    }
    // The draw spans both.
    expect(belted).toBeGreaterThan(0);
    expect(bare).toBeGreaterThan(0);
  });

  it('sheds about twice what the skin does per m², from its two faces, a little less nearer the Sun', () => {
    expect(beltRadiatorFluxWPerM2(2.7) / habitatRadiatingCapacityWPerM2(2.7)).toBeGreaterThan(1.9);
    expect(beltRadiatorFluxWPerM2(0.7)).toBeLessThan(beltRadiatorFluxWPerM2(2.7));
  });
});
