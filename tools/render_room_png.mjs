// Renders the room's couch scene to PNGs for emails and Telegram, using the site's own pixel renderer (js/room.js).
//   node tools/render_room_png.mjs        -> img/room-waiting.png, img/room-together.png
// Runs in plain Node: a tiny stand-in canvas (fillRect / getImageData / putImageData) and a minimal PNG encoder.
import { writeFileSync, mkdirSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const W = 320, H = 180;

// ---- a stand-in 2D canvas: just enough for room.js ----
function makeCtx(w, h) {
  const data = new Uint8ClampedArray(w * h * 4);
  let fill = [0, 0, 0];
  return {
    data,
    set fillStyle(c) { const n = parseInt(String(c).slice(1), 16); fill = [(n >> 16) & 255, (n >> 8) & 255, n & 255]; },
    fillRect(x, y, rw, rh) {
      for (let j = Math.max(0, y); j < Math.min(h, y + rh); j++) for (let i = Math.max(0, x); i < Math.min(w, x + rw); i++) {
        const k = (j * w + i) * 4; data[k] = fill[0]; data[k + 1] = fill[1]; data[k + 2] = fill[2]; data[k + 3] = 255;
      }
    },
    getImageData() { return { data: new Uint8ClampedArray(data) }; },
    createImageData(cw, ch) { return { data: new Uint8ClampedArray(cw * ch * 4), width: cw, height: ch }; },
    putImageData(img) { data.set(img.data); },
  };
}
function makeCanvas() {
  const c = { width: W, height: H, style: {}, addEventListener() {}, getBoundingClientRect: () => ({ left: 0, top: 0, width: W, height: H }) };
  c.getContext = () => (c._ctx ||= makeCtx(W, H));
  return c;
}
globalThis.document = { createElement: () => makeCanvas() };
globalThis.requestAnimationFrame = () => 0;

const { Room } = await import(new URL('../js/room.js', import.meta.url));

// ---- minimal PNG encoder (RGB, 8-bit) ----
const CRC = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
const crc32 = buf => { let c = -1; for (const b of buf) c = CRC[(c ^ b) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
function chunk(type, body) {
  const len = Buffer.alloc(4); len.writeUInt32BE(body.length);
  const tb = Buffer.concat([Buffer.from(type), body]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(tb));
  return Buffer.concat([len, tb, crc]);
}
function png(w, h, rgb) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 3 + 1)] = 0; rgb.copy(raw, y * (w * 3 + 1) + 1, y * w * 3, (y + 1) * w * 3); }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

// ---- render a scene, crop to the couch (door to record table), scale up with hard pixels ----
const CROP = { x: 150, y: 50, w: 156, h: 130 }, SCALE = 4;
function render(state, t) {
  const canvas = makeCanvas();
  const room = new Room(canvas);
  room.set(state);
  room.t = t; // a frame where eyes are open, the seat "+" shows and the fire has a nice shape
  room._draw(); room._light();
  const src = canvas.getContext().data;
  const w = CROP.w * SCALE, h = CROP.h * SCALE, rgb = Buffer.alloc(w * h * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const sx = CROP.x + Math.floor(x / SCALE), sy = CROP.y + Math.floor(y / SCALE), k = (sy * W + sx) * 4, o = (y * w + x) * 3;
    rgb[o] = src[k]; rgb[o + 1] = src[k + 1]; rgb[o + 2] = src[k + 2];
  }
  return png(w, h, rgb);
}
// two fixed, friendly looks (the same colours the site gives people)
const builder = { name: 'You', look: { hair: '#b5562b', skin: '#e8b896', shirt: '#5f8a5a', long: false, glasses: true } };
const partner = { name: 'Them', look: { hair: '#3b2418', skin: '#f1cfb0', shirt: '#e8dcc4', long: true, glasses: false } };

mkdirSync(join(root, 'img'), { recursive: true });
const files = {
  'room-waiting.png': render({ builder, partner: null, fire: 'embers', letterWaiting: true, bubble: false }, 5),
  'room-together.png': render({ builder, partner, fire: 'lit', letterWaiting: false, bubble: false }, 7),
};
for (const [name, buf] of Object.entries(files)) {
  writeFileSync(join(root, 'img', name), buf);
  console.log(name, (buf.length / 1024).toFixed(1) + ' KB');
}
