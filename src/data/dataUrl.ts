/**
 * URL of a file under public/data, prefixed with Vite's `base` so the app also works when served from
 * a sub-path (GitHub Pages serves a project site at /<repo>/; the deploy workflow passes --base).
 */
export function dataUrl(path: string): string {
  return `${import.meta.env.BASE_URL}data/${path}`;
}
