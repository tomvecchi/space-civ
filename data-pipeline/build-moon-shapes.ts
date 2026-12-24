import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';

/**
 * Real shapes for the moons that have well-measured ones — Phobos and Deimos — from the
 * stereophotoclinometry models of Ernst et al. 2023 (Earth, Planets and Space 75:103,
 * https://doi.org/10.1186/s40623-023-01814-7), as the Small Body Mapping Tool distributes them
 * (https://sbmt.jhuapl.edu/shared-files/): 98,306 vertices each, about 150 m and 80 m apart.
 *
 * Writes public/data/shapes/<id>.bin, which src/scene-inspector/shapes/referenceShapes.ts reads:
 *   uint32 vertex count, uint32 triangle count,
 *   float32 × 3 per vertex — km, in three.js's frame: the body's own x (toward its planet), its pole
 *     (the body's z) as y, and the body's −y as z,
 *   uint32 × 3 per triangle.
 *
 * Reads the zipped OBJs from data-pipeline/cache/shapes/; `npm run data:moon-shapes:fetch` downloads
 * them there first (SHAPES_ALLOW_FETCH=1), `npm run data:moon-shapes` only reads the cache.
 */

const SOURCE = 'https://sbmt.jhuapl.edu/shared-files/files/';
const SHAPES: { id: string; file: string }[] = [
  { id: 'moon-phobos', file: 'phobos_g_148m_spc_obj_0000n00000_v004.obj.zip' },
  { id: 'moon-deimos', file: 'deimos_g_083m_spc_obj_0000n00000_v002.obj.zip' },
];
const CACHE = 'data-pipeline/cache/shapes';

/** The first file in a zip archive, inflated — all these archives hold. */
function firstEntry(zip: Buffer): Buffer {
  if (zip.readUInt32LE(0) !== 0x04034b50) throw new Error('not a zip archive');
  const method = zip.readUInt16LE(8);
  const flags = zip.readUInt16LE(6);
  const nameLength = zip.readUInt16LE(26);
  const extraLength = zip.readUInt16LE(28);
  const start = 30 + nameLength + extraLength;
  // With a data descriptor the local header's sizes are zero: read them from the central directory.
  let compressed = zip.readUInt32LE(18);
  if (flags & 0x08 || compressed === 0) {
    const central = zip.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
    compressed = zip.readUInt32LE(central + 20);
  }
  const data = zip.subarray(start, start + compressed);
  if (method === 0) return Buffer.from(data);
  if (method === 8) return inflateRawSync(data);
  throw new Error(`unsupported zip compression method ${method}`);
}

/** An OBJ's vertices (turned into three.js's frame) and triangles. */
function parseObj(text: string): { positions: Float32Array; indices: Uint32Array } {
  const positions: number[] = [];
  const indices: number[] = [];
  for (const line of text.split('\n')) {
    const parts = line.trim().split(/\s+/);
    if (parts[0] === 'v') {
      const [x, y, z] = parts.slice(1, 4).map(Number);
      positions.push(x, z, -y);
    } else if (parts[0] === 'f') {
      indices.push(...parts.slice(1, 4).map((part) => Number(part.split('/')[0]) - 1));
    }
  }
  return { positions: new Float32Array(positions), indices: new Uint32Array(indices) };
}

async function main(): Promise<void> {
  mkdirSync(CACHE, { recursive: true });
  mkdirSync('public/data/shapes', { recursive: true });
  for (const { id, file } of SHAPES) {
    const cached = `${CACHE}/${file}`;
    if (!existsSync(cached)) {
      if (process.env.SHAPES_ALLOW_FETCH !== '1') throw new Error(`${cached} is missing — run \`npm run data:moon-shapes:fetch\` to download it.`);
      const response = await fetch(SOURCE + file);
      if (!response.ok) throw new Error(`Failed to fetch ${file}: ${response.status} ${response.statusText}`);
      writeFileSync(cached, Buffer.from(await response.arrayBuffer()));
    }
    const { positions, indices } = parseObj(firstEntry(readFileSync(cached)).toString('utf8'));
    const header = new Uint32Array([positions.length / 3, indices.length / 3]);
    writeFileSync(`public/data/shapes/${id}.bin`, Buffer.concat([Buffer.from(header.buffer), Buffer.from(positions.buffer), Buffer.from(indices.buffer)]));
    console.log(`  ${id}: ${positions.length / 3} vertices, ${indices.length / 3} triangles -> public/data/shapes/${id}.bin`);
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
