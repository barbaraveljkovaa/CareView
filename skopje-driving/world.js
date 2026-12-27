'use strict';
// The city: ground, buildings, street furniture, signs, lights and daylight. Flat layers are painted in order
// (no depth writes), so they never flicker. Colours are given in sRGB and converted once, in lin().
const lin = h => new THREE.Color(h).convertSRGBToLinear();
const lam = (h, o = {}) => new THREE.MeshLambertMaterial({color: lin(h), ...o});
const rnd = i => { const s = Math.sin(i * 127.1 + 11.7) * 43758.5453; return s - Math.floor(s); };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), mix = (a, b, t) => a + (b - a) * t;
const pairs = f => { const o = []; for (let i = 0; i < f.length; i += 2) o.push([f[i], f[i + 1]]); return o; };
const areaOf = p => { let a = 0; for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; a += p[i][0] * q[1] - q[0] * p[i][1]; } return a / 2; };
const within = (p, x, z) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if (p[i][1] > z !== p[j][1] > z && x < (p[j][0] - p[i][0]) * (z - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) c = !c; return c; };
function canvasTex(w, h, draw, rep) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.anisotropy = 8; t.encoding = THREE.sRGBEncoding; if (rep) t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; }
const FONT = '"Fira Sans Condensed","Arial Narrow",Arial';

class Flat {
  constructor() { this.v = []; }
  tri(ax, az, bx, bz, cx, cz) { // wind so that it faces up
    if ((bz - az) * (cx - ax) - (bx - ax) * (cz - az) < 0) this.v.push(ax, 0, az, cx, 0, cz, bx, 0, bz); else this.v.push(ax, 0, az, bx, 0, bz, cx, 0, cz);
  }
  quad(a, b, c, d) { this.tri(...a, ...b, ...c); this.tri(...a, ...c, ...d); }
  rect(x, z, dx, dz, len, w) { const lx = dx * len / 2, lz = dz * len / 2, sx = -dz * w / 2, sz = dx * w / 2; this.quad([x - lx - sx, z - lz - sz], [x + lx - sx, z + lz - sz], [x + lx + sx, z + lz + sz], [x - lx + sx, z - lz + sz]); }
  disc(x, z, r, n = 14) { for (let i = 0; i < n; i++) { const a = i / n * 6.2832, b = (i + 1) / n * 6.2832; this.tri(x, z, x + Math.cos(a) * r, z + Math.sin(a) * r, x + Math.cos(b) * r, z + Math.sin(b) * r); } }
  ribbon(p, w) { for (let i = 1; i < p.length; i++) { const [ax, az] = p[i - 1], [bx, bz] = p[i], l = Math.hypot(bx - ax, bz - az); if (l > .05) this.rect((ax + bx) / 2, (az + bz) / 2, (bx - ax) / l, (bz - az) / l, l, w); if (i < p.length - 1 || w > 3) this.disc(bx, bz, w / 2); } this.disc(p[0][0], p[0][1], w / 2); }
  poly(f) { const c = pairs(f); for (const t of THREE.ShapeUtils.triangulateShape(c.map(p => new THREE.Vector2(p[0], p[1])), [])) this.tri(...c[t[0]], ...c[t[1]], ...c[t[2]]); }
  geo(uv) {
    const g = new THREE.BufferGeometry(), V = this.v; g.setAttribute('position', new THREE.Float32BufferAttribute(V, 3));
    const n = new Float32Array(V.length), u = new Float32Array(V.length / 3 * 2); for (let i = 0; i < V.length / 3; i++) { n[i * 3 + 1] = 1; u[i * 2] = V[i * 3] / uv; u[i * 2 + 1] = V[i * 3 + 2] / uv; }
    g.setAttribute('normal', new THREE.BufferAttribute(n, 3)); g.setAttribute('uv', new THREE.BufferAttribute(u, 2)); return g;
  }
  mesh(color, order, map, uv = 6) { const m = new THREE.Mesh(this.geo(uv), lam(color, {depthWrite: false, map: map || null})); m.renderOrder = order; m.receiveShadow = true; m.frustumCulled = false; return m; }
}

// Upright textured boards, merged by material: signs, shop names, traffic light lamps
class Boards {
  constructor() { this.m = new Map(); }
  add(mat, x, y, z, nx, nz, w, h, uv = [0, 0, 1, 1]) { // (nx,nz) is where the board faces
    if (!this.m.has(mat)) this.m.set(mat, {p: [], n: [], u: []}); const o = this.m.get(mat), sx = nz * w / 2, sz = -nx * w / 2, q = [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]];
    for (const [a, b] of q) { o.p.push(x + sx * a, y + b * h / 2, z + sz * a); o.n.push(nx, 0, nz); o.u.push(a < 0 ? uv[0] : uv[2], b < 0 ? uv[1] : uv[3]); }
  }
  into(scene) { for (const [mat, o] of this.m) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(o.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(o.n, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(o.u, 2)); const m = new THREE.Mesh(g, mat); m.frustumCulled = false; scene.add(m); } }
}
// Written boards share a few large pictures, so hundreds of real names cost only a few draws
class Names {
  constructor(boards) { this.b = boards; this.pages = []; this.at = new Map(); }
  page() { const c = document.createElement('canvas'), k = matchMedia('(pointer:coarse)').matches ? .5 : 1; c.width = c.height = 2048 * k; c.getContext('2d').scale(k, k); const t = new THREE.CanvasTexture(c); t.anisotropy = 8; t.encoding = THREE.sRGBEncoding; const p = {c: c.getContext('2d'), t, x: 0, y: 0, m: new THREE.MeshLambertMaterial({map: t, emissiveMap: t, emissive: 0xffffff, emissiveIntensity: .1})}; this.pages.push(p); return p; }
  cell(text, bg, fg) {
    const k = bg + text; if (this.at.has(k)) return this.at.get(k); let p = this.pages[this.pages.length - 1] || this.page(); const font = `700 42px ${FONT}`; p.c.font = font; const w = Math.min(700, Math.ceil(p.c.measureText(text).width) + 28);
    if (p.x + w > 2048) { p.x = 0; p.y += 64; } if (p.y + 64 > 2048) { p = this.page(); p.c.font = font; } const c = p.c, x = p.x, y = p.y; c.fillStyle = bg; c.fillRect(x, y, w, 64); c.strokeStyle = fg; c.globalAlpha = .55; c.lineWidth = 2; c.strokeRect(x + 5, y + 5, w - 10, 54); c.globalAlpha = 1; c.fillStyle = fg; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(text, x + w / 2, y + 34, w - 20); p.x += w + 2;
    const q = {m: p.m, uv: [(x + 1) / 2048, 1 - (y + 63) / 2048, (x + w - 1) / 2048, 1 - (y + 1) / 2048], r: w / 64}; this.at.set(k, q); return q;
  }
  put(text, bg, fg, x, y, z, nx, nz, h, max = 99) { const q = this.cell(text, bg, fg), w = Math.min(max, h * q.r); this.b.add(q.m, x, y, z, nx, nz, w, w / q.r, q.uv); return w; }
}
// Many copies of one shape, split into 160 m blocks so that far or hidden blocks cost nothing.
// items: [x, y, z, angle, sx, sy, sz, colour?]; far is how many metres away they still show
const BLOCKS = [];
function copies(scene, geo, mat, items, shadow = true, far = 420) {
  const cells = new Map(), o = new THREE.Object3D(); for (const q of items) { const k = Math.floor(q[0] / 160) + ',' + Math.floor(q[2] / 160); if (!cells.has(k)) cells.set(k, []); cells.get(k).push(q); }
  for (const [k, list] of cells) {
    const [cx, cz] = k.split(',').map(v => (+v + .5) * 160), g = new THREE.BufferGeometry(); g.index = geo.index; Object.assign(g.attributes, geo.attributes); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(cx, 4, cz), 128);
    const m = new THREE.InstancedMesh(g, mat, list.length); list.forEach(([x, y, z, a = 0, sx = 1, sy = 1, sz = 1, c], i) => { o.position.set(x, y, z); o.rotation.y = a; o.scale.set(sx, sy, sz); o.updateMatrix(); m.setMatrixAt(i, o.matrix); if (c) m.setColorAt(i, c); });
    m.castShadow = shadow; m.userData = {cx, cz, far, on: true}; BLOCKS.push(m); scene.add(m);
  }
}
// Joins shapes into one, each with its own colour baked into the vertices
function fuse(list) {
  const p = [], n = [], c = [];
  for (let [g, col, x = 0, y = 0, z = 0, ry = 0] of list) { g = g.index ? g.toNonIndexed() : g.clone(); if (ry) g.rotateY(ry); g.translate(x, y, z); const k = lin(col); p.push(...g.attributes.position.array); n.push(...g.attributes.normal.array); for (let i = 0; i < g.attributes.position.count; i++) c.push(k.r, k.g, k.b); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); return g;
}

const noise = (base, amp, grid) => canvasTex(256, 256, (c, w) => {
  const d = c.createImageData(w, w); for (let i = 0; i < w * w; i++) { const v = base + (rnd(i) - .5) * amp + (rnd((i >> 4) + (i >> 12) * 91) - .5) * amp * .35; d.data.set([v, v, v, 255], i * 4); } c.putImageData(d, 0, 0);
  if (grid === 'tile') { c.strokeStyle = '#0002'; c.lineWidth = 2; for (let i = 0; i <= 256; i += 32) { c.beginPath(); c.moveTo(i, 0); c.lineTo(i, 256); c.moveTo(0, i); c.lineTo(256, i); c.stroke(); } }
  if (grid === 'road') { c.strokeStyle = '#0002'; c.lineWidth = 1.2; for (let k = 0; k < 3; k++) { c.beginPath(); let x = rnd(k) * 256, y = 0; c.moveTo(x, y); while (y < 256) c.lineTo(x += (rnd(x + y) - .5) * 22, y += 12); c.stroke(); } c.fillStyle = '#0001'; c.fillRect(40, 60, 70, 46); }
}, true);

