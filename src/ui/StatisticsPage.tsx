import { useEffect, useState } from 'react';
import type { Statistics } from '../../shared/statistics-schema';
import { regionColor, settlementColor } from './chartPalette';
import { Donut, type DonutSegment } from './charts/Donut';
import { OrdinalBar, type OrdinalBand } from './charts/OrdinalBar';
import { FAMILY_COLOR } from '../data/palette';
import { CATALOGUE_SOURCES, MODEL_SOURCES, type DataSource } from '../data/dataSources';
import { dataUrl } from '../data/dataUrl';

/**
 * Census of the generated solar system — the figures behind the map, read from the precomputed
 * public/data/statistics.json (see data-pipeline/build-statistics.ts for why it's precomputed).
 *
 * Every chart here is part-to-whole, which is the one job a pie form does well, and each is backed
 * by the same numbers in text so nothing depends on reading a colour.
 *
 * The charts count the bodies surveys haven't found yet as well as the catalogued ones — each bucket's
 * `estimated*` figures — so they add up to the headline population rather than to the half of it on
 * catalogued bodies. The atmospheric worlds are split out of every one of them (ATMOSPHERIC_WORLD_IDS).
 */

function formatPopulation(value: number): string {
  if (value >= 1e12) return `${(value / 1e12).toFixed(2)} T`;
  if (value >= 1e9) return `${(value / 1e9).toFixed(1)} B`;
  if (value >= 1e6) return `${(value / 1e6).toFixed(1)} M`;
  if (value >= 1e3) return `${(value / 1e3).toFixed(0)}k`;
  return Math.round(value).toLocaleString();
}

function formatCount(value: number): string {
  return Math.round(value).toLocaleString();
}

/** Debiased counts run to 10^11, where thousands separators stop conveying anything. */
function formatEstimate(value: number): string {
  if (value < 1e6) return Math.round(value).toLocaleString();
  const exponent = Math.floor(Math.log10(value));
  return `${(value / 10 ** exponent).toFixed(1)} × 10^${exponent}`;
}

function formatPercent(value: number): string {
  if (value >= 1) return `${value.toFixed(0)}%`;
  if (value >= 0.01) return `${value.toFixed(2)}%`;
  return `${value.toExponential(1)}%`;
}

function Stat({ value, label, note }: { value: string; label: string; note?: string }) {
  return (
    <div className="stat-tile">
      <div className="stat-tile__value">{value}</div>
      <div className="stat-tile__label">{label}</div>
      {note && <div className="stat-tile__note">{note}</div>}
    </div>
  );
}

function SourceList({ sources }: { sources: DataSource[] }) {
  return (
    <ul className="statistics__sources">
      {sources.map((source) => (
        <li key={source.label}>
          <span className="statistics__source-label">{source.label}: </span>
          {source.url ? (
            <a href={source.url} target="_blank" rel="noreferrer">
              {source.citation}
            </a>
          ) : (
            source.citation
          )}
        </li>
      ))}
    </ul>
  );
}

