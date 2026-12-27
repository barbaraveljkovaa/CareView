'use strict';
// Builds the 3D city from the map data. Flat layers are painted in order (no depth writes), so they never flicker.
const COL = {ground: 0xcfcabd, green: 0x86ab62, paved: 0xd9d0c1, water: 0x5f9db0, walk: 0xbdb8ae, road: 0x4b4f55, mark: 0xf3f2ea};
const rnd = i => { const s = Math.sin(i * 127.1 + 11.7) * 43758.5453; return s - Math.floor(s); };

class Flat {
  constructor() { this.v = []; }
  tri(ax, az, bx, bz, cx, cz) { // wind so that it faces up
    if ((bz - az) * (cx - ax) - (bx - ax) * (cz - az) < 0) this.v.push(ax, 0, az, cx, 0, cz, bx, 0, bz); else this.v.push(ax, 0, az, bx, 0, bz, cx, 0, cz);
  }
  quad(a, b, c, d) { this.tri(...a, ...b, ...c); this.tri(...a, ...c, ...d); }
  rect(x, z, dx, dz, len, w) { const lx = dx * len / 2, lz = dz * len / 2, sx = -dz * w / 2, sz = dx * w / 2; this.quad([x - lx - sx, z - lz - sz], [x + lx - sx, z + lz - sz], [x + lx + sx, z + lz + sz], [x - lx + sx, z - lz + sz]); }
  disc(x, z, r, n = 14) { for (let i = 0; i < n; i++) { const a = i / n * 6.2832, b = (i + 1) / n * 6.2832; this.tri(x, z, x + Math.cos(a) * r, z + Math.sin(a) * r, x + Math.cos(b) * r, z + Math.sin(b) * r); } }
  ribbon(p, w) { for (let i = 1; i < p.length; i++) { const [ax, az] = p[i - 1], [bx, bz] = p[i], l = Math.hypot(bx - ax, bz - az); if (l > .05) { this.rect((ax + bx) / 2, (az + bz) / 2, (bx - ax) / l, (bz - az) / l, l, w); } if (i < p.length - 1 || w > 3) this.disc(bx, bz, w / 2); } this.disc(p[0][0], p[0][1], w / 2); }
  poly(f) { const c = pairs(f); for (const t of THREE.ShapeUtils.triangulateShape(c.map(p => new THREE.Vector2(p[0], p[1])), [])) this.tri(...c[t[0]], ...c[t[1]], ...c[t[2]]); }
  mesh(color, order) {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.v, 3));
    const n = new Float32Array(this.v.length); for (let i = 1; i < n.length; i += 3) n[i] = 1; g.setAttribute('normal', new THREE.BufferAttribute(n, 3));
    const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({color, depthWrite: false})); m.renderOrder = order; m.receiveShadow = true; m.frustumCulled = false; return m;
  }
}
const pairs = f => { const o = []; for (let i = 0; i < f.length; i += 2) o.push([f[i], f[i + 1]]); return o; };
const areaOf = p => { let a = 0; for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; a += p[i][0] * q[1] - q[0] * p[i][1]; } return a / 2; };
const within = (p, x, z) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if (p[i][1] > z !== p[j][1] > z && x < (p[j][0] - p[i][0]) * (z - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) c = !c; return c; };

function canvasTex(w, h, draw) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.anisotropy = 4; return t; }

