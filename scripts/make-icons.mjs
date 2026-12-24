// Draws the app icons (a route line with three stops) with no image dependencies.
import { deflateSync, crc32 } from 'node:zlib';
import { writeFileSync } from 'node:fs';

const BG = [13, 17, 20];
const LINE = [0, 152, 205]; // T2 blue
const DOT = [255, 255, 255];

function png(size, pad) {
  const rows = [];
  const cx = size / 2;
  const top = size * pad, bottom = size * (1 - pad);
  const w = size * 0.07;
  const stops = [top, (top + bottom) / 2, bottom].map(y => ({ y, r: size * 0.1 }));
  for (let y = 0; y < size; y++) {
    const row = Buffer.alloc(1 + size * 3);
    for (let x = 0; x < size; x++) {
      let c = BG;
      if (Math.abs(x - cx) < w && y >= top && y <= bottom) c = LINE;
      for (const s of stops) {
        const d = Math.hypot(x - cx, y - s.y);
        if (d < s.r) c = DOT;
        else if (d < s.r * 1.35) c = LINE;
      }
      row.set(c, 1 + x * 3);
    }
    rows.push(row);
  }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 2; // 8-bit RGB
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(Buffer.concat(rows))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

writeFileSync('public/icon-192.png', png(192, 0.2));
writeFileSync('public/icon-512.png', png(512, 0.2));
writeFileSync('public/icon-maskable-512.png', png(512, 0.3)); // extra margin for maskable crop
writeFileSync('public/apple-touch-icon.png', png(180, 0.2));
console.log('icons written');
