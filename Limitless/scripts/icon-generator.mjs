import zlib from 'node:zlib';

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

export function createPngIcon({ size = 128, bgTop, bgBottom, drawGlyph }) {
  const raw = Buffer.alloc(size * (size * 4 + 1));

  for (let y = 0; y < size; y++) {
    const rowOffset = y * (size * 4 + 1);
    raw[rowOffset] = 0; // filter type 0
    const t = y / (size - 1);
    const rBg = Math.round(bgTop[0] * (1 - t) + bgBottom[0] * t);
    const gBg = Math.round(bgTop[1] * (1 - t) + bgBottom[1] * t);
    const bBg = Math.round(bgTop[2] * (1 - t) + bgBottom[2] * t);

    for (let x = 0; x < size; x++) {
      const px = rowOffset + 1 + x * 4;
      const fg = drawGlyph(x / size, y / size);
      if (fg > 0) {
        const a = Math.min(1, fg);
        raw[px] = Math.round(rBg * (1 - a) + 255 * a);
        raw[px + 1] = Math.round(gBg * (1 - a) + 255 * a);
        raw[px + 2] = Math.round(bBg * (1 - a) + 255 * a);
        raw[px + 3] = 255;
      } else {
        raw[px] = rBg;
        raw[px + 1] = gBg;
        raw[px + 2] = bBg;
        raw[px + 3] = 255;
      }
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
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

export function generateAppIcons() {
  // 1. Instagram clean camera glyph
  const instagram = createPngIcon({
    bgTop: [193, 53, 132],
    bgBottom: [245, 96, 64],
    drawGlyph: (u, v) => {
      const dx = Math.abs(u - 0.5);
      const dy = Math.abs(v - 0.5);
      const box = Math.max(dx, dy);
      if (box > 0.25 && box < 0.305) return 1;
      const dist = Math.hypot(u - 0.5, v - 0.5);
      if (dist > 0.115 && dist < 0.165) return 1;
      if (Math.hypot(u - 0.66, v - 0.34) < 0.035) return 1;
      return 0;
    },
  });

  // 2. YouTube clean play triangle glyph
  const youtube = createPngIcon({
    bgTop: [220, 38, 38],
    bgBottom: [153, 27, 27],
    drawGlyph: (u, v) => {
      if (u < 0.38 || u > 0.68) return 0;
      const halfH = (0.68 - u) * 0.62;
      return Math.abs(v - 0.5) <= halfH ? 1 : 0;
    },
  });

  // 3. TikTok clean note glyph
  const tiktok = createPngIcon({
    bgTop: [15, 23, 42],
    bgBottom: [2, 6, 23],
    drawGlyph: (u, v) => {
      // Vertical stem
      if (u >= 0.50 && u <= 0.57 && v >= 0.24 && v <= 0.68) return 1;
      // Note head
      if (Math.hypot(u - 0.43, v - 0.68) <= 0.11 && Math.hypot(u - 0.43, v - 0.68) >= 0.045) return 1;
      // Top flag
      if (u >= 0.57 && u <= 0.72 && Math.abs(v - (0.27 + (u - 0.57) * 0.5)) <= 0.04) return 1;
      return 0;
    },
  });

  // 4. Kalkan Ayarları shield glyph
  const shield = createPngIcon({
    bgTop: [16, 185, 129],
    bgBottom: [5, 150, 105],
    drawGlyph: (u, v) => {
      if (v < 0.22 || v > 0.80) return 0;
      const maxDx = v < 0.5 ? 0.24 : 0.24 * (1 - (v - 0.5) / 0.32);
      const dx = Math.abs(u - 0.5);
      if (dx <= maxDx && (dx >= maxDx - 0.055 || (v >= 0.22 && v <= 0.275))) return 1;
      // Checkmark inside shield
      if (Math.abs(v - (0.53 + (u - 0.46) * 0.9)) < 0.032 && u >= 0.39 && u <= 0.48) return 1;
      if (Math.abs(v - (0.55 - (u - 0.48) * 0.85)) < 0.032 && u >= 0.48 && u <= 0.62) return 1;
      return 0;
    },
  });

  return { instagram, youtube, tiktok, shield };
}
