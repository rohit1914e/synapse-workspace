/** Spacing between neighbours in a fresh column. */
export const GAP = 1024;

/**
 * A position strictly between the task above and the task below (either may be
 * missing). Returns null when the two are too close to split, meaning the
 * column has to be renumbered first.
 */
export function positionBetween(above: number | null, below: number | null): number | null {
  if (above === null && below === null) return GAP;
  if (above === null) return below! - GAP;
  if (below === null) return above + GAP;
  const mid = (above + below) / 2;
  if (!(mid > above && mid < below) || below - above < 1e-9) return null;
  return mid;
}
