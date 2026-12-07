import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(__dirname, "..", "..", "..");
export const TEST_IMGS_DIR = path.join(REPO_ROOT, "test_imgs");

const _fileCache = new Map();

export function loadTestImage(filename) {
  if (_fileCache.has(filename)) {
    return _fileCache.get(filename);
  }
  const fullPath = path.join(TEST_IMGS_DIR, filename);
  const buf = fs.readFileSync(fullPath);
  _fileCache.set(filename, buf);
  return buf;
}

// ============================================================================
// Pure-JS PNG Encoder (RGB colorType=2, RGBA colorType=6)
// ============================================================================

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, "ascii");
  const lenBuf = Buffer.allocUnsafe(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcVal = zlib.crc32(crcInput) >>> 0;
  const crcBuf = Buffer.allocUnsafe(4);
  crcBuf.writeUInt32BE(crcVal, 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

export function encodePng(width, height, pixelBuffer, { channels = 3, compressionLevel = 6 } = {}) {
  if (channels !== 3 && channels !== 4) {
    throw new Error(`Unsupported PNG channels: ${channels}`);
  }
  const expectedLen = width * height * channels;
  if (pixelBuffer.length !== expectedLen) {
    throw new Error(`PNG pixelBuffer length ${pixelBuffer.length} !== expected ${expectedLen}`);
  }
  const stride = width * channels;
  const raw = Buffer.allocUnsafe((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowOut = y * (stride + 1);
    raw[rowOut] = 0; // filter type 0 (None)
    pixelBuffer.copy(raw, rowOut + 1, y * stride, (y + 1) * stride);
  }
  const compressed = zlib.deflateSync(raw, { level: compressionLevel });
  const ihdr = Buffer.allocUnsafe(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = channels === 4 ? 6 : 2; // RGBA or RGB
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", compressed),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

// ============================================================================
// Pure-JS Baseline JPEG Encoder (4:4:4 YCbCr 8x8 DCT + Annex K Huffman)
// ============================================================================

const ZIGZAG = new Uint8Array([
  0, 1, 5, 6, 14, 15, 27, 28,
  2, 4, 7, 13, 16, 26, 29, 42,
  3, 8, 12, 17, 25, 30, 41, 43,
  9, 11, 18, 24, 31, 40, 44, 53,
  10, 19, 23, 32, 39, 45, 52, 54,
  20, 22, 33, 38, 46, 51, 55, 60,
  21, 34, 37, 47, 50, 56, 59, 61,
  35, 36, 48, 49, 57, 58, 62, 63,
]);

const STD_LUMINANCE_QT = [
  16, 11, 10, 16, 24, 40, 51, 61,
  12, 12, 14, 19, 26, 58, 60, 55,
  14, 13, 16, 24, 40, 57, 69, 56,
  14, 17, 22, 29, 51, 87, 80, 62,
  18, 22, 37, 56, 68, 109, 103, 77,
  24, 35, 55, 64, 81, 104, 113, 92,
  49, 64, 78, 87, 103, 121, 120, 101,
  72, 92, 95, 98, 112, 100, 103, 99,
];

const STD_CHROMINANCE_QT = [
  17, 18, 24, 47, 99, 99, 99, 99,
  18, 21, 26, 66, 99, 99, 99, 99,
  24, 26, 56, 99, 99, 99, 99, 99,
  47, 66, 99, 99, 99, 99, 99, 99,
  99, 99, 99, 99, 99, 99, 99, 99,
  99, 99, 99, 99, 99, 99, 99, 99,
  99, 99, 99, 99, 99, 99, 99, 99,
  99, 99, 99, 99, 99, 99, 99, 99,
];

const STD_DC_LUM_NRCODES = [0, 0, 1, 5, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0];
const STD_DC_LUM_VALUES = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const STD_AC_LUM_NRCODES = [0, 0, 2, 1, 3, 3, 2, 4, 3, 5, 5, 4, 4, 0, 0, 1, 0x7d];
const STD_AC_LUM_VALUES = [
  0x01, 0x02, 0x03, 0x00, 0x04, 0x11, 0x05, 0x12,
  0x21, 0x31, 0x41, 0x06, 0x13, 0x51, 0x61, 0x07,
  0x22, 0x71, 0x14, 0x32, 0x81, 0x91, 0xa1, 0x08,
  0x23, 0x42, 0xb1, 0xc1, 0x15, 0x52, 0xd1, 0xf0,
  0x24, 0x33, 0x62, 0x72, 0x82, 0x09, 0x0a, 0x16,
  0x17, 0x18, 0x19, 0x1a, 0x25, 0x26, 0x27, 0x28,
  0x29, 0x2a, 0x34, 0x35, 0x36, 0x37, 0x38, 0x39,
  0x3a, 0x43, 0x44, 0x45, 0x46, 0x47, 0x48, 0x49,
  0x4a, 0x53, 0x54, 0x55, 0x56, 0x57, 0x58, 0x59,
  0x5a, 0x63, 0x64, 0x65, 0x66, 0x67, 0x68, 0x69,
  0x6a, 0x73, 0x74, 0x75, 0x76, 0x77, 0x78, 0x79,
  0x7a, 0x83, 0x84, 0x85, 0x86, 0x87, 0x88, 0x89,
  0x8a, 0x92, 0x93, 0x94, 0x95, 0x96, 0x97, 0x98,
  0x99, 0x9a, 0xa2, 0xa3, 0xa4, 0xa5, 0xa6, 0xa7,
  0xa8, 0xa9, 0xaa, 0xb2, 0xb3, 0xb4, 0xb5, 0xb6,
  0xb7, 0xb8, 0xb9, 0xba, 0xc2, 0xc3, 0xc4, 0xc5,
  0xc6, 0xc7, 0xc8, 0xc9, 0xca, 0xd2, 0xd3, 0xd4,
  0xd5, 0xd6, 0xd7, 0xd8, 0xd9, 0xda, 0xe1, 0xe2,
  0xe3, 0xe4, 0xe5, 0xe6, 0xe7, 0xe8, 0xe9, 0xea,
  0xf1, 0xf2, 0xf3, 0xf4, 0xf5, 0xf6, 0xf7, 0xf8,
  0xf9, 0xfa,
];

const STD_DC_CHROM_NRCODES = [0, 0, 3, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0];
const STD_DC_CHROM_VALUES = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const STD_AC_CHROM_NRCODES = [0, 0, 2, 1, 2, 4, 4, 3, 4, 7, 5, 4, 4, 0, 1, 2, 0x77];
const STD_AC_CHROM_VALUES = [
  0x00, 0x01, 0x02, 0x03, 0x11, 0x04, 0x05, 0x21,
  0x31, 0x06, 0x12, 0x41, 0x51, 0x07, 0x61, 0x71,
  0x13, 0x22, 0x32, 0x81, 0x08, 0x14, 0x42, 0x91,
  0xa1, 0xb1, 0xc1, 0x09, 0x23, 0x33, 0x52, 0xf0,
  0x15, 0x62, 0x72, 0xd1, 0x0a, 0x16, 0x24, 0x34,
  0xe1, 0x25, 0xf1, 0x17, 0x18, 0x19, 0x1a, 0x26,
  0x27, 0x28, 0x29, 0x2a, 0x35, 0x36, 0x37, 0x38,
  0x39, 0x3a, 0x43, 0x44, 0x45, 0x46, 0x47, 0x48,
  0x49, 0x4a, 0x53, 0x54, 0x55, 0x56, 0x57, 0x58,
  0x59, 0x5a, 0x63, 0x64, 0x65, 0x66, 0x67, 0x68,
  0x69, 0x6a, 0x73, 0x74, 0x75, 0x76, 0x77, 0x78,
  0x79, 0x7a, 0x82, 0x83, 0x84, 0x85, 0x86, 0x87,
  0x88, 0x89, 0x8a, 0x92, 0x93, 0x94, 0x95, 0x96,
  0x97, 0x98, 0x99, 0x9a, 0xa2, 0xa3, 0xa4, 0xa5,
  0xa6, 0xa7, 0xa8, 0xa9, 0xaa, 0xb2, 0xb3, 0xb4,
  0xb5, 0xb6, 0xb7, 0xb8, 0xb9, 0xba, 0xc2, 0xc3,
  0xc4, 0xc5, 0xc6, 0xc7, 0xc8, 0xc9, 0xca, 0xd2,
  0xd3, 0xd4, 0xd5, 0xd6, 0xd7, 0xd8, 0xd9, 0xda,
  0xe2, 0xe3, 0xe4, 0xe5, 0xe6, 0xe7, 0xe8, 0xe9,
  0xea, 0xf2, 0xf3, 0xf4, 0xf5, 0xf6, 0xf7, 0xf8,
  0xf9, 0xfa,
];

function computeHuffmanTable(nrcodes, values) {
  const ht = new Array(256);
  let code = 0;
  let k = 0;
  for (let len = 1; len <= 16; len++) {
    for (let j = 0; j < nrcodes[len]; j++) {
      ht[values[k]] = [code, len];
      k++;
      code++;
    }
    code <<= 1;
  }
  return ht;
}

const HT_DC_Y = computeHuffmanTable(STD_DC_LUM_NRCODES, STD_DC_LUM_VALUES);
const HT_AC_Y = computeHuffmanTable(STD_AC_LUM_NRCODES, STD_AC_LUM_VALUES);
const HT_DC_UV = computeHuffmanTable(STD_DC_CHROM_NRCODES, STD_DC_CHROM_VALUES);
const HT_AC_UV = computeHuffmanTable(STD_AC_CHROM_NRCODES, STD_AC_CHROM_VALUES);

// Precompute AAN/DCT cosine matrix
const COS_TABLE = new Float64Array(64);
for (let u = 0; u < 8; u++) {
  const cu = u === 0 ? 1 / Math.SQRT2 : 1;
  for (let x = 0; x < 8; x++) {
    COS_TABLE[u * 8 + x] = 0.5 * cu * Math.cos(((2 * x + 1) * u * Math.PI) / 16);
  }
}

function fdcQuantize(block, fdtbl, outDu) {
  const tmp = new Float64Array(64);
  // Row 1D DCT
  for (let y = 0; y < 8; y++) {
    const rowOff = y * 8;
    for (let u = 0; u < 8; u++) {
      const cOff = u * 8;
      let sum = 0;
      for (let x = 0; x < 8; x++) {
        sum += block[rowOff + x] * COS_TABLE[cOff + x];
      }
      tmp[rowOff + u] = sum;
    }
  }
  // Col 1D DCT + zigzag quantize
  for (let u = 0; u < 8; u++) {
    for (let v = 0; v < 8; v++) {
      const cOff = v * 8;
      let sum = 0;
      for (let y = 0; y < 8; y++) {
        sum += tmp[y * 8 + u] * COS_TABLE[cOff + y];
      }
      const zzIdx = ZIGZAG[v * 8 + u];
      outDu[zzIdx] = Math.round(sum * fdtbl[zzIdx]);
    }
  }
}

function buildQuantTables(quality) {
  const q = Math.max(1, Math.min(100, quality));
  const sf = q < 50 ? Math.floor(5000 / q) : 200 - 2 * q;
  const yTable = new Uint8Array(64);
  const uvTable = new Uint8Array(64);
  const fdtblY = new Float64Array(64);
  const fdtblUV = new Float64Array(64);
  for (let i = 0; i < 64; i++) {
    let yv = Math.floor((STD_LUMINANCE_QT[i] * sf + 50) / 100);
    if (yv < 1) yv = 1;
    if (yv > 255) yv = 255;
    const zz = ZIGZAG[i];
    yTable[zz] = yv;
    fdtblY[zz] = 1.0 / yv;

    let uv = Math.floor((STD_CHROMINANCE_QT[i] * sf + 50) / 100);
    if (uv < 1) uv = 1;
    if (uv > 255) uv = 255;
    uvTable[zz] = uv;
    fdtblUV[zz] = 1.0 / uv;
  }
  return { yTable, uvTable, fdtblY, fdtblUV };
}

class BitWriter {
  constructor(initialSize = 65536) {
    this.buf = Buffer.allocUnsafe(initialSize);
    this.pos = 0;
    this.byteVal = 0;
    this.bitPos = 7;
  }
  ensure(extra) {
    if (this.pos + extra > this.buf.length) {
      const next = Buffer.allocUnsafe(Math.max(this.buf.length * 2, this.pos + extra + 4096));
      this.buf.copy(next, 0, 0, this.pos);
      this.buf = next;
    }
  }
  writeByte(b) {
    this.ensure(2);
    this.buf[this.pos++] = b;
  }
  writeBytes(arr) {
    this.ensure(arr.length + 2);
    for (let i = 0; i < arr.length; i++) {
      this.buf[this.pos++] = arr[i];
    }
  }
  writeWord(w) {
    this.writeByte((w >> 8) & 0xff);
    this.writeByte(w & 0xff);
  }
  writeBits(code, len) {
    let mask = 1 << (len - 1);
    for (let i = 0; i < len; i++) {
      if (code & mask) {
        this.byteVal |= 1 << this.bitPos;
      }
      this.bitPos--;
      if (this.bitPos < 0) {
        this.writeByte(this.byteVal);
        if (this.byteVal === 0xff) {
          this.writeByte(0x00);
        }
        this.byteVal = 0;
        this.bitPos = 7;
      }
      mask >>= 1;
    }
  }
  flushBits() {
    if (this.bitPos !== 7) {
      // Pad unused bits with 1s per JPEG spec
      this.byteVal |= (1 << (this.bitPos + 1)) - 1;
      this.writeByte(this.byteVal);
      if (this.byteVal === 0xff) {
        this.writeByte(0x00);
      }
      this.byteVal = 0;
      this.bitPos = 7;
    }
  }
  toBuffer() {
    return this.buf.subarray(0, this.pos);
  }
}

function encodeBitCode(val) {
  if (val === 0) return [0, 0];
  let absVal = val < 0 ? -val : val;
  let bits = 0;
  let tmp = absVal;
  while (tmp > 0) {
    bits++;
    tmp >>= 1;
  }
  const encoded = val < 0 ? val + (1 << bits) - 1 : val;
  return [encoded, bits];
}

function writeDU(bw, du, prevDc, htDc, htAc) {
  const dcDiff = du[0] - prevDc;
  if (dcDiff === 0) {
    const [code, len] = htDc[0];
    bw.writeBits(code, len);
  } else {
    const [bitsVal, nbits] = encodeBitCode(dcDiff);
    const [code, len] = htDc[nbits];
    bw.writeBits(code, len);
    bw.writeBits(bitsVal, nbits);
  }

  let endPos = 63;
  while (endPos > 0 && du[endPos] === 0) endPos--;
  if (endPos === 0) {
    const [eobCode, eobLen] = htAc[0x00];
    bw.writeBits(eobCode, eobLen);
    return du[0];
  }

  let i = 1;
  while (i <= endPos) {
    const startZero = i;
    while (du[i] === 0 && i <= endPos) i++;
    let zeroRun = i - startZero;
    while (zeroRun >= 16) {
      const [zrlCode, zrlLen] = htAc[0xf0];
      bw.writeBits(zrlCode, zrlLen);
      zeroRun -= 16;
    }
    const [bitsVal, nbits] = encodeBitCode(du[i]);
    const sym = (zeroRun << 4) | nbits;
    const [code, len] = htAc[sym];
    bw.writeBits(code, len);
    bw.writeBits(bitsVal, nbits);
    i++;
  }
  if (endPos !== 63) {
    const [eobCode, eobLen] = htAc[0x00];
    bw.writeBits(eobCode, eobLen);
  }
  return du[0];
}

export function encodeJpeg(width, height, rgbBuffer, { quality = 92 } = {}) {
  if (rgbBuffer.length !== width * height * 3) {
    throw new Error(`JPEG rgbBuffer length ${rgbBuffer.length} !== ${width * height * 3}`);
  }
  const { yTable, uvTable, fdtblY, fdtblUV } = buildQuantTables(quality);
  const bw = new BitWriter(Math.max(65536, Math.floor(width * height * 0.5)));

  // SOI
  bw.writeWord(0xffd8);
  // APP0 (JFIF 1.01)
  bw.writeWord(0xffe0);
  bw.writeWord(16);
  bw.writeBytes([0x4a, 0x46, 0x49, 0x46, 0x00, 1, 1, 0, 0, 1, 0, 1, 0, 0]);
  // DQT (Luminance id=0, Chrominance id=1)
  bw.writeWord(0xffdb);
  bw.writeWord(132);
  bw.writeByte(0);
  bw.writeBytes(yTable);
  bw.writeByte(1);
  bw.writeBytes(uvTable);
  // SOF0 (Baseline DCT, 3 components, 4:4:4)
  bw.writeWord(0xffc0);
  bw.writeWord(17);
  bw.writeByte(8);
  bw.writeWord(height);
  bw.writeWord(width);
  bw.writeByte(3);
  bw.writeBytes([1, 0x11, 0]);
  bw.writeBytes([2, 0x11, 1]);
  bw.writeBytes([3, 0x11, 1]);
  // DHT
  const writeDht = (htClassAndId, nr, vals) => {
    bw.writeWord(0xffc4);
    bw.writeWord(2 + 1 + 16 + vals.length);
    bw.writeByte(htClassAndId);
    for (let i = 1; i <= 16; i++) bw.writeByte(nr[i]);
    bw.writeBytes(vals);
  };
  writeDht(0x00, STD_DC_LUM_NRCODES, STD_DC_LUM_VALUES);
  writeDht(0x10, STD_AC_LUM_NRCODES, STD_AC_LUM_VALUES);
  writeDht(0x01, STD_DC_CHROM_NRCODES, STD_DC_CHROM_VALUES);
  writeDht(0x11, STD_AC_CHROM_NRCODES, STD_AC_CHROM_VALUES);
  // SOS
  bw.writeWord(0xffda);
  bw.writeWord(12);
  bw.writeByte(3);
  bw.writeBytes([1, 0x00, 2, 0x11, 3, 0x11]);
  bw.writeBytes([0, 63, 0]);

  const yBlock = new Float64Array(64);
  const cbBlock = new Float64Array(64);
  const crBlock = new Float64Array(64);
  const duY = new Int32Array(64);
  const duCb = new Int32Array(64);
  const duCr = new Int32Array(64);
  let dcY = 0;
  let dcCb = 0;
  let dcCr = 0;

  for (let by = 0; by < height; by += 8) {
    for (let bx = 0; bx < width; bx += 8) {
      let idx = 0;
      for (let py = 0; py < 8; py++) {
        const sy = Math.min(by + py, height - 1);
        const rowBase = sy * width * 3;
        for (let px = 0; px < 8; px++) {
          const sx = Math.min(bx + px, width - 1);
          const off = rowBase + sx * 3;
          const r = rgbBuffer[off];
          const g = rgbBuffer[off + 1];
          const b = rgbBuffer[off + 2];
          yBlock[idx] = 0.299 * r + 0.587 * g + 0.114 * b - 128;
          cbBlock[idx] = -0.168736 * r - 0.331264 * g + 0.5 * b;
          crBlock[idx] = 0.5 * r - 0.418688 * g - 0.081312 * b;
          idx++;
        }
      }
      fdcQuantize(yBlock, fdtblY, duY);
      fdcQuantize(cbBlock, fdtblUV, duCb);
      fdcQuantize(crBlock, fdtblUV, duCr);
      dcY = writeDU(bw, duY, dcY, HT_DC_Y, HT_AC_Y);
      dcCb = writeDU(bw, duCb, dcCb, HT_DC_UV, HT_AC_UV);
      dcCr = writeDU(bw, duCr, dcCr, HT_DC_UV, HT_AC_UV);
    }
  }

  bw.flushBits();
  bw.writeWord(0xffd9); // EOI
  return Buffer.from(bw.toBuffer());
}

// ============================================================================
// Deterministic PRNG & Synthetic Fundus / Edge Pixel Generators
// ============================================================================

function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function drawLineRgb(buf, width, height, channels, x0, y0, x1, y1, r, g, b, thickness = 2) {
  const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
  const rad = Math.max(0, Math.floor(thickness / 2));
  for (let s = 0; s <= steps; s++) {
    const cx = Math.round(x0 + ((x1 - x0) * s) / steps);
    const cy = Math.round(y0 + ((y1 - y0) * s) / steps);
    for (let dy = -rad; dy <= rad; dy++) {
      const py = cy + dy;
      if (py < 0 || py >= height) continue;
      for (let dx = -rad; dx <= rad; dx++) {
        const px = cx + dx;
        if (px < 0 || px >= width) continue;
        const off = (py * width + px) * channels;
        buf[off] = r;
        buf[off + 1] = g;
        buf[off + 2] = b;
      }
    }
  }
}

function renderFundusPixels(width, height, {
  channels = 3,
  alpha = 255,
  rx,
  ry,
  cx,
  cy,
  blurry = false,
  glare = false,
  seed = 7,
} = {}) {
  const buf = Buffer.alloc(width * height * channels, 0);
  if (channels === 4) {
    for (let i = 3; i < buf.length; i += 4) buf[i] = alpha;
  }
  const rng = mulberry32(seed);
  const discX = cx + rx * 0.35;
  const discY = cy - ry * 0.05;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const dx = (x - cx) / rx;
      const dy = (y - cy) / ry;
      const r2 = dx * dx + dy * dy;
      if (r2 >= 1.0) continue;

      // Smooth radial falloff + optic disc brightening (ensures coherence_ratio >= 0.45)
      const vignette = 1.0 - 0.35 * r2;
      const discDist = Math.hypot((x - discX) / (rx * 0.16), (y - discY) / (ry * 0.16));
      const discBoost = discDist < 1.0 ? (1.0 - discDist) * 45 : 0;
      const noise = blurry ? 0 : (rng() - 0.5) * 26;

      let rr = Math.round(Math.max(0, Math.min(255, 165 * vignette + discBoost * 0.9 + noise)));
      let gg = Math.round(Math.max(0, Math.min(255, 82 * vignette + discBoost * 0.75 + noise * 0.65)));
      let bb = Math.round(Math.max(0, Math.min(255, 50 * vignette + discBoost * 0.4 + noise * 0.4)));

      const off = (y * width + x) * channels;
      buf[off] = rr;
      buf[off + 1] = gg;
      buf[off + 2] = bb;
    }
  }

  if (!blurry) {
    // Draw crisp vascular arcades radiating from optic disc & fine macular vessels
    const branches = 28;
    for (let i = 0; i < branches; i++) {
      const angle = (i / branches) * Math.PI * 2 + (rng() - 0.5) * 0.15;
      const len = Math.min(rx, ry) * (0.45 + rng() * 0.38);
      const midAngle = angle + (rng() - 0.5) * 0.4;
      const mx = Math.round(discX + Math.cos(midAngle) * len * 0.5);
      const my = Math.round(discY + Math.sin(midAngle) * len * 0.5);
      const ex = Math.round(discX + Math.cos(angle) * len);
      const ey = Math.round(discY + Math.sin(angle) * len);
      const thick = i % 3 === 0 ? 3 : 2;
      drawLineRgb(buf, width, height, channels, Math.round(discX), Math.round(discY), mx, my, 82, 34, 24, thick);
      drawLineRgb(buf, width, height, channels, mx, my, ex, ey, 90, 38, 28, Math.max(1, thick - 1));
    }
    // Fine local high-frequency vascular micro-lines inside central FOV
    for (let i = 0; i < 40; i++) {
      const a = rng() * Math.PI * 2;
      const d = rng() * 0.65;
      const sx = Math.round(cx + Math.cos(a) * rx * d);
      const sy = Math.round(cy + Math.sin(a) * ry * d);
      const ex = sx + Math.round((rng() - 0.5) * rx * 0.25);
      const ey = sy + Math.round((rng() - 0.5) * ry * 0.25);
      drawLineRgb(buf, width, height, channels, sx, sy, ex, ey, 85, 36, 26, 1);
    }
  }

  if (glare) {
    const gw = Math.round(rx * 0.8);
    const gh = Math.round(ry * 0.8);
    const gx0 = Math.max(0, Math.round(cx - gw / 2));
    const gy0 = Math.max(0, Math.round(cy - gh / 2));
    const gx1 = Math.min(width, gx0 + gw);
    const gy1 = Math.min(height, gy0 + gh);
    for (let y = gy0; y < gy1; y++) {
      for (let x = gx0; x < gx1; x++) {
        const off = (y * width + x) * channels;
        buf[off] = 255;
        buf[off + 1] = 255;
        buf[off + 2] = 255;
      }
    }
  }

  return buf;
}

const _synthCache = new Map();
function cached(key, fn) {
  if (_synthCache.has(key)) return _synthCache.get(key);
  const val = fn();
  _synthCache.set(key, val);
  return val;
}

export function fullFrameCleanJpeg(width = 640, height = 640) {
  return cached(`fullFrameCleanJpeg:${width}x${height}`, () => {
    const r = Math.floor(Math.min(width, height) * 0.4875); // 312 for 640
    const px = renderFundusPixels(width, height, {
      channels: 3,
      rx: r,
      ry: r,
      cx: width / 2,
      cy: height / 2,
      seed: 101,
    });
    return encodeJpeg(width, height, px, { quality: 92 });
  });
}

export function borderedFundusJpeg(width = 800, height = 1000) {
  return cached(`borderedFundusJpeg:${width}x${height}`, () => {
    const px = renderFundusPixels(width, height, {
      channels: 3,
      rx: Math.round(width * 0.35),
      ry: Math.round(height * 0.32),
      cx: width / 2,
      cy: height / 2,
      seed: 202,
    });
    return encodeJpeg(width, height, px, { quality: 92 });
  });
}

export function blurryFundusJpeg(width = 640, height = 640) {
  return cached(`blurryFundusJpeg:${width}x${height}`, () => {
    const r = Math.floor(Math.min(width, height) * 0.45);
    const px = renderFundusPixels(width, height, {
      channels: 3,
      rx: r,
      ry: r,
      cx: width / 2,
      cy: height / 2,
      blurry: true,
      seed: 303,
    });
    return encodeJpeg(width, height, px, { quality: 88 });
  });
}

export function glareFundusJpeg(width = 640, height = 640) {
  return cached(`glareFundusJpeg:${width}x${height}`, () => {
    const r = Math.floor(Math.min(width, height) * 0.45);
    const px = renderFundusPixels(width, height, {
      channels: 3,
      rx: r,
      ry: r,
      cx: width / 2,
      cy: height / 2,
      glare: true,
      seed: 404,
    });
    return encodeJpeg(width, height, px, { quality: 92 });
  });
}

export function lowResJpeg(width = 200, height = 200) {
  return cached(`lowResJpeg:${width}x${height}`, () => {
    const r = Math.floor(Math.min(width, height) * 0.45);
    const px = renderFundusPixels(width, height, {
      channels: 3,
      rx: r,
      ry: r,
      cx: width / 2,
      cy: height / 2,
      seed: 505,
    });
    return encodeJpeg(width, height, px, { quality: 90 });
  });
}

export function rgbaRetinaPng(width = 512, height = 512, alpha = 255) {
  return cached(`rgbaRetinaPng:${width}x${height}:${alpha}`, () => {
    const r = Math.floor(Math.min(width, height) * 0.45);
    const px = renderFundusPixels(width, height, {
      channels: 4,
      alpha,
      rx: r,
      ry: r,
      cx: width / 2,
      cy: height / 2,
      seed: 606,
    });
    return encodePng(width, height, px, { channels: 4 });
  });
}

export function oversizedDimensionsPng(width = 6050, height = 6050) {
  return cached(`oversizedDimensionsPng:${width}x${height}`, () => {
    // 36,602,500 px > 36,000,000 limit; uniform buffer compresses via level=1 in <100ms to <200KB
    const px = Buffer.alloc(width * height * 3, 24);
    return encodePng(width, height, px, { channels: 3, compressionLevel: 1 });
  });
}

export function lowResPng(width = 200, height = 200) {
  return cached(`lowResPng:${width}x${height}`, () => {
    const px = renderFundusPixels(width, height, {
      channels: 3,
      rx: Math.floor(width * 0.45),
      ry: Math.floor(height * 0.45),
      cx: width / 2,
      cy: height / 2,
      seed: 707,
    });
    return encodePng(width, height, px, { channels: 3 });
  });
}

export function tinyPng(width = 48, height = 48) {
  return cached(`tinyPng:${width}x${height}`, () => {
    const px = renderFundusPixels(width, height, {
      channels: 3,
      rx: Math.floor(width * 0.45),
      ry: Math.floor(height * 0.45),
      cx: width / 2,
      cy: height / 2,
      seed: 808,
    });
    return encodePng(width, height, px, { channels: 3 });
  });
}

export function nonRetinalPngs() {
  return cached("nonRetinalPngs", () => {
    const w = 256;
    const h = 256;
    const black = Buffer.alloc(w * h * 3, 0);

    const blue = Buffer.alloc(w * h * 3);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const off = (y * w + x) * 3;
        blue[off] = 18;
        blue[off + 1] = Math.round(90 + (y / h) * 100);
        blue[off + 2] = Math.round(180 + (x / w) * 75);
      }
    }

    const noise = Buffer.alloc(w * h * 3);
    const rng = mulberry32(909);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const off = (y * w + x) * 3;
        noise[off] = Math.floor(110 + rng() * 140);
        noise[off + 1] = Math.floor(40 + rng() * 90);
        noise[off + 2] = Math.floor(20 + rng() * 60);
      }
    }

    return {
      solidBlack: encodePng(w, h, black, { channels: 3 }),
      blueGradient: encodePng(w, h, blue, { channels: 3 }),
      uncorrelatedNoise: encodePng(w, h, noise, { channels: 3 }),
    };
  });
}

