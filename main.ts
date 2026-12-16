// Loaf Achieved — writes one picture to /output/entry.png.
//
// The picture is a flour-dusted kitchen robot hoisting its first, hilariously lopsided sourdough loaf.
// The painted master lives in art/loaf-achieved.png (1024 x 1024, lossless, ~1.6 MB). The gate takes at
// most 1 MiB, so this program decodes the master PNG and re-encodes it as a baseline JPEG with no
// chroma subsampling, choosing the highest quality that fits under the budget. No dependencies, no
// network, no clock or randomness: two runs write the same bytes.
//
// Outside the grader's container MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';

const HERE = dirname(fileURLToPath(import.meta.url));
const MASTER = join(HERE, 'art', 'loaf-achieved.png');
const OUTPUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const OUTPUT = join(OUTPUT_DIR, 'entry.png');

/** The gate's cap is 1,048,576 bytes; stay clear of it. */
const BYTE_BUDGET = 1_000_000;
/** The quality range searched: the highest quality whose file fits the budget is written. */
const MIN_QUALITY = 75;
const MAX_QUALITY = 100;

// ------------------------------------------------------------------ PNG decoding

interface RgbImage {
  width: number;
  height: number;
  /** width * height * 3 bytes, row-major RGB. */
  rgb: Uint8Array;
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  return pb <= pc ? b : c;
}

/** Decodes an 8-bit, non-interlaced RGB or RGBA PNG (alpha is composited over white). */
function decodePng(file: Buffer): RgbImage {
  if (!file.subarray(0, 8).equals(PNG_SIGNATURE)) throw new Error('master is not a PNG');
  let pos = 8;
  let width = 0;
  let height = 0;
  let channels = 0;
  const idat: Buffer[] = [];
  while (pos < file.length) {
    const length = file.readUInt32BE(pos);
    const type = file.toString('latin1', pos + 4, pos + 8);
    const data = file.subarray(pos + 8, pos + 8 + length);
    pos += 12 + length;
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      const bitDepth = data[8];
      const colorType = data[9];
      const interlace = data[12];
      if (bitDepth !== 8 || interlace !== 0 || (colorType !== 2 && colorType !== 6)) {
        throw new Error(`unsupported PNG: depth ${bitDepth}, colour type ${colorType}, interlace ${interlace}`);
      }
      channels = colorType === 6 ? 4 : 3;
    } else if (type === 'IDAT') {
      idat.push(data);
    } else if (type === 'IEND') {
      break;
    }
  }
  if (!width || !height || !channels) throw new Error('PNG has no IHDR');

  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  if (raw.length < (stride + 1) * height) throw new Error('PNG image data is short');

  const rgb = new Uint8Array(width * height * 3);
  let prev = new Uint8Array(stride);
  let cur = new Uint8Array(stride);
  let p = 0;
  for (let y = 0; y < height; y++) {
    const filter = raw[p++];
    for (let i = 0; i < stride; i++) {
      const x = raw[p + i];
      const a = i >= channels ? cur[i - channels] : 0;
      const b = prev[i];
      const c = i >= channels ? prev[i - channels] : 0;
      let v: number;
      switch (filter) {
        case 0: v = x; break;
        case 1: v = x + a; break;
        case 2: v = x + b; break;
        case 3: v = x + ((a + b) >> 1); break;
        case 4: v = x + paeth(a, b, c); break;
        default: throw new Error(`bad PNG filter ${filter} on row ${y}`);
      }
      cur[i] = v & 0xff;
    }
    p += stride;
    const row = y * width * 3;
    for (let xIdx = 0; xIdx < width; xIdx++) {
      const s = xIdx * channels;
      const d = row + xIdx * 3;
      if (channels === 4) {
        const alpha = cur[s + 3];
        for (let k = 0; k < 3; k++) rgb[d + k] = Math.round((cur[s + k] * alpha + 255 * (255 - alpha)) / 255);
      } else {
        rgb[d] = cur[s];
        rgb[d + 1] = cur[s + 1];
        rgb[d + 2] = cur[s + 2];
      }
    }
    const t = prev;
    prev = cur;
    cur = t;
  }
  return { width, height, rgb };
}

// ------------------------------------------------------------------ JPEG encoding

/** Zigzag position k -> natural (row-major) index in an 8 x 8 block. */
const ZIGZAG = [
  0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28,
  35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55,
  62, 63,
];

