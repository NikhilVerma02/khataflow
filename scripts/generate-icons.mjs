import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

/**
 * Zero-dependency PNG generator for crisp KhataFlow PWA icons (180, 192, 512, maskable 512).
 * Renders a rounded emerald-teal gradient square with a crisp white wallet + ₹ emblem silhouette.
 */
function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j += 1) {
      crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function insideRoundedRect(x, y, rx, ry, rw, rh, r) {
  const cx = Math.max(rx + r, Math.min(rx + rw - r, x));
  const cy = Math.max(ry + r, Math.min(ry + rh - r, y));
  const dx = x - cx;
  const dy = y - cy;
  return dx * dx + dy * dy <= r * r;
}

function insideSegment(x, y, x1, y1, x2, y2, halfThickness) {
  const vx = x2 - x1;
  const vy = y2 - y1;
  const wx = x - x1;
  const wy = y - y1;
  const lenSq = vx * vx + vy * vy || 1;
  const t = Math.max(0, Math.min(1, (wx * vx + wy * vy) / lenSq));
  const px = x1 + t * vx;
  const py = y1 + t * vy;
  const dx = x - px;
  const dy = y - py;
  return dx * dx + dy * dy <= halfThickness * halfThickness;
}

function renderIcon(size, maskable) {
  const raw = Buffer.alloc(size * (1 + size * 4));
  const pad = maskable ? 0.0 : 0.0;
  const scale = maskable ? 0.78 : 1.0;

  const toNorm = (px) => ((px / size - 0.5) / scale) + 0.5;

  for (let y = 0; y < size; y += 1) {
    const rowStart = y * (1 + size * 4);
    raw[rowStart] = 0; // filter none
    for (let x = 0; x < size; x += 1) {
      const idx = rowStart + 1 + x * 4;
      const nx = x / size;
      const ny = y / size;

      const bgHit = maskable || insideRoundedRect(nx, ny, pad, pad, 1 - 2 * pad, 1 - 2 * pad, 0.22);
      if (!bgHit) {
        raw[idx] = 0;
        raw[idx + 1] = 0;
        raw[idx + 2] = 0;
        raw[idx + 3] = 0;
        continue;
      }

      // Teal gradient (#0f766e -> #0d9488 -> #115e59)
      const g = Math.max(0, Math.min(1, 0.65 * nx + 0.35 * ny));
      let r = Math.round(15 + g * (13 - 15) - (1 - nx) * 3);
      let gr = Math.round(118 + (1 - g) * 28);
      let b = Math.round(110 + (1 - g) * 22);

      // Subtle inner border ring
      if (!maskable) {
        const inner = insideRoundedRect(nx, ny, 0.06, 0.06, 0.88, 0.88, 0.17);
        const outer = insideRoundedRect(nx, ny, 0.05, 0.05, 0.90, 0.90, 0.18);
        if (outer && !inner) {
          r = Math.min(255, r + 26);
          gr = Math.min(255, gr + 26);
          b = Math.min(255, b + 26);
        }
      }

      const sx = toNorm(x + 0.5);
      const sy = toNorm(y + 0.5);

      // Wallet handle accent at top
      const onFlap = insideSegment(sx, sy, 0.33, 0.33, 0.60, 0.23, 0.028);
      if (onFlap) {
        r = 204;
        gr = 251;
        b = 241;
      }

      // Main crisp white wallet body
      const onBody = insideRoundedRect(sx, sy, 0.22, 0.32, 0.56, 0.40, 0.07);
      if (onBody) {
        r = 255;
        gr = 255;
        b = 255;

        // Subtle top crease line
        if (sy > 0.41 && sy < 0.44) {
          r = 226;
          gr = 244;
          b = 241;
        }

        // Stylized ₹ emblem on left side of wallet
        const onTopBar = insideSegment(sx, sy, 0.31, 0.49, 0.45, 0.49, 0.017);
        const onMidBar = insideSegment(sx, sy, 0.31, 0.54, 0.45, 0.54, 0.017);
        const onDiag = insideSegment(sx, sy, 0.32, 0.59, 0.43, 0.67, 0.018);
        const onStem = insideSegment(sx, sy, 0.39, 0.49, 0.39, 0.56, 0.016);
        if (onTopBar || onMidBar || onDiag || onStem) {
          r = 15;
          gr = 118;
          b = 110;
        }
      }

      // Clasp pill on right side of wallet
      const onClasp = insideRoundedRect(sx, sy, 0.57, 0.49, 0.23, 0.12, 0.045);
      if (onClasp) {
        r = 13;
        gr = 148;
        b = 136;
        const dx = sx - 0.635;
        const dy = sy - 0.55;
        if (dx * dx + dy * dy <= 0.023 * 0.023) {
          r = 255;
          gr = 255;
          b = 255;
        }
      }

      raw[idx] = Math.max(0, Math.min(255, r));
      raw[idx + 1] = Math.max(0, Math.min(255, gr));
      raw[idx + 2] = Math.max(0, Math.min(255, b));
      raw[idx + 3] = 255;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    chunk('IHDR', ihdr),
    chunk('IDAT', compressed),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const outDir = path.resolve('public');
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'pwa-192x192.png'), renderIcon(192, false));
fs.writeFileSync(path.join(outDir, 'pwa-512x512.png'), renderIcon(512, false));
fs.writeFileSync(path.join(outDir, 'pwa-maskable-512x512.png'), renderIcon(512, true));
fs.writeFileSync(path.join(outDir, 'apple-touch-icon.png'), renderIcon(180, true));
console.log('Generated PWA icons in public/');
