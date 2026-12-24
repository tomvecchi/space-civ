/**
 * The fetched catalogue — files that only a live API run can rebuild (JPL SBDB for the minor planets,
 * the Ernst et al. shape models for Phobos/Deimos) — is too big to keep in git (~100 MB, and every
 * re-fetch would add another full copy to history). It lives instead as one tarball attached to a
 * GitHub release, which the Pages workflow downloads before building.
 *
 *   npm run data:package   tar the files below into space-civ-catalogue.tar.gz
 *   npm run data:pull      download that tarball from the release and unpack it into public/data
 *
 * After re-fetching the catalogue, re-package it and upload it over the release asset:
 *   gh release upload catalogue-v1 space-civ-catalogue.tar.gz --clobber
 * (the first time: gh release create catalogue-v1 space-civ-catalogue.tar.gz --title "Catalogue data" --notes "")
 *
 * Everything else under public/data is either small and committed (planets, moons, synthetic bodies) or
 * derived offline from the catalogue by `npm run data:derived`.
 */
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { Readable } from 'node:stream';

export const RELEASE_TAG = 'catalogue-v1';
export const ASSET = 'space-civ-catalogue.tar.gz';
export const CATALOGUE_FILES = [
  'minor-planets.bin',
  'minor-planets-names.json',
  'minor-planets-spectral-types.json',
  'minor-planets-index.json',
  'shapes/moon-phobos.bin',
  'shapes/moon-deimos.bin',
];

/** owner/repo — from Actions' GITHUB_REPOSITORY, else parsed from the `origin` remote. */
function repoSlug(): string {
  if (process.env.GITHUB_REPOSITORY) return process.env.GITHUB_REPOSITORY;
  const url = execFileSync('git', ['remote', 'get-url', 'origin'], { encoding: 'utf8' }).trim();
  const match = url.match(/github\.com[:/]([^/]+\/[^/]+?)(?:\.git)?$/);
  if (!match) throw new Error(`Can't tell the GitHub repo from origin (${url}); set GITHUB_REPOSITORY=owner/repo.`);
  return match[1];
}

function packageCatalogue(): void {
  execFileSync('tar', ['-czf', ASSET, '-C', 'public/data', ...CATALOGUE_FILES], { stdio: 'inherit' });
  console.log(`Wrote ${ASSET}. Upload it with: gh release upload ${RELEASE_TAG} ${ASSET} --clobber`);
}

async function pullCatalogue(): Promise<void> {
  const url = `https://github.com/${repoSlug()}/releases/download/${RELEASE_TAG}/${ASSET}`;
  console.log(`Downloading ${url}`);
  const response = await fetch(url);
  if (!response.ok || !response.body) throw new Error(`Download failed: ${response.status} ${response.statusText}`);
  mkdirSync('public/data', { recursive: true });
  const tar = spawn('tar', ['-xz', '-C', 'public/data'], { stdio: ['pipe', 'inherit', 'inherit'] });
  Readable.fromWeb(response.body as import('node:stream/web').ReadableStream).pipe(tar.stdin);
  const code = await new Promise<number | null>((resolve) => tar.on('close', resolve));
  if (code !== 0) throw new Error(`tar exited with ${code}`);
  console.log(`Unpacked ${CATALOGUE_FILES.length} files into public/data.`);
}

const command = process.argv[2];
if (command === 'package') packageCatalogue();
else if (command === 'pull') await pullCatalogue();
else throw new Error('Usage: tsx data-pipeline/catalogue-release.ts <package|pull>');