class World {
  constructor(map, st, scene) {
    this.map = map; this.st = st; this.scene = scene; this.hash = new Map();
    this.flats(); this.buildings(); this.trees(); this.signals(); this.vodno();
  }
  flats() {
    const {map, st, scene} = this, N = st.nodes;
    const g = new Flat(), paved = new Flat(), water = new Flat(), path = new Flat(), walk = new Flat(), road = new Flat(), mark = new Flat();
    this.greens = [];
    for (const [k, f] of map.areas) { (k === 'w' ? water : k === 'g' ? g : paved).poly(f); if (k === 'g') this.greens.push(pairs(f)); }
    const banks = map.areas.some(a => a[0] === 'w' && Math.abs(areaOf(pairs(a[1]))) > 20000);
    for (const [w, f] of map.paths) { if (w < 0) { if (!banks) water.ribbon(pairs(f), 62); } else path.ribbon(pairs(f), w); }
    for (const r of st.roads) {
      const p = r.p.map(i => [N[i].x, N[i].z]); if (r.rank) walk.ribbon(p, r.width + 4.4); road.ribbon(p, r.width);
      if (!r.rank) continue;
      // lane lines, kept clear of junctions
      const per = r.o ? r.lanes : Math.max(1, Math.floor(r.lanes / 2)), lw = r.width / (r.o ? per : per * 2), lines = [];
      if (!r.o) lines.push([0, per > 1]);
      for (let l = 1; l < per; l++) for (const s of r.o ? [1] : [1, -1]) lines.push([r.o ? -r.width / 2 + l * lw : s * l * lw, false]);
      for (let i = 1, run = 0; i < p.length; i++) {
        const [ax, az] = p[i - 1], [bx, bz] = p[i], L = Math.hypot(bx - ax, bz - az); if (L < .05) continue;
        const dx = (bx - ax) / L, dz = (bz - az) / L, A = N[r.p[i - 1]], B = N[r.p[i]];
        const from = A.nb.size > 2 ? A.w / 2 + 5 : 0, to = L - (B.nb.size > 2 ? B.w / 2 + 5 : 0);
        for (const [o, solid] of lines) {
          const seg = (a, b) => { a = Math.max(a, from); b = Math.min(b, to); if (b - a > .3) mark.rect(ax + dx * (a + b) / 2 - dz * o, az + dz * (a + b) / 2 + dx * o, dx, dz, b - a, .14); };
          if (solid) seg(0, L); else for (let s = -(run % 7); s < L; s += 7) seg(s, s + 3);
        }
        run += L;
      }
    }
    for (const n of N) if (new Set([...n.out.map(e => e.r.rank && e.b), ...n.inn.map(e => e.r.rank && e.a)].filter(Boolean)).size > 2) { walk.disc(n.x, n.z, n.w / 2 + 2.6, 20); road.disc(n.x, n.z, n.w / 2 + .5, 20); }
    for (const n of N) if (n.f & 2 && n.nb.size) {
      const e = n.out[0] || n.inn[0], w = e.r.width; for (let o = -w / 2 + .5; o < w / 2; o += 1) mark.rect(n.x - e.dz * o, n.z + e.dx * o, e.dx, e.dz, 3, .5);
    }
    for (const e of st.edges) if (e.sig) {
      const n = N[e.b], s = e.sig.back - .6, w = e.r.o ? e.r.width : e.r.width / 2, o = e.r.o ? 0 : e.r.width / 4;
      mark.rect(n.x - e.dx * s - e.dz * o, n.z - e.dz * s + e.dx * o, e.dx, e.dz, .4, w - .4);
    }
    const base = new Flat(); base.rect(0, 0, 1, 0, 9000, 9000);
    [[base, COL.ground], [g, COL.green], [paved, COL.paved], [water, COL.water], [path, COL.paved], [walk, COL.walk], [road, COL.road], [mark, COL.mark]].forEach(([f, c], i) => f.v.length && scene.add(f.mesh(c, i - 20)));
    // bridge railings
    const rail = [];
    for (const r of st.roads) if (r.b) for (let i = 1; i < r.p.length; i++) {
      const A = N[r.p[i - 1]], B = N[r.p[i]], L = Math.hypot(B.x - A.x, B.z - A.z); if (L < 1 || A.nb.size > 2 || B.nb.size > 2) continue;
      const dx = (B.x - A.x) / L, dz = (B.z - A.z) / L;
      for (const s of [1, -1]) { const o = s * (r.width / 2 + 2.3), x = (A.x + B.x) / 2 - dz * o, z = (A.z + B.z) / 2 + dx * o; if (!st.onRoad(x, z, .5)) rail.push([x, z, Math.atan2(dx, dz), L]); }
    }
    const im = new THREE.InstancedMesh(new THREE.BoxGeometry(.3, 1, 1), new THREE.MeshLambertMaterial({color: 0xe5dfd2}), rail.length || 1), o = new THREE.Object3D();
    rail.forEach(([x, z, a, L], i) => { o.position.set(x, .5, z); o.rotation.y = a; o.scale.set(1, 1, L); o.updateMatrix(); im.setMatrixAt(i, o.matrix); }); im.count = rail.length; im.frustumCulled = false; scene.add(im);
  }
  buildings() {
    const tex = canvasTex(128, 128, (c, w, h) => {
      c.fillStyle = '#fff'; c.fillRect(0, 0, w, h); c.fillStyle = '#e4e0d8'; c.fillRect(0, h - 8, w, 8);
      const g = c.createLinearGradient(0, 30, 0, 96); g.addColorStop(0, '#7d99ab'); g.addColorStop(1, '#3d5160'); c.fillStyle = '#cfcac0'; c.fillRect(30, 26, 68, 74); c.fillStyle = g; c.fillRect(35, 31, 58, 64);
      c.fillStyle = '#f4f1ea'; c.fillRect(62, 31, 4, 64);
    });
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    const wallM = new THREE.MeshLambertMaterial({map: tex, vertexColors: true}), roofM = new THREE.MeshLambertMaterial({vertexColors: true});
    const pal = [0xf0e6d2, 0xe6d3b3, 0xf5f1e8, 0xd9c7a8, 0xdfe0dc, 0xe9c9a5, 0xc9cfd2, 0xf2dcc0].map(c => new THREE.Color(c)), tile = new THREE.Color(0xb5563a), flat = new THREE.Color(0xa9a49a);
    const cells = new Map(); this.polys = [];
    this.map.builds.forEach(([h, f], id) => {
      let p = pairs(f), a = areaOf(p); if (Math.abs(a) < 12) return; if (a < 0) p.reverse(); a = Math.abs(a);
      if (!h) h = a < 180 ? 3.2 * (2 + (rnd(id) * 2 | 0)) : a < 700 ? 3.2 * (3 + (rnd(id) * 3 | 0)) : 3.2 * (3 + (rnd(id) * 2 | 0));
      const cx = p.reduce((s, q) => s + q[0], 0) / p.length, cz = p.reduce((s, q) => s + q[1], 0) / p.length, k = Math.floor(cx / 250) + ',' + Math.floor(cz / 250);
      if (!cells.has(k)) cells.set(k, {w: [], wn: [], uv: [], wc: [], r: [], rn: [], rc: []});
      const C = cells.get(k), col = pal[rnd(id + .5) * pal.length | 0], fl = Math.max(1, Math.round(h / 3.2));
      for (let i = 0; i < p.length; i++) {
        const [ax, az] = p[i], [bx, bz] = p[(i + 1) % p.length], L = Math.hypot(bx - ax, bz - az); if (L < .05) continue;
        const nx = (bz - az) / L, nz = -(bx - ax) / L, u = Math.max(L < 2 ? 0 : 1, Math.round(L / 3.1));
        const V = [[ax, 0, az, 0, 0], [ax, h, az, 0, fl], [bx, h, bz, u, fl], [bx, 0, bz, u, 0]];
        for (const j of [0, 1, 2, 0, 2, 3]) { const v = V[j]; C.w.push(v[0], v[1], v[2]); C.wn.push(nx, 0, nz); C.uv.push(v[3], v[4]); C.wc.push(col.r, col.g, col.b); }
      }
      const rc = a < 260 && h < 11 ? tile : flat, v = .9 + rnd(id + .2) * .15;
      for (const t of THREE.ShapeUtils.triangulateShape(p.map(q => new THREE.Vector2(q[0], q[1])), [])) {
        let [A, B, D] = t.map(i => p[i]); if ((B[1] - A[1]) * (D[0] - A[0]) - (B[0] - A[0]) * (D[1] - A[1]) < 0) [B, D] = [D, B];
        for (const q of [A, B, D]) { C.r.push(q[0], h, q[1]); C.rn.push(0, 1, 0); C.rc.push(rc.r * v, rc.g * v, rc.b * v); }
      }
      this.polys.push(p); const xs = p.map(q => q[0]), zs = p.map(q => q[1]);
      for (let gx = Math.floor(Math.min(...xs) / 30); gx <= Math.floor(Math.max(...xs) / 30); gx++) for (let gz = Math.floor(Math.min(...zs) / 30); gz <= Math.floor(Math.max(...zs) / 30); gz++) { const q = gx + ',' + gz; if (!this.hash.has(q)) this.hash.set(q, []); this.hash.get(q).push(p); }
    });
    const F = (a, n) => new THREE.Float32BufferAttribute(a, n);
    for (const C of cells.values()) {
      const w = new THREE.BufferGeometry(); w.setAttribute('position', F(C.w, 3)); w.setAttribute('normal', F(C.wn, 3)); w.setAttribute('uv', F(C.uv, 2)); w.setAttribute('color', F(C.wc, 3));
      const r = new THREE.BufferGeometry(); r.setAttribute('position', F(C.r, 3)); r.setAttribute('normal', F(C.rn, 3)); r.setAttribute('color', F(C.rc, 3));
      for (const m of [new THREE.Mesh(w, wallM), new THREE.Mesh(r, roofM)]) { m.castShadow = m.receiveShadow = true; this.scene.add(m); }
    }
  }
  hit(x, z) { return (this.hash.get(Math.floor(x / 30) + ',' + Math.floor(z / 30)) || []).some(p => within(p, x, z)); }
  trees() {
    const T = [], add = (x, z) => { if (T.length < 2600 && !this.st.onRoad(x, z, 1) && !this.hit(x, z)) T.push([x, z]); };
    for (const [x, z] of pairs(this.map.trees)) add(x, z);
    this.greens.forEach((p, gi) => {
      const xs = p.map(q => q[0]), zs = p.map(q => q[1]), x0 = Math.min(...xs), z0 = Math.min(...zs), w = Math.max(...xs) - x0, d = Math.max(...zs) - z0, n = Math.min(120, w * d / 170);
      for (let i = 0; i < n; i++) { const x = x0 + rnd(gi * 311 + i) * w, z = z0 + rnd(gi * 97 + i + .37) * d; if (within(p, x, z)) add(x, z); }
    });
    const o = new THREE.Object3D(), n = T.length; if (!n) return;
    const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(.14, .2, 2.6, 5), new THREE.MeshLambertMaterial({color: 0x6b5442}), n);
    const crown = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1.9, 1), new THREE.MeshLambertMaterial({color: 0xffffff}), n), c = new THREE.Color();
    T.forEach(([x, z], i) => {
      const s = .75 + rnd(i) * .7; o.rotation.set(0, rnd(i + .3) * 6, 0); o.scale.set(s, s, s); o.position.set(x, 1.3 * s, z); o.updateMatrix(); trunk.setMatrixAt(i, o.matrix);
      o.scale.set(s, s * 1.25, s); o.position.y = 4.1 * s; o.updateMatrix(); crown.setMatrixAt(i, o.matrix); crown.setColorAt(i, c.setHSL(.24 + rnd(i + .7) * .07, .36, .33 + rnd(i + .1) * .1));
    });
    for (const m of [trunk, crown]) { m.castShadow = true; m.frustumCulled = false; this.scene.add(m); }
  }
  signals() {
    this.lamps = new Map(); const st = this.st, dark = new THREE.MeshLambertMaterial({color: 0x22272c}), pole = new THREE.MeshLambertMaterial({color: 0x7f878e});
    const bulb = new THREE.CircleGeometry(.15, 14), box = new THREE.BoxGeometry(.42, 1.2, .28), post = new THREE.CylinderGeometry(.08, .1, 6, 8), arm = new THREE.BoxGeometry(1, .12, .12), seen = [];
    for (const e of st.edges) if (e.sig) {
      const {c, g, back} = e.sig, n = st.nodes[e.b], k = c.id + '/' + g;
      if (!this.lamps.has(k)) this.lamps.set(k, {c, g, m: [0, 1, 2].map(() => new THREE.MeshBasicMaterial({color: 0x222222}))});
      const m = this.lamps.get(k).m, G = new THREE.Group(), w = e.r.width / 2, x = n.x - e.dx * (back - 2) - e.dz * (w + 1), z = n.z - e.dz * (back - 2) + e.dx * (w + 1);
      if (seen.some(s => Math.hypot(s[0] - x, s[1] - z) < 3)) continue; seen.push([x, z]);
      G.position.set(x, 0, z); G.rotation.y = Math.atan2(-e.dx, -e.dz); // local +z faces the driver, local -x is toward the road
      const P = new THREE.Mesh(post, pole); P.position.y = 3; P.castShadow = true; const L = Math.min(5, w + 1), A = new THREE.Mesh(arm, pole); A.scale.x = L; A.position.set(-L / 2, 5.9, 0); G.add(P, A);
      for (const [hx, hy] of [[0, 2.9], [-L, 5.6]]) { const b = new THREE.Mesh(box, dark); b.position.set(hx, hy, .12); G.add(b); [2, 1, 0].forEach((q, j) => { const l = new THREE.Mesh(bulb, m[q]); l.position.set(hx, hy + .37 - j * .37, .27); G.add(l); }); }
      this.scene.add(G);
    }
  }
  tick(t) {
    for (const {c, g, m} of this.lamps.values()) { const s = this.st.state(c, g, t); m[0].color.setHex(s === 0 ? 0x25ff7a : 0x0c3a20); m[1].color.setHex(s === 1 || s === 3 ? 0xffc21a : 0x43330a); m[2].color.setHex(s >= 2 ? 0xff2b22 : 0x450f0c); }
  }
  // Mount Vodno with the Millennium Cross, south of the centre
  vodno() {
    const v = [], c = [], H = x => 330 * Math.exp(-(((x + 500) / 2100) ** 2)) + 130 * Math.exp(-(((x - 2600) / 1200) ** 2)) + 18 * Math.sin(x / 210) + 10 * Math.sin(x / 83) + 40;
    const lo = new THREE.Color(0x7f9f86), hi = new THREE.Color(0x92adb0);
    for (let x = -5200; x < 5200; x += 130) for (let j = 0; j < 5; j++) {
      const P = (X, J) => [X, J ? H(X) * J / 5 * (1 + (J < 5 ? .12 * Math.sin(X / 170 + J * 2) : 0)) : 0, 2700 + J * 190], a = P(x, j), b = P(x + 130, j), d = P(x + 130, j + 1), e = P(x, j + 1), k = lo.clone().lerp(hi, j / 5 + .1 * Math.sin(x / 90 + j));
      for (const p of [a, d, b, a, e, d]) { v.push(...p); c.push(k.r, k.g, k.b); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
    this.scene.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({vertexColors: true, fog: false, side: THREE.DoubleSide})));
    const m = new THREE.MeshBasicMaterial({color: 0xf6f8f8, fog: false}), X = -500, y = H(X);
    const a = new THREE.Mesh(new THREE.BoxGeometry(9, 66, 9), m), b = new THREE.Mesh(new THREE.BoxGeometry(42, 9, 9), m); a.position.set(X, y + 33, 3640); b.position.set(X, y + 45, 3640); this.scene.add(a, b);
  }
}

