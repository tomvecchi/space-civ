import { useEffect, useMemo, useRef } from 'react';

/**
 * Returns a debounced wrapper around `callback` — used by filter controls (size-range slider,
 * name search) whose raw input events fire far more often than the O(dataset-size) work they
 * trigger (MinorPlanetField.applyFilters) needs to run.
 */
export function useDebouncedCallback<Args extends unknown[]>(
  callback: (...args: Args) => void,
  delayMs: number,
): (...args: Args) => void {
  const callbackRef = useRef(callback);
  callbackRef.current = callback;
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (timeoutRef.current !== null) clearTimeout(timeoutRef.current);
  }, []);

  return useMemo(
    () =>
      (...args: Args) => {
        if (timeoutRef.current !== null) clearTimeout(timeoutRef.current);
        timeoutRef.current = setTimeout(() => callbackRef.current(...args), delayMs);
      },
    [delayMs],
  );
}
