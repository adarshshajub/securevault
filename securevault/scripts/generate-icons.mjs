// Generates the PWA icons (PNG) and favicon (SVG) for SecureVault.
// Dependency-free: draws a padlock with anti-aliasing and encodes PNG via zlib.
// Usage: node scripts/generate-icons.mjs
import { deflateSync } from "node:zlib";
import { writeFileSync, mkdirSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const out = join(dirname(fileURLToPath(import.meta.url)), "..", "public");
mkdirSync(out, { recursive: true });

const BG = [16, 24, 40]; // #101828
const FG = [255, 255, 255];
const ACCENT = [18, 183, 106]; // keyhole green

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

function png(size, pixel) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const [r, g, b, a] = pixel(x, y);
      const i = y * (size * 4 + 1) + 1 + x * 4;
      raw[i] = r;
      raw[i + 1] = g;
      raw[i + 2] = b;
      raw[i + 3] = a;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

// Signed distance helpers in unit space (0..1).
const sdRoundRect = (px, py, cx, cy, hw, hh, r) => {
  const dx = Math.abs(px - cx) - hw + r;
  const dy = Math.abs(py - cy) - hh + r;
  return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - r;
};

/** Padlock shapes, scaled by `s` around the centre (smaller for maskable safe zone). */
function lockColor(u, v, s, aa) {
  const x = 0.5 + (u - 0.5) / s;
  const y = 0.5 + (v - 0.5) / s;
  const e = aa / s;

  // Shackle: ring segment above the body.
  const ring = Math.abs(Math.hypot(x - 0.5, y - 0.42) - 0.17) - 0.045;
  const shackle = y < 0.5 ? ring : Math.max(ring, Math.abs(x - 0.5) - 0.215 > 0 ? 1 : -1, y - 0.56);
  const body = sdRoundRect(x, y, 0.5, 0.64, 0.25, 0.19, 0.05);
  const hole = Math.min(
    Math.hypot(x - 0.5, y - 0.6) - 0.045,
    sdRoundRect(x, y, 0.5, 0.67, 0.018, 0.06, 0.012)
  );

  const cover = (d) => Math.min(Math.max(0.5 - d / e, 0), 1);
  const fg = Math.max(cover(Math.min(body, shackle)), 0);
  const keyhole = cover(hole);
  return { fg, keyhole };
}

/**
 * mask: "rounded" (rounded square), "circle", or "none" (full square).
 * transparent: no background — only the padlock (Android adaptive foreground).
 */
function draw(size, { scale, rounded, mask = rounded ? "rounded" : "none", transparent = false }) {
  const aa = 1.5 / size;
  return png(size, (px, py) => {
    const u = (px + 0.5) / size;
    const v = (py + 0.5) / size;

    let alpha = 1;
    if (mask !== "none") {
      const d =
        mask === "circle"
          ? Math.hypot(u - 0.5, v - 0.5) - 0.5
          : sdRoundRect(u, v, 0.5, 0.5, 0.5, 0.5, 0.22);
      alpha = Math.min(Math.max(0.5 - d / aa, 0), 1);
    }

    const { fg, keyhole } = lockColor(u, v, scale, aa);
    if (transparent) {
      const col = FG.map((c, i) => c + (ACCENT[i] - c) * keyhole);
      return [...col.map(Math.round), Math.round(fg * 255)];
    }

    const base = BG.map((c, i) => c + (FG[i] - c) * fg);
    const col = base.map((c, i) => c + (ACCENT[i] - c) * keyhole * fg);
    return [...col.map(Math.round), Math.round(alpha * 255)];
  });
}

const files = {
  "pwa-192x192.png": draw(192, { scale: 1, rounded: true }),
  "pwa-512x512.png": draw(512, { scale: 1, rounded: true }),
  // Maskable: full-bleed background, lock inside the 80% safe zone.
  "maskable-512x512.png": draw(512, { scale: 0.75, rounded: false }),
  "apple-touch-icon.png": draw(180, { scale: 0.85, rounded: false }),
};

for (const [name, data] of Object.entries(files)) {
  writeFileSync(join(out, name), data);
  console.log("wrote", name, data.length, "bytes");
}

// Android launcher icons (only once the Capacitor project exists).
const androidRes = join(out, "..", "android", "app", "src", "main", "res");
if (existsSync(androidRes)) {
  const densities = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
  for (const [name, f] of Object.entries(densities)) {
    const dir = join(androidRes, `mipmap-${name}`);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "ic_launcher.png"), draw(Math.round(48 * f), { scale: 0.85, mask: "rounded" }));
    writeFileSync(join(dir, "ic_launcher_round.png"), draw(Math.round(48 * f), { scale: 0.8, mask: "circle" }));
    // Adaptive foreground: 108dp canvas, artwork inside the central 66dp.
    writeFileSync(
      join(dir, "ic_launcher_foreground.png"),
      draw(Math.round(108 * f), { scale: 0.55, mask: "none", transparent: true })
    );
  }
  writeFileSync(
    join(androidRes, "values", "ic_launcher_background.xml"),
    `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#101828</color>\n</resources>\n`
  );
  console.log("wrote Android launcher icons");
}

writeFileSync(
  join(out, "favicon.svg"),
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <rect width="64" height="64" rx="14" fill="#101828"/>
  <path d="M21 30v-6a11 11 0 0 1 22 0v6" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round"/>
  <rect x="16" y="29" width="32" height="24" rx="4" fill="#fff"/>
  <circle cx="32" cy="38.5" r="3" fill="#12b76a"/>
  <rect x="30.8" y="39" width="2.4" height="8" rx="1" fill="#12b76a"/>
</svg>
`
);
console.log("wrote favicon.svg");