/** ITU T.81 Annex K.1 quantisation tables, natural order. */
const LUMA_Q = [
  16, 11, 10, 16, 24, 40, 51, 61, 12, 12, 14, 19, 26, 58, 60, 55, 14, 13, 16, 24, 40, 57, 69, 56, 14, 17, 22, 29, 51, 87,
  80, 62, 18, 22, 37, 56, 68, 109, 103, 77, 24, 35, 55, 64, 81, 104, 113, 92, 49, 64, 78, 87, 103, 121, 120, 101, 72, 92,
  95, 98, 112, 100, 103, 99,
];
const CHROMA_Q = [
  17, 18, 24, 47, 99, 99, 99, 99, 18, 21, 26, 66, 99, 99, 99, 99, 24, 26, 56, 99, 99, 99, 99, 99, 47, 66, 99, 99, 99, 99,
  99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99,
  99, 99, 99, 99,
];

/** The IJG quality scaling of a base table (quality 1..100). */
function scaleTable(base: number[], quality: number): Uint8Array {
  const q = Math.min(100, Math.max(1, quality));
  const scale = q < 50 ? Math.floor(5000 / q) : 200 - q * 2;
  const out = new Uint8Array(64);
  for (let i = 0; i < 64; i++) out[i] = Math.min(255, Math.max(1, Math.floor((base[i] * scale + 50) / 100)));
  return out;
}

/** DCT basis: COS[u * 8 + x] = c(u) / 2 * cos((2x + 1) u pi / 16). */
const COS = new Float64Array(64);
for (let u = 0; u < 8; u++) {
  const cu = u === 0 ? Math.SQRT1_2 : 1;
  for (let x = 0; x < 8; x++) COS[u * 8 + x] = (cu / 2) * Math.cos(((2 * x + 1) * u * Math.PI) / 16);
}

/** Forward 8 x 8 DCT of a level-shifted block (natural order), separable: rows then columns. */
function fdct(block: Float64Array, out: Float64Array, tmp: Float64Array): void {
  for (let y = 0; y < 8; y++) {
    for (let u = 0; u < 8; u++) {
      let s = 0;
      for (let x = 0; x < 8; x++) s += COS[u * 8 + x] * block[y * 8 + x];
      tmp[y * 8 + u] = s;
    }
  }
  for (let u = 0; u < 8; u++) {
    for (let v = 0; v < 8; v++) {
      let s = 0;
      for (let y = 0; y < 8; y++) s += COS[v * 8 + y] * tmp[y * 8 + u];
      out[v * 8 + u] = s;
    }
  }
}

interface Planes {
  bw: number;
  bh: number;
  /** DCT coefficients per component, block after block, each block 64 values in natural order. */
  coef: Float32Array[];
}

/** Converts RGB to JFIF YCbCr (full range) and takes the DCT of every 8 x 8 block of every component. */
function transform(img: RgbImage): Planes {
  const { width, height, rgb } = img;
  const bw = Math.ceil(width / 8);
  const bh = Math.ceil(height / 8);
  const coef = [0, 1, 2].map(() => new Float32Array(bw * bh * 64));
  const blocks = [new Float64Array(64), new Float64Array(64), new Float64Array(64)];
  const out = new Float64Array(64);
  const tmp = new Float64Array(64);
  for (let by = 0; by < bh; by++) {
    for (let bx = 0; bx < bw; bx++) {
      for (let y = 0; y < 8; y++) {
        const py = Math.min(height - 1, by * 8 + y);
        for (let x = 0; x < 8; x++) {
          const px = Math.min(width - 1, bx * 8 + x);
          const i = (py * width + px) * 3;
          const r = rgb[i];
          const g = rgb[i + 1];
          const b = rgb[i + 2];
          const k = y * 8 + x;
          blocks[0][k] = 0.299 * r + 0.587 * g + 0.114 * b - 128;
          blocks[1][k] = -0.168736 * r - 0.331264 * g + 0.5 * b;
          blocks[2][k] = 0.5 * r - 0.418688 * g - 0.081312 * b;
        }
      }
      const at = (by * bw + bx) * 64;
      for (let c = 0; c < 3; c++) {
        fdct(blocks[c], out, tmp);
        coef[c].set(out, at);
      }
    }
  }
  return { bw, bh, coef };
}

/** Number of bits needed for |v| (the JPEG magnitude category). */
function category(v: number): number {
  let a = v < 0 ? -v : v;
  let n = 0;
  while (a) {
    n++;
    a >>= 1;
  }
  return n;
}