// Facades: 4 x 4 windows per picture, with a second picture of which windows are lit at night
function facade(style) {
  const T = 128, glow = document.createElement('canvas'); glow.width = glow.height = 512; const e = glow.getContext('2d'); e.fillStyle = '#000'; e.fillRect(0, 0, 512, 512);
  const tex = canvasTex(512, 512, c => {
    c.fillStyle = '#fff'; c.fillRect(0, 0, 512, 512); for (let i = 0; i < 260; i++) { c.fillStyle = `rgba(90,80,65,${rnd(i) * .05})`; c.fillRect(rnd(i + .1) * 512, rnd(i + .2) * 512, 4 + rnd(i + .3) * 40, 20 + rnd(i + .4) * 90); }
    for (let i = 0; i < 16; i++) {
      const x = i % 4 * T, y = (i >> 2) * T, k = i + style * 40, lit = rnd(k + .9) < .42;
      const [wx, wy, ww, wh] = style === 2 ? [4, 24, 120, 74] : style === 1 && i % 4 < 2 ? [26, 20, 78, 98] : [32, 28, 64, 68];
      c.fillStyle = style === 2 ? '#8d969c' : '#eceae4'; c.fillRect(x + wx - 5, y + wy - 5, ww + 10, wh + 10); c.fillStyle = '#0003'; c.fillRect(x + wx - 5, y + wy + wh + 5, ww + 10, 3);
      const g = c.createLinearGradient(x, y + wy, x + ww * .5, y + wy + wh); g.addColorStop(0, '#a9c0cc'); g.addColorStop(.5, '#6b8290'); g.addColorStop(1, '#3f515d'); c.fillStyle = g; c.fillRect(x + wx, y + wy, ww, wh);
      if (rnd(k) < .5) { c.fillStyle = '#e9e2d3b0'; c.fillRect(x + wx, y + wy, ww * .28, wh); c.fillRect(x + wx + ww * .74, y + wy, ww * .26, wh); }
      if (style < 2 && rnd(k + .3) < .4) { const h = wh * (.25 + rnd(k + .4) * .6); c.fillStyle = ['#d8d4c8', '#b9a98a', '#8d8f8c'][k % 3]; c.fillRect(x + wx, y + wy, ww, h); c.fillStyle = '#0001'; for (let q = 0; q < h; q += 5) c.fillRect(x + wx, y + wy + q, ww, 1); }
      e.fillStyle = lit ? ['#ffcf87', '#ffe0ab', '#e8edff', '#ffbd6b'][k % 4] : '#05070a'; e.fillRect(x + wx, y + wy, ww, wh);
      c.fillStyle = '#f2f0ea'; c.fillRect(x + wx + ww / 2 - 2, y + wy, 4, wh); e.fillStyle = '#000'; e.fillRect(x + wx + ww / 2 - 2, y + wy, 4, wh);
      if (style === 1 && i % 4 < 2) { c.fillStyle = '#c9c3b6'; c.fillRect(x + 6, y + 78, 118, 42); c.fillStyle = '#0002'; for (let q = 10; q < 120; q += 9) c.fillRect(x + q, y + 82, 3, 34); c.fillStyle = '#0004'; c.fillRect(x + 6, y + 120, 118, 6); e.fillStyle = '#000'; e.fillRect(x, y + 78, 128, 50); if (rnd(k + .6) < .5) { c.fillStyle = ['#a33', '#36a', '#eee', '#c93'][k % 4]; c.fillRect(x + 20, y + 74, 26, 18); } }
      else if (style < 2 && rnd(k + .7) < .3) { c.fillStyle = '#c5cacb'; c.fillRect(x + 98, y + 88, 24, 18); c.strokeStyle = '#9aa'; c.lineWidth = 2; c.beginPath(); c.arc(x + 108, y + 97, 6, 0, 7); c.stroke(); }
    }
  }, true);
  const em = new THREE.CanvasTexture(glow); em.wrapS = em.wrapT = THREE.RepeatWrapping; em.encoding = THREE.sRGBEncoding; return new THREE.MeshLambertMaterial({map: tex, emissiveMap: em, emissive: 0xffffff, emissiveIntensity: 0, vertexColors: true});
}
function shopfront() {
  const g2 = document.createElement('canvas'); g2.width = 1024; g2.height = 128; const e = g2.getContext('2d'); e.fillStyle = '#000'; e.fillRect(0, 0, 1024, 128);
  const tex = canvasTex(1024, 128, c => { c.fillStyle = '#b9b2a6'; c.fillRect(0, 0, 1024, 128); for (let i = 0; i < 8; i++) { const x = i * 128, door = i % 3 === 1; c.fillStyle = ['#3a4046', '#6b4a35', '#e9e6df'][i % 3]; c.fillRect(x + 4, 26, 120, 102); const g = c.createLinearGradient(x, 30, x + 90, 128); g.addColorStop(0, '#a9bcc6'); g.addColorStop(1, '#3b4d59'); c.fillStyle = g; c.fillRect(x + (door ? 36 : 10), 32, door ? 56 : 108, door ? 96 : 78); if (!door) for (let k = 0; k < 6; k++) { c.fillStyle = ['#c94', '#a44', '#ddd', '#486', '#46a'][(i + k) % 5] + 'b'; c.fillRect(x + 14 + k * 17, 88 - rnd(i * 9 + k) * 20, 13, 22); } e.fillStyle = i % 4 ? '#ffe3b0' : '#dfeaff'; e.fillRect(x + (door ? 36 : 10), 32, door ? 56 : 108, door ? 96 : 78); c.fillStyle = ['#8c2f2b', '#2d5a49', '#c9a24b', '#34496b'][i % 4]; c.fillRect(x, 8, 128, 16); } }, true);
  const em = new THREE.CanvasTexture(g2); em.wrapS = THREE.RepeatWrapping; em.encoding = THREE.sRGBEncoding; return new THREE.MeshLambertMaterial({map: tex, emissiveMap: em, emissive: 0xffffff, emissiveIntensity: 0});
}