/**
 * Strips any existing APP1 segments and injects a valid TIFF/EXIF APP1
 * Orientation tag (default Orientation=6, 90 CW) right after SOI (FF D8).
 */
export function exifRotatedJpeg(baseJpegBuffer = loadTestImage("retina.jpg"), orientation = 6) {
  if (baseJpegBuffer[0] !== 0xff || baseJpegBuffer[1] !== 0xd8) {
    throw new Error("Input to exifRotatedJpeg must be a valid JPEG starting with FF D8");
  }
  // Build 40-byte TIFF/EXIF APP1 payload:
  // APP1 marker: FF E1 | len (2 bytes = 2 + 6 + 8 + 2 + 12 + 4 = 34)
  // "Exif\0\0" (6)
  // TIFF header little-endian: "II" + 42 (0x002A) + IFD0 offset (8) (8)
  // IFD0 entry count: 1 (2)
  // Tag 0x0112 (Orientation), Type 3 (SHORT), Count 1, Value orientation (12)
  // Next IFD offset: 0 (4)
  const app1 = Buffer.alloc(36);
  app1[0] = 0xff;
  app1[1] = 0xe1;
  app1.writeUInt16BE(34, 2);
  app1.write("Exif\0\0", 4, "ascii");
  app1.write("II", 10, "ascii");
  app1.writeUInt16LE(42, 12);
  app1.writeUInt32LE(8, 14);
  app1.writeUInt16LE(1, 18); // 1 IFD entry
  app1.writeUInt16LE(0x0112, 20); // Orientation tag
  app1.writeUInt16LE(3, 22); // SHORT
  app1.writeUInt32LE(1, 24); // count = 1
  app1.writeUInt16LE(orientation, 28);
  app1.writeUInt16LE(0, 30);
  app1.writeUInt32LE(0, 32); // next IFD = 0

  // Strip any existing APP1 segments before SOS (FF DA) so PIL sees our Orientation=6
  const parts = [baseJpegBuffer.subarray(0, 2), app1];
  let pos = 2;
  while (pos + 1 < baseJpegBuffer.length) {
    if (baseJpegBuffer[pos] !== 0xff) {
      parts.push(baseJpegBuffer.subarray(pos));
      break;
    }
    const marker = baseJpegBuffer[pos + 1];
    if (marker === 0xda || marker === 0xd9) {
      parts.push(baseJpegBuffer.subarray(pos));
      break;
    }
    if (marker === 0x00 || (marker >= 0xd0 && marker <= 0xd8)) {
      parts.push(baseJpegBuffer.subarray(pos, pos + 2));
      pos += 2;
      continue;
    }
    const segLen = baseJpegBuffer.readUInt16BE(pos + 2);
    const end = pos + 2 + segLen;
    if (marker !== 0xe1) {
      parts.push(baseJpegBuffer.subarray(pos, end));
    }
    pos = end;
  }
  return Buffer.concat(parts);
}

