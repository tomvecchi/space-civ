/**
 * Part-to-whole donut. Deliberately narrow in scope: at-a-glance composition for six segments or
 * fewer, which is the only job a pie form is good at (see the dataviz skill's anti-patterns — it is
 * the wrong tool for comparing close values, which is what the table beneath these charts is for).
 *
 * Decisions baked in rather than left to the caller:
 *  - **Segments are drawn largest first, clockwise from twelve o'clock.** Caller order is ignored.
 *    Comparing two arcs means comparing angles, which the eye does badly, so the one thing the form
 *    can do to help is put the boundaries where they are easiest to judge — against the vertical,
 *    and in a monotone run, so each arc is read against its neighbour rather than hunted for. This
 *    is a property of the *form*, not of any dataset, which is why it lives here and why
 *    `OrdinalBar` does the opposite: its bands are a scale (Under 1 M, 1 M–10 M, …) and reordering
 *    them by size would destroy the axis.
 *  - Sorting never repaints anything: every segment carries its own `color`, keyed to the entity
 *    rather than to its rank, so a segment keeps its hue whatever position it lands in and whatever
 *    else is in the chart.
 *  - Every segment is direct-labelled in the legend with its own value and share, so identity is
 *    never carried by colour alone. The region palette needs this: six simultaneous hues sit past
 *    the validated all-pairs ceiling (see MINOR_PLANET_CATEGORY_COLOR).
 *  - A 2px surface-coloured gap separates adjacent segments, so two similar hues still read as two.
 *  - Segments below `labelThreshold` of the whole get no arc label — a 0.07% sliver cannot hold
 *    legible text, and the legend carries its number anyway.
 */

export interface DonutSegment {
  key: string;
  label: string;
  value: number;
  color: string;
}

/** Arc label is skipped below this share of the whole — there is no room to draw it legibly. */
const LABEL_THRESHOLD = 0.06;
const SIZE = 210;
const RADIUS = 92;
const THICKNESS = 34;

function arcPath(startAngle: number, endAngle: number, outer: number, inner: number): string {
  // A full circle can't be drawn as a single arc (start and end coincide), so nudge it closed.
  const sweep = Math.min(endAngle - startAngle, Math.PI * 2 - 1e-6);
  const end = startAngle + sweep;
  const point = (angle: number, r: number) => `${(SIZE / 2 + r * Math.sin(angle)).toFixed(2)},${(SIZE / 2 - r * Math.cos(angle)).toFixed(2)}`;
  const large = sweep > Math.PI ? 1 : 0;
  return [
    `M ${point(startAngle, outer)}`,
    `A ${outer} ${outer} 0 ${large} 1 ${point(end, outer)}`,
    `L ${point(end, inner)}`,
    `A ${inner} ${inner} 0 ${large} 0 ${point(startAngle, inner)}`,
    'Z',
  ].join(' ');
}

export function Donut({
  segments,
  centreValue,
  centreLabel,
  formatValue,
}: {
  segments: DonutSegment[];
  centreValue: string;
  centreLabel: string;
  formatValue: (value: number) => string;
}) {
  const total = segments.reduce((sum, segment) => sum + segment.value, 0);
  if (total <= 0) return null;

  // 2px of surface between segments, expressed as the angle that subtends at the mid-radius.
  const gapAngle = 2 / ((RADIUS + RADIUS - THICKNESS) / 2);
  let angle = 0;
  // Largest first — see the class comment. A copy, because mutating a prop would reorder the
  // caller's own array, and `sort` is stable, so equal values keep whatever order they arrived in.
  // Everything below reads `arcs`, so the legend, the arc labels and the aria-label all follow.
  const arcs = [...segments]
    .sort((left, right) => right.value - left.value)
    .map((segment) => {
      const sweep = (segment.value / total) * Math.PI * 2;
      const start = angle;
      angle += sweep;
      return { segment, start, sweep, share: segment.value / total };
    });

  return (
    <div className="chart">
      <svg
        viewBox={`0 0 ${SIZE} ${SIZE}`}
        className="chart__donut"
        role="img"
        aria-label={`${centreLabel}: ${arcs.map((a) => `${a.segment.label} ${(a.share * 100).toFixed(1)}%`).join(', ')}`}
      >
        {arcs.map(({ segment, start, sweep }) => (
          <path
            key={segment.key}
            d={arcPath(start + gapAngle / 2, Math.max(start + sweep - gapAngle / 2, start + gapAngle / 2 + 1e-4), RADIUS, RADIUS - THICKNESS)}
            fill={segment.color}
          />
        ))}
        {arcs
          .filter(({ share }) => share >= LABEL_THRESHOLD)
          .map(({ segment, start, sweep, share }) => {
            const mid = start + sweep / 2;
            const r = RADIUS - THICKNESS / 2;
            return (
              <text
                key={segment.key}
                x={SIZE / 2 + r * Math.sin(mid)}
                y={SIZE / 2 - r * Math.cos(mid)}
                className="chart__arc-label"
                textAnchor="middle"
                dominantBaseline="central"
              >
                {(share * 100).toFixed(0)}%
              </text>
            );
          })}
        <text x={SIZE / 2} y={SIZE / 2 - 8} className="chart__centre-value" textAnchor="middle">
          {centreValue}
        </text>
        <text x={SIZE / 2} y={SIZE / 2 + 14} className="chart__centre-label" textAnchor="middle">
          {centreLabel}
        </text>
      </svg>
      <ul className="chart__legend">
        {arcs.map(({ segment, share }) => (
          <li key={segment.key}>
            <span className="chart__swatch" style={{ background: segment.color }} aria-hidden="true" />
            <span className="chart__legend-label">{segment.label}</span>
            <span className="chart__legend-value">
              {formatValue(segment.value)}
              <span className="chart__legend-share">{(share * 100).toFixed(share < 1 ? 2 : 1)}%</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
