/**
 * Shape of public/data/statistics.json — written by data-pipeline/build-statistics.ts, read by the
 * statistics page. Lives in `shared/` because both sides need it and neither owns it, the same
 * arrangement minor-planet-schema.ts has.
 */

export interface StatisticsBucket {
  key: string;
  label: string;
  /** Catalogued objects only. */
  objects: number;
  /** Residents of the catalogued objects only. */
  population: number;
  /**
   * Catalogued objects plus the ones surveys haven't found yet. Each uncatalogued body is taken to look
   * like the catalogued ones of its class and size (see COMPLETENESS in data-pipeline/build-statistics.ts),
   * so it lands in the same family, type and settlement-size buckets they do. Bodies under 100 m are
   * not extrapolated, so the catalogued ones count once here.
   */
  estimatedObjects: number;
  /** Residents of `estimatedObjects`. The outer system's population isn't debiased, so its uncatalogued bodies hold nobody. */
  estimatedPopulation: number;
}

/** One dynamical class's survey completeness — see COMPLETENESS in data-pipeline/build-statistics.ts. */
export interface CompletenessBucket {
  key: string;
  label: string;
  catalogued: number;
  /** Debiased object count, extrapolated down to 100 m. */
  estimatedObjects: number;
  /** Whether this class's *population* was scaled up too, or left at the catalogued value. */
  populationDebiased: boolean;
  /** Where the anchor comes from, shown as the table's footnote. */
  source: string;
}

export interface Completeness {
  buckets: CompletenessBucket[];
  /** Bodies over 100 m, catalogued or not — the basis of the table's "Complete" column. */
  estimatedObjects: number;
  /** Population with the inner system debiased and the outer system left at catalogue value. Equal to the sum of every chart's `estimatedPopulation`. */
  estimatedPopulation: number;
}

export interface Statistics {
  /** ISO date the file was generated, so a stale page can say so rather than quietly misreport. */
  generatedAt: string;
  /** The simulation's in-fiction date, read from public/data/epoch.json — the same epoch the map's orbits are drawn at. */
  epochLabel: string;
  totalObjects: number;
  /** Objects with at least one resident — excludes mining, industrial and undeveloped bodies. */
  inhabitedObjects: number;
  totalPopulation: number;
  /** Inhabited objects, catalogued or not. */
  estimatedInhabitedObjects: number;
  /** Median population among inhabited objects — the typical settlement, which the mean badly misrepresents here. */
  medianInhabitedPopulation: number;
  /** The same median over every inhabited object, catalogued or not. */
  estimatedMedianInhabitedPopulation: number;
  largestHabitat: { name: string; typeLabel: string; population: number; diameterKm: number };
  /** Dynamical region, in distance order. */
  byRegion: StatisticsBucket[];
  /** Rotating / zero-g / tented, the uninhabited vocations for the object counts, then the hand-placed rocky worlds and the atmospheric ones. */
  byFamily: StatisticsBucket[];
  /**
   * The urbanisation split: ordered population bands, then one last bucket, keyed `atmospheric`, that
   * is not a band. A giant's residents live in millions of separate bubble habitats, so filing Saturn
   * as one settlement of a trillion would misstate how concentrated anyone is.
   */
  bySettlementSize: StatisticsBucket[];
  /** Every habitat type, for the table under the charts. */
  byType: (StatisticsBucket & { familyKey: string })[];
  /** What the catalogue is missing, and what that implies. */
  completeness: Completeness;
}