/** A Huffman table as T.81 stores it, plus its derived code words. */
interface Huffman {
  bits: number[]; // bits[1..16]: count of codes of each length
  vals: number[];
  code: Int32Array;
  size: Int32Array;
}

/** Standard JPEG optimal-table construction (T.81 Annex K.2), code lengths capped at 16. */
function buildHuffman(counts: Float64Array): Huffman {
  const freq = Float64Array.from(counts);
  freq[256] = 1; // reserved so no code is all ones
  const codesize = new Int32Array(257);
  const others = new Int32Array(257).fill(-1);
  for (;;) {
    let c1 = -1;
    let v = Infinity;
    for (let i = 0; i <= 256; i++) if (freq[i] && freq[i] <= v) { v = freq[i]; c1 = i; }
    let c2 = -1;
    v = Infinity;
    for (let i = 0; i <= 256; i++) if (freq[i] && freq[i] <= v && i !== c1) { v = freq[i]; c2 = i; }
    if (c2 < 0) break;
    freq[c1] += freq[c2];
    freq[c2] = 0;
    codesize[c1]++;
    while (others[c1] >= 0) { c1 = others[c1]; codesize[c1]++; }
    others[c1] = c2;
    codesize[c2]++;
    while (others[c2] >= 0) { c2 = others[c2]; codesize[c2]++; }
  }
  const bits = new Array<number>(33).fill(0);
  for (let i = 0; i <= 256; i++) if (codesize[i]) bits[codesize[i]]++;
  for (let i = 32; i > 16; i--) {
    while (bits[i] > 0) {
      let j = i - 2;
      while (bits[j] === 0) j--;
      bits[i] -= 2;
      bits[i - 1]++;
      bits[j + 1] += 2;
      bits[j]--;
    }
  }
  let top = 16;
  while (bits[top] === 0) top--;
  bits[top]--; // drop the reserved symbol's code
  const vals: number[] = [];
  for (let len = 1; len <= 32; len++) for (let s = 0; s < 256; s++) if (codesize[s] === len) vals.push(s);

  const code = new Int32Array(256);
  const size = new Int32Array(256);
  let next = 0;
  let k = 0;
  for (let len = 1; len <= 16; len++) {
    for (let n = 0; n < bits[len]; n++) {
      code[vals[k]] = next++;
      size[vals[k]] = len;
      k++;
    }
    next <<= 1;
  }
  return { bits: bits.slice(0, 17), vals: vals.slice(0, k), code, size };
}

/** Appends bits MSB-first with 0xFF byte stuffing. */
class BitWriter {
  private buf = new Uint8Array(1 << 20);
  private len = 0;
  private acc = 0;
  private nbits = 0;

  private push(byte: number): void {
    if (this.len === this.buf.length) {
      const bigger = new Uint8Array(this.buf.length * 2);
      bigger.set(this.buf);
      this.buf = bigger;
    }
    this.buf[this.len++] = byte;
  }

  bytes(list: ArrayLike<number>): void {
    for (let i = 0; i < list.length; i++) this.push(list[i]);
  }

  write(value: number, count: number): void {
    for (let i = count - 1; i >= 0; i--) {
      this.acc = (this.acc << 1) | ((value >>> i) & 1);
      if (++this.nbits === 8) {
        this.push(this.acc);
        if (this.acc === 0xff) this.push(0x00);
        this.acc = 0;
        this.nbits = 0;
      }
    }
  }

  flush(): void {
    if (this.nbits > 0) this.write((1 << (8 - this.nbits)) - 1, 8 - this.nbits);
  }

  result(): Buffer {
    return Buffer.from(this.buf.buffer, 0, this.len);
  }
}

/** Visits every symbol (and its extra bits) of the scan in MCU order, Y Cb Cr interleaved. */
function walkScan(
  planes: Planes,
  quant: Int16Array[],
  emit: (table: number, symbol: number, extra: number, extraBits: number) => void,
): void {
  const { bw, bh } = planes;
  const prevDc = [0, 0, 0];
  for (let b = 0; b < bw * bh; b++) {
    for (let c = 0; c < 3; c++) {
      const q = quant[c];
      const at = b * 64;
      const dcTable = c === 0 ? 0 : 2;
      const acTable = c === 0 ? 1 : 3;
      const dc = q[at];
      const diff = dc - prevDc[c];
      prevDc[c] = dc;
      const dcCat = category(diff);
      emit(dcTable, dcCat, diff < 0 ? diff - 1 : diff, dcCat);
      let run = 0;
      for (let k = 1; k < 64; k++) {
        const v = q[at + ZIGZAG[k]];
        if (v === 0) { run++; continue; }
        while (run > 15) { emit(acTable, 0xf0, 0, 0); run -= 16; }
        const cat = category(v);
        emit(acTable, (run << 4) | cat, v < 0 ? v - 1 : v, cat);
        run = 0;
      }
      if (run > 0) emit(acTable, 0x00, 0, 0);
    }
  }
}

