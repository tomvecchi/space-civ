import { useEffect, useState } from 'react';
import type { Statistics } from '../../shared/statistics-schema';
import { MINOR_PLANET_CATEGORY_COLOR, type MinorPlanetCategory } from '../data/minorPlanetClassification';
import { Donut, type DonutSegment } from './charts/Donut';
import { OrdinalBar, type OrdinalBand } from './charts/OrdinalBar';

/**
 * Census of the generated solar system — the figures behind the map, read from the precomputed
 * public/data/statistics.json (see data-pipeline/build-statistics.ts for why it's precomputed).
 *
 * Every chart here is part-to-whole, which is the one job a pie form does well, and each is backed
 * by the same numbers in text so nothing depends on reading a colour.
 */

/**
 * Categorical slots of the dataviz reference palette, dark steps, in the order the chart draws
 * them. Validated as a four-hue set against this surface: worst adjacent CVD ΔE 9.4, worst
 * normal-vision ΔE 24.6, all four clear of 3:1 contrast.
 */
const FAMILY_COLOR: Record<string, string> = {
  rotating: '#3987e5',
  zeroG: '#d95926',
  tented: '#199e70',
  planetary: '#9085e9',
  uninhabited: '#5b6170',
};

/**
 * Region colours. The six dynamical classes reuse the map's own hues so a reader moving between the
 * two views keeps the same associations; "Planets & moons" takes the palette's aqua slot, which is
 * unused there. Validated as a seven-hue set here: the only flag is the pre-existing MBO↔NEO pair
 * at ΔE 6.9, which sits in the band that is legal with secondary encoding — and every slice below
 * is labelled by name and value in the legend.
 */
const PLANETARY_REGION_COLOR = '#199e70';

/** Blue sequential ramp, dark-surface steps, monotone lightness ascending with settlement size. */
const SETTLEMENT_COLOR = ['#1c5cab', '#3987e5', '#6da7ec', '#9ec5f4', '#cde2fb'];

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

