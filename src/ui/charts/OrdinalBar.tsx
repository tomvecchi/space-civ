/**
 * Horizontal stacked bar for an *ordered* part-to-whole — settlement-size bands, smallest to
 * largest. Deliberately not a pie: these bands are a scale, not a set of names, so swapping two
 * would change the meaning. The dataviz skill's rule for that case is a one-hue ramp with monotone
 * lightness, which puts the ordering into the colour itself; a pie would throw it away and a
 * categorical palette would claim the bands are unrelated identities.
 *
 * The ramp runs dark-to-light because the surface is dark: on a dark ground the lighter step is the
 * more prominent one, so "more" has to mean "lighter" for the ramp to read in the right direction.
 */

export interface OrdinalBand {
  key: string;
  label: string;
  value: number;
  /** The secondary quantity shown alongside — here, how many objects the band covers. */
  contextValue: number;
  color: string;
}

/** Below this share a segment cannot hold a legible inline label; the rows beneath carry the number. */
const INLINE_LABEL_THRESHOLD = 0.08;

export function OrdinalBar({
  bands,
  formatValue,
  formatContext,
  contextLabel,
}: {
  bands: OrdinalBand[];
  formatValue: (value: number) => string;
  formatContext: (value: number) => string;
  contextLabel: string;
}) {
  const total = bands.reduce((sum, band) => sum + band.value, 0);
  if (total <= 0) return null;

  return (
    <div className="ordinal-bar">
      <div
        className="ordinal-bar__track"
        role="img"
        aria-label={bands.map((band) => `${band.label}: ${((band.value / total) * 100).toFixed(1)}%`).join(', ')}
      >
        {bands.map((band) => {
          const share = band.value / total;
          return (
            <div
              key={band.key}
              className="ordinal-bar__segment"
              style={{ flexGrow: share, background: band.color }}
              title={`${band.label}: ${formatValue(band.value)}`}
            >
              {share >= INLINE_LABEL_THRESHOLD && (
                <span className="ordinal-bar__inline-label">{(share * 100).toFixed(0)}%</span>
              )}
            </div>
          );
        })}
      </div>
      <ol className="ordinal-bar__rows">
        {bands.map((band) => (
          <li key={band.key}>
            <span className="chart__swatch" style={{ background: band.color }} aria-hidden="true" />
            <span className="ordinal-bar__row-label">{band.label}</span>
            <span className="ordinal-bar__row-context">
              {formatContext(band.contextValue)} {contextLabel}
            </span>
            <span className="ordinal-bar__row-value">
              {formatValue(band.value)}
              <span className="chart__legend-share">{((band.value / total) * 100).toFixed(1)}%</span>
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}