// ---- signs -------------------------------------------------------------------------------
const Signs = {
  cache: new Map(),
  tex(kind, v) {
    const k = kind + v; if (this.cache.has(k)) return this.cache.get(k);
    const T = canvasTex(256, 256, c => {
      c.lineJoin = 'round'; c.textAlign = 'center'; c.textBaseline = 'middle';
      const circ = (r, f) => { c.beginPath(); c.arc(128, 128, r, 0, 7); c.fillStyle = f; c.fill(); }, txt = (s, y, z, f) => { c.fillStyle = f; c.font = `800 ${z}px "Fira Sans Condensed",Arial`; c.fillText(s, 128, y); }, sq = f => { c.fillStyle = '#fff'; c.fillRect(6, 6, 244, 244); c.fillStyle = f; c.fillRect(16, 16, 224, 224); };
      const poly = (p, f) => { c.beginPath(); p.forEach(([x, y], i) => i ? c.lineTo(x, y) : c.moveTo(x, y)); c.closePath(); c.fillStyle = f; c.fill(); };
      if (kind === 'limit') { circ(124, '#d0202b'); circ(92, '#fff'); txt(v, 136, 124, '#111'); }
      if (kind === 'noentry') { circ(124, '#fff'); circ(118, '#d0202b'); c.fillStyle = '#fff'; c.fillRect(44, 106, 168, 44); }
      if (kind === 'stop') { const o = r => [...Array(8)].map((_, i) => [128 + r * Math.cos((i + .5) * Math.PI / 4), 128 + r * Math.sin((i + .5) * Math.PI / 4)]); poly(o(126), '#fff'); poly(o(116), '#d0202b'); txt('STOP', 134, 88, '#fff'); }
      if (kind === 'yield') { poly([[6, 22], [250, 22], [128, 240]], '#d0202b'); poly([[56, 52], [200, 52], [128, 182]], '#fff'); }
      if (kind === 'prio') { poly([[128, 4], [252, 128], [128, 252], [4, 128]], '#fff'); poly([[128, 34], [222, 128], [128, 222], [34, 128]], '#ffcf24'); }
      if (kind === 'oneway') { sq('#0b4ea2'); poly([[128, 36], [196, 112], [152, 112], [152, 220], [104, 220], [104, 112], [60, 112]], '#fff'); }
      if (kind === 'cross') { sq('#0b4ea2'); poly([[128, 34], [220, 212], [36, 212]], '#fff'); c.fillStyle = '#111'; c.beginPath(); c.arc(128, 90, 12, 0, 7); c.fill(); c.strokeStyle = '#111'; c.lineWidth = 12; c.lineCap = 'round'; c.beginPath(); c.moveTo(128, 108); c.lineTo(124, 148); c.lineTo(146, 194); c.moveTo(124, 148); c.lineTo(104, 194); c.moveTo(102, 134); c.lineTo(128, 116); c.lineTo(152, 134); c.stroke(); }
      if (kind === 'cam') { sq('#0b4ea2'); c.fillStyle = '#fff'; c.fillRect(56, 52, 106, 62); poly([[168, 72], [204, 52], [204, 114], [168, 94]], '#fff'); txt('БЕЗБЕДЕН', 156, 46, '#fff'); txt('ГРАД', 202, 46, '#fff'); }
      if (kind === 'end') { sq('#0c7a3e'); txt('P', 118, 170, '#fff'); txt('ЦЕЛ', 212, 48, '#fff'); }
    });
    const m = new THREE.MeshBasicMaterial({map: T, transparent: true, alphaTest: .5}); this.cache.set(k, m); return m;
  },
  geo: null,
  make(kind, v, x, z, dx, dz, size = .95, h = 2.5) {
    this.geo ||= {p: new THREE.PlaneGeometry(1, 1), c: new THREE.CylinderGeometry(.04, .04, 1, 6), m: new THREE.MeshLambertMaterial({color: 0x8b939a}), b: new THREE.CircleGeometry(.42, 12)};
    const G = new THREE.Group(), q = this.geo, P = new THREE.Mesh(q.c, q.m), S = new THREE.Mesh(q.p, this.tex(kind, v)), B = new THREE.Mesh(q.b, q.m);
    P.scale.y = h + size / 2; P.position.y = P.scale.y / 2; S.scale.set(size, size, 1); S.position.set(0, h, .06); B.position.set(0, h, .03); B.rotation.y = Math.PI; B.scale.setScalar(size); G.add(P, S, B);
    G.position.set(x, 0, z); G.rotation.y = Math.atan2(-dx, -dz); return G;
  }
};