class World {
  constructor(map, st) {
    BLOCKS.length = 0; this.map = map; this.st = st; this.scene = new THREE.Group(); this.hash = new Map(); this.phash = new Map(); this.boards = new Boards(); this.names = new Names(this.boards); this.poles = []; this.backs = []; this.glow = [];
    this.flats(); this.buildings(); this.parked(); this.trees(); this.lampsAndStops(); this.signals(); this.signs(); this.streetNames(); this.statues(); this.vodno();
    copies(this.scene, new THREE.CylinderGeometry(.035, .035, 1, 6), lam(0x8b939a), this.poles); copies(this.scene, new THREE.CircleGeometry(.44, 12), lam(0x858c92), this.backs, false); this.boards.into(this.scene);
  }
  flats() {
    const {map, st, scene} = this, N = st.nodes, L = {};
    for (const k of ['base', 'green', 'paved', 'water', 'path', 'walk', 'curb', 'park', 'road', 'mark']) L[k] = new Flat(); this.greens = [];
    for (const [k, f] of map.areas) { L[k === 'w' ? 'water' : k === 'g' ? 'green' : 'paved'].poly(f); if (k === 'g') this.greens.push(pairs(f)); }
    this.banks = map.areas.some(a => a[0] === 'w' && Math.abs(areaOf(pairs(a[1]))) > 20000);
    for (const [w, f] of map.paths) { if (w < 0) { if (!this.banks) L.water.ribbon(pairs(f), 45); } else L.path.ribbon(pairs(f), w); }
    for (const r of st.roads) {
      const p = r.p.map(i => [N[i].x, N[i].z]), pad = Math.max(...r.pads); if (r.rank > 0) { L.walk.ribbon(p, r.width + 2 * pad + 4.6); L.curb.ribbon(p, r.width + .36); } L.road.ribbon(p, r.width); if (r.rank <= 0) continue;
      const per = perDir(r), lw = r.width / (r.o ? per : per * 2), lines = []; if (!r.o) lines.push([0, per > 1]);
      for (let l = 1; l < per; l++) for (const s of r.o ? [1] : [1, -1]) lines.push([r.o ? -r.width / 2 + l * lw : s * l * lw, false]);
      for (let i = 1, run = 0; i < p.length; i++) {
        const [ax, az] = p[i - 1], [bx, bz] = p[i], len = Math.hypot(bx - ax, bz - az); if (len < .05) continue;
        const dx = (bx - ax) / len, dz = (bz - az) / len, A = N[r.p[i - 1]], B = N[r.p[i]], from = A.main.size > 2 ? A.w / 2 + 5 : 0, to = len - (B.main.size > 2 ? B.w / 2 + 5 : 0);
        for (const [o, solid] of lines) {
          const seg = (a, b) => { a = Math.max(a, from); b = Math.min(b, to); if (b - a > .3) L.mark.rect(ax + dx * (a + b) / 2 - dz * o, az + dz * (a + b) / 2 + dx * o, dx, dz, b - a, .13); };
          if (solid) seg(0, len); else for (let s = -(run % 7); s < len; s += 7) seg(s, s + 3);
        }
        r.pads.forEach((w, k) => { if (w && to - from > 6) { const o = (k ? 1 : -1) * (r.width / 2 + w / 2), m = (from + to) / 2; L.park.rect(ax + dx * m - dz * o, az + dz * m + dx * o, dx, dz, to - from, w); } });
        run += len;
      }
    }
    for (const n of N) if (n.main.size > 2) { L.walk.disc(n.x, n.z, n.w / 2 + 2.6, 20); L.curb.disc(n.x, n.z, n.w / 2 + .7, 20); L.road.disc(n.x, n.z, n.w / 2 + .5, 20); }
    for (const n of N) if (n.f & 2 && n.nb.size) { const e = n.out[0] || n.inn[0], w = e.r.width; for (let o = -w / 2 + .5; o < w / 2; o += 1) L.mark.rect(n.x - e.dz * o, n.z + e.dx * o, e.dx, e.dz, 3, .5); }
    // stop lines, dashed for give way, and lane arrows
    for (const e of st.edges) {
      const k = st.control(e), n = N[e.b], w = e.r.o ? e.r.width : e.r.width / 2, o = e.r.o ? 0 : e.r.width / 4, sg = k === 'sig' || k === 'stop' || n.f & 4;
      if (sg || k === 'yield') { const s = k === 'sig' ? e.sig.back - .6 : n.w / 2 + 1.6, X = n.x - e.dx * s, Z = n.z - e.dz * s; if (sg) L.mark.rect(X - e.dz * o, Z + e.dx * o, e.dx, e.dz, .45, w - .4); else for (let q = -w / 2 + .5; q < w / 2 - .2; q += .9) L.mark.rect(X - e.dz * (o + q), Z + e.dx * (o + q), e.dx, e.dz, .4, .5); }
      if (e.tl && e.len > 16 && (k || n.f & 1)) {
        const T = e.tl.split('|'), lw = w / T.length, s = (e.sig ? e.sig.back : n.w / 2) + 7;
        if (s + 4 < e.len + 6) T.forEach((t, i) => { const off = -w / 2 + lw * (i + .5) + o, P = (f, r) => [n.x - e.dx * (s - f) - e.dz * (off + r), n.z - e.dz * (s - f) + e.dx * (off + r)], R = (f0, r0, f1, r1, W) => { const a = P(f0, r0), b = P(f1, r1), l = Math.hypot(b[0] - a[0], b[1] - a[1]); L.mark.rect((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (b[0] - a[0]) / l, (b[1] - a[1]) / l, l, W); };
          if (!t || t === 'none') return; R(-2.4, 0, .6, 0, .16);
          if (/through/.test(t)) { R(.6, 0, 1.4, 0, .16); L.mark.tri(...P(1.4, -.38), ...P(1.4, .38), ...P(2.5, 0)); }
          for (const [re, d] of [[/left/, -1], [/right/, 1]]) if (re.test(t)) { R(.2, 0, .6, .5 * d, .16); L.mark.tri(...P(.25, .5 * d), ...P(1, .45 * d), ...P(.75, 1.1 * d)); } });
      }
    }
    L.base.rect(0, 0, 1, 0, 9000, 9000); const as = noise(214, 34, 'road'), ti = noise(232, 26, 'tile'), gr = noise(205, 95);
    [['base', 0xb9b09a, gr, 9], ['green', 0x71904c, gr, 5], ['paved', 0xc3b8a4, ti, 5], ['water', 0x4d7f86], ['path', 0xc0b6a4, ti, 5], ['walk', 0xb1aba0, ti, 4.8], ['curb', 0xd9d6cd], ['park', 0x8d8b86, as, 8], ['road', 0x74736f, as, 9], ['mark', 0xeceae0]].forEach(([k, c, t, u], i) => L[k].v.length && scene.add(L[k].mesh(c, i - 20, t, u)));
    const rail = []; for (const r of st.roads) if (r.b) for (let i = 1; i < r.p.length; i++) { const A = N[r.p[i - 1]], B = N[r.p[i]], len = Math.hypot(B.x - A.x, B.z - A.z); if (len < 1 || A.nb.size > 2 || B.nb.size > 2) continue; const dx = (B.x - A.x) / len, dz = (B.z - A.z) / len; for (const s of [1, -1]) { const o = s * (r.width / 2 + 2.3), x = (A.x + B.x) / 2 - dz * o, z = (A.z + B.z) / 2 + dx * o; if (!st.onRoad(x, z, .5)) rail.push([x, .5, z, Math.atan2(dx, dz), .3, 1, len]); } }
    copies(scene, new THREE.BoxGeometry(1, 1, 1), lam(0xd9d2c4), rail);
  }
  buildings() {
    const walls = [facade(0), facade(1), facade(2)], shop = shopfront(), roofM = new THREE.MeshLambertMaterial({vertexColors: true}); this.lit = [...walls, shop];
    const pal = [0xe5d8bf, 0xd6c19d, 0xefe9dc, 0xc7b18f, 0xd2d2cc, 0xdcb890, 0xb8bfc2, 0xe8cfab, 0xc98f6f, 0xdfd9a8].map(lin), tile = lin(0x8b4a36), flat = lin(0x8f8b83);
    const cells = new Map(), shops = this.map.shops || [], sg = new Map(); shops.forEach(s => { const k = Math.floor(s[0] / 60) + ',' + Math.floor(s[1] / 60); if (!sg.has(k)) sg.set(k, []); sg.get(k).push(s); }); this.polys = []; const used = new Set(), taken = new Map();
    const dome = [], drum = [], cross = [], minaret = [], cone = [], F2 = (x, z, nx, nz) => [4, 8, 12, 17].some(d => this.st.onRoad(x + nx * d, z + nz * d, 0));
    this.map.builds.forEach(([h, f, kind = '', no = ''], id) => {
      const p = pairs(f); let a = areaOf(p); if (Math.abs(a) < 12) return; if (a < 0) p.reverse(); a = Math.abs(a);
      if (!h) h = kind === 'g' ? 2.6 : kind === 'c' || kind === 'm' ? 7 : kind === 'h' ? 6.4 : a < 60 ? 3 : a < 180 ? 3.2 * (2 + (rnd(id) * 2 | 0)) : a < 700 ? 3.2 * (3 + (rnd(id) * 3 | 0)) : 3.2 * (3 + (rnd(id) * 2 | 0));
      const cx = p.reduce((s, q) => s + q[0], 0) / p.length, cz = p.reduce((s, q) => s + q[1], 0) / p.length, k = Math.floor(cx / 250) + ',' + Math.floor(cz / 250), holy = kind === 'c' || kind === 'm', style = kind === 'h' ? 0 : kind === 'a' ? 1 : h > 24 ? (rnd(id + .8) < .7 ? 1 : 2) : a > 900 ? (rnd(id + .8) < .5 ? 2 : 0) : rnd(id + .8) < .45 ? 1 : 0;
      if (!cells.has(k)) cells.set(k, [0, 1, 2, 3, 4].map(() => ({p: [], n: [], u: [], c: []}))); const C = cells.get(k), col = holy ? pal[2] : pal[rnd(id + .5) * pal.length | 0], fl = Math.max(1, Math.round(h / 3.2)), v = .86 + rnd(id + .2) * .2;
      const near = []; for (let gx = -1; gx < 2; gx++) for (let gz = -1; gz < 2; gz++) for (const s of sg.get((Math.floor(cx / 60) + gx) + ',' + (Math.floor(cz / 60) + gz)) || []) if (!used.has(s)) near.push(s);
      const mine = near.filter(s => within(p, s[0], s[1]) || p.some((q, i) => { const r = p[(i + 1) % p.length], l2 = (r[0] - q[0]) ** 2 + (r[1] - q[1]) ** 2, t = clamp(((s[0] - q[0]) * (r[0] - q[0]) + (s[1] - q[1]) * (r[1] - q[1])) / (l2 || 1), 0, 1); return Math.hypot(s[0] - q[0] - (r[0] - q[0]) * t, s[1] - q[1] - (r[1] - q[1]) * t) < 4; })); mine.forEach(s => used.add(s));
      const wall = (S, ax, az, bx, bz, y0, y1, u0, u1, v0, v1, nx, nz, c) => { for (const [x, y, z, U, V] of [[ax, y0, az, u0, v0], [ax, y1, az, u0, v1], [bx, y1, bz, u1, v1], [ax, y0, az, u0, v0], [bx, y1, bz, u1, v1], [bx, y0, bz, u1, v0]]) { S.p.push(x, y, z); S.n.push(nx, 0, nz); S.u.push(U, V); const s = y < .01 ? v * .66 : v; S.c.push(c.r * s, c.g * s, c.b * s); } };
      const g = mine.length && fl > 1 && !holy && kind !== 'h' ? 3.6 : 0; const E = [];
      for (let i = 0; i < p.length; i++) {
        const [ax, az] = p[i], [bx, bz] = p[(i + 1) % p.length], len = Math.hypot(bx - ax, bz - az); if (len < .05) continue; const nx = (bz - az) / len, nz = -(bx - ax) / len, u = len < 2 ? 0 : Math.max(1, Math.round(len / 3.1)), o = rnd(id * 3 + i) * 4 | 0; E.push([ax, az, bx, bz, len, nx, nz]);
        if (g) wall(C[3], ax, az, bx, bz, 0, g, o / 8, (o + Math.max(u, .05)) / 8, 0, 1, nx, nz, col);
        wall(C[holy || kind === 'g' ? 4 : style], ax, az, bx, bz, g, h, o / 4, (o + u) / 4, 0, Math.max(1, Math.round((h - g) / 3.2)) / 4, nx, nz, col); if (fl > 2) wall(C[4], ax + nx * .12, az + nz * .12, bx + nx * .12, bz + nz * .12, h - .45, h + .5, 0, 0, 0, 0, nx, nz, col);
      }
      for (const s of mine) { let b = null, bd = 1e9; for (const q of E) { if (q[4] < 3.4) continue; const t = clamp(((s[0] - q[0]) * (q[2] - q[0]) + (s[1] - q[1]) * (q[3] - q[1])) / q[4] ** 2, 1.7 / q[4], 1 - 1.7 / q[4]), x = q[0] + (q[2] - q[0]) * t, z = q[1] + (q[3] - q[1]) * t, d = Math.hypot(s[0] - x, s[1] - z) + (F2(x, z, q[5], q[6]) ? 0 : 7); if (d < bd) { bd = d; b = [x, z, q[5], q[6], q[4]]; } } if (!b || bd > 24) continue; this.nnames = (this.nnames || 0) + 1; const [bg, fg] = Signs.shopColour(s[2]), key = Math.round(b[0] / 3) + ',' + Math.round(b[1] / 3); let y = Math.min(3.25, h - .4), n = taken.get(key) || 0; taken.set(key, n + 1); if (n > 2) continue; this.names.put(s[2], bg, fg, b[0] + b[2] * .16, y + n * .72, b[1] + b[3] * .16, b[2], b[3], .68, Math.max(2.4, b[4] - .4)); }
      if (no) { const q = E.filter(q => q[4] > 2.5).find(q => F2((q[0] + q[2]) / 2, (q[1] + q[3]) / 2, q[5], q[6])); if (q) { const t = .7 / q[4]; this.names.put(no, '#0b4ea2', '#fff', q[0] + (q[2] - q[0]) * t + q[5] * .1, 2.3, q[1] + (q[3] - q[1]) * t + q[6] * .1, q[5], q[6], .36); } }
      if (holy && a > 60 && within(p, cx, cz)) { const R = Math.min(5, Math.sqrt(a) * .24); drum.push([cx, h + 1, cz, 0, R, 2, R]); dome.push([cx, h + 2, cz, 0, R, R * 1.05, R]); if (kind === 'c') cross.push([cx, h + 2 + R * 1.05, cz]); else { const q = E.reduce((a, b) => a[4] > b[4] ? a : b), x = q[0] + q[5] * 1.2, z = q[1] + q[6] * 1.2; minaret.push([x, 12, z]); cone.push([x, 26, z]); } }
      const rc = kind === 'h' || !holy && kind !== 'g' && a < 260 && h < 12 ? tile : flat, pitched = rc === tile && p.length <= 8, S = C[4], put = (A, B, D, n) => { for (const q of [A, B, D]) { S.p.push(...q); S.n.push(...n); S.u.push(0, 0); S.c.push(rc.r * v, rc.g * v, rc.b * v); } };
      if (pitched && within(p, cx, cz)) { const rh = Math.min(2.6, Math.sqrt(a) * .17); for (const [ax, az, bx, bz, , nx, nz] of E) { const d = Math.abs((cx - ax) * nx + (cz - az) * nz) || 1, l = Math.hypot(rh, d); put([ax + nx * .35, h - .1, az + nz * .35], [cx, h + rh, cz], [bx + nx * .35, h - .1, bz + nz * .35], [nx * rh / l, d / l, nz * rh / l]); } }
      else for (const t of THREE.ShapeUtils.triangulateShape(p.map(q => new THREE.Vector2(q[0], q[1])), [])) { let [A, B, D] = t.map(i => p[i]); if ((B[1] - A[1]) * (D[0] - A[0]) - (B[0] - A[0]) * (D[1] - A[1]) < 0) [B, D] = [D, B]; put([A[0], h, A[1]], [B[0], h, B[1]], [D[0], h, D[1]], [0, 1, 0]); }
      this.polys.push(p); const xs = p.map(q => q[0]), zs = p.map(q => q[1]);
      for (let gx = Math.floor(Math.min(...xs) / 30); gx <= Math.floor(Math.max(...xs) / 30); gx++) for (let gz = Math.floor(Math.min(...zs) / 30); gz <= Math.floor(Math.max(...zs) / 30); gz++) { const q = gx + ',' + gz; if (!this.hash.has(q)) this.hash.set(q, []); this.hash.get(q).push(p); }
    });
    const stone = lam(0xe6dfd0), lead = lam(0x6f8584), up = new THREE.SphereGeometry(1, 20, 10, 0, 6.2832, 0, Math.PI / 2), X = fuse([[new THREE.BoxGeometry(.14, 1.9, .14), 0xd9b64a, 0, .95], [new THREE.BoxGeometry(.95, .14, .14), 0xd9b64a, 0, 1.3]]);
    copies(this.scene, new THREE.CylinderGeometry(1, 1, 1, 20), stone, drum); copies(this.scene, up, lead, dome); copies(this.scene, X, new THREE.MeshLambertMaterial({vertexColors: true}), cross); copies(this.scene, new THREE.CylinderGeometry(.75, .95, 24, 12), stone, minaret); copies(this.scene, new THREE.ConeGeometry(1, 5, 12), lead, cone);
    const F = (a, n) => new THREE.Float32BufferAttribute(a, n);
    for (const C of cells.values()) C.forEach((o, i) => { if (!o.p.length) return; const g = new THREE.BufferGeometry(); g.setAttribute('position', F(o.p, 3)); g.setAttribute('normal', F(o.n, 3)); g.setAttribute('uv', F(o.u, 2)); g.setAttribute('color', F(o.c, 3)); const m = new THREE.Mesh(g, [...walls, shop, roofM][i]); m.castShadow = m.receiveShadow = true; this.scene.add(m); });
  }
  hit(x, z) { return (this.hash.get(Math.floor(x / 30) + ',' + Math.floor(z / 30)) || []).some(p => within(p, x, z)); }
  // cars at the kerb, where the map says there is parking
  parked() {
    const {st} = this, N = st.nodes, cross = N.filter(n => n.f & 2 || n.main.size > 2), g = new Map(), key = (x, z) => Math.floor(x / 20) + ',' + Math.floor(z / 20); cross.forEach(n => { const k = key(n.x, n.z); if (!g.has(k)) g.set(k, []); g.get(k).push(n); });
    const clear = (x, z) => { for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) for (const n of g.get((Math.floor(x / 20) + i) + ',' + (Math.floor(z / 20) + j)) || []) if (Math.hypot(n.x - x, n.z - z) < (n.main.size > 2 ? n.w / 2 + 8 : 7.5)) return false; return true; };
    const items = [[], [], []], paint = Models.paint.map(lin); let id = 0; this.nparked = 0;
    for (const s of st.segs) { const e = s.e, r = s.r; if (r.rank <= 0) continue; r.pads.forEach((w, k) => { if (!w) return; const A = N[e.a], sd = (k ? 1 : -1) * e.dir, pr = w < 3, o = sd * (r.width / 2 + (pr ? 1.12 : 2.45)), step = pr ? 5.7 : 2.7;
      for (let t = step / 2; t < e.len - step / 2; t += step) { id++; if (rnd(id) > .8) continue; const x = A.x + e.dx * t - e.dz * o, z = A.z + e.dz * t + e.dx * o; if (!clear(x, z) || st.onRoad(x, z, pr ? .85 : .95) || this.hit(x, z) || this.car(x, z, 2)) continue;
        const fl = rnd(id + .4) < .2 ? Math.PI : 0, a = (pr ? (r.o ? 0 : sd * e.dir > 0 ? 0 : Math.PI) + Math.atan2(e.dx, e.dz) : Math.atan2(-e.dz * sd, e.dx * sd) + fl) + (rnd(id + .6) - .5) * .06; items[id % 3].push([x, 0, z, a, 1, 1, 1, paint[rnd(id + .1) * paint.length | 0]]); this.nparked++; const q = key(x, z); if (!this.phash.has(q)) this.phash.set(q, []); this.phash.get(q).push([x, z, Math.sin(a), Math.cos(a)]); } }); }
    items.forEach((it, i) => { const [p, t] = Models.simple(i); copies(this.scene, p, new THREE.MeshLambertMaterial({color: 0xffffff}), it); copies(this.scene, t, new THREE.MeshLambertMaterial({vertexColors: true}), it.map(q => q.slice(0, 7))); });
  }
  car(x, z, d) { for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) for (const c of this.phash.get((Math.floor(x / 20) + i) + ',' + (Math.floor(z / 20) + j)) || []) if (Math.abs(c[0] - x) < 6 && (Math.hypot(c[0] + c[2] * 1.1 - x, c[1] + c[3] * 1.1 - z) < d || Math.hypot(c[0] - c[2] * 1.1 - x, c[1] - c[3] * 1.1 - z) < d)) return c; return null; }
  trees() {
    const T = [], add = (x, z) => { if (T.length < 2400 && !this.st.onRoad(x, z, 1.4) && !this.hit(x, z) && !this.car(x, z, 1.6)) T.push([x, z]); };
    for (const [x, z] of pairs(this.map.trees)) add(x, z);
    this.greens.forEach((p, gi) => { const xs = p.map(q => q[0]), zs = p.map(q => q[1]), x0 = Math.min(...xs), z0 = Math.min(...zs), w = Math.max(...xs) - x0, d = Math.max(...zs) - z0, n = Math.min(110, w * d / 150); for (let i = 0; i < n; i++) { const x = x0 + rnd(gi * 311 + i) * w, z = z0 + rnd(gi * 97 + i + .37) * d; if (within(p, x, z)) add(x, z); } });
    if (!T.length) return; const crown = new THREE.IcosahedronGeometry(1.9, 2), P = crown.attributes.position; // lumpy, leafy outline
    for (let i = 0; i < P.count; i++) { const x = P.getX(i), y = P.getY(i), z = P.getZ(i), k = 1 + .16 * Math.sin(x * 3.1 + z * 2) * Math.cos(y * 3.4 + x) + .1 * Math.sin(z * 7 + y * 5) * Math.sin(x * 6.3); P.setXYZ(i, x * k, y * k, z * k); } { const n = crown.attributes.normal; for (let i = 0; i < P.count; i++) { const l = Math.hypot(P.getX(i), P.getY(i), P.getZ(i)), r = .75 + .25 * Math.sin(P.getX(i) * 9 + P.getZ(i) * 7) * Math.sin(P.getY(i) * 8); n.setXYZ(i, P.getX(i) / l * r, P.getY(i) / l, P.getZ(i) / l * r); } }
    const c = [], t = []; T.forEach(([x, z], i) => { const s = .8 + rnd(i) * .75, a = rnd(i + .3) * 6; t.push([x, 1.6 * s, z, a, s, s, s]); c.push([x, 4.7 * s, z, a, s, s * 1.3, s, new THREE.Color().setHSL(.2 + rnd(i + .7) * .08, .42, .3 + rnd(i + .1) * .1).convertSRGBToLinear()]); });
    const leaf = noise(205, 100); leaf.repeat.set(4, 4); copies(this.scene, new THREE.CylinderGeometry(.13, .2, 3.2, 6), lam(0x5a4636), t); copies(this.scene, crown, new THREE.MeshLambertMaterial({map: leaf}), c);
  }
  lampsAndStops() {
    const {st} = this, N = st.nodes, post = [], arm = [], head = [], pool = [], done = new Map(), key = (x, z) => Math.floor(x / 26) + ',' + Math.floor(z / 26);
    const free = (x, z) => { for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) for (const q of done.get((Math.floor(x / 26) + i) + ',' + (Math.floor(z / 26) + j)) || []) if (Math.hypot(q[0] - x, q[1] - z) < 21) return false; return true; };
    for (const s of st.segs) { const e = s.e, r = s.r; if (r.rank <= 0) continue; const A = N[e.a]; for (let t = 6; t < e.len - 3; t += 9) for (const sd of r.width > 9 ? [1, -1] : [1]) { const w = r.width / 2 + r.pads[sd * e.dir > 0 ? 1 : 0] + .75, x = A.x + e.dx * t - e.dz * w * sd, z = A.z + e.dz * t + e.dx * w * sd; if (!free(x, z) || st.onRoad(x, z, .4) || this.hit(x, z) || this.car(x, z, 1.3)) continue;
      const k = key(x, z); if (!done.has(k)) done.set(k, []); done.get(k).push([x, z]); const nx = e.dz * sd, nz = -e.dx * sd, a = Math.atan2(nx, nz); post.push([x, 3.9, z]); arm.push([x + nx * .9, 7.8, z + nz * .9, a]); head.push([x + nx * 1.9, 7.72, z + nz * 1.9, a]); pool.push([x + nx * 2.4, .02, z + nz * 2.4]); } }
    const met = lam(0x6f767c); this.lampM = new THREE.MeshBasicMaterial({color: lin(0xcfd3d4)}); copies(this.scene, new THREE.CylinderGeometry(.06, .1, 7.8, 6), met, post); copies(this.scene, new THREE.BoxGeometry(.08, .08, 1.9), met, arm, false); copies(this.scene, new THREE.BoxGeometry(.28, .1, .6), this.lampM, head, false);
    const t = canvasTex(128, 128, c => { const g = c.createRadialGradient(64, 64, 4, 64, 64, 64); g.addColorStop(0, '#ffd9a0'); g.addColorStop(.4, '#8a6a3e'); g.addColorStop(1, '#000'); c.fillStyle = g; c.fillRect(0, 0, 128, 128); }); this.poolM = new THREE.MeshBasicMaterial({map: t, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0}); copies(this.scene, new THREE.PlaneGeometry(24, 24).rotateX(-Math.PI / 2), this.poolM, pool, false, 300); this.pools = BLOCKS.filter(m => m.material === this.poolM); this.nlamps = post.length;
    // bus stops
    this.stops = []; const roof = [], back = [], bench = [];
    for (const [x, z] of this.map.bus || []) { const m = st.near(x, z, 1, 0); if (!m || m.d > 16) continue; const e = m.s.e, sd = m.lat > 0 ? 1 : -1, w = m.s.r.width / 2 + m.s.r.pads[sd * e.dir > 0 ? 1 : 0] + 2.1, X = m.px - e.dz * w * sd, Z = m.pz + e.dx * w * sd, a = Math.atan2(e.dx, e.dz); if (this.hit(X, Z) || st.onRoad(X, Z, .8)) continue; this.stops.push([X, Z, e.dz * sd, -e.dx * sd]); roof.push([X, 2.5, Z, a]); back.push([X - e.dz * sd * .7, 1.3, Z + e.dx * sd * .7, a]); bench.push([X - e.dz * sd * .4, .45, Z + e.dx * sd * .4, a]); const f = m.s.fwd && sd > 0 || !m.s.back ? 1 : -1; this.sign('bus', '', X + e.dx * 2.6 * f, Z + e.dz * 2.6 * f, e.dx * f, e.dz * f, .6, 2.6); }
    copies(this.scene, new THREE.BoxGeometry(1.7, .1, 4), lam(0x3a4650), roof); copies(this.scene, new THREE.BoxGeometry(.05, 2.2, 3.8), lam(0x9fc0cc, {transparent: true, opacity: .45}), back, false); copies(this.scene, new THREE.BoxGeometry(.4, .08, 3), lam(0x8a5d3b), bench);
  }
  signals() {
    this.lamps = new Map(); this.pedLamps = new Map(); const st = this.st, post = [], arm = [], box = [], seen = [], B = this.boards, round = canvasTex(64, 64, c => { c.fillStyle = '#fff'; c.beginPath(); c.arc(32, 32, 30, 0, 7); c.fill(); }), M = () => new THREE.MeshBasicMaterial({map: round, alphaTest: .5, toneMapped: false});
    for (const e of st.edges) if (e.sig) {
      const {c, g, back} = e.sig, n = st.nodes[e.b], k = c.id + '/' + g; if (!this.lamps.has(k)) this.lamps.set(k, {c, g, m: [M(), M(), M()]});
      const m = this.lamps.get(k).m, w = e.r.width / 2, x = n.x - e.dx * (back - 2) - e.dz * (w + 1), z = n.z - e.dz * (back - 2) + e.dx * (w + 1); if (seen.some(s => Math.hypot(s[0] - x, s[1] - z) < 3)) continue; seen.push([x, z]);
      const L = Math.min(5, w + 1), a = Math.atan2(-e.dx, -e.dz), P = d => [x + e.dz * d, z - e.dx * d]; post.push([x, 3, z]); { const [ax, az] = P(L / 2); arm.push([ax, 5.9, az, a, L]); }
      for (const [d, y] of [[0, 2.9], [L, 5.6]]) { const [bx, bz] = P(d); box.push([bx - e.dx * .12, y, bz - e.dz * .12, a]); [2, 1, 0].forEach((q, j) => B.add(m[q], bx - e.dx * .28, y + .37 - j * .37, bz - e.dz * .28, -e.dx, -e.dz, .3, .3)); }
    }
    // little lights for people at lit crossings
    const pb = []; for (const n of st.nodes) if (n.f & 2 && n.nb.size && st.lit(n)) { const c = st.lit(n), e = n.out[0] || n.inn[0], g = st.axis(c, e), k = c.id + '/' + g; if (!this.pedLamps.has(k)) this.pedLamps.set(k, {c, g, m: [M(), M()]}); const m = this.pedLamps.get(k).m, w = e.r.width / 2 + .8; for (const s of [1, -1]) { const x = n.x - e.dz * w * s + e.dx * 2, z = n.z + e.dx * w * s + e.dz * 2, nx = e.dz * s, nz = -e.dx * s; if (st.onRoad(x, z, .2)) continue; this.poles.push([x, 1.4, z, 0, 1.6, 2.8, 1.6]); pb.push([x + nx * .05, 2.4, z + nz * .05, Math.atan2(nx, nz)]); B.add(m[1], x + nx * .18, 2.55, z + nz * .18, nx, nz, .2, .2); B.add(m[0], x + nx * .18, 2.27, z + nz * .18, nx, nz, .2, .2); } }
    const dark = lam(0x1d2125), grey = lam(0x6e757b); copies(this.scene, new THREE.CylinderGeometry(.08, .11, 6, 8), grey, post); copies(this.scene, new THREE.BoxGeometry(1, .12, .12), grey, arm); copies(this.scene, new THREE.BoxGeometry(.42, 1.2, .28), dark, box); copies(this.scene, new THREE.BoxGeometry(.28, .6, .22), dark, pb);
  }
  sign(kind, v, x, z, dx, dz, size = .75, y = 2.45) { this.boards.add(Signs.mat(kind, v), x - dx * .06, y, z - dz * .06, -dx, -dz, size, size); this.poles.push([x, (y + size / 2) / 2, z, 0, 1, y + size / 2, 1]); const s = size * .95; if (kind !== 'cam') this.backs.push([x - dx * .03, y, z - dz * .03, Math.atan2(dx, dz), s, s, 1]); }
  // Every sign the map data calls for, on every street, not only on the route
  signs() {
    const {st} = this, N = st.nodes, edge = (kind, v, e, s, size, y, extra = .9) => { const A = N[e.a], w = e.r.width / 2 + e.pad + extra; for (const t of [0, 3, -3, 6]) { const S = s + t, x = A.x + e.dx * S - e.dz * w, z = A.z + e.dz * S + e.dx * w; if (S > -2 && !st.onRoad(x, z, .25) && !this.hit(x, z)) { this.sign(kind, v, x, z, e.dx, e.dz, size, y); return true; } } return false; };
    const prevs = e => N[e.a].inn.filter(q => q.a !== e.b && q.r.rank > 0), start = e => N[e.a].main.size > 2; let count = 0; const C = v => { if (v) count++; };
    for (const e of st.edges) { if (e.r.rank <= 0) continue; const n = N[e.b], a = N[e.a], k = st.control(e), back = e.len - n.w / 2 - 2;
      if (n.f & 12 && n.main.size < 3 && (!n.d || n.d === e.dir)) C(edge(n.f & 4 ? 'stop' : 'yield', '', e, e.len)); else if (k === 'yield') C(edge('yield', '', e, back)); else if (k === 'prio' && e.len > 8) C(edge('prio', '', e, back - 4)); else if (k === 'sig' && e.r.rank >= 2.5 && e.len > 12) C(edge('prio', '', e, e.len - e.sig.back + 2, .6, 3.6, 1));
      if (e.r.j && start(e) && prevs(e).some(q => !q.r.j)) { const q = prevs(e).find(q => !q.r.j); C(edge('round', '', q, q.len - n.w / 2 - 6)); }
      const p = prevs(e), changed = p.length && !p.some(q => q.r.limit === e.r.limit && q.dx * e.dx + q.dz * e.dz > .5); if (e.r.s && e.len > 7 && (changed || start(e) && p.some(q => q.r.n !== e.r.n) && e.r.limit !== 50)) C(edge('limit', e.r.limit, e, a.w / 2 + 7));
      if (n.f & 2 && !st.lit(n)) C(edge('cross', '', e, e.len - 2.2));
      if (e.r.o && start(e) && e.len > 7 && p.some(q => q.r.n !== e.r.n)) C(edge('oneway', '', e, a.w / 2 + 5));
      // the wrong end of a one-way street
      if (e.r.o && n.main.size > 2 && !n.out.some(o => o.b === e.a) && n.out.some(o => o.r.n !== e.r.n)) { const w = e.r.width / 2 + .9, b = n.w / 2 + 3.5; for (const s of [1, -1]) { const x = n.x - e.dx * b - e.dz * w * s, z = n.z - e.dz * b + e.dx * w * s; if (!st.onRoad(x, z, .2) && !this.hit(x, z)) { this.sign('noentry', '', x, z, -e.dx, -e.dz); count++; } } }
      const ps = this.map.roads.length && e.r.pk && e.r.pk[e.dir > 0 ? 1 : 0] === 0; if (ps && start(e) && e.len > 14) C(edge('nostop', '', e, a.w / 2 + 11, .6, 2.3));
    }
    for (const [f, v, t, , type] of this.map.restr) { const n = N[v], K = {no_left_turn: 'nol', no_right_turn: 'nor', no_u_turn: 'nou', only_straight_on: 'ons', only_right_turn: 'onr', only_left_turn: 'onl'}[type]; if (!K || !n) continue; const e = n.inn.find(q => q.r.w === f); if (e && !(e.no ||= new Set()).has(K)) { e.no.add(K); C(edge(K, '', e, e.len - n.w / 2 - 3 - e.no.size * 1.5, .7, 2.4 + (e.no.size - 1) * .8)); } }
    // the speed cameras that are on the map
    this.cams = []; const post = [], box = [], eye = []; for (const [x, z, d] of this.map.cams || []) { const m = st.near(x, z, 1, 0); if (!m || m.d > 22 || m.s.r.rank <= 0) continue; const es = [m.s.fwd, m.s.back].filter(e => e && (!d || e.dir === d)); if (!es.length) es.push(m.s.e); for (const e of es) { const w = e.r.width / 2 + e.pad + 1.1, X = m.px - e.dz * w, Z = m.pz + e.dx * w; this.cams.push({x: X, z: Z, px: m.px, pz: m.pz, e, lim: e.r.limit}); const a = Math.atan2(-e.dx, -e.dz); post.push([X, 2.4, Z]); box.push([X, 4.6, Z, a]); eye.push([X - e.dx * .36, 4.65, Z - e.dz * .36, a]); this.sign('cam', '', X - e.dx * 26, Z - e.dz * 26, e.dx, e.dz, .95, 2.7); } }
    copies(this.scene, new THREE.CylinderGeometry(.09, .12, 4.8, 8), lam(0xe8eaea), post); copies(this.scene, new THREE.BoxGeometry(.45, .5, .7), lam(0xf0f1f1), box); copies(this.scene, new THREE.CylinderGeometry(.14, .14, .06, 12).rotateX(Math.PI / 2), lam(0x101820), eye); this.nsigns = count;
  }
  cull(x, z) { for (const m of BLOCKS) { const u = m.userData; m.visible = u.on && Math.hypot(u.cx - x, u.cz - z) < u.far + 113; } }
  tick(t) {
    const set = (m, c) => m.color.setHex(c); for (const {c, g, m} of this.lamps.values()) { const s = this.st.state(c, g, t); set(m[0], s === 0 ? 0x25ff8a : 0x0a2a18); set(m[1], s === 1 || s === 3 ? 0xffb814 : 0x33270a); set(m[2], s >= 2 ? 0xff2a1e : 0x350d0a); }
    for (const {c, g, m} of this.pedLamps.values()) { const w = this.st.walk(c, g, t); set(m[0], w ? 0x25ff8a : 0x0a2a18); set(m[1], w ? 0x350d0a : 0xff2a1e); }
  }
  // A blue plate with the name of each street, where it leaves a junction. It lies along the street it names.
  streetNames() {
    const {st} = this, seen = []; this.nplates = 0;
    for (const e of st.edges) {
      if (!e.r.n || e.r.rank <= 0 || e.len < 9) continue; const n = st.nodes[e.a]; if (n.main.size < 3 && ![...n.out, ...n.inn].some(q => q.r.rank > 0 && q.r.n !== e.r.n)) continue;
      if (seen.some(q => q[2] === e.r.n && Math.hypot(q[0] - n.x, q[1] - n.z) < 32)) continue;
      find: for (const s of [n.w / 2 + 2, n.w / 2 + 4]) for (const sd of [1, -1]) for (const k of [1.3, 2.2]) { const w = (e.r.width / 2 + e.pad + k) * sd, x = n.x + e.dx * s - e.dz * w, z = n.z + e.dz * s + e.dx * w; if (st.onRoad(x, z, .3) || this.hit(x, z)) continue;
        for (const f of [1, -1]) this.names.put(e.r.n, '#0b4ea2', '#fff', x - e.dz * .05 * f, 3, z + e.dx * .05 * f, -e.dz * f, e.dx * f, .44, 4.6); this.poles.push([x, 1.6, z, 0, 1, 3.2, 1]); seen.push([n.x, n.z, e.r.n]); this.nplates++; break find; }
    }
  }
  // Monuments stand where the map has them; the figure itself is a plain stand-in
  statues() {
    const base = [], fig = [], G = fuse([[new THREE.CylinderGeometry(.24, .34, 1.5, 8), 0x4d4a3a, 0, .75], [new THREE.SphereGeometry(.19, 10, 8), 0x4d4a3a, 0, 1.72], [new THREE.BoxGeometry(.8, .3, .32), 0x4d4a3a, 0, 1.36]]);
    for (const [x, z, t] of this.map.stat || []) { if (this.st.onRoad(x, z, 1) || this.hit(x, z)) continue; base.push([x, .9, z, 0, 1.3, 1.8, 1.3]); fig.push([x, 1.8, z, 0, 1.3, 1.3, 1.3]); for (const [nx, nz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) this.names.put(t, '#3a352b', '#e8d9a8', x + nx * .67, 1.3, z + nz * .67, nx, nz, .2, 1.2); }
    copies(this.scene, new THREE.BoxGeometry(1, 1, 1), lam(0xa9a294), base); copies(this.scene, G, new THREE.MeshLambertMaterial({vertexColors: true}), fig);
  }
  // Mount Vodno with the Millennium Cross, south of the city
  vodno() {
    const v = [], c = [], n = [], H = x => 330 * Math.exp(-(((x + 500) / 2100) ** 2)) + 130 * Math.exp(-(((x - 2600) / 1200) ** 2)) + 18 * Math.sin(x / 210) + 10 * Math.sin(x / 83) + 40, lo = lin(0x55704f), hi = lin(0x6f8a72);
    for (let x = -5200; x < 5200; x += 100) for (let j = 0; j < 6; j++) { const P = (X, J) => [X, J ? H(X) * J / 6 * (1 + (J < 6 ? .16 * Math.sin(X / 130 + J * 2) : 0)) : 0, 2700 + J * 170], a = P(x, j), b = P(x + 100, j), d = P(x + 100, j + 1), e = P(x, j + 1), k = lo.clone().lerp(hi, j / 6 + .15 * Math.sin(x / 70 + j)); for (const p of [a, d, b, a, e, d]) { v.push(...p); c.push(k.r, k.g, k.b); } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); g.computeVertexNormals(); this.scene.add(new THREE.Mesh(g, new THREE.MeshLambertMaterial({vertexColors: true, side: THREE.DoubleSide})));
    const X = -500, y = H(X); this.crossM = new THREE.MeshBasicMaterial({color: 0xd8dcdc, fog: false}); for (const [w, h, u] of [[9, 66, 33], [42, 9, 45]]) { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, 9), this.crossM); m.position.set(X, y + u, 3640); this.scene.add(m); }
  }
}

