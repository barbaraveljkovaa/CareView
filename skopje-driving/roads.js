'use strict';
// Street graph, routing, traffic lights and stop points. Coordinates: x east, z south, metres.
const LANE = 3.3;
const RANK = {motorway: 7, trunk: 6, primary: 5, secondary: 4, tertiary: 3, unclassified: 2, residential: 2, living_street: 1, service: 0};
const rankOf = r => RANK[r.c.replace('_link', '')] ?? 0;
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));

class Heap {
  constructor() { this.a = []; }
  push(k, v) { const a = this.a; let i = a.push([k, v]) - 1; while (i) { const p = i - 1 >> 1; if (a[p][0] <= a[i][0]) break; [a[p], a[i]] = [a[i], a[p]]; i = p; } }
  pop() {
    const a = this.a, top = a[0], last = a.pop();
    if (a.length) { a[0] = last; let i = 0; for (;;) { let c = 2 * i + 1; if (c >= a.length) break; if (c + 1 < a.length && a[c + 1][0] < a[c][0]) c++; if (a[i][0] <= a[c][0]) break; [a[i], a[c]] = [a[c], a[i]]; i = c; } }
    return top;
  }
  get size() { return this.a.length; }
}

class Streets {
  constructor(map) {
    this.nodes = map.nodes.map(([x, z, f, d]) => ({x, z, f, d, out: [], inn: [], nb: new Set(), w: 0, rank: 0}));
    this.roads = map.roads; this.edges = []; this.segs = []; this.grid = new Map();
    for (const r of this.roads) {
      const rk = r.rank = rankOf(r);
      r.lanes = r.l || (r.o ? (rk >= 4 ? 2 : 1) : 2);
      r.width = rk === 0 && !r.l ? (r.o ? 4 : 5.2) : Math.max(r.o ? 4.6 : 6.4, r.lanes * LANE);
      r.limit = r.s || (r.c === 'living_street' ? 20 : 50);
      for (let i = 1; i < r.p.length; i++) {
        const a = r.p[i - 1], b = r.p[i], A = this.nodes[a], B = this.nodes[b];
        if (Math.hypot(B.x - A.x, B.z - A.z) < .05) continue;
        A.nb.add(b); B.nb.add(a);
        for (const n of [A, B]) { n.w = Math.max(n.w, r.width); n.rank = Math.max(n.rank, rk); }
        const seg = {r, fwd: null, back: null};
        if (r.o >= 0) seg.fwd = this.edge(a, b, r, 1);
        if (r.o <= 0) seg.back = this.edge(b, a, r, -1);
        seg.e = seg.fwd || seg.back; this.segs.push(seg);
        const e = seg.e, P = this.nodes[e.a], Q = this.nodes[e.b], m = 12;
        for (let gx = Math.floor((Math.min(P.x, Q.x) - m) / 40); gx <= Math.floor((Math.max(P.x, Q.x) + m) / 40); gx++)
          for (let gz = Math.floor((Math.min(P.z, Q.z) - m) / 40); gz <= Math.floor((Math.max(P.z, Q.z) + m) / 40); gz++) {
            const k = gx + ',' + gz; if (!this.grid.has(k)) this.grid.set(k, []); this.grid.get(k).push(seg);
          }
      }
    }
    this.ban = new Map(); this.only = new Map();
    for (const [f, v, t, only] of map.restr) {
      const m = only ? this.only : this.ban, k = f + '>' + v; if (!m.has(k)) m.set(k, new Set()); m.get(k).add(t);
    }
    this.core(); this.lights();
  }
  edge(a, b, r, dir) {
    const A = this.nodes[a], B = this.nodes[b], len = Math.hypot(B.x - A.x, B.z - A.z);
    const e = {id: this.edges.length, a, b, r, dir, len, dx: (B.x - A.x) / len, dz: (B.z - A.z) / len, sig: null};
    this.edges.push(e); A.out.push(e); B.inn.push(e); return e;
  }
  next(e) {
    const k = e.r.w + '>' + e.b, ban = this.ban.get(k), only = this.only.get(k);
    return this.nodes[e.b].out.filter(o => o.b !== e.a && !(ban && ban.has(o.r.w)) && !(only && !only.has(o.r.w)));
  }
  // Keep the largest set of streets where every point can reach every other one.
  core() {
    const walk = (s, dir) => { const seen = new Set([s]), q = [s]; while (q.length) { const n = this.nodes[q.pop()]; for (const e of dir ? n.out : n.inn) { const m = dir ? e.b : e.a; if (!seen.has(m)) { seen.add(m); q.push(m); } } } return seen; };
    let best = new Set(); const tried = new Set();
    for (let i = 0; i < this.nodes.length; i++) {
      if (tried.has(i) || !this.nodes[i].out.length) continue;
      const f = walk(i, 1), b = walk(i, 0), both = new Set([...f].filter(n => b.has(n)));
      both.forEach(n => tried.add(n)); tried.add(i);
      if (both.size > best.size) best = both;
      if (best.size > this.nodes.length / 2) break;
    }
    for (const e of this.edges) e.core = best.has(e.a) && best.has(e.b);
  }
  lights() {
    const S = this.nodes.filter(n => n.f & 1 && n.nb.size); this.clusters = [];
    for (const n of S) {
      if (n.cl) continue;
      const c = {nodes: [n], id: this.clusters.length}; n.cl = c;
      for (let i = 0; i < c.nodes.length; i++) for (const m of S)
        if (!m.cl && Math.hypot(m.x - c.nodes[i].x, m.z - c.nodes[i].z) < 38 && Math.hypot(m.x - n.x, m.z - n.z) < 65) { m.cl = c; c.nodes.push(m); }
      c.x = c.nodes.reduce((s, m) => s + m.x, 0) / c.nodes.length; c.z = c.nodes.reduce((s, m) => s + m.z, 0) / c.nodes.length;
      this.clusters.push(c);
    }
    for (const c of this.clusters) {
      const inn = c.nodes.flatMap(n => n.inn); if (!inn.length) continue;
      const main = inn.reduce((a, b) => b.r.rank > a.r.rank ? b : a);
      for (const e of inn) {
        const n = this.nodes[e.b];
        if (n.d && n.nb.size < 3 && n.d !== e.dir) continue;
        if ((c.x - n.x) * e.dx + (c.z - n.z) * e.dz < -5) continue;             // already past the junction
        const g = Math.abs(e.dx * main.dx + e.dz * main.dz) > .7 ? 0 : 1;
        e.sig = {c, g, back: n.nb.size > 2 ? n.w / 2 + 4.5 : 1.5};
      }
    }
  }
  // 0 green, 1 yellow, 2 red, 3 red+yellow
  state(c, g, t) {
    let p = (t + c.id * 7.3) % 42; if (g) p = (p + 21) % 42;
    return p < 15 ? 0 : p < 18 ? 1 : p < 40.5 ? 2 : 3;
  }
  near(x, z, hx, hz, prefer) {
    let best = null, bs = 1e9;
    for (const s of this.grid.get(Math.floor(x / 40) + ',' + Math.floor(z / 40)) || []) {
      const e = s.e, A = this.nodes[e.a], t = Math.max(0, Math.min(e.len, (x - A.x) * e.dx + (z - A.z) * e.dz));
      const px = A.x + e.dx * t, pz = A.z + e.dz * t, d = Math.hypot(x - px, z - pz), dot = e.dx * hx + e.dz * hz;
      const sc = Math.max(0, d - s.r.width / 2) * 3 + d * .3 + 6 * (1 - Math.abs(dot)) - (prefer && (prefer.has(s.fwd) || prefer.has(s.back)) ? 2 : 0);
      if (sc < bs) { bs = sc; best = {s, d, t, dot, px, pz, off: d - s.r.width / 2, lat: (x - A.x) * -e.dz + (z - A.z) * e.dx}; }
    }
    return best;
  }
  onRoad(x, z, m) {
    for (const s of this.grid.get(Math.floor(x / 40) + ',' + Math.floor(z / 40)) || []) {
      const e = s.e, A = this.nodes[e.a], t = Math.max(0, Math.min(e.len, (x - A.x) * e.dx + (z - A.z) * e.dz));
      if (Math.hypot(x - A.x - e.dx * t, z - A.z - e.dz * t) < s.r.width / 2 + m) return true;
    }
    return false;
  }
  route(from, to, jitter = 0) {
    const D = new Map([[from, 0]]), prev = new Map(), h = new Heap(), done = new Set(), J = new Map(); h.push(0, from);
    while (h.size) {
      const [d, e] = h.pop(); if (done.has(e)) continue; done.add(e);
      if (e === to) { const p = [e]; let c = e; while (prev.has(c)) p.push(c = prev.get(c)); return p.reverse(); }
      for (const o of this.next(e)) {
        if (!o.core || done.has(o)) continue;
        if (!J.has(o)) J.set(o, 1 + Math.random() * jitter);
        const nd = d + o.len * J.get(o) * (o.r.rank ? 1 : 3) + (o.r === e.r ? 0 : 8);
        if (nd < (D.get(o) ?? 1e9)) { D.set(o, nd); prev.set(o, e); h.push(nd, o); }
      }
    }
    return null;
  }
  examRoute() {
    const ok = this.edges.filter(e => e.core && e.r.rank >= 2 && e.len > 18), pick = () => ok[Math.random() * ok.length | 0];
    let best = null, score = -1e9;
    for (let i = 0; i < 40; i++) {
      const a = pick(), b = pick(), c = pick(), p = this.route(a, b, 1.5), q = p && this.route(b, c, 1.5); if (!q) continue;
      const path = new Path(this, p.concat(q.slice(1)));
      const uniq = new Set(path.edges).size / path.edges.length;
      const sc = -Math.abs(path.len - 1900) / 100 + Math.min(path.turns.length, 9) * 2 + Math.min(path.stops.filter(s => s.kind === 'sig').length, 4) * 2.5 + uniq * 20;
      if (sc > score) { score = sc; best = path; }
      if (i > 18 && score > 25) break;
    }
    return best;
  }
}

