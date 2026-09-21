/**
 * Shape of public/data/statistics.json — written by data-pipeline/build-statistics.ts, read by the
 * statistics page. Lives in `shared/` because both sides need it and neither owns it, the same
 * arrangement minor-planet-schema.ts has.
 */

export interface StatisticsBucket {
  key: string;
  label: string;
  objects: number;
  population: number;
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
  estimatedObjects: number;
  /** Population with the inner system debiased and the outer system left at catalogue value. */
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
  /** Median population among inhabited objects — the typical settlement, which the mean badly misrepresents here. */
  medianInhabitedPopulation: number;
  largestHabitat: { name: string; typeLabel: string; population: number; diameterKm: number };
  /** Dynamical region, in distance order. */
  byRegion: StatisticsBucket[];
  /** Rotating / zero-g / tented, plus the uninhabited vocations for the object counts. */
  byFamily: StatisticsBucket[];
  /** Ordered population bands — the urbanisation split. */
  bySettlementSize: StatisticsBucket[];
  /** Every habitat type, for the table under the charts. */
  byType: (StatisticsBucket & { familyKey: string })[];
  /** What the catalogue is missing, and what that implies. */
  completeness: Completeness;
}