/**
 * Inserts valid JPEG COM (0xFFFE) padding segments right after SOI (FF D8)
 * so total byte size exceeds targetBytes (default > 15 MiB).
 */
export function oversizedBytesJpeg(
  baseJpegBuffer = loadTestImage("retina.jpg"),
  targetBytes = 15 * 1024 * 1024 + 8192,
) {
  if (baseJpegBuffer[0] !== 0xff || baseJpegBuffer[1] !== 0xd8) {
    throw new Error("Input to oversizedBytesJpeg must be a valid JPEG");
  }
  const needed = Math.max(0, targetBytes - baseJpegBuffer.length);
  const maxChunkPayload = 65533 - 2; // length field includes its own 2 bytes
  const segs = [baseJpegBuffer.subarray(0, 2)];
  let remaining = needed;
  while (remaining > 0) {
    const payloadLen = Math.min(maxChunkPayload, remaining);
    const seg = Buffer.alloc(4 + payloadLen, 0x41);
    seg[0] = 0xff;
    seg[1] = 0xfe; // COM
    seg.writeUInt16BE(payloadLen + 2, 2);
    segs.push(seg);
    remaining -= 4 + payloadLen;
  }
  segs.push(baseJpegBuffer.subarray(2));
  return Buffer.concat(segs);
}

export function corruptBytes() {
  const retina = loadTestImage("retina.jpg");
  return {
    truncatedJpeg: retina.subarray(0, 128),
    htmlAsPng: loadTestImage("Cardio Vision AI.png"),
    invalidBase64: "not@valid!base64===",
    emptyBytes: Buffer.alloc(0),
  };
}