// ---- vehicles and people -----------------------------------------------------------------
const Models = {
  g: null,
  car(color, school) {
    if (!this.g) {
      const ex = (pts, w, b) => { const s = new THREE.Shape(); pts.forEach(([x, y], i) => i ? s.lineTo(x, y) : s.moveTo(x, y)); const g = new THREE.ExtrudeGeometry(s, {depth: w - 2 * b, bevelEnabled: true, bevelSize: b, bevelThickness: b, bevelSegments: 2}); g.translate(0, 0, -w / 2 + b); g.rotateY(-Math.PI / 2); return g; };
      // side profile: +x is the front, turned so that the car points along +z
      this.g = {
        body: ex([[-1.95, .38], [1.95, .38], [2, .66], [1.85, .8], [.95, .93], [-1.75, .95], [-2, .8]], 1.76, .09),
        cab: ex([[-1.7, .92], [1.05, .92], [.3, 1.38], [-1.2, 1.4]], 1.5, .06), roof: ex([[-1.22, 1.4], [.32, 1.38], [.2, 1.47], [-1.1, 1.48]], 1.42, .04),
        wheel: new THREE.CylinderGeometry(.33, .33, .22, 16).rotateZ(Math.PI / 2), hub: new THREE.CylinderGeometry(.19, .19, .23, 10).rotateZ(Math.PI / 2), lamp: new THREE.BoxGeometry(.38, .14, .06), sign: new THREE.BoxGeometry(1.0, .26, .22),
        glass: new THREE.MeshLambertMaterial({color: 0x2c3c49}), tyre: new THREE.MeshLambertMaterial({color: 0x1b1d20}), alloy: new THREE.MeshLambertMaterial({color: 0xb9c0c6}), head: new THREE.MeshBasicMaterial({color: 0xfff7d8}), tail: new THREE.MeshBasicMaterial({color: 0xa3141b})
      };
    }
    const g = this.g, G = new THREE.Group(), paint = new THREE.MeshPhongMaterial({color, shininess: 70, specular: 0x555555}), add = (a, m, x = 0, y = 0, z = 0, p = G) => { const o = new THREE.Mesh(a, m); o.position.set(x, y, z); o.castShadow = true; p.add(o); return o; };
    add(g.body, paint); add(g.cab, g.glass); add(g.roof, paint);
    G.userData.wheels = []; for (const [x, z] of [[.8, 1.25], [-.8, 1.25], [.8, -1.25], [-.8, -1.25]]) { const w = new THREE.Group(); w.position.set(x, .33, z); add(g.wheel, g.tyre, 0, 0, 0, w); add(g.hub, g.alloy, 0, 0, 0, w); G.add(w); G.userData.wheels.push(w); }
    const tail = school ? g.tail.clone() : g.tail; for (const x of [.6, -.6]) { add(g.lamp, g.head, x, .7, 2.06); add(g.lamp, tail, x, .76, -2.06); } G.userData.tail = tail;
    if (school) {
      const t = canvasTex(256, 64, c => { c.fillStyle = '#ffcf24'; c.fillRect(0, 0, 256, 64); c.fillStyle = '#111'; c.font = '800 38px "Fira Sans Condensed",Arial'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('АВТОШКОЛА', 128, 34); });
      const y = new THREE.MeshLambertMaterial({color: 0xffcf24}), f = new THREE.MeshBasicMaterial({map: t}); add(g.sign, [y, y, y, y, f, f], 0, 1.64, -.45);
      const am = [0, 1].map(() => new THREE.MeshBasicMaterial({color: 0xff9a1a, visible: false})); [[.84, 0], [-.84, 1]].forEach(([x, i]) => { for (const z of [2.0, -2.02]) add(new THREE.BoxGeometry(.2, .16, .12), am[i], x, .72, z); }); G.userData.ind = am;
    }
    return G;
  },
  ped(i) {
    const cl = [0xc0392b, 0x2f6fb0, 0xe0a030, 0x3c7d5a, 0x7a4b8c][i % 5], G = new THREE.Group(), M = c => new THREE.MeshLambertMaterial({color: c}), add = (g, m, x, y, z) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.castShadow = true; G.add(o); return o; };
    const leg = new THREE.CylinderGeometry(.08, .07, .8, 6); leg.translate(0, -.4, 0); const p = M(0x2b3340);
    G.userData.legs = [add(leg, p, .11, .82, 0), add(leg, p, -.11, .82, 0)]; add(new THREE.CylinderGeometry(.19, .23, .66, 8), M(cl), 0, 1.13, 0); add(new THREE.SphereGeometry(.15, 10, 8), M(0xe2b48f), 0, 1.62, 0); add(new THREE.SphereGeometry(.16, 10, 6, 0, 7, 0, 1.5), M(0x3a2a20), 0, 1.65, -.01); return G;
  }
};
