const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([sig, pngChunk('IHDR', ihdr), pngChunk('IDAT', idat), pngChunk('IEND', Buffer.alloc(0))]);
}

function createIcoFromPng(pngBuf, width = 256, height = 256) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(1, 4);

  const entry = Buffer.alloc(16);
  entry.writeUInt8(width >= 256 ? 0 : width, 0);
  entry.writeUInt8(height >= 256 ? 0 : height, 1);
  entry.writeUInt8(0, 2);
  entry.writeUInt8(0, 3);
  entry.writeUInt16LE(1, 4);
  entry.writeUInt16LE(32, 6);
  entry.writeUInt32LE(pngBuf.length, 8);
  entry.writeUInt32LE(22, 12);

  return Buffer.concat([header, entry, pngBuf]);
}

function sdRoundBox(px, py, cx, cy, hw, hh, r) {
  const dx = Math.abs(px - cx) - hw + r;
  const dy = Math.abs(py - cy) - hh + r;
  const out = Math.hypot(Math.max(dx, 0), Math.max(dy, 0));
  const inn = Math.min(Math.max(dx, dy), 0);
  return out + inn - r;
}

function sdSegment(px, py, ax, ay, bx, by) {
  const pax = px - ax;
  const pay = py - ay;
  const bax = bx - ax;
  const bay = by - ay;
  const h = Math.max(0, Math.min(1, (pax * bax + pay * bay) / (bax * bax + bay * bay)));
  return Math.hypot(pax - bax * h, pay - bay * h);
}

function blendPixel(buf, idx, r, g, b, a) {
  if (a <= 0) return;
  const sa = a / 255;
  const da = buf[idx + 3] / 255;
  const outA = sa + da * (1 - sa);
  if (outA <= 0) return;
  buf[idx] = Math.round((r * sa + buf[idx] * da * (1 - sa)) / outA);
  buf[idx + 1] = Math.round((g * sa + buf[idx + 1] * da * (1 - sa)) / outA);
  buf[idx + 2] = Math.round((b * sa + buf[idx + 2] * da * (1 - sa)) / outA);
  buf[idx + 3] = Math.round(outA * 255);
}

function cov(dist) {
  return Math.max(0, Math.min(1, 0.5 - dist));
}

function renderIcon(size = 256) {
  const rgba = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const px = x + 0.5;
      const py = y + 0.5;
      const idx = (y * size + x) * 4;

      // Outer rounded square card (#FFFDF5 -> #FBD6D2 gradient + #CFAEA3 border)
      const dOuter = sdRoundBox(px, py, 128, 128, 114, 114, 52);
      const t = (px + py) / 512;
      const bgR = Math.round(255 * (1 - t) + 251 * t);
      const bgG = Math.round(253 * (1 - t) + 214 * t);
      const bgB = Math.round(245 * (1 - t) + 210 * t);
      blendPixel(rgba, idx, bgR, bgG, bgB, Math.round(cov(dOuter) * 255));

      const borderCov = cov(Math.abs(dOuter + 3) - 3);
      if (borderCov > 0) blendPixel(rgba, idx, 207, 174, 163, Math.round(borderCov * 255));

      // Notebook cover (#FFF9E5 with #5C4033 outline)
      const dCover = sdRoundBox(px, py, 136, 128, 68, 84, 18);
      blendPixel(rgba, idx, 255, 249, 229, Math.round(cov(dCover) * 255));
      const coverBorder = cov(Math.abs(dCover + 2) - 2);
      if (coverBorder > 0) blendPixel(rgba, idx, 92, 64, 51, Math.round(coverBorder * 255));

      // Spine (#E6CFC2 with #5C4033 outline)
      const dSpine = sdRoundBox(px, py, 64, 128, 14, 84, 10);
      blendPixel(rgba, idx, 230, 207, 194, Math.round(cov(dSpine) * 255));
      const spineBorder = cov(Math.abs(dSpine + 2) - 2);
      if (spineBorder > 0) blendPixel(rgba, idx, 92, 64, 51, Math.round(spineBorder * 255));

      // Pink bookmark ribbon (#F48FB1)
      const dRibbon = sdRoundBox(px, py, 174, 72, 11, 28, 3);
      blendPixel(rgba, idx, 244, 143, 177, Math.round(cov(dRibbon) * 255));

      // Ruled lines (#C1D7AE)
      for (const [lx2, ly] of [[176, 130], [176, 152], [154, 174]]) {
        const dLine = sdSegment(px, py, 94, ly, lx2, ly) - 3;
        blendPixel(rgba, idx, 165, 196, 144, Math.round(cov(dLine) * 255));
      }

      // Cute paw/flower motif (#F48FB1 + #FFFDF5 center)
      const dMain = Math.hypot(px - 124, py - 88) - 13;
      blendPixel(rgba, idx, 244, 143, 177, Math.round(cov(dMain) * 255));
      for (const [cx, cy] of [[105, 73], [124, 67], [143, 73]]) {
        const dDot = Math.hypot(px - cx, py - cy) - 5.5;
        blendPixel(rgba, idx, 244, 143, 177, Math.round(cov(dDot) * 255));
      }
      const dCenter = Math.hypot(px - 124, py - 89) - 5;
      blendPixel(rgba, idx, 255, 253, 245, Math.round(cov(dCenter) * 255));
    }
  }
  return rgba;
}

const outDir = path.join(__dirname, '..', 'build');
fs.mkdirSync(outDir, { recursive: true });
const rgba = renderIcon(256);
const pngBuf = encodePng(256, 256, rgba);
fs.writeFileSync(path.join(outDir, 'icon.png'), pngBuf);
fs.writeFileSync(path.join(outDir, 'icon.ico'), createIcoFromPng(pngBuf, 256, 256));
console.log('Generated build/icon.png and build/icon.ico successfully');
