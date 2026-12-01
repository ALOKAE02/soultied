// Soultied pixel room renderer.
// The whole scene is drawn on a 320x180 canvas, then lit with a warm light map
// and an ordered (Bayer) dither so it gets that soft, dotted lamplight look.
// Scaled up with image-rendering: pixelated.

const W = 320, H = 180;

const BAYER = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
].map(r => r.map(v => (v + 0.5) / 16));

const C = {
  ink: '#2b1e1c',
  wall: '#5d6853', wallStripe: '#566049',
  wainscot: '#5e3a28', wainscotD: '#4a2c1e', wainscotL: '#734a33',
  floor: '#5a3a26', floorD: '#472c1c', floorL: '#664330',
  frame: '#e8dcc4', frameD: '#b9a98f',
  sky: '#1f2a52', skyL: '#2c3a6a',
  curtain: '#cfc6b8', curtainD: '#a99f92',
  brick: '#a4452f', brickD: '#7f3424', mortar: '#8a5a48',
  stone: '#e3d1b4', stoneD: '#c7b394',
  wood: '#5e3a24', woodD: '#3f2617', woodL: '#7a4e33',
  couch: '#c7594a', couchD: '#9c4034', couchL: '#d9706b',
  rug: '#dcc8b3', rugD: '#c9b29b', rugPat: '#b8674f', rugBorder: '#8f6b5a',
  paper: '#f4e8d0', red: '#b8433a', green: '#2f5a3a', greenL: '#46704a',
  butter: '#e2b359', lampShade: '#f3e3b5', lampShadeD: '#d8c18a',
  cat: '#d27a3a', catD: '#a85a28',
};

function hexToRgb(h) {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return Math.abs(h);
}

// A sitting character, 14 x 30. Letters map to colours per look.
const SITTER = [
  '....OOOOOO....',
  '...OHHHHHHO...',
  '..OHHHHHHHHO..',
  '..OHHHHHHHHO..',
  '..OHSSSSSSHO..',
  '..OHSESSESHO..',
  '..OSSSSSSSSO..',
  '..OSSRMMRSSO..',
  '...OSSSSSSO...',
  '....OOSSOO....',
  '..OOTTTTTTOO..',
  '.OTTTTTTTTTTO.',
  '.OTTTTTTTTTTO.',
  'OTTtTTTTTTtTTO',
  'OSTtTTTTTTtTSO',
  'OSOtTTTTTTtOSO',
  '.O.OTTTTTTO.O.',
  '...OPPPPPPO...',
  '..OPPPPPPPPO..',
  '..OPPPPPPPPO..',
  '..OPPOOOOPPO..',
  '..OPPO..OPPO..',
  '..OPPO..OPPO..',
  '..OPPO..OPPO..',
  '..OPPO..OPPO..',
  '..OPPO..OPPO..',
  '..OPPO..OPPO..',
  '..OBBO..OBBO..',
  '..OBBO..OBBO..',
  '..OOOO..OOOO..',
];

const HAIR = ['#3b2418', '#6b3a1e', '#b5562b', '#2a2030', '#c99a5b'];
const SKIN = ['#e8b896', '#c98e6a', '#8d5a3b', '#f1cfb0'];
const SHIRT = ['#2f3440', '#e8dcc4', '#5f8a5a', '#3b4a6b', '#8f4b3a'];

export function lookFor(name, role) {
  const h = hash((name || 'you').toLowerCase() + role);
  return {
    hair: HAIR[h % HAIR.length],
    skin: SKIN[(h >> 3) % SKIN.length],
    shirt: SHIRT[(h >> 5) % SHIRT.length],
    long: role === 'partner' ? (h >> 7) % 3 !== 0 : (h >> 7) % 4 === 0,
    glasses: (h >> 9) % 3 === 0,
  };
}