// ---- daylight, from the real position of the sun over Skopje -------------------------------
class Daylight {
  constructor(scene) {
    this.scene = scene; this.hemi = new THREE.HemisphereLight(0xffffff, 0xffffff, 1); this.sun = new THREE.DirectionalLight(0xffffff, 1); const s = this.sun; s.castShadow = true; s.shadow.mapSize.set(2048, 2048); s.shadow.bias = -.0005; s.shadow.normalBias = .06; Object.assign(s.shadow.camera, {left: -80, right: 80, top: 80, bottom: -80, near: 10, far: 700}); scene.add(this.hemi, s, s.target); scene.fog = new THREE.Fog(0, 180, 2100);
    const g = new THREE.SphereGeometry(7000, 24, 40); g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 3), 3)); this.dome = new THREE.Mesh(g, new THREE.MeshBasicMaterial({vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false})); this.dome.renderOrder = -50; this.dome.frustumCulled = false;
    this.disc = new THREE.Mesh(new THREE.CircleGeometry(150, 24), new THREE.MeshBasicMaterial({color: 0xffffff, fog: false, depthWrite: false})); this.disc.renderOrder = -49; this.dome.add(this.disc);
    const cl = canvasTex(512, 512, c => { for (let i = 0; i < 150; i++) { const k = i % 15, x = 60 + rnd(k) * 390 + (rnd(i + .1) - .5) * 100, y = 60 + rnd(k + .5) * 390 + (rnd(i + .2) - .5) * 46, r = 14 + rnd(i + .3) * 34, q = c.createRadialGradient(x, y, 0, x, y, r); q.addColorStop(0, 'rgba(255,255,255,.22)'); q.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = q; c.fillRect(x - r, y - r, 2 * r, 2 * r); } }); this.clouds = new THREE.Mesh(new THREE.PlaneGeometry(9000, 9000).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({map: cl, transparent: true, depthWrite: false, fog: false, opacity: .8})); this.clouds.position.y = 900; this.clouds.renderOrder = -48; this.dome.add(this.clouds); scene.add(this.dome);
  }
  // hour is local clock time in Skopje on the given date
  static sunAt(date, hour) {
    const day = Math.floor((Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) - Date.UTC(date.getFullYear(), 0, 0)) / 864e5), summer = day > 87 && day < 300 ? 1 : 0, r = Math.PI / 180, B = 2 * Math.PI * (day - 81) / 364, eot = 9.87 * Math.sin(2 * B) - 7.53 * Math.cos(B) - 1.5 * Math.sin(B);
    const dec = -23.44 * r * Math.cos(2 * Math.PI / 365 * (day + 10)), H = (hour - 1 - summer + 21.43 / 15 + eot / 60 - 12) * 15 * r, la = 42 * r; return {x: -Math.cos(dec) * Math.sin(H), y: Math.sin(la) * Math.sin(dec) + Math.cos(la) * Math.cos(dec) * Math.cos(H), z: Math.sin(la) * Math.cos(dec) * Math.cos(H) - Math.cos(la) * Math.sin(dec)};
  }
  // fog is mixed in after tone mapping, so it needs the horizon colour as it ends up on screen
  static shown(c, e = .82) {
    const m = (M, v) => M.map(r => r[0] * v[0] + r[1] * v[1] + r[2] * v[2]); let v = m([[.59719, .35458, .04823], [.076, .90834, .01566], [.0284, .13383, .83777]], [c.r, c.g, c.b].map(q => q * e / .6)); v = v.map(q => (q * (q + .0245786) - .000090537) / (q * (.983729 * q + .432951) + .238081));
    v = m([[1.60475, -.53108, -.07367], [-.10208, 1.10813, -.00605], [-.00327, -.07276, 1.07602]], v).map(q => clamp(q, 0, 1)); return new THREE.Color(...v).convertLinearToSRGB();
  }
  set(d, world) {
    const el = Math.asin(d.y) * 57.3, day = clamp((el + 4) / 14, 0, 1), low = 1 - clamp((el - 4) / 22, 0, 1), dusk = clamp(1 - Math.abs(el - 1) / 10, 0, 1); this.night = 1 - clamp((el + 3) / 9, 0, 1); this.dir = new THREE.Vector3(d.x, Math.max(d.y, .06), d.z).normalize();
    const top = lin(0x07101f).lerp(lin(0x3f7dbb), day), hor = lin(0x1a2436).lerp(lin(0xbdd3e0), day).lerp(lin(0xe7a878), dusk * .55), a = this.dome.geometry.attributes, k = new THREE.Color(), D = this.dir;
    for (let i = 0; i < a.position.count; i++) { const y = a.position.getY(i) / 7000, s = Math.max(0, (a.position.getX(i) * D.x + a.position.getY(i) * D.y + a.position.getZ(i) * D.z) / 7000); k.copy(hor).lerp(top, clamp(Math.pow(Math.max(0, y), .55) * 1.15, 0, 1)); const g = day * (Math.pow(s, 40) * .5 + Math.pow(s, 6) * .12); a.color.setXYZ(i, k.r + g, k.g + g * .88, k.b + g * .7); } a.color.needsUpdate = true;
    this.scene.fog.color.copy(Daylight.shown(hor)); this.disc.position.copy(D).multiplyScalar(6500); this.disc.lookAt(0, 0, 0); this.disc.visible = el > -1; this.disc.material.color.set(0xffffff).lerp(lin(0xffb060), low).multiplyScalar(2.5); this.clouds.material.color.copy(hor).lerp(new THREE.Color(1, 1, 1), day * .8); this.clouds.material.opacity = .25 + day * .6;
    this.sun.color.copy(lin(0xfff3df)).lerp(lin(0xffb877), low * .8); this.sun.intensity = day * (2.6 - low * .5) + this.night * .12; this.hemi.color.copy(lin(0x566a92)).lerp(lin(0xcfe2f5), day); this.hemi.groundColor.copy(lin(0x4a4338)).lerp(lin(0xa89a80), day); this.hemi.intensity = 1.1 + .2 * day;
    if (world) { const n = this.night; world.lit.forEach((m, i) => { m.emissiveIntensity = n * (i === 3 ? 1 : .75); }); world.lampM.color.copy(lin(0xb9bdbe).multiplyScalar(day)).lerp(new THREE.Color(5, 3.8, 2.2), n); for (const m of world.pools) m.userData.on = n > .02; world.poolM.opacity = n * .95; world.crossM.color.setScalar(mix(.75, 2, n)); for (const p of world.names.pages) p.m.emissiveIntensity = .08 + n * .4; for (const m of Signs.cache.values()) if (m.isMeshLambertMaterial) m.emissiveIntensity = .08 + n * .3; }
  }
  follow(x, z, cam) { this.sun.target.position.set(x, 0, z); this.sun.position.copy(this.dir).multiplyScalar(320).add(this.sun.target.position); this.dome.position.copy(cam); }
}