function hex(color: number): string {
  return `#${color.toString(16).padStart(6, '0')}`;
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

  const regionColor = (key: string) =>
    key === 'planetary' ? PLANETARY_REGION_COLOR : hex(MINOR_PLANET_CATEGORY_COLOR[key as MinorPlanetCategory]);

  const regionSegments: DonutSegment[] = statistics.byRegion.map((bucket) => ({
    key: bucket.key,
    label: bucket.label,
    value: bucket.population,
    color: regionColor(bucket.key),
  }));

  // The uninhabited group holds no residents, so it would be a zero-width slice — it belongs in the
  // object counts below, not in a population chart.
  const familySegments: DonutSegment[] = statistics.byFamily
    .filter((bucket) => bucket.population > 0)
    .map((bucket) => ({
      key: bucket.key,
      label: bucket.label,
      value: bucket.population,
      color: FAMILY_COLOR[bucket.key] ?? FAMILY_COLOR.uninhabited,
    }));

  const settlementBands: OrdinalBand[] = statistics.bySettlementSize.map((bucket, index) => ({
    key: bucket.key,
    label: bucket.label,
    value: bucket.population,
    contextValue: bucket.objects,
    color: SETTLEMENT_COLOR[index] ?? SETTLEMENT_COLOR.at(-1)!,
  }));

  const inhabitedShare = (statistics.inhabitedObjects / statistics.totalObjects) * 100;
  // Keyed rather than sliced by index, so re-cutting the bands in the pipeline can't silently
  // repoint the sentence in the caption at a different pair of bands.
  const BIG = new Set(['hundredMillion', 'billion']);
  const big = statistics.bySettlementSize.filter((bucket) => BIG.has(bucket.key));
  const bigObjects = big.reduce((sum, bucket) => sum + bucket.objects, 0);
  const bigPopulation = big.reduce((sum, bucket) => sum + bucket.population, 0);
  const smallest = statistics.bySettlementSize[0];

  return (
    <div className="statistics">
      <header className="statistics__header">
        <h1>Census of the settled solar system, {statistics.epochLabel.slice(0, 4)}</h1>
        <p>
          Every catalogued minor planet with the habitat the generator placed on it, plus the planets and moons. The headline
          population allows for bodies surveys haven&rsquo;t found yet; every chart below counts only
          catalogued objects.
        </p>
      </header>

      <section className="statistics__kpis">
        <Stat
          value={formatPopulation(statistics.completeness.estimatedPopulation)}
          label="Total population"
          note={`${formatPopulation(statistics.totalPopulation)} on catalogued bodies alone`}
        />
        <Stat
          value={formatCount(statistics.totalObjects)}
          label="Bodies catalogued"
          note={`minor planets, planets and moons, of an estimated ${formatEstimate(statistics.completeness.estimatedObjects)} over 100 m`}
        />
        <Stat
          value={formatCount(statistics.inhabitedObjects)}
          label="Inhabited objects"
          note={`${inhabitedShare.toFixed(1)}% of the catalogue`}
        />
        <Stat
          value={formatPopulation(statistics.medianInhabitedPopulation)}
          label="Median settlement"
          note="half of all habitats are smaller"
        />
      </section>

      <section className="statistics__charts">
        <article className="statistics__panel">
          <h2>Population by region</h2>
          <p className="statistics__caption">
            Where people live. The main belt holds the overwhelming majority — it has both the objects and the
            accessibility — but the planets and their moons, 462 bodies against a million and a half, still carry
            a tenth of everyone between them.
          </p>
          <Donut
            segments={regionSegments}
            centreValue={formatPopulation(statistics.totalPopulation)}
            centreLabel="catalogued"
            formatValue={formatPopulation}
          />
        </article>

        <article className="statistics__panel">
          <h2>Population by habitat family</h2>
          <p className="statistics__caption">
            Rotating and zero-g habitats are held at a roughly even split by <em>count</em>, but zero-g is far more
            mass-efficient per resident, so it carries most of the population. Planets and major moons have no habitat
            geometry at all — their populations are hand-authored rather than derived.
          </p>
          <Donut
            segments={familySegments}
            centreValue={formatPopulation(statistics.totalPopulation)}
            centreLabel="catalogued"
            formatValue={formatPopulation}
          />
        </article>
      </section>

      <section className="statistics__panel statistics__panel--wide">
        <h2>Urbanisation</h2>
        <p className="statistics__caption">
          How concentrated the population is, by the size of the habitat people live in. The settled solar system is
          extremely top-heavy: <strong>{((bigPopulation / statistics.totalPopulation) * 100).toFixed(1)}%</strong> of
          everyone lives on the <strong>{((bigObjects / statistics.inhabitedObjects) * 100).toFixed(1)}%</strong> of
          inhabited objects carrying more than 100 million residents, while the{' '}
          <strong>{((smallest.objects / statistics.inhabitedObjects) * 100).toFixed(0)}%</strong> of habitats holding
          fewer than a million account for{' '}
          <strong>{((smallest.population / statistics.totalPopulation) * 100).toFixed(1)}%</strong> of the population
          between them.
        </p>
        <OrdinalBar
          bands={settlementBands}
          formatValue={formatPopulation}
          formatContext={formatCount}
          contextLabel="objects"
        />
      </section>

      <section className="statistics__panel statistics__panel--wide">
        <h2>What the catalogue is missing</h2>
        <p className="statistics__caption">
          Everything above counts only <em>catalogued</em> objects, and the catalogue is a detected sample: a body had
          to be bright enough to find. Debiasing each class against a published population estimate — anchored where
          the survey is believed complete, then continued as a size-frequency power law down to 100 m — is where the
          headline <strong>{formatPopulation(statistics.completeness.estimatedPopulation)}</strong> comes from, against{' '}
          <strong>{formatPopulation(statistics.totalPopulation)}</strong> on catalogued bodies alone — a factor of{' '}
          <strong>{(statistics.completeness.estimatedPopulation / statistics.totalPopulation).toFixed(1)}×</strong>.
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
          The same figures per type, ordered by population — the exact numbers behind the charts above.
        </p>
        <table className="statistics__table">
          <thead>
            <tr>
              <th scope="col">Habitat type</th>
              <th scope="col">Objects</th>
              <th scope="col">Share of objects</th>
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
                <td>{((bucket.objects / statistics.totalObjects) * 100).toFixed(2)}%</td>
                <td>{bucket.population > 0 ? formatPopulation(bucket.population) : '—'}</td>
                <td>{bucket.population > 0 ? `${((bucket.population / statistics.totalPopulation) * 100).toFixed(2)}%` : '—'}</td>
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
