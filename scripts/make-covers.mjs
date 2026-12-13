// Writes the sample cover images used by test-fixtures/now-playing. No dependencies.
import { mkdirSync, writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";

const SIZE = 512;
const OUT = new URL("../test-fixtures/now-playing/", import.meta.url);

const COVERS = {
  "low-tide": { a: [18, 52, 86], b: [242, 166, 120], orb: [255, 214, 170], orbAt: [0.68, 0.36, 0.2] },
  "paper-lanterns": { a: [44, 20, 48], b: [214, 92, 84], orb: [255, 190, 110], orbAt: [0.3, 0.62, 0.26] },
  "sodium-glow": { a: [10, 14, 22], b: [40, 92, 110], orb: [255, 170, 60], orbAt: [0.55, 0.55, 0.16] },
};

function crc32(buf) {
  let c = ~0;
  for (const byte of buf) {
    c ^= byte;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

function png(pixels) {
  const raw = Buffer.alloc((SIZE * 3 + 1) * SIZE);
  for (let y = 0; y < SIZE; y++) {
    raw[y * (SIZE * 3 + 1)] = 0;
    pixels.copy(raw, y * (SIZE * 3 + 1) + 1, y * SIZE * 3, (y + 1) * SIZE * 3);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(SIZE, 0);
  header.writeUInt32BE(SIZE, 4);
  header[8] = 8;
  header[9] = 2;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

let seed = 7;
function rand() {
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647;
}

function draw({ a, b, orb, orbAt }) {
  const px = Buffer.alloc(SIZE * SIZE * 3);
  const [ox, oy, or] = orbAt;
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const u = x / SIZE;
      const v = y / SIZE;
      const t = Math.min(1, Math.max(0, v * 0.85 + u * 0.15));
      const d = Math.hypot(u - ox, v - oy);
      const glow = Math.max(0, 1 - d / (or * 2.4)) ** 2;
      const core = d < or ? 1 : Math.max(0, 1 - (d - or) * 60);
      const horizon = Math.max(0, 1 - Math.abs(v - 0.74) * 18) * 0.35;
      const grain = (rand() - 0.5) * 10;
      for (let c = 0; c < 3; c++) {
        const base = a[c] * (1 - t) + b[c] * t;
        const lit = base + (orb[c] - base) * Math.max(core, glow * 0.55) + horizon * 255;
        px[(y * SIZE + x) * 3 + c] = Math.max(0, Math.min(255, lit + grain));
      }
    }
  }
  return px;
}

mkdirSync(OUT, { recursive: true });
for (const [name, cover] of Object.entries(COVERS)) {
  writeFileSync(new URL(`${name}.png`, OUT), png(draw(cover)));
}
console.log("covers written");
