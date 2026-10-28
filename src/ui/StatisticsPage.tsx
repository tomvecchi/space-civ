import { useEffect, useState } from 'react';
import type { Statistics } from '../../shared/statistics-schema';
import { FAMILY_COLOR, regionColor, settlementColor } from './chartPalette';
import { Donut, type DonutSegment } from './charts/Donut';
import { OrdinalBar, type OrdinalBand } from './charts/OrdinalBar';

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

export function StatisticsPage() {
  const [statistics, setStatistics] = useState<Statistics | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch('/data/statistics.json')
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
  const region = (key: string) => statistics.byRegion.find((bucket) => bucket.key === key);
  const planetary = region('planetary');
  const atmospheric = region('atmospheric');
  // Keyed rather than sliced by index, so re-cutting the bands in the pipeline can't silently
  // repoint the sentence in the caption at a different pair of bands.
  const BIG = new Set(['hundredMillion', 'billion']);
  const big = statistics.bySettlementSize.filter((bucket) => BIG.has(bucket.key));
  const bigObjects = big.reduce((sum, bucket) => sum + bucket.estimatedObjects, 0);
  const bigPopulation = big.reduce((sum, bucket) => sum + bucket.estimatedPopulation, 0);
  const smallest = statistics.bySettlementSize[0];
  const atmosphericSettlement = statistics.bySettlementSize.find((bucket) => bucket.key === 'atmospheric');
  // The atmospheric worlds aren't settlements in the bands' sense, so the shares of "inhabited objects"
  // the caption quotes are shares of the bodies the bands do hold.
  const bandedObjects = statistics.estimatedInhabitedObjects - (atmosphericSettlement?.estimatedObjects ?? 0);

  return (
    <div className="statistics">
      <header className="statistics__header">
        <h1>Census of the settled solar system, {statistics.epochLabel.slice(0, 4)}</h1>
        <p>
          Every catalogued minor planet with the habitat the generator placed on it, plus the planets and moons, and an
          estimate of the bodies surveys haven&rsquo;t found yet. Each uncatalogued body is taken to be settled like the
          catalogued ones of its class and size, so every chart below counts them too.
        </p>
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
          note={`${formatCount(statistics.inhabitedObjects)} of them catalogued`}
        />
        <Stat
          value={formatPopulation(statistics.estimatedMedianInhabitedPopulation)}
          label="Median settlement"
          note={`half of all habitats are smaller; ${formatPopulation(statistics.medianInhabitedPopulation)} among catalogued ones`}
        />
      </section>

      <section className="statistics__charts">
        <article className="statistics__panel">
          <h2>Population by region</h2>
          <p className="statistics__caption">
            Where people live. The main belt holds the large majority — it has both the objects and the
            accessibility. The four giants&rsquo; floating bubble habitats are their own category, and carry{' '}
            {atmospheric && <strong>{populationShare(atmospheric.estimatedPopulation).toFixed(1)}%</strong>} of everyone
            between three worlds; every rocky planet and moon together carries{' '}
            {planetary && <strong>{populationShare(planetary.estimatedPopulation).toFixed(1)}%</strong>}.
          </p>
          <Donut
            segments={regionSegments}
            centreValue={formatPopulation(estimatedPopulation)}
            centreLabel="estimated"
            formatValue={formatPopulation}
          />
        </article>

        <article className="statistics__panel">
          <h2>Population by habitat family</h2>
          <p className="statistics__caption">
            Rotating and zero-g habitats are held at a roughly even split by <em>count</em>, but zero-g is far more
            mass-efficient per resident, so it carries most of the population. Planets, major moons and the giants&rsquo;
            atmospheric habitats have no habitat geometry at all — their populations are hand-authored rather than
            derived.
          </p>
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
          How concentrated the population is, by the size of the habitat people live in. The settled solar system is
          top-heavy: <strong>{populationShare(bigPopulation).toFixed(1)}%</strong> of everyone lives on the{' '}
          <strong>{formatPercent((bigObjects / bandedObjects) * 100)}</strong> of inhabited objects carrying more than
          100 million residents, while the <strong>{((smallest.estimatedObjects / bandedObjects) * 100).toFixed(0)}%</strong>{' '}
          of habitats holding fewer than a million account for{' '}
          <strong>{populationShare(smallest.estimatedPopulation).toFixed(1)}%</strong> of the population between them —
          most of them small bodies surveys haven&rsquo;t found yet. The giants&rsquo; atmospheric habitats are shown
          apart: their residents live in millions of separate bubbles, not one settlement per world.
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
          The catalogue is a detected sample: a body had to be bright enough to find. Debiasing each class against a
          published population estimate — anchored where the survey is believed complete, then continued as a
          size-frequency power law down to 100 m — is where the uncatalogued bodies in the charts above, and the
          headline <strong>{formatPopulation(estimatedPopulation)}</strong>, come from, against{' '}
          <strong>{formatPopulation(statistics.totalPopulation)}</strong> on catalogued bodies alone — a factor of{' '}
          <strong>{(estimatedPopulation / statistics.totalPopulation).toFixed(1)}×</strong>.
        </p>
        <p className="statistics__caption">
          That it is only a factor of two, when the catalogue holds well under 1% of the objects, is the useful result:{' '}
          <strong>85% of residents live on 1–30 km bodies</strong>, and that is precisely the size range surveys have
          covered best. What is missing is overwhelmingly sub-kilometre rubble, which holds almost nobody.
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
        <p className="statistics__footnote">
          Counts are bodies over 100 m, so the small near-Earth objects surveys sweep up close to home don&rsquo;t
          flatter the comparison. <strong>The outer system is deliberately not debiased.</strong> Past Neptune the
          catalogue holds about one object in sixteen million, and the 1–10 km bodies that would carry a population
          have never been observed at all — the smallest catalogued KBO is 10 km across. Extrapolating anyway gives
          ~10⁴ T residents, a figure that swings twenty-fold on a slope nobody can pin down and that asks a great many
          remote, energy-poor bodies to be densely settled. The Kuiper Belt objects already in the catalogue are the
          large bright ones, which are also the ones anyone would actually settle, so for those classes the catalogue
          is taken as the answer and only the object count is debiased.
        </p>
      </section>

      <section className="statistics__panel statistics__panel--wide">
        <h2>By habitat type</h2>
        <p className="statistics__caption">
          The same figures per type, ordered by population — the exact numbers behind the charts above. Objects and
          residents include the uncatalogued bodies; most of the estimated bare rock is the outer system&rsquo;s, which
          is counted but not taken to be settled.
        </p>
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
        <p className="statistics__footnote">
          Dated {statistics.epochLabel.slice(0, 4)}, the same epoch the map&rsquo;s orbits are drawn at. Taking
          colonisation as beginning around 2100 and reaching ~10<sup>7</sup> people off-world by 2200, this
          population is 21.4 doublings away — 749 years at 2% annual growth, the highest rate any real
          population has sustained for a century. Nothing physical stands in the way: it consumes under 1% of
          the main belt and two ten-billionths of the Sun&rsquo;s output. The limit is how fast people can be
          born. Figures regenerated {statistics.generatedAt}.
        </p>
        <p className="statistics__footnote">
          Largest single <em>habitat</em> — planets and major moons are excluded, since a trillion residents spread
          across millions of separate bubbles is not one structure: <strong>{statistics.largestHabitat.name}</strong> —{' '}
          {statistics.largestHabitat.typeLabel.toLowerCase()} on a{' '}
          {statistics.largestHabitat.diameterKm.toFixed(1)} km host, {formatPopulation(statistics.largestHabitat.population)}{' '}
          residents.
        </p>
      </section>
    </div>
  );
}