// ---- signs -------------------------------------------------------------------------------
const Signs = {
  cache: new Map(),
  shopColour(t) { let h = 0; for (const c of t) h = h * 31 + c.charCodeAt(0) | 0; return [['#7d1f24', '#fff'], ['#1f4d3a', '#f4e9c8'], ['#222b38', '#ffd56a'], ['#f1ece0', '#2a2a2a'], ['#24538c', '#fff'], ['#e8e6e0', '#a3202a']][Math.abs(h) % 6]; },
  mat(kind, v = '') {
    const key = kind + v; if (this.cache.has(key)) return this.cache.get(key);
    const T = canvasTex(256, 256, c => {
      c.lineJoin = 'round'; c.lineCap = 'round'; c.textAlign = 'center'; c.textBaseline = 'middle';
      const circ = (r, f) => { c.beginPath(); c.arc(128, 128, r, 0, 7); c.fillStyle = f; c.fill(); }, txt = (s, y, z, f) => { c.fillStyle = f; c.font = `800 ${z}px ${FONT}`; c.fillText(s, 128, y); }, sq = f => { c.fillStyle = '#fff'; c.fillRect(6, 6, 244, 244); c.fillStyle = f; c.fillRect(16, 16, 224, 224); }, line = (p, w, s) => { c.beginPath(); p.forEach(([x, y], i) => i ? c.lineTo(x, y) : c.moveTo(x, y)); c.lineWidth = w; c.strokeStyle = s; c.stroke(); };
      const poly = (p, f) => { c.beginPath(); p.forEach(([x, y], i) => i ? c.lineTo(x, y) : c.moveTo(x, y)); c.closePath(); c.fillStyle = f; c.fill(); }, red = '#c81e28', blue = '#0b4ea2', ring = () => { circ(124, red); circ(96, '#fff'); };
      const arrow = (d, s) => { c.save(); c.translate(128, 128); if (d === 'L') c.scale(-1, 1); if (d === 'S') { line([[0, 58], [0, -40]], 20, s); poly([[-34, -28], [34, -28], [0, -72]], s); } else if (d === 'U') { c.beginPath(); c.moveTo(34, 58); c.lineTo(34, -14); c.arc(4, -14, 30, 0, Math.PI, true); c.lineTo(-26, 18); c.lineWidth = 18; c.strokeStyle = s; c.stroke(); poly([[-56, 14], [4, 14], [-26, 54]], s); } else { line([[-18, 60], [-18, -14], [24, -14]], 20, s); poly([[18, -46], [18, 18], [64, -14]], s); } c.restore(); };
      switch (kind) {
        case 'limit': circ(124, red); circ(92, '#fff'); txt(v, 136, 124, '#111'); break;
        case 'noentry': circ(124, '#fff'); circ(118, red); c.fillStyle = '#fff'; c.fillRect(44, 106, 168, 44); break;
        case 'stop': { const o = r => [...Array(8)].map((_, i) => [128 + r * Math.cos((i + .5) * Math.PI / 4), 128 + r * Math.sin((i + .5) * Math.PI / 4)]); poly(o(126), '#fff'); poly(o(116), red); txt('STOP', 134, 88, '#fff'); break; }
        case 'yield': poly([[6, 22], [250, 22], [128, 240]], red); poly([[56, 52], [200, 52], [128, 182]], '#fff'); break;
        case 'prio': poly([[128, 4], [252, 128], [128, 252], [4, 128]], '#fff'); poly([[128, 34], [222, 128], [128, 222], [34, 128]], '#f7bf14'); break;
        case 'oneway': sq(blue); poly([[128, 36], [196, 112], [152, 112], [152, 220], [104, 220], [104, 112], [60, 112]], '#fff'); break;
        case 'cross': sq(blue); poly([[128, 34], [220, 212], [36, 212]], '#fff'); circ(0, '#111'); c.beginPath(); c.arc(128, 90, 12, 0, 7); c.fill(); line([[128, 108], [124, 148], [146, 194]], 12, '#111'); line([[124, 148], [104, 194]], 12, '#111'); line([[102, 134], [128, 116], [152, 134]], 12, '#111'); break;
        case 'cam': sq(blue); c.fillStyle = '#fff'; c.fillRect(56, 60, 106, 70); poly([[168, 84], [208, 60], [208, 130], [168, 106]], '#fff'); txt('РАДАР', 188, 60, '#fff'); break;
        case 'bus': sq(blue); c.fillStyle = '#fff'; c.fillRect(66, 48, 124, 140); c.fillStyle = blue; c.fillRect(78, 64, 100, 56); c.fillRect(80, 156, 22, 14); c.fillRect(154, 156, 22, 14); c.fillStyle = '#fff'; c.fillRect(78, 188, 22, 20); c.fillRect(156, 188, 22, 20); break;
        case 'nostop': circ(124, red); circ(98, blue); line([[60, 60], [196, 196]], 24, red); line([[196, 60], [60, 196]], 24, red); break;
        case 'round': circ(124, blue); for (let i = 0; i < 3; i++) { c.save(); c.translate(128, 128); c.rotate(i * 2.094); c.beginPath(); c.arc(0, 0, 58, 3.5, 5, false); c.lineWidth = 20; c.strokeStyle = '#fff'; c.stroke(); c.restore(); const a = i * 2.094 + 3.4; poly([[128 + Math.cos(a) * 32, 128 + Math.sin(a) * 32], [128 + Math.cos(a) * 88, 128 + Math.sin(a) * 88], [128 + Math.cos(a - .65) * 62, 128 + Math.sin(a - .65) * 62]], '#fff'); } break;
        case 'nol': case 'nor': case 'nou': ring(); arrow({nol: 'L', nor: 'R', nou: 'U'}[kind], '#111'); line([[62, 62], [194, 194]], 18, red); break;
        case 'ons': case 'onr': case 'onl': circ(124, '#fff'); circ(118, blue); arrow({ons: 'S', onr: 'R', onl: 'L'}[kind], '#fff'); break;
      }
    });
    const m = new THREE.MeshLambertMaterial({map: T, emissiveMap: T, emissive: 0xffffff, emissiveIntensity: .1, alphaTest: .5}); this.cache.set(key, m); return m;
  }
};

