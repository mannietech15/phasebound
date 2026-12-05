/**
 * Turns a character model from `assets-src/characters/` into the lighter file the game loads:
 *
 *   npm run build-character -- kael
 *
 * reads  assets-src/characters/kael.glb
 * writes public/assets/characters/kael.glb
 *
 * Generated models come with three 2048² PNG textures (about 6 MB). This re-encodes them as
 * JPEG: the colour map stays 2048² (it's what you see most), the normal and roughness/metal
 * maps drop to 1024² (fine detail you barely notice at game distance). The mesh is copied as
 * it is. Needs `ffmpeg` on the PATH, which does the image work; it isn't an npm dependency.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** Longest side of each re-encoded texture, by what the material uses it for. */
const TEXTURE_SIZE = { colour: 2048, other: 1024 } as const;
/** ffmpeg's JPEG quality scale: 2 is best, 31 worst. 3 keeps the painted detail. */
const JPEG_QUALITY = 3;

interface BufferView {
  buffer: number;
  byteOffset?: number;
  byteLength: number;
  byteStride?: number;
  target?: number;
}

interface Gltf {
  bufferViews: BufferView[];
  buffers: { byteLength: number }[];
  images?: { bufferView: number; mimeType: string; name?: string }[];
  materials?: {
    pbrMetallicRoughness?: { baseColorTexture?: { index: number } };
  }[];
  textures?: { source: number }[];
}

const GLB_MAGIC = 0x46546c67; // "glTF"
const CHUNK_JSON = 0x4e4f534a;
const CHUNK_BIN = 0x004e4942;

function readGlb(file: string): { json: Gltf; bin: Uint8Array } {
  const data = readFileSync(file);
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  if (view.getUint32(0, true) !== GLB_MAGIC) throw new Error(`${file} is not a .glb file`);
  const jsonLength = view.getUint32(12, true);
  if (view.getUint32(16, true) !== CHUNK_JSON) throw new Error("First chunk isn't JSON");
  const json: unknown = JSON.parse(new TextDecoder().decode(data.subarray(20, 20 + jsonLength)));
  if (!isGltf(json)) throw new Error("Unexpected glTF layout");
  const binStart = 20 + jsonLength;
  if (view.getUint32(binStart + 4, true) !== CHUNK_BIN) throw new Error("Second chunk isn't binary");
  const binLength = view.getUint32(binStart, true);
  return { json, bin: data.subarray(binStart + 8, binStart + 8 + binLength) };
}

function isGltf(value: unknown): value is Gltf {
  return typeof value === "object" && value !== null
    && "bufferViews" in value && Array.isArray(value.bufferViews)
    && "buffers" in value && Array.isArray(value.buffers);
}

function pad4(length: number): number {
  return (length + 3) & ~3;
}

/** Joins byte arrays, padding each to a multiple of 4 bytes with `fill`, as glTF requires. */
function concat(parts: Uint8Array[], fill = 0): Uint8Array {
  const out = new Uint8Array(parts.reduce((sum, p) => sum + pad4(p.length), 0)).fill(fill);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += pad4(part.length);
  }
  return out;
}

function writeGlb(file: string, json: Gltf, bin: Uint8Array): void {
  const jsonChunk = concat([new TextEncoder().encode(JSON.stringify(json))], 0x20); // JSON pads with spaces
  const binChunk = concat([bin]);
  const header = (words: number[]): Uint8Array => {
    const bytes = new Uint8Array(words.length * 4);
    const view = new DataView(bytes.buffer);
    words.forEach((word, i) => view.setUint32(i * 4, word, true));
    return bytes;
  };
  const total = 12 + 8 + jsonChunk.length + 8 + binChunk.length;
  writeFileSync(file, concat([
    header([GLB_MAGIC, 2, total]),
    header([jsonChunk.length, CHUNK_JSON]), jsonChunk,
    header([binChunk.length, CHUNK_BIN]), binChunk,
  ]));
}

function toJpeg(image: Uint8Array, size: number, work: string, name: string): Uint8Array {
  const input = join(work, `${name}.png`);
  const output = join(work, `${name}.jpg`);
  writeFileSync(input, image);
  execFileSync("ffmpeg", [
    "-loglevel", "error", "-y", "-i", input,
    "-vf", `scale='min(${size},iw)':-1:flags=lanczos`,
    "-q:v", String(JPEG_QUALITY), output,
  ]);
  return readFileSync(output);
}

function main(): void {
  const name = process.argv[2];
  if (!name || !/^[a-z0-9-]+$/.test(name)) throw new Error("Usage: npm run build-character -- <name>");
  const source = join("assets-src", "characters", `${name}.glb`);
  const target = join("public", "assets", "characters", `${name}.glb`);
  const { json, bin } = readGlb(source);

  // Which image is the colour map: it keeps the larger size.
  const colourImages = new Set<number>();
  for (const material of json.materials ?? []) {
    const texture = material.pbrMetallicRoughness?.baseColorTexture;
    const source = texture ? json.textures?.[texture.index]?.source : undefined;
    if (source !== undefined) colourImages.add(source);
  }

  const replaced = new Map<number, Uint8Array>();
  const work = mkdtempSync(join(tmpdir(), "character-"));
  try {
    for (const [index, image] of (json.images ?? []).entries()) {
      const view = json.bufferViews[image.bufferView];
      if (!view) throw new Error(`Image ${index} points at a missing buffer view`);
      const start = view.byteOffset ?? 0;
      const original = bin.subarray(start, start + view.byteLength);
      const size = colourImages.has(index) ? TEXTURE_SIZE.colour : TEXTURE_SIZE.other;
      replaced.set(image.bufferView, toJpeg(original, size, work, `image${index}`));
      image.mimeType = "image/jpeg";
    }
  } finally {
    rmSync(work, { recursive: true, force: true });
  }

  // Rebuild the binary chunk view by view, swapping in the new images.
  const parts: Uint8Array[] = [];
  let offset = 0;
  for (const [index, view] of json.bufferViews.entries()) {
    const start = view.byteOffset ?? 0;
    const data = replaced.get(index) ?? bin.subarray(start, start + view.byteLength);
    view.byteOffset = offset;
    view.byteLength = data.length;
    parts.push(data);
    offset += pad4(data.length);
  }
  const newBin = concat(parts);
  const firstBuffer = json.buffers[0];
  if (!firstBuffer || json.buffers.length !== 1) throw new Error("Expected exactly one binary buffer");
  firstBuffer.byteLength = newBin.length;

  mkdirSync(join("public", "assets", "characters"), { recursive: true });
  writeGlb(target, json, newBin);
  const mb = (bytes: number): string => (bytes / 1024 / 1024).toFixed(2);
  console.log(`${source} (${mb(readFileSync(source).length)} MB) -> ${target} (${mb(readFileSync(target).length)} MB)`);
}

main();
