import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import statisticsAsset from '../../../public/data/statistics.json';
import { Donut, type DonutSegment } from './Donut';
import { OrdinalBar, type OrdinalBand } from './OrdinalBar';

/**
 * The donut's two ordering invariants, asserted from its rendered markup.
 *
 * Testable without a DOM — `renderToStaticMarkup` needs no window, which is why these charts are
 * reachable from tests while the scene-map ones (canvas textures, WebGL) are not.
 *
 * Worth pinning because both invariants are the kind that regress silently. A `.filter` or `.map`
 * inserted after the sort, or a caller "helpfully" pre-sorting and someone later deleting the sort
 * as redundant, leaves a chart that renders perfectly in a visibly arbitrary order. And the second
 * invariant — that sorting does not repaint — is the one a rank-indexed palette would quietly break:
 * segments would swap hues whenever the data moved, which is the single worst thing a categorical
 * chart can do.
 */
describe('Donut ordering', () => {
  const render = (segments: DonutSegment[]) =>
    renderToStaticMarkup(
      <Donut segments={segments} centreValue="100" centreLabel="total" formatValue={(value) => String(value)} />,
    );

  /** Legend labels in rendered order, un-escaped — React emits `&amp;` for a label like "Planets & major moons". */
  const legendOrder = (html: string) =>
    [...html.matchAll(/chart__legend-label">([^<]+)</g)].map((match) => match[1].replaceAll('&amp;', '&'));
  /** Arc fills in rendered order — the wedges themselves, as distinct from the legend beneath. */
  const arcOrder = (html: string) => [...html.matchAll(/<path d="[^"]*" fill="([^"]+)"/g)].map((match) => match[1]);

  const SCRAMBLED: DonutSegment[] = [
    { key: 'small', label: 'Small', value: 9, color: '#aa0000' },
    { key: 'big', label: 'Big', value: 70, color: '#00bb00' },
    { key: 'tiny', label: 'Tiny', value: 1, color: '#0000cc' },
    { key: 'mid', label: 'Mid', value: 20, color: '#dddd00' },
  ];

  it('draws the wedges largest first, whatever order the caller passed', () => {
    const html = render(SCRAMBLED);
    expect(arcOrder(html)).toEqual(['#00bb00', '#dddd00', '#aa0000', '#0000cc']);
  });

  it('keeps the legend in the same order as the wedges', () => {
    const html = render(SCRAMBLED);
    expect(legendOrder(html)).toEqual(['Big', 'Mid', 'Small', 'Tiny']);
  });

  /** The screen-reader description is built from the same list, so it cannot fall out of step with what is drawn. */
  it('describes the chart in that order too', () => {
    const label = /aria-label="([^"]+)"/.exec(render(SCRAMBLED))![1];
    expect(label).toBe('total: Big 70.0%, Mid 20.0%, Small 9.0%, Tiny 1.0%');
  });

  /**
   * Colour follows the entity, never its rank. Checked by rendering the same four segments in two
   * different input orders and in a cut-down set: a given key keeps its hue throughout.
   */
  it('never repaints a segment when the order or the membership changes', () => {
    const reversed = [...SCRAMBLED].reverse();
    expect(arcOrder(render(reversed))).toEqual(arcOrder(render(SCRAMBLED)));
    // Drop the largest; the survivors keep their own colours rather than shifting up a palette.
    const withoutBig = SCRAMBLED.filter((segment) => segment.key !== 'big');
    expect(arcOrder(render(withoutBig))).toEqual(['#dddd00', '#aa0000', '#0000cc']);
  });

  /** Sorting must not mutate the caller's array — these come from `useMemo`-free render-time maps, but a reordered prop is a bug regardless. */
  it('leaves the caller\'s array untouched', () => {
    const passed = [...SCRAMBLED];
    render(passed);
    expect(passed.map((segment) => segment.key)).toEqual(['small', 'big', 'tiny', 'mid']);
  });

  /** Ties keep their incoming order, since `sort` is stable — so two equal segments don't flicker between renders. */
  it('holds equal segments in the order they arrived', () => {
    const tied: DonutSegment[] = [
      { key: 'first', label: 'First', value: 25, color: '#111111' },
      { key: 'second', label: 'Second', value: 25, color: '#222222' },
    ];
    expect(legendOrder(render(tied))).toEqual(['First', 'Second']);
  });

  /**
   * Geometry survives the reordering: the wedges still tile the full circle starting from twelve
   * o'clock. Sorting changes which arc is where, and this is what catches a sort that forgot to
   * recompute the running start angle.
   */
  it('still tiles the whole circle from twelve o\'clock', () => {
    const html = render(SCRAMBLED);
    const starts = [...html.matchAll(/<path d="M ([\d.]+),([\d.]+)/g)].map((match) => ({
      x: Number(match[1]),
      y: Number(match[2]),
    }));
    expect(starts).toHaveLength(SCRAMBLED.length);
    // First wedge begins at twelve o'clock — offset by half the 2px separator gap, which at this
    // radius is 0.013 rad, so the angle rather than the raw coordinate is what to assert.
    const angleFromTop = Math.atan2(starts[0].x - 105, 105 - starts[0].y);
    expect(angleFromTop).toBeGreaterThan(0);
    expect(angleFromTop).toBeLessThan(0.02);
    // Every start is on the outer radius, so no arc has drifted off the ring.
    for (const start of starts) {
      expect(Math.hypot(start.x - 105, start.y - 105)).toBeCloseTo(92, 0);
    }
  });

  /** The two charts the statistics page actually renders, from the shipped asset rather than a fixture. */
  it.each([
    ['byRegion', statisticsAsset.byRegion],
    ['byFamily', statisticsAsset.byFamily.filter((bucket) => bucket.estimatedPopulation > 0)],
  ])('renders the real %s chart in descending order', (_name, buckets) => {
    const segments: DonutSegment[] = buckets.map((bucket, index) => ({
      key: bucket.key,
      label: bucket.label,
      value: bucket.estimatedPopulation,
      // Distinct, order-independent stand-ins for the real palettes: this test is about ordering,
      // and reading the actual colour tables would only re-assert what the page already does.
      color: `#${String(index + 11).repeat(3)}`,
    }));
    // The asset is in build order, so this is only a real test while that differs from size order.
    expect(segments.map((segment) => segment.value)).not.toEqual(
      [...segments].sort((left, right) => right.value - left.value).map((segment) => segment.value),
    );

    const rendered = legendOrder(render(segments));
    const expected = [...segments].sort((left, right) => right.value - left.value).map((segment) => segment.label);
    expect(rendered).toEqual(expected);
  });
});

/**
 * The counterpart invariant, and the reason the sort belongs in `Donut` rather than in a shared
 * helper: the settlement-size bands are a *scale*, so they must stay in the order they were given
 * however large each one is. Sorting them would be the same mistake as reordering an axis.
 */
describe('OrdinalBar ordering', () => {
  it('keeps its bands in the order given, even when they are not descending', () => {
    const bands: OrdinalBand[] = [
      { key: 'low', label: 'Under 1 M', value: 10, contextValue: 1, color: '#111111' },
      { key: 'mid', label: '1 M – 10 M', value: 90, contextValue: 2, color: '#222222' },
      { key: 'high', label: '10 M and up', value: 50, contextValue: 3, color: '#333333' },
    ];
    const html = renderToStaticMarkup(
      <OrdinalBar
        bands={bands}
        formatValue={(value) => String(value)}
        formatContext={(value) => String(value)}
        contextLabel="objects"
      />,
    );
    const labels = [...html.matchAll(/ordinal-bar__row-label">([^<]+)</g)].map((match) => match[1]);
    expect(labels).toEqual(['Under 1 M', '1 M – 10 M', '10 M and up']);
  });
});