// ---- vehicles and people -----------------------------------------------------------------
const Models = {
  paint: [0xbfc3c4, 0xbfc3c4, 0x9ea3a6, 0x8d9296, 0x2b2e32, 0x2b2e32, 0x9c1f22, 0x24426f, 0x4d5b66, 0x6d1c20, 0xb79a6a, 0x3f5a45], c: {},
  // side profiles: x is forward. Bodies: hatchback, saloon, tall family car
  shape: [
    {b: [[-1.9, .3], [1.9, .3], [1.97, .62], [1.8, .8], [.95, .95], [-1.75, .98], [-1.95, .8]], g: [[-1.78, .94], [1.08, .92], [.32, 1.42], [-1.35, 1.46]], r: [[-1.4, 1.45], [.34, 1.41], [.18, 1.5], [-1.2, 1.53]], z: [1.24, -1.22]},
    {b: [[-2.25, .32], [2.1, .32], [2.17, .62], [2, .8], [1.05, .93], [-1.55, .96], [-2.25, .92]], g: [[-1.5, .92], [1.15, .9], [.35, 1.38], [-.95, 1.4]], r: [[-1, 1.39], [.37, 1.37], [.2, 1.46], [-.8, 1.48]], z: [1.35, -1.38]},
    {b: [[-2.05, .4], [2.05, .4], [2.12, .78], [1.95, .98], [1.1, 1.1], [-1.9, 1.12], [-2.1, .9]], g: [[-1.95, 1.08], [1.2, 1.06], [.5, 1.62], [-1.6, 1.66]], r: [[-1.65, 1.65], [.52, 1.61], [.35, 1.7], [-1.45, 1.74]], z: [1.3, -1.3]}],
  ex(pts, w, b) { const s = new THREE.Shape(); pts.forEach(([x, y], i) => i ? s.lineTo(x, y) : s.moveTo(x, y)); const g = new THREE.ExtrudeGeometry(s, {depth: w - 2 * b, bevelEnabled: b > 0, bevelSize: b, bevelThickness: b, bevelSegments: 2}); g.translate(0, 0, -w / 2 + b); g.rotateY(-Math.PI / 2); return g; },
  wheel(w = .22, seg = 14) { return [[new THREE.CylinderGeometry(.32, .32, w, seg).rotateZ(Math.PI / 2), 0x151618], [new THREE.CylinderGeometry(.2, .2, w + .015, 8).rotateZ(Math.PI / 2), 0xaab0b5]]; },
  // [paint, trim] geometries: glass, pillars, tyres, plates and lamps are baked into trim
  parts(i, wheels, bevel = .08) {
    const s = this.shape[i], bx = (w, h, d) => new THREE.BoxGeometry(w, h, d), f = s.b[2][0] + .02, r = -s.b[s.b.length - 1][0], top = s.g[3][1], paint = [[this.ex(s.b, 1.76, bevel), 0xffffff], [this.ex(s.r, 1.4, .04), 0xffffff]];
    const trim = [[this.ex(s.g, 1.5, bevel * .7), 0x1c2830], [bx(.03, .5, .09), 0x14171a, .77, top - .28, -.35], [bx(.03, .5, .09), 0x14171a, -.77, top - .28, -.35], [bx(1.5, .16, .1), 0x17191b, 0, .46, f], [bx(1.5, .16, .1), 0x17191b, 0, .46, -r], [bx(.5, .11, .03), 0xf2f2f2, 0, .5, f + .06], [bx(.5, .11, .03), 0xf2f2f2, 0, .62, -r - .05], [bx(.9, .1, .05), 0x101214, 0, .66, f + .02], [bx(.2, .13, .1), 0x14171a, .95, s.g[1][1] + .06, .75], [bx(.2, .13, .1), 0x14171a, -.95, s.g[1][1] + .06, .75]];
    for (const x of [.62, -.62]) trim.push([bx(.36, .13, .08), 0xe9eef0, x, .7, f + bevel - .03], [bx(.36, .14, .07), 0x7c1218, x, .8, -r - bevel]);
    if (wheels) for (const x of [.8, -.8]) for (const z of s.z) for (const [g, c] of this.wheel()) trim.push([g, c, x, .32, z]); return [fuse(paint), fuse(trim)];
  },
  simple(i) { return this.c['s' + i] ||= this.parts(i, true, 0.05); },
  glossy(c) { return new THREE.MeshPhongMaterial({color: c, specular: 0x4a4a4a, shininess: 70, envMap: this.env, combine: THREE.MixOperation, reflectivity: .16}); },
  trimmed() { return this.trimM ||= new THREE.MeshPhongMaterial({vertexColors: true, specular: 0x303030, shininess: 50, envMap: this.env, combine: THREE.MixOperation, reflectivity: .1}); },
  // a plain sky-over-street picture for the paint to reflect
  reflections() { const side = (a, b) => { const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'), g = x.createLinearGradient(0, 0, 0, 64); a.forEach((k, i) => g.addColorStop(b[i], k)); x.fillStyle = g; x.fillRect(0, 0, 64, 64); return c; }, w = () => side(['#7fa6c8', '#c9d8e0', '#77736b', '#4a4a49'], [0, .47, .53, 1]); const t = new THREE.CubeTexture([w(), w(), side(['#6f9cc4', '#7fa6c8'], [0, 1]), side(['#4a4a49', '#4a4a49'], [0, 1]), w(), w()]); t.encoding = THREE.sRGBEncoding; t.needsUpdate = true; this.env = t; },
  traffic() {
    const k = Math.random() * 3 | 0, [p, t] = this.simple(k), s = this.shape[k], G = new THREE.Group(), add = (g, m, sh = true) => { const o = new THREE.Mesh(g, m); o.castShadow = sh; G.add(o); return o; }; const pk = Math.random() * this.paint.length | 0;
    this.trimmed(); add(p, this.c['p' + pk] ||= this.glossy(lin(this.paint[pk]))); add(t, this.trimM); this.lights(G, s.b[2][0] + .11, -s.b[s.b.length - 1][0] + .08, .62, .74); G.userData.half = 2.1; return G;
  },
  lights(G, f, r, x, y) {
    this.lm ||= {brake: new THREE.MeshBasicMaterial({color: new THREE.Color(3, .08, .05)}), ind: new THREE.MeshBasicMaterial({color: new THREE.Color(3, 1.1, .05)}), head: new THREE.MeshBasicMaterial({color: new THREE.Color(4, 3.8, 3)}), tail: new THREE.MeshBasicMaterial({color: new THREE.Color(.8, .03, .03)})};
    const key = [f, r, x, y].join(), g = this.c['l' + key] ||= (() => { const b = (w, h, X, Y, Z) => [new THREE.BoxGeometry(w, h, .04), 0xffffff, X, Y, Z]; return {brake: fuse([b(.3, .1, x, y + .06, -r - .03), b(.3, .1, -x, y + .06, -r - .03)]), tail: fuse([b(.24, .06, x, y + .06, -r - .025), b(.24, .06, -x, y + .06, -r - .025)]), head: fuse([b(.28, .09, x, y - .04, f), b(.28, .09, -x, y - .04, f)]), L: fuse([b(.12, .1, x + .2, y, f - .01), b(.12, .1, x + .2, y, -r - .04)]), R: fuse([b(.12, .1, -x - .2, y, f - .01), b(.12, .1, -x - .2, y, -r - .04)])}; })();
    const u = G.userData, mk = (q, m) => { const o = new THREE.Mesh(g[q], m); o.visible = false; G.add(o); return o; }; u.brake = mk('brake', this.lm.brake); u.tail = mk('tail', this.lm.tail); u.head = mk('head', this.lm.head); u.L = mk('L', this.lm.ind); u.R = mk('R', this.lm.ind);
  },
  bus() { // the city's red double-decker
    const G = new THREE.Group(), bx = (w, h, d) => new THREE.BoxGeometry(w, h, d); this.c.bus ||= (() => { const t = [[bx(2.52, .75, 9.6), 0x18222a, 0, 1.75, -.1], [bx(2.52, .75, 9.9), 0x18222a, 0, 3.35, 0], [bx(2.2, 1.1, .1), 0x18222a, 0, 1.75, 5.02], [bx(2.2, .8, .1), 0x18222a, 0, 3.35, 5.02], [bx(1.6, .3, .08), 0x111111, 0, 2.6, 5.03], [bx(2.3, .3, .1), 0x222222, 0, .5, 5.02]]; for (const x of [1.12, -1.12]) for (const z of [3.2, -2.9]) t.push([new THREE.CylinderGeometry(.5, .5, .3, 14).rotateZ(Math.PI / 2), 0x141517, x, .5, z]); return [fuse([[bx(2.5, 3.75, 10), 0xffffff, 0, 2.25, 0]]), fuse(t)]; })();
    const add = (g, m) => { const o = new THREE.Mesh(g, m); o.castShadow = true; G.add(o); }; this.trimmed(); add(this.c.bus[0], this.c.busP ||= this.glossy(lin(0xb3161c))); add(this.c.bus[1], this.trimM); this.lights(G, 5.05, 5.02, .9, .8); G.userData.half = 5.2; return G;
  },
  school() { // the learner's own car: steering wheels, roof sign, a cabin to sit in
    const G = new THREE.Group(), u = G.userData, [p, t] = this.parts(0, false), add = (g, m, x = 0, y = 0, z = 0, P = G) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.castShadow = true; P.add(o); return o; }, paint = this.glossy(lin(0xb2b7b9)), trim = this.trimmed(), s = this.shape[0], bx = (w, h, d) => new THREE.BoxGeometry(w, h, d);
    u.hood = add(this.ex([[.98, .4], [1.9, .4], [1.97, .62], [1.8, .8], [.98, .945]], 1.76, .06), paint); u.shell = new THREE.Group(); G.add(u.shell); add(p, paint, 0, 0, 0, u.shell); add(t, trim, 0, 0, 0, u.shell); u.wheels = []; const wg = fuse(this.wheel(.22, 20)); for (const z of s.z) for (const x of [.8, -.8]) { const w = add(wg, trim, x, .32, z); w.rotation.order = 'YXZ'; u.wheels.push(w); } this.lights(G, 2.12, 2.07, .62, .74);
    const st = canvasTex(256, 64, c => { c.fillStyle = '#ffcf24'; c.fillRect(0, 0, 256, 64); c.fillStyle = '#111'; c.font = `800 38px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('АВТОШКОЛА', 128, 34); }), y = lam(0xf5b91a), f = new THREE.MeshLambertMaterial({map: st}); u.sign = add(bx(1, .24, .2), [y, y, y, y, f, f], 0, 1.65, -.45);
    // cabin, seen from the driver's seat on the left
    const C = u.cabin = new THREE.Group(); G.add(C); C.visible = false; const dk = lam(0x24272a), md = lam(0x34383c), hd = lam(0xa9a59c), wood = lam(0x15181a);
    add(bx(1.6, .1, 2.6), dk, 0, .3, -.1, C); add(bx(1.5, .7, .3), dk, 0, .62, .82, C); add(bx(1.5, .2, .42), dk, 0, .93, .8, C); add(bx(.24, .22, .9), md, 0, .55, .1, C); add(bx(.5, .14, .5), dk, .37, .55, -.25, C); add(new THREE.CylinderGeometry(.012, .012, .2, 8), lam(0x999999), 0, .75, .3, C); add(new THREE.SphereGeometry(.03, 12, 10), wood, 0, .86, .3, C); add(bx(1.5, .05, .55), md, 0, 1.035, .84, C); add(bx(.52, .1, .24), wood, .37, 1.065, .72, C); add(bx(.3, .2, .05), wood, 0, .96, .58, C); for (const x of [.2, -.2, .62, -.62]) add(bx(.13, .06, .03), lam(0x0d0f10), x, .98, .585, C);
    for (const sd of [1, -1]) { const a = add(bx(.055, .74, .075), hd, .7 * sd, 1.27, .74, C); a.rotation.x = -.88; add(bx(.07, .7, 1.9), dk, .8 * sd, .66, -.1, C); add(bx(.09, .05, 1.7), md, .79 * sd, 1.01, -.1, C); add(bx(.05, .5, .1), hd, .76 * sd, 1.26, -.45, C); } add(bx(1.4, .05, .16), hd, 0, 1.47, .4, C); add(bx(1.4, .04, 1.4), hd, 0, 1.5, -.35, C);
    u.dial = document.createElement('canvas'); u.dial.width = 512; u.dial.height = 160; u.dialT = new THREE.CanvasTexture(u.dial); u.dialT.encoding = THREE.sRGBEncoding; const dl = add(new THREE.PlaneGeometry(.46, .144), new THREE.MeshBasicMaterial({map: u.dialT, toneMapped: false}), .37, 1.09, .585, C); dl.rotation.set(0, Math.PI, 0); dl.rotation.x = -.3; dl.rotation.order = 'YXZ'; dl.rotation.set(.3, Math.PI, 0);
    const W = u.steer = new THREE.Group(); W.position.set(.37, .925, .36); W.rotation.x = -.42; C.add(W); const R = u.rim = new THREE.Group(); W.add(R); add(new THREE.TorusGeometry(.185, .016, 10, 36), lam(0x121315), 0, 0, 0, R); add(new THREE.CylinderGeometry(.06, .065, .04, 16).rotateX(Math.PI / 2), dk, 0, 0, 0, R); for (const a of [0, Math.PI, -Math.PI / 2]) { const q = add(bx(.15, .032, .02), dk, Math.cos(a) * .11, Math.sin(a) * .11, 0, R); q.rotation.z = a; }
    const skin = lam(0xc99572), sl = lam(0x2f3e55); for (const a of [.35, Math.PI - .35]) { const h = add(new THREE.SphereGeometry(.036, 10, 8), skin, Math.cos(a) * .185, Math.sin(a) * .185, -.012, R); h.scale.set(1, 1.35, 1.1); }
    // the examiner in the front passenger seat, with the score sheet
    const suit = lam(0x3a3f4a), E = new THREE.Group(); E.position.set(-.38, 0, -.22); C.add(E); add(new THREE.CylinderGeometry(.17, .2, .5, 12), suit, 0, .82, 0, E); add(new THREE.SphereGeometry(.11, 16, 12), skin, 0, 1.23, 0, E).scale.set(.9, 1.15, 1); add(new THREE.SphereGeometry(.116, 14, 8, 0, 7, 0, 1.45), lam(0x55504a), 0, 1.255, -.014, E); add(new THREE.CylinderGeometry(.045, .05, .1, 8), skin, 0, 1.09, 0, E); add(bx(.07, .06, .34), suit, .15, .87, .2, E).rotation.y = -.35; add(bx(.07, .06, .34), suit, -.15, .87, .2, E).rotation.y = .35; add(bx(.03, .04, .04), skin, 0, 1.23, .11, E); for (const x of [.04, -.04]) add(new THREE.TorusGeometry(.03, .004, 6, 16), wood, x, 1.255, .1, E); const cb = add(bx(.22, .012, .3), lam(0xf4f3ee), 0, .93, .36, E); cb.rotation.x = -.5; add(bx(.24, .01, .32), lam(0x6b4a2c), 0, .922, .362, E).rotation.x = -.5; add(bx(.5, .62, .12), dk, 0, .75, -.27, E); u.examiner = E;
    // mirrors show what is behind, drawn from a second camera
    const mir = (w, h, x, y, z, ry, tw, th) => { const rt = new THREE.WebGLRenderTarget(tw, th, {encoding: THREE.sRGBEncoding}), g = new THREE.PlaneGeometry(w, h); g.attributes.uv.array.forEach((v, i, a) => { if (i % 2 === 0) a[i] = 1 - v; }); const H = new THREE.Group(); H.position.set(x, y, z); H.rotation.y = ry; C.add(H); const b = add(bx(w + .02, h + .02, .03), wood, 0, 0, -.02, H); b.castShadow = false; add(g, new THREE.MeshBasicMaterial({map: rt.texture, toneMapped: false}), 0, 0, .001, H); return rt; };
    u.mid = mir(.27, .075, 0, 1.4, .5, Math.PI - .3, 384, 108); u.side = mir(.2, .13, .97, 1.06, .62, Math.PI - .42, 224, 146);
    C.traverse(o => { o.castShadow = false; }); return G;
  }
};

// People, drawn as instanced body parts so that a full pavement stays cheap
class Crowd {
  constructor(scene, max = 150) {
    this.max = max; const b = (w, h, d, y) => { const g = new THREE.BoxGeometry(w, h, d); if (y) g.translate(0, y, 0); return g; }, leg = new THREE.CylinderGeometry(.075, .055, .84, 7); leg.translate(0, -.42, 0); const arm = new THREE.CylinderGeometry(.05, .04, .6, 6); arm.translate(0, -.3, 0); const body = new THREE.CylinderGeometry(.2, .17, .62, 10); body.scale(1, 1, .62); const shoe = b(.1, .07, .24, -.84); shoe.translate(0, 0, .05);
    this.k = {body: [body, 0, 1.13, 0], hip: [new THREE.CylinderGeometry(.165, .15, .2, 10).scale(1, 1, .7), 0, .84, 0], head: [new THREE.SphereGeometry(.115, 12, 10).scale(.9, 1.15, 1), 0, 1.62, 0], hair: [new THREE.SphereGeometry(.125, 12, 6, 0, 7, 0, 1.6).scale(.93, 1.15, 1.03), 0, 1.64, -.012], legL: [leg, .09, .84, 0], legR: [leg, -.09, .84, 0], shoeL: [shoe, .09, .84, 0], shoeR: [shoe, -.09, .84, 0], armL: [arm, .235, 1.4, 0], armR: [arm, -.235, 1.4, 0]};
    this.m = {}; for (const n in this.k) { const m = this.m[n] = new THREE.InstancedMesh(this.k[n][0], new THREE.MeshLambertMaterial(), max); m.setColorAt(0, new THREE.Color()); m.frustumCulled = false; m.castShadow = true; m.count = 0; scene.add(m); }
    this.o = new THREE.Object3D(); this.b = new THREE.Matrix4(); this.r = new THREE.Matrix4(); this.p = new THREE.Vector3(); this.q = new THREE.Quaternion(); this.s = new THREE.Vector3();
  }
  static look(i) { const p = (a, s) => lin(a[rnd(i + s) * a.length | 0]); const top = p([0x8b2d2d, 0x2c4a6e, 0x3a3d42, 0x6b7257, 0xd8d2c4, 0x7a5a7d, 0xb9863c, 0x24524e], .1), leg = p([0x26303f, 0x1f2023, 0x5b5346, 0x3e4f68], .2), skin = p([0xd9a583, 0xc58f6c, 0xe6b797], .3), hair = p([0x2a1d14, 0x4a3220, 0x17120f, 0x8b8781, 0x8a6236], .4); return {body: top, armL: top, armR: top, hip: leg, legL: leg, legR: leg, head: skin, hair, shoeL: lin(0x1b1a19), shoeR: lin(0x1b1a19), h: .9 + rnd(i + .5) * .17}; }
  draw(list) {
    const n = Math.min(list.length, this.max), {o, b, r, p, q, s} = this;
    for (let i = 0; i < n; i++) { const P = list[i], L = P.look; o.position.set(P.x, 0, P.z); o.rotation.set(0, P.a, 0); o.scale.setScalar(L.h); o.updateMatrix(); const sw = P.moving ? Math.sin(P.t) * .55 : 0;
      for (const k in this.k) { const [, x, y, z] = this.k[k], w = k === 'legL' || k === 'shoeL' || k === 'armR' ? sw : k === 'legR' || k === 'shoeR' || k === 'armL' ? -sw : 0; q.setFromAxisAngle(this.X ||= new THREE.Vector3(1, 0, 0), k.startsWith('arm') ? w * .8 : w); b.compose(p.set(x, y, z), q, s.set(1, 1, 1)); r.multiplyMatrices(o.matrix, b); this.m[k].setMatrixAt(i, r); this.m[k].setColorAt(i, L[k]); } }
    for (const k in this.m) { const m = this.m[k]; m.count = n; m.instanceMatrix.needsUpdate = m.instanceColor.needsUpdate = true; }
  }
}