export class Room {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    canvas.width = W; canvas.height = H;
    this.buf = document.createElement('canvas');
    this.buf.width = W; this.buf.height = H;
    this.b = this.buf.getContext('2d', { willReadFrequently: true });
    this.out = this.ctx.createImageData(W, H);
    this.t = 0;
    this.state = {
      builder: null,    // {name, look}
      partner: null,    // {name, look} or null = empty seat
      fire: 'embers',   // 'embers' | 'lit'
      letterWaiting: true,
      bubble: null,     // text bubble over builder: '...'
    };
    this.snow = Array.from({ length: 26 }, (_, i) => ({ x: 21 + Math.random() * 48, y: 10 + Math.random() * 60, s: 0.15 + Math.random() * 0.25 }));
    this.stars = Array.from({ length: 14 }, () => [22 + Math.floor(Math.random() * 46), 11 + Math.floor(Math.random() * 30)]);
    this.hotspots = [];
    this._buildLightMaps();
    this._loop = this._loop.bind(this);
    this.last = 0;
    requestAnimationFrame(this._loop);
    canvas.addEventListener('click', e => this._click(e));
    canvas.addEventListener('mousemove', e => {
      const h = this._hit(e);
      canvas.style.cursor = h ? 'pointer' : 'default';
      canvas.title = h ? h.label : '';
    });
  }

  set(partial) { Object.assign(this.state, partial); }

  onHotspot(fn) { this._onHot = fn; }

  _toCanvas(e) {
    const r = this.canvas.getBoundingClientRect();
    // canvas is drawn with object-fit: cover, so work out the visible crop
    // matches `object-position: 72% 50%` in style.css (keeps the couch in view on phones)
    const scale = Math.max(r.width / W, r.height / H);
    const ox = (r.width - W * scale) * 0.72, oy = (r.height - H * scale) * 0.5;
    return [(e.clientX - r.left - ox) / scale, (e.clientY - r.top - oy) / scale];
  }
  _hit(e) {
    const [x, y] = this._toCanvas(e);
    return this.hotspots.find(h => x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h);
  }
  _click(e) {
    const h = this._hit(e);
    if (h && this._onHot) this._onHot(h.id);
  }

  _buildLightMaps() {
    const amb = new Float32Array(W * H), warm = new Float32Array(W * H), fire = new Float32Array(W * H);
    const lights = [
      // x, y, radius, strength, map — big soft pools, like the live room
      [290, 56, 120, 0.46, warm],  // floor lamp
      [144, 76, 80, 0.38, warm],   // sideboard lamp
      [50, 140, 45, 0.12, warm],   // tree lights
      [232, 104, 175, 0.62, fire], // fireplace (glows warm even on embers)
    ];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x;
      // the middle of the room is lit; the corners and the ceiling fall away into a deep shadow
      const cx = (x - 200) / 210, cy = (y - 135) / 125;
      amb[i] = 0.74 - 0.5 * (cx * cx + cy * cy);
      if (y < 45) amb[i] -= (45 - y) * 0.009;
      amb[i] = Math.max(amb[i], 0.06); // never fully black, and never negative
      // cool moonlight around the window
      const dx = x - 45, dy = y - 42;
      const dm = Math.sqrt(dx * dx + dy * dy);
      if (dm < 60) amb[i] += 0.16 * (1 - dm / 60) ** 2;
      for (const [lx, ly, r, s, map] of lights) {
        const ddx = x - lx, ddy = (y - ly) * 1.15;
        const d = Math.sqrt(ddx * ddx + ddy * ddy);
        if (d < r) map[i] += s * (1 - d / r) ** 1.6;
      }
    }
    this.amb = amb; this.warm = warm; this.fireMap = fire;
  }

  _loop(ts) {
    requestAnimationFrame(this._loop);
    if (ts - this.last < 1000 / 12) return; // 12 fps is plenty for pixel art
    this.last = ts;
    this.t++;
    this._draw();
    this._light();
  }

  // ---------- drawing helpers ----------
  r(x, y, w, h, c) { this.b.fillStyle = c; this.b.fillRect(x | 0, y | 0, w | 0, h | 0); }
  p(x, y, c) { this.b.fillStyle = c; this.b.fillRect(x | 0, y | 0, 1, 1); }
  box(x, y, w, h, fill, edge = C.ink) { this.r(x, y, w, h, edge); this.r(x + 1, y + 1, w - 2, h - 2, fill); }

  _draw() {
    const s = this.state;
    this.hotspots = [];
    this._wall();
    this._window();
    this._pictures();
    this._sideboard();
    this._door();
    this._fireplace(s.fire);
    this._floor();
    this._rug();
    this._floorLamp();
    this._recordTable();
    this._bookshelf();
    this._tree();
    this._couch();
    // seats
    const seat1 = 203, seat2 = 247;
    if (s.builder) this._sitter(seat1, 114, s.builder.look, 'builder');
    else this._emptySeat(seat1, 'seat-builder');
    if (s.partner) this._sitter(seat2, 114, s.partner.look, 'partner');
    else this._emptySeat(seat2, 'seat-partner');
    if (s.bubble && s.builder) this._bubble(seat1 + 2, 104);
    this._cat();
    this._coffeeTable(s.letterWaiting);
    this._stack();
  }

  _wall() {
    this.r(0, 0, W, 94, C.wall);
    for (let x = 0; x < W; x += 6) this.r(x, 0, 2, 94, C.wallStripe);
    // wainscot
    this.r(0, 92, W, 30, C.wainscot);
    this.r(0, 92, W, 2, C.wainscotL);
    this.r(0, 94, W, 1, C.wainscotD);
    for (let x = 4; x < W; x += 30) {
      this.r(x, 98, 24, 1, C.wainscotD);
      this.r(x, 98, 1, 19, C.wainscotD);
      this.r(x + 1, 116, 24, 1, C.wainscotL);
      this.r(x + 24, 99, 1, 18, C.wainscotL);
    }
  }

  _window() {
    // rod + curtains
    this.r(7, 2, 78, 2, '#8a6a4a');
    this.r(21, 9, 49, 67, C.frame);
    // sky with a soft gradient
    for (let y = 11; y < 74; y++) this.r(23, y, 45, 1, y < 40 ? C.sky : C.skyL);
    for (const [x, y] of this.stars) if ((this.t + x) % 30 > 3) this.p(x, y, '#cfd7f2');
    // moon
    for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) if (x * x + y * y <= 17) this.p(58 + x, 21 + y, '#f1e6b8');
    // snowy hills
    for (let x = 23; x < 68; x++) {
      const h = 64 + Math.round(3 * Math.sin(x / 6)) ;
      this.r(x, h, 1, 74 - h, '#e9eef7');
    }
    // a little cat silhouette on the hill
    this.r(52, 59, 5, 4, '#3a3550'); this.p(52, 58, '#3a3550'); this.p(56, 58, '#3a3550');
    this.p(53, 60, '#e2b359'); this.p(55, 60, '#e2b359');
    // falling snow
    for (const f of this.snow) {
      f.y += f.s * 2; f.x += Math.sin((this.t + f.y) / 9) * 0.15;
      if (f.y > 72) { f.y = 11; f.x = 23 + Math.random() * 44; }
      this.p(f.x, f.y, '#ffffff');
    }
    // mullions
    this.r(45, 11, 2, 63, C.frame);
    this.r(23, 40, 45, 2, C.frame);
    this.r(19, 74, 53, 4, C.frame); this.r(19, 77, 53, 1, C.frameD);
    // curtains
    for (const cx of [9, 70]) {
      this.r(cx, 4, 12, 90, C.curtain);
      for (let i = 0; i < 12; i += 4) this.r(cx + i + 1, 4, 1, 90, C.curtainD);
      this.r(cx, 44, 12, 2, '#a84f4b');
    }
  }

  _pictures() {
    // dusk hills above the sideboard
    this.box(108, 4, 38, 26, '#c48a63', '#4a2e1e');
    this.r(110, 6, 34, 8, '#b06a55'); this.r(110, 14, 34, 6, '#c98a6a');
    for (let x = 110; x < 144; x++) { const h = 18 + Math.round(3 * Math.sin(x / 4)); this.r(x, h, 1, 28 - h, '#6a7856'); }
    this.r(110, 25, 34, 3, '#4f5a40');
    // right side frames
    this.box(265, 11, 20, 27, C.paper, '#6b4a2e');
    for (let y = 15; y < 34; y += 3) { this.p(274, y, '#6a7856'); this.p(272, y + 1, '#6a7856'); this.p(276, y + 1, '#6a7856'); }
    this.box(288, 19, 22, 19, '#f1e0c4', '#6b4a2e');
    this.r(292, 30, 14, 3, '#e2b359'); this.r(295, 28, 8, 2, '#e2b359'); this.r(290, 33, 18, 3, '#b8674f');
  }

  _sideboard() {
    this.box(100, 95, 56, 27, C.wood, C.woodD);
    this.r(101, 96, 54, 2, C.woodL);
    this.r(104, 101, 22, 18, C.woodD); this.r(105, 102, 20, 16, C.wood);
    this.r(130, 101, 22, 18, C.woodD); this.r(131, 102, 20, 16, C.wood);
    this.p(124, 110, C.butter); this.p(132, 110, C.butter);
    // books + plant
    this.r(106, 89, 14, 2, '#3b4a6b'); this.r(107, 87, 12, 2, '#8f4b3a'); this.r(106, 91, 15, 4, '#5f8a5a');
    this.r(124, 88, 4, 7, '#e8dcc4'); this.p(125, 86, C.greenL); this.p(127, 85, C.greenL); this.p(126, 84, C.greenL);
    // table lamp
    this.r(143, 82, 2, 13, '#c99a5b'); this.r(139, 93, 10, 2, '#c99a5b');
    this.r(138, 73, 12, 9, C.lampShade); this.r(138, 81, 12, 1, C.lampShadeD); this.r(139, 72, 10, 1, C.lampShade);
    this.hotspots.push({ id: 'lamp', label: 'Watch together', x: 136, y: 70, w: 16, h: 26 });
  }

  _door() {
    const x = 159, y = 58, w = 27, h = 64;
    this.r(x - 1, y + 3, w + 2, h - 3, C.ink);
    this.r(x + 3, y, w - 6, 4, C.ink);
    this.r(x, y + 4, w, h - 4, '#2a1f22');
    this.r(x + 4, y + 1, w - 8, 4, '#2a1f22');
    this.r(x + 4, y + 14, 8, 20, '#33262a'); this.r(x + 15, y + 14, 8, 20, '#33262a');
    this.r(x + 4, y + 38, 8, 20, '#33262a'); this.r(x + 15, y + 38, 8, 20, '#33262a');
    this.p(x + 22, y + 34, C.butter);
    // purple glow under the dark door
    this.r(x + 1, y + h - 1, w - 2, 1, (this.t % 24 < 12) ? '#8f7ae0' : '#6f5ac0');
    // wreath
    const wx = x + 13, wy = y + 14;
    for (let a = 0; a < 16; a++) {
      const ang = a / 16 * Math.PI * 2;
      this.r(wx + Math.cos(ang) * 5 - 1, wy + Math.sin(ang) * 5 - 1, 3, 3, a % 3 ? C.green : C.greenL);
    }
    this.r(wx - 2, wy + 4, 4, 3, C.red);
    this.p(wx + 3, wy - 3, C.red); this.p(wx - 4, wy + 1, C.red);
  }

  _fireplace(fire) {
    // chimney breast
    this.r(204, 0, 57, 54, C.brick);
    for (let y = 0; y < 54; y += 4) {
      this.r(204, y, 57, 1, C.mortar);
      for (let x = 204 + ((y / 4) % 2) * 4; x < 261; x += 8) this.r(x, y, 1, 4, C.mortar);
    }
    // heart picture
    this.box(216, 13, 31, 24, C.paper, '#6b4a2e');
    const heart = ['.XX.XX.', 'XXXXXXX', 'XXXXXXX', '.XXXXX.', '..XXX..', '...X...'];
    heart.forEach((row, j) => [...row].forEach((ch, i) => { if (ch === 'X') this.p(228 + i, 21 + j, C.red); }));
    this.box(205, 33, 12, 12, '#cdbd9f', '#4a2e1e');
    this.r(207, 36, 3, 3, '#8f4b3a'); this.r(211, 37, 4, 4, '#5f8a5a');
    // candles + mini tree
    this.r(249, 41, 2, 6, C.paper); this.r(253, 38, 2, 9, C.paper);
    this.p(249, 40, this.t % 6 < 3 ? C.butter : '#f0c070'); this.p(253, 37, this.t % 6 < 3 ? '#f0c070' : C.butter);
    this.r(257, 43, 3, 4, C.greenL); this.p(258, 41, C.greenL); this.p(258, 42, C.greenL);
    // mantel
    this.r(199, 47, 67, 6, C.woodD); this.r(199, 47, 67, 2, C.woodL);
    // fairy lights
    for (let x = 202; x < 264; x += 4) {
      const y = 54 + Math.round(Math.sin(x / 5));
      const cols = ['#e2b359', '#d9706b', '#7fb0d9', '#8ac07a'];
      this.p(x, y, cols[(x / 4 + (this.t >> 2)) % 4 | 0]);
    }
    // stockings
    this.r(210, 53, 5, 9, C.red); this.r(208, 60, 7, 4, C.red); this.r(210, 53, 5, 2, C.paper);
    this.r(250, 53, 5, 9, '#3f7a4a'); this.r(248, 60, 7, 4, '#3f7a4a'); this.r(250, 53, 5, 2, C.paper);
    // stone surround
    this.r(207, 55, 51, 63, C.stone);
    for (let y = 58; y < 118; y += 6) this.r(207, y, 51, 1, C.stoneD);
    for (let y = 58; y < 118; y += 12) { this.r(214, y, 1, 6, C.stoneD); this.r(250, y + 6, 1, 6, C.stoneD); }
    // firebox
    const fx = 218, fy = 72, fw = 30, fh = 46;
    this.r(fx, fy + 6, fw, fh - 6, '#1a1214');
    this.r(fx + 3, fy + 2, fw - 6, 4, '#1a1214');
    this.r(fx + 7, fy, fw - 14, 2, '#1a1214');
    for (let y = fy + 10; y < fy + fh; y += 5) this.r(fx + 2, y, fw - 4, 1, '#2a1c1a');
    // logs
    this.r(fx + 5, fy + fh - 6, 20, 3, '#5e3a24'); this.r(fx + 8, fy + fh - 9, 15, 3, '#4a2e1e');
    if (fire === 'lit') {
      const cols = ['#e05a2a', '#f08a2a', '#f6c04a', '#fff0b0'];
      for (let i = 0; i < 18; i++) {
        const x = fx + 6 + i;
        const n = Math.sin(i * 1.7 + this.t * 0.9) + Math.sin(i * 0.6 - this.t * 1.3);
        const hgt = Math.max(4, 16 + n * 5 - Math.abs(i - 9) * 1.2);
        for (let k = 0; k < 4; k++) {
          const hh = hgt * (1 - k * 0.24);
          this.r(x, fy + fh - 8 - hh, 1, hh, cols[k]);
        }
      }
      if (this.t % 3 === 0) this.p(fx + 8 + (this.t * 7) % 14, fy + 10 + (this.t % 9), '#f6c04a');
    } else {
      // embers only
      for (let i = 0; i < 14; i++) {
        const glow = (Math.sin(i * 2.1 + this.t * 0.5) + 1) / 2;
        this.p(fx + 8 + i, fy + fh - 9 - (i % 3), glow > 0.6 ? '#f08a2a' : '#a8402a');
      }
    }
    // hearth
    this.r(203, 117, 59, 6, '#cdbd9f'); this.r(203, 117, 59, 1, '#e9dcc3');
    this.hotspots.push({ id: 'fire', label: "Today's letter", x: 207, y: 55, w: 51, h: 63 });
  }

  _floor() {
    this.r(0, 122, W, 58, C.floor);
    for (let y = 122, row = 0; y < H; y += 6, row++) {
      this.r(0, y, W, 1, C.floorD);
      for (let x = (row % 3) * 17; x < W; x += 52) this.r(x, y, 1, 6, C.floorD);
      this.r(0, y + 1, W, 1, C.floorL);
    }
  }

  _rug() {
    const x0 = 96, y0 = 146, x1 = 304;
    this.r(x0, y0, x1 - x0, H - y0, C.rugBorder);
    this.r(x0 + 2, y0 + 2, x1 - x0 - 4, H - y0, C.rug);
    for (let y = y0 + 6; y < H; y += 8) for (let x = x0 + 8 + ((y / 8) % 2) * 6; x < x1 - 6; x += 12) {
      this.p(x, y - 1, C.rugPat); this.p(x - 1, y, C.rugPat); this.p(x + 1, y, C.rugPat); this.p(x, y + 1, C.rugPat);
      this.p(x, y, C.rugD);
    }
  }

  _floorLamp() {
    this.r(289, 64, 2, 82, '#c99a5b');
    this.r(284, 145, 12, 3, '#8a6a4a');
    this.r(281, 46, 18, 2, C.lampShade); this.r(280, 48, 20, 8, C.lampShade); this.r(279, 56, 22, 8, C.lampShade);
    this.r(279, 63, 22, 1, C.lampShadeD);
    for (let x = 282; x < 300; x += 3) this.p(x, 52, C.lampShadeD);
  }

  _recordTable() {
    this.box(281, 117, 18, 4, C.woodL, C.woodD);
    this.r(283, 121, 2, 22, C.woodD); this.r(295, 121, 2, 22, C.woodD);
    this.r(282, 132, 16, 2, C.woodD);
    this.r(283, 112, 14, 5, '#3a2a26');
    this.r(286, 112, 7, 2, '#1a1214');
    this.p(289, 113, C.red);
    for (let x = 284; x < 296; x += 2) this.r(x, 134, 1, 8, ['#b8433a', '#3b4a6b', '#e2b359', '#5f8a5a'][x % 4]);
  }

  _bookshelf() {
    this.r(307, 50, 13, 104, C.woodD);
    for (let y = 54; y < 150; y += 24) {
      this.r(308, y, 12, 20, '#3f2617');
      for (let x = 309; x < 320; x += 2) {
        const c = ['#b8433a', '#e2b359', '#3b4a6b', '#5f8a5a', '#e8dcc4', '#8f4b3a'][(x + y) % 6];
        const h = 14 + ((x * y) % 5);
        this.r(x, y + 20 - h, 2, h, c);
      }
      this.r(307, y + 20, 13, 2, C.woodL);
    }
  }

  _tree() {
    const cx = 50;
    const layers = [[104, 4], [110, 7], [116, 10], [123, 13], [131, 16], [139, 18]];
    for (const [y, half] of layers) {
      for (let k = 0; k < 8; k++) {
        const hw = Math.round(half * (k + 1) / 8);
        this.r(cx - hw, y + k, hw * 2, 1, k % 3 === 0 ? C.greenL : C.green);
      }
    }
    // star
    this.r(cx - 1, 99, 2, 4, C.butter); this.r(cx - 2, 100, 4, 2, C.butter);
    // ornaments
    const orn = [[46, 112], [54, 118], [42, 124], [57, 129], [48, 134], [38, 140], [61, 142], [52, 144]];
    orn.forEach(([x, y], i) => this.p(x, y, ['#d9706b', '#e2b359', '#7fb0d9', '#f4e8d0'][(i + (this.t >> 3)) % 4]));
    // pot + presents
    this.box(40, 147, 20, 13, '#8f2f28', C.ink); this.r(49, 148, 2, 11, C.butter); this.r(41, 152, 18, 2, C.butter);
    this.box(64, 152, 10, 8, '#3f7a4a', C.ink); this.r(68, 153, 2, 6, C.paper);
  }

  _couch() {
    const x = 188, y = 118, w = 88;
    // back
    this.box(x + 4, y, w - 8, 16, C.couch);
    this.r(x + 5, y + 1, w - 10, 2, C.couchL);
    this.r(x + w / 2, y + 2, 1, 13, C.couchD);
    // arms
    this.box(x, y + 8, 9, 24, C.couch); this.r(x + 1, y + 9, 7, 2, C.couchL);
    this.box(x + w - 9, y + 8, 9, 24, C.couch); this.r(x + w - 8, y + 9, 7, 2, C.couchL);
    // seat
    this.box(x + 8, y + 15, w - 16, 11, C.couch);
    this.r(x + 9, y + 16, w - 18, 2, C.couchL);
    this.r(x + w / 2, y + 16, 1, 9, C.couchD);
    // base + legs
    this.r(x + 1, y + 26, w - 2, 6, C.couchD);
    this.r(x + 3, y + 32, 3, 3, C.woodD); this.r(x + w - 6, y + 32, 3, 3, C.woodD);
    // cushions
    this.box(x + 7, y + 6, 9, 10, '#d9a04a', C.ink);
    this.box(x + w - 17, y + 5, 11, 12, '#e8dcc4', C.ink);
    for (let i = 0; i < 9; i += 2) this.p(x + w - 15 + i, y + 9 + (i % 3), '#b8674f');
    // throw blanket
    this.r(x + w - 4, y + 12, 8, 20, '#6a7856');
    for (let yy = y + 12; yy < y + 32; yy += 3) this.r(x + w - 4, yy, 8, 1, '#8a9a72');
  }

  _sitter(x, y, look, role) {
    const blink = (this.t + (role === 'partner' ? 17 : 0)) % 40 === 0;
    const map = {
      O: C.ink, H: look.hair, S: look.skin, E: blink ? look.skin : '#2b1e1c',
      M: '#9c4034', R: '#e8a090', T: look.shirt, t: shade(look.shirt), P: '#2e3a55', B: '#3a2a26',
    };
    SITTER.forEach((row, j) => {
      [...row].forEach((ch, i) => {
        if (ch === '.') {
          if (look.long && j >= 3 && j <= 11 && (i === 1 || i === 12)) this.p(x + i, y + j, look.hair);
          return;
        }
        let c = map[ch];
        if (look.long && ch === 'O' && j >= 3 && j <= 10 && (i === 2 || i === 11)) c = look.hair;
        this.p(x + i, y + j, c);
      });
    });
    if (look.glasses) {
      this.r(x + 4, y + 5, 3, 1, '#2b1e1c'); this.r(x + 7, y + 5, 3, 1, '#2b1e1c');
    }
    // gentle breathing bob
    if (this.t % 24 < 12) this.r(x + 3, y + 10, 8, 1, shade(look.shirt));
    this.hotspots.push({ id: role, label: role === 'partner' ? 'Your person' : 'You', x, y, w: 14, h: 30 });
  }

  _emptySeat(x, id) {
    // a dotted outline of where someone will sit, with a blinking plus
    const on = this.t % 16 < 11;
    const col = '#f4e8d0';
    for (let i = 0; i < 16; i += 2) { this.p(x - 1 + i, 114, col); this.p(x - 1 + i, 142, col); }
    for (let j = 0; j < 28; j += 2) { this.p(x - 1, 114 + j, col); this.p(x + 15, 114 + j, col); }
    if (on) {
      this.r(x + 3, 120, 9, 9, C.red);
      this.r(x + 7, 121, 1, 7, col); this.r(x + 4, 124, 7, 1, col);
    }
    this.hotspots.push({ id, label: 'Save a seat for your person', x: x - 2, y: 112, w: 19, h: 32 });
  }

  _bubble(x, y) {
    this.box(x, y, 12, 8, C.paper);
    const dots = (this.t >> 2) % 4;
    for (let i = 0; i < 3; i++) if (i < dots) this.p(x + 3 + i * 3, y + 4, C.ink);
  }

  _cat() {
    const x = 186, y = 156;
    this.r(x - 2, y + 6, 26, 3, '#6a7856');
    this.box(x + 2, y, 18, 8, C.cat);
    this.r(x + 3, y + 1, 16, 2, '#e09a5a');
    this.box(x - 1, y + 1, 7, 6, C.cat);
    this.p(x, y, C.cat); this.p(x + 4, y, C.cat);
    this.p(x + 1, y + 3, this.t % 50 < 3 ? C.cat : C.ink); this.p(x + 3, y + 3, this.t % 50 < 3 ? C.cat : C.ink);
    for (let i = 4; i < 18; i += 4) this.r(x + 2 + i, y + 1, 1, 3, C.catD);
    this.r(x + 19, y + 5, 5, 2, C.cat);
    this.hotspots.push({ id: 'pet', label: 'Biscuit, your cat', x: x - 2, y, w: 26, h: 9 });
  }

  _coffeeTable(letterWaiting) {
    this.box(206, 166, 56, 6, C.wood, C.woodD);
    this.r(207, 167, 54, 1, C.woodL);
    this.r(209, 172, 3, 8, C.woodD); this.r(256, 172, 3, 8, C.woodD);
    // mugs
    this.box(214, 160, 5, 6, '#cdbd9f'); this.box(250, 160, 5, 6, '#3f5a4a');
    // the letter
    const bob = letterWaiting && this.t % 12 < 6 ? -1 : 0;
    this.box(228, 159 + bob, 14, 8, '#fff8ea');
    this.p(232, 161 + bob, C.frameD); this.p(233, 162 + bob, C.frameD); this.p(237, 161 + bob, C.frameD); this.p(236, 162 + bob, C.frameD);
    this.r(234, 162 + bob, 2, 2, C.red);
    if (letterWaiting && this.t % 12 < 6) this.p(243, 156, C.butter);
    this.hotspots.push({ id: 'letter', label: "Open today's letter", x: 226, y: 155, w: 18, h: 13 });
  }

  _stack() {
    // a little stack of games by the couch
    this.box(168, 136, 14, 4, '#3b4a6b'); this.box(169, 140, 13, 4, '#e2b359'); this.box(168, 144, 14, 4, '#8f4b3a');
    this.r(173, 132, 4, 4, C.paper); this.p(174, 133, C.ink);
    this.hotspots.push({ id: 'games', label: 'Games', x: 166, y: 131, w: 18, h: 18 });
  }

  // ---------- lighting + dither ----------
  _light() {
    const src = this.b.getImageData(0, 0, W, H).data;
    const out = this.out.data;
    const lit = this.state.fire === 'lit';
    const flick = lit ? 0.95 + 0.07 * Math.sin(this.t * 1.7) + 0.03 * Math.sin(this.t * 4.3) : 0.62;
    // light comes in a few flat steps; the dotted (ordered-dither) pattern only appears in the thin band
    // where one step fades into the next, instead of covering every pixel
    const step = 0.14, band = 0.32;
    for (let y = 0; y < H; y++) {
      const brow = BAYER[y & 3];
      for (let x = 0; x < W; x++) {
        const i = y * W + x, k = i * 4;
        const warm = this.warm[i] + this.fireMap[i] * flick;
        const f = this.amb[i] + warm;
        const s = f / step, base = Math.floor(s), frac = s - base;
        const threshold = 0.5 + (brow[x & 3] - 0.5) * band;
        const q = (frac >= threshold ? base + 1 : base) * step;
        const wr = f > 0.05 ? Math.min(1, Math.max(0, warm / f)) : 0; // share of warm light, kept in 0..1
        const m = Math.min(Math.max(q, 0.12), 1.18);
        // warm light pushes colours toward orange; the shadows lean cool
        out[k] = Math.min(255, src[k] * m * (1 + 0.24 * wr));
        out[k + 1] = Math.min(255, src[k + 1] * m * (1 + 0.04 * wr));
        out[k + 2] = Math.min(255, src[k + 2] * m * (1 - 0.26 * wr) * (1 + 0.14 * (1 - wr)));
        out[k + 3] = 255;
      }
    }
    this.ctx.putImageData(this.out, 0, 0);
  }
}

function shade(hex) {
  const [r, g, b] = hexToRgb(hex);
  const f = v => Math.max(0, Math.round(v * 0.75)).toString(16).padStart(2, '0');
  return '#' + f(r) + f(g) + f(b);
}