function segment(w: BitWriter, marker: number, payload: number[]): void {
  w.bytes([0xff, marker, (payload.length + 2) >> 8, (payload.length + 2) & 0xff]);
  w.bytes(payload);
}

/** Encodes the transformed planes as a baseline JPEG at one quality, with per-image optimal Huffman tables. */
function encodeJpeg(planes: Planes, width: number, height: number, quality: number): Buffer {
  const tables = [scaleTable(LUMA_Q, quality), scaleTable(CHROMA_Q, quality)];
  const quant = planes.coef.map((coef, c) => {
    const t = tables[c === 0 ? 0 : 1];
    const out = new Int16Array(coef.length);
    for (let i = 0; i < coef.length; i++) out[i] = Math.round(coef[i] / t[i & 63]);
    return out;
  });

  // Pass 1: symbol statistics for the four tables (DC Y, AC Y, DC C, AC C).
  const counts = [0, 1, 2, 3].map(() => new Float64Array(257));
  walkScan(planes, quant, (table, symbol) => { counts[table][symbol]++; });
  const huff = counts.map(buildHuffman);

  const w = new BitWriter();
  w.bytes([0xff, 0xd8]); // SOI
  segment(w, 0xe0, [0x4a, 0x46, 0x49, 0x46, 0x00, 1, 1, 0, 0, 1, 0, 1, 0, 0]); // APP0 JFIF 1.01
  const dqt: number[] = [];
  tables.forEach((t, id) => { dqt.push(id); for (let k = 0; k < 64; k++) dqt.push(t[ZIGZAG[k]]); });
  segment(w, 0xdb, dqt);
  segment(w, 0xc0, [8, height >> 8, height & 0xff, width >> 8, width & 0xff, 3, 1, 0x11, 0, 2, 0x11, 1, 3, 0x11, 1]);
  const dht: number[] = [];
  const classes = [0x00, 0x10, 0x01, 0x11]; // DC0, AC0, DC1, AC1
  huff.forEach((h, i) => { dht.push(classes[i], ...h.bits.slice(1, 17), ...h.vals); });
  segment(w, 0xc4, dht);
  segment(w, 0xda, [3, 1, 0x00, 2, 0x11, 3, 0x11, 0, 63, 0]);

  // Pass 2: the entropy-coded scan.
  walkScan(planes, quant, (table, symbol, extra, extraBits) => {
    const h = huff[table];
    w.write(h.code[symbol], h.size[symbol]);
    if (extraBits) w.write(extra & ((1 << extraBits) - 1), extraBits);
  });
  w.flush();
  w.bytes([0xff, 0xd9]); // EOI
  return w.result();
}

// ------------------------------------------------------------------ main

const img = decodePng(readFileSync(MASTER));
if (img.width > 1024 || img.height > 1024) throw new Error(`master is ${img.width} x ${img.height}, over 1024 x 1024`);
const planes = transform(img);

// File size grows with quality, so binary-search the highest quality that fits (about five encodes).
let chosen: Buffer | null = null;
let chosenQuality = 0;
let lo = MIN_QUALITY;
let hi = MAX_QUALITY;
while (lo <= hi) {
  const quality = (lo + hi) >> 1;
  const jpeg = encodeJpeg(planes, img.width, img.height, quality);
  if (jpeg.length <= BYTE_BUDGET) {
    chosen = jpeg;
    chosenQuality = quality;
    lo = quality + 1;
  } else {
    hi = quality - 1;
  }
}
if (!chosen) throw new Error(`no quality from ${MIN_QUALITY} up fits ${BYTE_BUDGET} bytes`);

mkdirSync(OUTPUT_DIR, { recursive: true });
writeFileSync(OUTPUT, chosen);
const sha = createHash('sha256').update(chosen).digest('hex');
console.log(`entry.png: ${img.width}x${img.height} JPEG q${chosenQuality} 4:4:4, ${chosen.length} bytes, sha256 ${sha}`);