class Path {
  constructor(st, edges) {
    this.st = st; this.edges = edges; this.set = new Set(edges); this.cum = [0];
    for (const e of edges) this.cum.push(this.cum[this.cum.length - 1] + e.len);
    this.len = this.cum[edges.length]; this.findTurns(); this.findStops();
  }
  idx(s) { let a = 0, b = this.edges.length - 1; while (a < b) { const m = a + b + 1 >> 1; if (this.cum[m] <= s) a = m; else b = m - 1; } return a; }
  at(s, lane = 0) {
    const i = this.idx(s), e = this.edges[i], A = this.st.nodes[e.a], t = s - this.cum[i];
    // lane 0 is the rightmost one
    const per = e.r.o ? e.r.lanes : Math.max(1, Math.floor(e.r.lanes / 2)), l = Math.min(lane, per - 1);
    const off = Math.max(0, e.r.width / 2 - (e.r.width / (e.r.o ? per : 2 * per)) * (l + .5));
    return {x: A.x + e.dx * t - e.dz * off, z: A.z + e.dz * t + e.dx * off, cx: A.x + e.dx * t, cz: A.z + e.dz * t, dx: e.dx, dz: e.dz, e, off};
  }
  smooth(s, lane) {
    const a = this.at(Math.max(0, s - 3.5), lane), m = this.at(s, lane), b = this.at(Math.min(this.len, s + 3.5), lane);
    const dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1;
    return {x: (a.x + 2 * m.x + b.x) / 4, z: (a.z + 2 * m.z + b.z) / 4, dx: dx / l, dz: dz / l, e: m.e};
  }
  findTurns() {
    this.turns = []; const N = this.st.nodes, c = [];
    for (let i = 0; i < this.edges.length - 1; i++) if (N[this.edges[i].b].nb.size > 2) {
      const s = this.cum[i + 1], l = c[c.length - 1]; if (l && s - l.s1 < 26) { l.s1 = s; l.i1 = i; } else c.push({s, s1: s, i, i1: i});
    }
    for (const k of c) {
      const a = this.at(Math.max(0, k.s - 14)), b = this.at(Math.min(this.len, k.s1 + 14)), d = wrap(Math.atan2(b.dx, b.dz) - Math.atan2(a.dx, a.dz));
      if (Math.abs(d) < .6) continue;
      this.turns.push({s: k.s, s1: k.s1, side: d < 0 ? 'R' : 'L', sharp: Math.abs(d) > 2.5, name: b.e.r.n});
    }
  }
  findStops() {
    const N = this.st.nodes; this.stops = []; this.cross = []; let last = null, ls = -1e9;
    for (let i = 0; i < this.edges.length; i++) {
      const e = this.edges[i], n = N[e.b], s = this.cum[i + 1];
      if (e.sig && !(last === e.sig.c && s - ls < 75)) { this.stops.push({kind: 'sig', s: s - e.sig.back, c: e.sig.c, g: e.sig.g, n}); last = e.sig.c; ls = s; }
      if (n.f & 12 && (!n.d || n.d === e.dir)) {
        let ahead = 0, j = i; while (j < this.edges.length - 1 && N[this.edges[j].b].nb.size < 3) ahead += this.edges[++j].len;
        let back = 0; j = i; while (j >= 0 && N[this.edges[j].a].nb.size < 3) back += this.edges[j--].len;
        if (n.d || ahead <= back) this.stops.push({kind: n.f & 4 ? 'stop' : 'yield', s: s - (n.nb.size > 2 ? n.w / 2 + 3 : 0), n: N[this.edges[Math.min(i + 1, this.edges.length - 1)].b]});
      } else if (n.nb.size > 2 && n.rank > e.r.rank && n.rank >= 2 && !n.cl && !(last && s - ls < 60) && !this.stops.some(o => o.kind !== 'sig' && s - o.s < 30))
        this.stops.push({kind: 'yield', s: s - n.w / 2 - 2.5, n, guess: true});
      if (n.f & 2 && !(n.f & 17) && !this.st.clusters.some(c => c.nodes.some(m => Math.hypot(m.x - n.x, m.z - n.z) < 32))) this.cross.push({s, n, e});
    }
    this.stops = this.stops.filter(o => o.s > 14 && o.s < this.len - 5);
    this.cross = this.cross.filter(o => o.s > 30 && o.s < this.len - 12);
  }
  project(x, z, near, back = 25, fwd = 45) {
    let best = {d: 1e9, s: near};
    for (let i = this.idx(Math.max(0, near - back)); i < this.edges.length && this.cum[i] < near + fwd; i++) {
      const e = this.edges[i], A = this.st.nodes[e.a], t = Math.max(0, Math.min(e.len, (x - A.x) * e.dx + (z - A.z) * e.dz));
      const d = Math.hypot(x - A.x - e.dx * t, z - A.z - e.dz * t); if (d < best.d) best = {d, s: this.cum[i] + t};
    }
    return best;
  }
}
if (typeof module !== 'undefined') module.exports = {Streets, Path};