export function StatisticsPage() {
  const [statistics, setStatistics] = useState<Statistics | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch(dataUrl('statistics.json'))
      .then((response) => {
        if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
        return response.json() as Promise<Statistics>;
      })
      .then((value) => {
        if (!cancelled) setStatistics(value);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (error) return <div className="statistics statistics--message">Failed to load statistics: {error}</div>;
  if (!statistics) return <div className="statistics statistics--message">Loading census…</div>;

  const regionSegments: DonutSegment[] = statistics.byRegion.map((bucket) => ({
    key: bucket.key,
    label: bucket.label,
    value: bucket.estimatedPopulation,
    color: regionColor(bucket.key),
  }));

  // The uninhabited group holds no residents, so it would be a zero-width slice — it belongs in the
  // object counts below, not in a population chart.
  const familySegments: DonutSegment[] = statistics.byFamily
    .filter((bucket) => bucket.estimatedPopulation > 0)
    .map((bucket) => ({
      key: bucket.key,
      label: bucket.label,
      value: bucket.estimatedPopulation,
      color: FAMILY_COLOR[bucket.key] ?? FAMILY_COLOR.uninhabited,
    }));

  const settlementBands: OrdinalBand[] = statistics.bySettlementSize.map((bucket, index) => ({
    key: bucket.key,
    label: bucket.label,
    value: bucket.estimatedPopulation,
    contextValue: bucket.estimatedObjects,
    color: settlementColor(bucket.key, index),
  }));

  const estimatedPopulation = statistics.completeness.estimatedPopulation;
  const populationShare = (population: number) => (population / estimatedPopulation) * 100;
  // Keyed rather than sliced by index, so re-cutting the bands in the pipeline can't silently
  // repoint the sentence in the caption at a different pair of bands.

  return (
    <div className="statistics">
      <header className="statistics__header">
        <h1>Census of the settled solar system, {statistics.epochLabel.slice(0, 4)}</h1>

      </header>

      <section className="statistics__kpis">
        <Stat
          value={formatPopulation(estimatedPopulation)}
          label="Total population"
          note={`${formatPopulation(statistics.totalPopulation)} on catalogued bodies alone`}
        />
        <Stat
          value={formatCount(statistics.totalObjects)}
          label="Bodies catalogued"
          note={`minor planets, planets and moons, of an estimated ${formatEstimate(statistics.completeness.estimatedObjects)} over 100 m`}
        />
        <Stat
          value={formatEstimate(statistics.estimatedInhabitedObjects)}
          label="Inhabited objects"
          note={`${formatCount(statistics.inhabitedObjects)} catalogued`}
        />
        <Stat
          value={formatPopulation(statistics.estimatedMedianInhabitedPopulation)}
          label="Median settlement"
          note={`${formatPopulation(statistics.medianInhabitedPopulation)} among catalogued objects`}
        />
      </section>

      <section className="statistics__charts">
        <article className="statistics__panel">
          <h2>Population by region</h2>
          <Donut
            segments={regionSegments}
            centreValue={formatPopulation(estimatedPopulation)}
            centreLabel="estimated"
            formatValue={formatPopulation}
          />
        </article>

        <article className="statistics__panel">
          <h2>Population by habitat family</h2>
          <Donut
            segments={familySegments}
            centreValue={formatPopulation(estimatedPopulation)}
            centreLabel="estimated"
            formatValue={formatPopulation}
          />
        </article>
      </section>

      <section className="statistics__panel statistics__panel--wide">
        <h2>Urbanisation</h2>
        <p className="statistics__caption">
          How many people live in habitats of each size class?
        </p>
        <OrdinalBar
          bands={settlementBands}
          formatValue={formatPopulation}
          formatContext={formatEstimate}
          contextLabel="objects"
        />
      </section>

      <section className="statistics__panel statistics__panel--wide">
        <h2>What the catalogue is missing</h2>
        <p className="statistics__caption">
          The catalogue is biased towards objects that are large enough to detect. The "debiased" numbers are an attempt to correct for this, assuming a power-law distribution of object sizes.
        </p>
        <table className="statistics__table">
          <thead>
            <tr>
              <th scope="col">Region</th>
              <th scope="col">Catalogued</th>
              <th scope="col">Estimated true</th>
              <th scope="col">Complete</th>
              <th scope="col">Population</th>
            </tr>
          </thead>
          <tbody>
            {statistics.completeness.buckets.map((bucket) => (
              <tr key={bucket.key}>
                <th scope="row">
                  <span className="chart__swatch" style={{ background: regionColor(bucket.key) }} aria-hidden="true" />
                  {bucket.label}
                </th>
                <td>{formatCount(bucket.catalogued)}</td>
                <td>{formatEstimate(bucket.estimatedObjects)}</td>
                <td>{formatPercent((bucket.catalogued / bucket.estimatedObjects) * 100)}</td>
                <td>{bucket.populationDebiased ? 'debiased' : 'catalogue only'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="statistics__panel statistics__panel--wide">
        <h2>By habitat type</h2>
        <table className="statistics__table">
          <thead>
            <tr>
              <th scope="col">Habitat type</th>
              <th scope="col">Catalogued</th>
              <th scope="col">Estimated objects</th>
              <th scope="col">Residents</th>
              <th scope="col">Share of population</th>
            </tr>
          </thead>
          <tbody>
            {statistics.byType.map((bucket) => (
              <tr key={bucket.key}>
                <th scope="row">
                  <span
                    className="chart__swatch"
                    style={{ background: FAMILY_COLOR[bucket.familyKey] ?? FAMILY_COLOR.uninhabited }}
                    aria-hidden="true"
                  />
                  {bucket.label}
                </th>
                <td>{formatCount(bucket.objects)}</td>
                <td>{formatEstimate(bucket.estimatedObjects)}</td>
                <td>{bucket.estimatedPopulation > 0 ? formatPopulation(bucket.estimatedPopulation) : '—'}</td>
                <td>{bucket.estimatedPopulation > 0 ? `${populationShare(bucket.estimatedPopulation).toFixed(2)}%` : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="statistics__panel statistics__panel--wide">
        <h2>Data sources</h2>
        <h3 className="statistics__subheading">Catalogues</h3>
        <SourceList sources={CATALOGUE_SOURCES} />
        <h3 className="statistics__subheading">Population estimates</h3>
        <SourceList
          sources={statistics.completeness.buckets
            .filter((bucket) => bucket.populationDebiased || bucket.estimatedObjects !== bucket.catalogued)
            .map((bucket) => ({ label: bucket.label, citation: bucket.source }))}
        />
        <h3 className="statistics__subheading">Composition models</h3>
        <SourceList sources={MODEL_SOURCES} />
      </section>
    </div>
  );
}
