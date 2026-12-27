'use strict';
{
const $ = id => document.getElementById(id), clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const FAIL_AT = 15, TRAFFIC = 24;
let st, world, map, path, routeS = 0, mode = 'menu', exam = true, clock = 0, runTime = 0;
const keys = {}, car = {x: 0, z: 0, a: 0, v: 0, st: 0, belt: false, light: false, ind: 0, gear: 1};
let points = 0, errs = [], camHits = 0, cool = {}, camMode = 0, ais = [], peds = [], zones = [], signG = null, matched = null, done = null, overT = 0, wrongT = 0, leftT = 0, offT = 0, lostT = 0, autoInd = 0, firstRoute = null, crashT = 0, pressed = 0;

// ---- scene ----
const canvas = $('view'), R = new THREE.WebGLRenderer({canvas, antialias: true, powerPreference: 'high-performance'});
R.shadowMap.enabled = true; R.shadowMap.type = THREE.PCFSoftShadowMap; R.outputEncoding = THREE.LinearEncoding;
const scene = new THREE.Scene(); scene.fog = new THREE.Fog(0xc4dcec, 260, 1500);
const dome = new THREE.Mesh(new THREE.SphereGeometry(7000, 24, 24), new THREE.MeshBasicMaterial({side: THREE.BackSide, fog: false, depthWrite: false, map: canvasTex(8, 512, (c, w, h) => { const g = c.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#2f78bd'); g.addColorStop(.36, '#6fabdb'); g.addColorStop(.495, '#c4dcec'); g.addColorStop(1, '#c4dcec'); c.fillStyle = g; c.fillRect(0, 0, w, h); })})); dome.renderOrder = -50; scene.add(dome);
const cam = new THREE.PerspectiveCamera(62, 1, .3, 8000);
scene.add(new THREE.HemisphereLight(0xdcecff, 0xb8a98c, .6));
const sun = new THREE.DirectionalLight(0xfff0d2, .72); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -.0006; sun.shadow.normalBias = .05;
Object.assign(sun.shadow.camera, {left: -75, right: 75, top: 75, bottom: -75, near: 10, far: 420}); scene.add(sun, sun.target);
const me = Models.car(0xf4f6f7, true); scene.add(me);
const routeLine = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({color: 0x2f7bff, transparent: true, opacity: .5, depthWrite: false})); routeLine.frustumCulled = false; scene.add(routeLine);
function size() { const w = innerWidth, h = innerHeight; R.setPixelRatio(Math.min(devicePixelRatio || 1, 1.75)); R.setSize(w, h, false); cam.aspect = w / h; cam.fov = w < h ? 76 : 62; cam.updateProjectionMatrix(); }
addEventListener('resize', size); size();

// ---- sound ----
let ac = null, eng = null;
function audio() { if (ac) return; try { ac = new AudioContext(); const o = ac.createOscillator(), f = ac.createBiquadFilter(), g = ac.createGain(); o.type = 'sawtooth'; f.type = 'lowpass'; f.frequency.value = 220; g.gain.value = 0; o.connect(f).connect(g).connect(ac.destination); o.start(); eng = {o, f, g}; } catch (e) { ac = null; } }
function beep(f, d = .08, v = .05) { if (!ac) return; const o = ac.createOscillator(), g = ac.createGain(); o.frequency.value = f; g.gain.setValueAtTime(v, ac.currentTime); g.gain.exponentialRampToValueAtTime(.0001, ac.currentTime + d); o.connect(g).connect(ac.destination); o.start(); o.stop(ac.currentTime + d); }

// ---- map drawing, in the colours of an online street map ----
let sheet = null; const MS = 1.3, PADM = 80;
function drawSheet() {
  const [x1, z1, x2, z2] = map.bounds, c = document.createElement('canvas'); c.width = (x2 - x1 + 2 * PADM) * MS; c.height = (z2 - z1 + 2 * PADM) * MS;
  const g = c.getContext('2d'); g.fillStyle = '#f1f0ec'; g.fillRect(0, 0, c.width, c.height); g.scale(MS, MS); g.translate(PADM - x1, PADM - z1); g.lineJoin = g.lineCap = 'round';
  const line = (p, w, s) => { g.beginPath(); p.forEach(([x, z], i) => i ? g.lineTo(x, z) : g.moveTo(x, z)); g.lineWidth = w; g.strokeStyle = s; g.stroke(); };
  const fill = (p, s) => { g.beginPath(); p.forEach(([x, z], i) => i ? g.lineTo(x, z) : g.moveTo(x, z)); g.closePath(); g.fillStyle = s; g.fill(); };
  for (const [k, f] of map.areas) if (k !== 'w') fill(pairs(f), k === 'g' ? '#cfe8c4' : '#e7e3da');
  for (const [k, f] of map.areas) if (k === 'w') fill(pairs(f), '#9fd0ea');
  if (!map.areas.some(a => a[0] === 'w' && Math.abs(areaOf(pairs(a[1]))) > 20000)) for (const [w, f] of map.paths) if (w < 0) line(pairs(f), 62, '#9fd0ea');
  for (const p of world.polys) fill(p, '#dcd8d0');
  const rs = [...st.roads].sort((a, b) => a.rank - b.rank), P = r => r.p.map(i => [st.nodes[i].x, st.nodes[i].z]);
  for (const r of rs) line(P(r), r.width + 4, r.rank >= 3 ? '#e0b64f' : '#c9c7c2'); for (const r of rs) line(P(r), r.width + 1.5, r.rank >= 3 ? '#ffe08a' : '#fff');
  sheet = c;
}
function drawMap(cv, cx, cz, rot, scale, whole) {
  const g = cv.getContext('2d'), w = cv.width, h = cv.height, [x1, z1] = map.bounds; g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#f1f0ec'; g.fillRect(0, 0, w, h);
  g.translate(w / 2, whole ? h / 2 : h * .62); g.rotate(rot); g.scale(scale, scale); g.translate(-cx, -cz);
  g.drawImage(sheet, x1 - PADM, z1 - PADM, sheet.width / MS, sheet.height / MS); g.lineJoin = g.lineCap = 'round';
  if (path) { g.beginPath(); const N = st.nodes; if (whole) { path.edges.forEach((e, i) => { if (!i) g.moveTo(N[e.a].x, N[e.a].z); g.lineTo(N[e.b].x, N[e.b].z); }); } else { const p = path.at(routeS); g.moveTo(p.cx, p.cz); for (let i = path.idx(routeS); i < path.edges.length; i++) { const b = N[path.edges[i].b]; g.lineTo(b.x, b.z); } } g.lineWidth = (whole ? 7 : 11) / scale; g.strokeStyle = '#1a62e0'; g.stroke();
    const f = path.at(path.len); g.beginPath(); g.arc(f.cx, f.cz, 9 / scale, 0, 7); g.fillStyle = '#0c7a3e'; g.fill(); g.lineWidth = 3 / scale; g.strokeStyle = '#fff'; g.stroke(); }
  const dot = (x, z, r, c) => { g.beginPath(); g.arc(x, z, r / scale, 0, 7); g.fillStyle = c; g.fill(); g.lineWidth = 3 / scale; g.strokeStyle = '#fff'; g.stroke(); };
  if (whole) errs.forEach(e => dot(e.x, e.z, 8, e.cam ? '#10202e' : '#d0202b'));
  else { zones.forEach(q => dot(q.x, q.z, 8, '#10202e')); g.translate(car.x, car.z); g.rotate(-rot); g.scale(1 / scale, 1 / scale); g.beginPath(); g.moveTo(0, -20); g.lineTo(14, 16); g.lineTo(0, 8); g.lineTo(-14, 16); g.closePath(); g.fillStyle = '#d0202b'; g.fill(); g.lineWidth = 4; g.strokeStyle = '#fff'; g.stroke(); }
}

// ---- messages and penalties ----
function toast(title, sub = '', cls = '') { const d = document.createElement('div'); d.className = cls; const b = document.createElement('b'); b.textContent = title; d.append(b, sub); $('toasts').append(d); while ($('toasts').children.length > (innerWidth < 560 ? 2 : 3)) $('toasts').firstChild.remove(); setTimeout(() => d.remove(), 4800); }
const street = () => matched && matched.s.r.n || 'улица без име на мапата';
function fault(key, text, pts, opt = {}) {
  if (mode !== 'drive' || clock < (cool[key] || 0)) return; cool[key] = clock + (opt.cool || 7);
  points += pts; errs.push({text, pts, x: car.x, z: car.z, st: street(), cam: opt.cam}); $('pts').textContent = points;
  if (opt.cam) { camHits++; $('flash').className = ''; void $('flash').offsetWidth; $('flash').className = 'go'; toast('Безбеден град те сними', text + (pts ? `, ${pts} поени` : ''), 'cam'); beep(1300, .15); }
  else { toast(text, `${pts} казнени поени`, 'bad'); beep(190, .3, .09); }
  if (exam && (opt.fatal || points >= FAIL_AT)) finish(false, opt.fatal ? text + '. Испитот се прекинува.' : `Собра ${points} казнени поени, а границата е ${FAIL_AT}.`);
}
function finish(ok, why) {
  mode = 'end'; if (eng) eng.g.gain.value = 0;
  setTimeout(() => {
    $('hud').hidden = true; $('end').hidden = false; $('end').className = 'sheet ' + (ok ? 'pass' : 'fail');
    $('verdict').textContent = ok ? (exam ? 'Положи!' : 'Стигна на целта') : 'Не положи';
    $('why').textContent = `${why} Време ${Math.floor(runTime / 60)}:${String(Math.floor(runTime % 60)).padStart(2, '0')}, снимен од камера: ${camHits}.`;
    $('errs').replaceChildren(...errs.map(e => { const li = document.createElement('li'), s = document.createElement('span'), b = document.createElement('b'); s.textContent = `${e.text} (${e.st})`; b.textContent = `${e.pts} п.`; li.append(s, b); return li; }));
    const c = $('recap'); c.width = c.clientWidth * 2; c.height = c.clientHeight * 2; const xs = path.edges.map(e => st.nodes[e.a].x), zs = path.edges.map(e => st.nodes[e.a].z), a = Math.min(...xs), b = Math.max(...xs), d = Math.min(...zs), e = Math.max(...zs);
    drawMap(c, (a + b) / 2, (d + e) / 2, 0, Math.min(c.width / (b - a + 160), c.height / (e - d + 160)), true); $('again').focus({preventScroll: true});
  }, ok ? 500 : 1400);
}

// ---- route furniture: signs, cameras, finish ----
function furnish() {
  if (signG) scene.remove(signG); signG = new THREE.Group(); zones = [];
  const N = st.nodes, put = (kind, v, s, extra = 1.1, size, h) => { const p = path.at(clamp(s, 1, path.len)), w = p.e.r.width / 2 + extra; signG.add(Signs.make(kind, v, p.cx - p.dz * w, p.cz + p.dx * w, p.dx, p.dz, size, h)); };
  let lim = 0, at = -1e9;
  path.edges.forEach((e, i) => { const s = path.cum[i], turned = path.turns.some(t => Math.abs(t.s1 - s) < 2), a = N[e.a], ss = s + (a.nb.size > 2 ? a.w / 2 + 6 : 2); if (e.r.limit !== lim || turned || s - at > 420) if (ss < path.len - 8 && e.len > 4) { put('limit', e.r.limit, ss); lim = e.r.limit; at = s; } });
  path.stops.forEach(o => { if (o.kind !== 'sig') put(o.kind, '', o.s); });
  path.cross.forEach(o => put('cross', '', o.s - 3));
  // priority road before the junctions the route passes without lights
  let lp = -1e9; path.edges.forEach((e, i) => { const n = N[e.b], s = path.cum[i + 1]; if (n.nb.size > 2 && !n.cl && e.r.rank >= 3 && s - lp > 160 && s < path.len - 30 && !path.stops.some(o => Math.abs(o.s - s) < 45) && n.inn.every(q => q.r === e.r || q.r.rank < e.r.rank || q.r.n === e.r.n)) { put('prio', '', s - n.w / 2 - 14); lp = s; } });
  // no entry and one-way at the mouths of side streets along the route
  const seen = new Set();
  for (const e of path.edges) for (const q of N[e.b].inn) if (q.r.o && q.r.rank && q.len > 3 && N[e.b].nb.size > 2 && !seen.has(q.id) && !path.set.has(q) && !N[e.b].out.some(o => o.b === q.a)) {
    seen.add(q.id); const n = N[e.b], w = q.r.width / 2 + .9, b = n.w / 2 + 4, x = n.x - q.dx * b, z = n.z - q.dz * b; const X = x + q.dz * w, Z = z - q.dx * w; if (!st.onRoad(X, Z, .2)) signG.add(Signs.make('noentry', '', X, Z, -q.dx, -q.dz));
  }
  // Safe City: at every lit junction on the route, plus long straights
  const addCam = (s, sig) => { const p = path.at(s), w = p.e.r.width / 2 + 1.3, x = p.cx - p.dz * w, z = p.cz + p.dx * w; zones.push({s, sig, x, z, from: s - 55}); put('cam', '', s - 60, 1.3, 1.25, 2.9);
    const G = new THREE.Group(), g = new THREE.MeshLambertMaterial({color: 0xf0f2f3}), k = new THREE.MeshLambertMaterial({color: 0x14202b}), A = (geo, m, X, Y, Z) => { const o = new THREE.Mesh(geo, m); o.position.set(X, Y, Z); o.castShadow = true; G.add(o); }; const L = Math.min(5, p.e.r.width / 2 + 1);
    A(new THREE.CylinderGeometry(.1, .13, 6.8, 8), g, 0, 3.4, 0); A(new THREE.BoxGeometry(L, .14, .14), g, -L / 2, 6.7, 0); for (const X of [-L, -L * .45]) { A(new THREE.BoxGeometry(.3, .3, .75), g, X, 6.4, .1); A(new THREE.CylinderGeometry(.11, .11, .1, 10).rotateX(Math.PI / 2), k, X, 6.4, .5); }
    G.position.set(x, 0, z); G.rotation.y = Math.atan2(-p.dx, -p.dz); signG.add(G); };
  path.stops.filter(o => o.kind === 'sig' && o.s > 70).forEach(o => addCam(o.s + 1, o));
  for (let s = 260; s < path.len - 120; s += 60) if (!zones.some(z => Math.abs(z.s - s) < 380) && path.at(s).e.r.rank >= 3) addCam(s, null);
  put('end', '', path.len - 3, 1.3, 1.4, 2.8); scene.add(signG);
  const f = new Flat(), pts = path.edges.map(e => [N[e.a].x, N[e.a].z]); pts.push([N[path.edges[path.edges.length - 1].b].x, N[path.edges[path.edges.length - 1].b].z]);
  for (let s = 0; s < path.len - 2; s += 5) { const a = path.at(s), b = path.at(Math.min(path.len, s + 2.6)); if (a.e === b.e || Math.abs(wrap(Math.atan2(a.dx, a.dz) - Math.atan2(b.dx, b.dz))) < .5) { const L = Math.hypot(b.x - a.x, b.z - a.z); if (L > .3 && L < 4) f.rect((a.x + b.x) / 2, (a.z + b.z) / 2, (b.x - a.x) / L, (b.z - a.z) / L, L, .3); } }
  const g = f.mesh(0, 0).geometry; routeLine.geometry.dispose(); routeLine.geometry = g; routeLine.renderOrder = -11;
}
function freshMarks() { done = {turn: new Set(), stop: new Set(), cross: new Set(), ind: new Set(), slow: new Map(), spawn: new Set(), told: new Set()}; }

function start(isExam, keep) {
  audio(); exam = isExam; path = keep && firstRoute || st.examRoute(); firstRoute = path; begin();
}
function begin() {
  points = camHits = runTime = 0; errs = []; cool = {}; overT = wrongT = leftT = offT = lostT = crashT = 0; routeS = Math.min(6, path.edges[0].len / 2); freshMarks(); clearPeds();
  place(routeS); Object.assign(car, {belt: false, light: false, ind: 0}); matched = st.near(car.x, car.z, Math.sin(car.a), Math.cos(car.a), path.set);
  ais.forEach(a => scene.remove(a.m)); ais = []; furnish(); for (let i = 0; i < TRAFFIC; i++) spawn(35);
  $('menu').hidden = $('end').hidden = $('pause').hidden = true; $('hud').hidden = false; $('pts').textContent = 0; $('toasts').replaceChildren(); $('score').hidden = false; mode = 'drive'; camSnap = true;
  toast('Врзи појас и вклучи светла', matchMedia('(pointer:coarse)').matches ? 'Копчињата се долу.' : 'Копче B и копче L, па тргни.');
}
function place(s) { const p = path.at(clamp(s, 0, path.len)); car.x = p.x; car.z = p.z; car.a = Math.atan2(p.dx, p.dz); car.v = car.st = 0; }
function rescue() { if (!path) return; place(routeS); camSnap = true; crashT = 0; ais = ais.filter(a => { const n = Math.hypot(a.x - car.x, a.z - car.z) < 12; if (n) scene.remove(a.m); return !n; }); $('pause').hidden = true; if (mode === 'pause') mode = 'drive'; }

// ---- traffic ----
const PAINT = [0xb52a2a, 0x2c4f86, 0xd8d9d6, 0x30343a, 0x8f969c, 0x5d7f58, 0xf1efe9, 0xc99a3a];
function spawn(min = 130) {
  for (let k = 0; k < 14; k++) {
    const e = st.edges[Math.random() * st.edges.length | 0]; if (!e.core || e.r.rank < 2 || e.len < 8 || Math.random() > e.r.rank / 5) continue;
    const A = st.nodes[e.a], d = Math.hypot(A.x - car.x, A.z - car.z); if (d < min || d > 330 || ais.some(a => Math.hypot(a.x - A.x, a.z - A.z) < 14)) continue;
    const list = [e]; let L = e.len, c = e; while (L < 900) { const n = st.next(c).filter(o => o.core && (o.r.rank > 0)); if (!n.length) break; const w = n.map(o => (o.r.rank + .3) * (o.r === c.r ? 2 : 1)); let r = Math.random() * w.reduce((a, b) => a + b); c = n[w.findIndex(q => (r -= q) <= 0)] || n[0]; list.push(c); L += c.len; }
    const p = new Path(st, list), m = Models.car(PAINT[Math.random() * PAINT.length | 0]); scene.add(m);
    const a = {p, s: 3, v: 6, m, lane: Math.random() * 2 | 0, stuck: 0, ghost: 0, k: .82 + Math.random() * .16, spin: 0}; const q = p.smooth(3, a.lane); a.x = q.x; a.z = q.z; a.dx = q.dx; a.dz = q.dz; ais.push(a); return;
  }
}
function traffic(dt) {
  const hx = Math.sin(car.a), hz = Math.cos(car.a), bodies = [...ais.map(a => ({x: a.x, z: a.z, dx: a.dx, dz: a.dz, v: a.v, o: a})), {x: car.x, z: car.z, dx: hx, dz: hz, v: car.v, o: null}];
  for (const p of peds) if (p.on) bodies.push({x: p.x, z: p.z, dx: 0, dz: 0, v: 0, o: p, ped: true});
  for (const a of ais) {
    let t = a.p.at(a.s).e.r.limit / 3.6 * a.k, lim = 1e9, rl = 1e9;
    const f = a.p.smooth(Math.min(a.p.len, a.s + 9 + a.v * .5), a.lane), bend = Math.abs(wrap(Math.atan2(f.dx, f.dz) - Math.atan2(a.dx, a.dz))); t = Math.min(t, 13.9 - Math.min(9.5, bend * 9));
    for (const o of a.p.stops) { const d = o.s - 2.3 - a.s; if (d < -1 || d > 60) continue; if (o.kind === 'sig') { const q = st.state(o.c, o.g, clock); if (q >= 2 || q === 1 && d > a.v * a.v / 7) { lim = Math.min(lim, d); rl = Math.min(rl, d); } } else if (d < 25) t = Math.min(t, 2.5 + d * .35); }
    for (const b of bodies) { if (b.o === a) continue; const rx = b.x - a.x, rz = b.z - a.z, fw = rx * a.dx + rz * a.dz; if (fw < 0 || fw > 34) continue; const la = Math.abs(rx * -a.dz + rz * a.dx), al = b.dx * a.dx + b.dz * a.dz; if (a.ghost > 0 && b.o && !b.ped) continue; if (la < (b.ped ? 3 : al < -.5 ? 1.3 : 1.75) + (al > .5 ? 0 : fw * .02)) lim = Math.min(lim, fw - (b.ped ? 5 : 6.4)); }
    if (car.v > 1) for (const T of [.4, .8, 1.2, 1.7, 2.2]) { const rx = car.x + hx * car.v * T - a.x - a.dx * a.v * T, rz = car.z + hz * car.v * T - a.z - a.dz * a.v * T; if (Math.hypot(rx, rz) < 3 && (car.x - a.x) * a.dx + (car.z - a.z) * a.dz > -1) { lim = Math.min(lim, 1.5); break; } } // give the learner room
    const safe = lim < 1e8 ? Math.sqrt(Math.max(0, lim) * 2 * 3.2) : 99; t = Math.min(t, safe); a.v += clamp(t - a.v, -8 * dt, 2.2 * dt); if (a.v < .05) a.v = 0;
    a.stuck = a.v < .3 && rl > lim + .1 ? a.stuck + dt : 0; a.ghost = a.stuck > 7 ? 3 : a.ghost - dt; a.s += a.v * dt;
    const q = a.p.smooth(Math.min(a.p.len, a.s), a.lane), g = 1 - Math.exp(-dt * 7); a.x = q.x; a.z = q.z; a.dx += (q.dx - a.dx) * g; a.dz += (q.dz - a.dz) * g; const l = Math.hypot(a.dx, a.dz) || 1; a.dx /= l; a.dz /= l;
    a.m.position.set(a.x, 0, a.z); a.m.rotation.y = Math.atan2(a.dx, a.dz); a.spin += a.v * dt / .33; for (const w of a.m.userData.wheels) w.rotation.x = a.spin;
    a.dead = a.s > a.p.len - 4 || Math.hypot(a.x - car.x, a.z - car.z) > 380 || a.stuck > 14;
  }
  ais = ais.filter(a => { if (a.dead) scene.remove(a.m); return !a.dead; }); if (ais.length < TRAFFIC) spawn();
}

// ---- pedestrians ----
function clearPeds() { peds.forEach(p => scene.remove(p.m)); peds = []; }
function people(dt) {
  path.cross.forEach((o, i) => { const d = o.s - routeS; if (d < 42 && d > 20 && !done.spawn.has(i)) { done.spawn.add(i); if (Math.random() < .65) { const side = Math.random() < .5 ? 1 : -1, e = o.e, w = e.r.width / 2 + 1.6, m = Models.ped(i); scene.add(m); peds.push({m, n: o.n, e, side, w, o: -w, i, t: 0, wait: Math.random() * .8, on: true}); } } });
  for (const p of peds) {
    if ((p.wait -= dt) < 0) { const x = p.x, z = p.z, stopFor = Math.abs(p.o) > p.w - 1.4 && ais.some(a => Math.hypot(a.x - x, a.z - z) < 7 && a.v > 2); if (!stopFor) p.o += 1.45 * dt; }
    const o = p.o * p.side; p.x = p.n.x - p.e.dz * o; p.z = p.n.z + p.e.dx * o; p.t += dt * 7; p.m.position.set(p.x, 0, p.z); p.m.rotation.y = Math.atan2(-p.e.dz * p.side, p.e.dx * p.side);
    p.m.userData.legs.forEach((l, i) => l.rotation.x = p.wait < 0 && p.o < p.w ? Math.sin(p.t + i * Math.PI) * .5 : 0); p.on = p.o < p.w; p.road = p.on && Math.abs(p.o) < p.e.r.width / 2;
    if (!p.on && Math.hypot(p.x - car.x, p.z - car.z) > 60) p.gone = true;
  }
  peds = peds.filter(p => { if (p.gone) scene.remove(p.m); return !p.gone; });
}

// ---- the learner's car ----
function drive(dt) {
  const up = keys.up, dn = keys.down, hb = keys.brake; pressed = up || dn ? 1 : 0;
  if (crashT > 0) { crashT -= dt; car.v *= .8; } else {
    if (up) car.v += (car.v < 0 ? 8 : 3.4 * (1 - clamp(car.v / 38, 0, 1))) * dt;
    if (dn) car.v -= (car.v > .1 ? 8 : 2.2) * dt; if (hb) car.v -= Math.sign(car.v) * Math.min(Math.abs(car.v), 9 * dt);
    if (!up && !dn) car.v -= Math.sign(car.v) * Math.min(Math.abs(car.v), (.7 + Math.abs(car.v) * .035) * dt); car.v = clamp(car.v, -4, 38);
  }
  const max = clamp(6.2 / Math.max(6, car.v * car.v) * 2.6, .025, .62), want = ((keys.left ? 1 : 0) - (keys.right ? 1 : 0)) * max; // positive angle turns left
  car.st += clamp((car.auto != null ? clamp(car.auto, -.62, .62) : want) - car.st, -1.5 * dt, 1.5 * dt); car.a += car.v * Math.tan(car.st) / 2.6 * dt;
  const px = car.x, pz = car.z; car.x += Math.sin(car.a) * car.v * dt; car.z += Math.cos(car.a) * car.v * dt;
  const hx = Math.sin(car.a), hz = Math.cos(car.a), front = [car.x + hx * 1.95, car.z + hz * 1.95], rear = [car.x - hx * 1.95, car.z - hz * 1.95];
  for (const [x, z] of [front, rear]) if (!st.onRoad(x, z, 0) && world.hit(x, z)) { if (Math.abs(car.v) > 1.5) fault('wall', 'Удри во зграда', 5); car.x = px; car.z = pz; car.v *= -.2; break; }
  for (const a of ais) { let hit = false; for (const s of [-1.1, 1.1]) for (const q of [-1.1, 1.1]) if (Math.hypot(car.x + hx * s - a.x - a.dx * q, car.z + hz * s - a.z - a.dz * q) < 1.75) hit = true;
    if (hit) { const mine = car.v > 1.2; car.x = px; car.z = pz; a.dead = true; a.s = a.p.len; car.v = 0; if (mine) { crashT = 1; fault('crash', 'Судир со друго возило', 10, {fatal: true}); } else toast('Те допре друго возило', 'Не е твоја грешка.'); break; } }
  for (const p of peds) if (p.on && Math.abs(car.v) > .6 && Math.hypot(p.x - front[0] + hx * .4, p.z - front[1] + hz * .4) < 1.15) { crashT = 1.5; car.v = 0; p.gone = true; fault('ped', 'Удри пешак', 15, {fatal: true}); }
  me.position.set(car.x, 0, car.z); me.rotation.y = car.a; me.rotation.z = car.st * Math.min(1, car.v / 12) * .06; const w = me.userData.wheels; car.roll = (car.roll || 0) + car.v * dt / .33; w.forEach((o, i) => { o.rotation.order = 'YXZ'; o.rotation.x = car.roll; if (i < 2) o.rotation.y = car.st; });
  me.userData.tail.color.setHex(dn && car.v > .1 || hb ? 0xff2a2a : car.light ? 0xb5161e : 0x6b0f14);
  const bl = clock * 1.5 % 1 < .5, on = car.ind && bl; me.userData.ind.forEach((m, i) => m.visible = on && (i ? car.ind < 0 : car.ind > 0));
  if (car.ind && bl !== car.bl) beep(bl ? 900 : 700, .02, .03); car.bl = bl; $('bL').classList.toggle('blink', on && car.ind > 0); $('bR').classList.toggle('blink', on && car.ind < 0);
}

// ---- examiner ----
function examine(dt) {
  const hx = Math.sin(car.a), hz = Math.cos(car.a), kmh = car.v * 3.6, prevS = routeS; matched = st.near(car.x, car.z, hx, hz, path.set) || matched; if (!matched) return;
  const m = matched, r = m.s.r, lim = r.limit;
  if (car.v > 1.5) { if (!car.belt) fault('belt', 'Тргна без појас', 3, {cool: 1e9}); if (!car.light) fault('light', 'Тргна без светла', 2, {cool: 1e9}); }
  const zone = zones.find(z => routeS > z.from && routeS < z.s + 4);
  overT = kmh > lim + 4 ? overT + dt : 0; $('limit').textContent = lim; $('limit').classList.toggle('over', kmh > lim + 1);
  if (zone && kmh > lim + 4 && !zone.hit) { zone.hit = true; fault('cam', `${Math.round(kmh)} km/h каде што важи ${lim}`, kmh > lim + 20 ? 10 : 4, {cam: true, cool: 3}); overT = -4; }
  else if (overT > 1.2) { fault('speed', `Брзо возиш, ограничувањето е ${lim}`, kmh > lim + 20 ? 8 : 3, {cool: 9}); overT = 0; }
  const nodeNear = [m.s.e.a, m.s.e.b].some(i => { const n = st.nodes[i]; return n.nb.size > 2 && Math.hypot(n.x - car.x, n.z - car.z) < n.w / 2 + 10; });
  const dir = m.dot >= 0 ? 1 : -1; wrongT = r.o && r.rank && Math.abs(m.dot) > .75 && dir < 0 && car.v > 1.5 && !nodeNear && m.off < 0 ? wrongT + dt : 0; if (wrongT > 1) { fault('wrong', 'Возиш спротивно во еднонасочна улица', 10, {cool: 12}); wrongT = 0; }
  leftT = !r.o && r.rank && Math.abs(m.dot) > .9 && m.lat * dir < -.9 && car.v > 2 && !nodeNear && m.off < 0 ? leftT + dt : 0; if (leftT > 2) { fault('left', 'Возиш во лентата за спротивен правец', 5, {cool: 10}); leftT = 0; }
  const edge = nodeNear ? 2.6 : .8; offT = m.off > edge ? offT + dt : 0; if (m.off > edge) car.v *= 1 - Math.min(.5, dt * (car.v > 5 ? 1.6 : 0)); if (offT > .5) { fault('off', 'Излезе од коловозот', 4, {cool: 9}); offT = -3; }
  // progress along the route
  const pr = path.project(car.x, car.z, routeS), wayOff = pr.d > 24; if (!wayOff) { routeS = pr.s; }
  const p = path.at(routeS), against = hx * p.dx + hz * p.dz < -.5 && car.v > 1; lostT = wayOff || against ? lostT + dt : 0;
  if (lostT > 1.2) { lostT = 0; const e = m.dot >= 0 ? m.s.fwd : m.s.back, np = e && e.core && st.route(e, path.edges[path.edges.length - 1]); if (np) { path = new Path(st, np); routeS = path.project(car.x, car.z, 0).s; freshMarks(); furnish(); toast('Ја промаши насоката', 'Нова рута до истата цел, без казнени поени.'); return; } }
  const passed = s => prevS < s && routeS >= s && routeS - prevS < 25, nose = 2;
  path.turns.forEach((t, i) => { const d = t.s - routeS, want = t.side === 'L' ? 1 : -1; if (d < 45 && d > 1 && car.ind === want) done.ind.add(i); if (passed(t.s - .5) && !done.turn.has(i)) { done.turn.add(i); if (!done.ind.has(i)) fault('ind' + i, `Без ${want > 0 ? 'лев' : 'десен'} трепкач на свртување`, 3); } if (passed(t.s1 + 9) && car.ind === want) indicate(0); });
  path.stops.forEach((o, i) => {
    const d = o.s - routeS - nose; if (d < 14 && d > -3) done.slow.set(i, Math.min(done.slow.get(i) ?? 99, Math.abs(car.v)));
    if (!passed(o.s - nose + .6) || done.stop.has(i) || car.v < .3) return; done.stop.add(i);
    if (o.kind === 'sig') { if (st.state(o.c, o.g, clock) >= 2) fault('red', 'Помина на црвено светло', 15, {fatal: true, cam: true}); }
    else { if (o.kind === 'stop' && (done.slow.get(i) ?? 99) > .7) fault('stop', 'Не застана на STOP', 8);
      if (ais.some(a => { const rx = o.n.x - a.x, rz = o.n.z - a.z, q = Math.hypot(rx, rz); return q < 20 && a.v > 3.5 && (rx * a.dx + rz * a.dz) / q > .8 && Math.abs(a.dx * p.dx + a.dz * p.dz) < .75; }) && car.v > 2) fault('yield', 'Не отстапи предимство', 8); }
  });
  path.cross.forEach((o, i) => { if (passed(o.s - nose - 1) && !done.cross.has(i) && car.v > .8) { done.cross.add(i); if (peds.some(q => q.i === i && q.road && Math.hypot(q.x - car.x - hx * 2, q.z - car.z - hz * 2) < 5)) fault('pass', 'Не го пропушти пешакот', 8); } });
  // instructions
  const t = path.turns.find(t => t.s > routeS - 2), left = path.len - routeS; let sh, txt, d;
  if (t) { d = Math.max(0, t.s - routeS); sh = t.sharp ? 'U' + t.side : t.side; txt = (t.sharp ? 'полукружно ' : 'сврти ') + (t.side === 'L' ? 'лево' : 'десно') + (t.name ? ', ' + t.name : ''); if (d < 90 && !done.told.has(t)) { done.told.add(t); beep(660, .12); } }
  else { d = left; sh = 'F'; txt = 'застани кај знакот ЦЕЛ'; }
  if (d > 260 && t) { sh = 'S'; txt = 'вози право'; } $('dist').textContent = d < 12 ? 'Сега' : `По ${Math.round(d / 10) * 10} m`; $('say').textContent = txt; arrow(sh);
  $('kmh').textContent = Math.round(Math.abs(kmh)); $('street').textContent = r.n || 'Улица'; $('left').textContent = `Уште ${(left / 1000).toFixed(1).replace('.', ',')} km`;
  if (left < 22 && Math.abs(car.v) < .4) finish(true, points ? `Стигна со ${points} казнени поени.` : 'Стигна без ниту една грешка.');
}
const ARR = {S: 'M24 42V8M12 20 24 8l12 12', L: 'M34 42V20H10M20 9 9 20l11 11', R: 'M14 42V20h24M28 9l11 11-11 11', UL: 'M36 42V18q0-9-9-9t-9 9v16M8 25l10 10 10-10', UR: 'M12 42V18q0-9 9-9t9 9v16M20 25l10 10 10-10', F: 'M14 42V8h22l-5 8 5 8H14'};
let lastA = ''; const arrow = k => { if (k !== lastA) { lastA = k; $('arrow').firstElementChild.setAttribute('d', ARR[k]); } };

// ---- camera ----
let camSnap = true; const cp = new THREE.Vector3(), cl = new THREE.Vector3(), tp = new THREE.Vector3(), tl = new THREE.Vector3();
function view(dt) {
  const hx = Math.sin(car.a), hz = Math.cos(car.a); me.visible = true;
  if (mode === 'menu') { const a = clock * .03 + 2.3; cam.position.set(Math.cos(a) * 240, 95, Math.sin(a) * 240); cam.lookAt(0, 0, 0); sun.target.position.set(0, 0, 0); }
  else {
    if (camMode === 0) { let k = 1; for (const q of [.4, .6, .8, 1]) if (world.hit(car.x - hx * 7.6 * q, car.z - hz * 7.6 * q)) { k = q - .2; break; } tp.set(car.x - hx * 7.6 * k, 3.3, car.z - hz * 7.6 * k); tl.set(car.x + hx * 9, 1.1, car.z + hz * 9); }
    if (camMode === 1) { tp.set(car.x + hx * .35, 1.42, car.z + hz * .35); tl.set(car.x + hx * 20, 1.2, car.z + hz * 20); me.visible = false; }
    if (camMode === 2) { tp.set(car.x - hx * 8 , 62, car.z - hz * 8); tl.set(car.x + hx * 14, 0, car.z + hz * 14); }
    const k = camSnap || camMode === 1 ? 1 : 1 - Math.exp(-dt * 7); camSnap = false; cp.lerp(tp, k); cl.lerp(tl, k); cam.position.copy(cp); cam.lookAt(cl); sun.target.position.set(car.x + hx * 25, 0, car.z + hz * 25);
  }
  dome.position.copy(cam.position); sun.position.copy(sun.target.position).add(tl.set(-110, 170, 95));
}

// ---- loop ----
let last = 0, frame = 0;
function step(dt) { clock += dt; if (mode === 'drive') { runTime += dt; drive(dt); traffic(dt); people(dt); if (mode === 'drive') examine(dt); } else if (mode === 'end') traffic(dt); }
function loop(t) {
  requestAnimationFrame(loop); const dt = Math.min(.1, (t - last) / 1000 || 0); last = t;
  if (mode !== 'pause') { const n = Math.ceil(dt / .034) || 1; for (let i = 0; i < n; i++) step(dt / n); }
  world.tick(clock); view(dt); routeLine.visible = mode !== 'menu'; R.render(scene, cam);
  if (mode === 'drive' && frame++ % 3 === 0) drawMap($('mini'), car.x, car.z, car.a - Math.PI, 1.7);
  if (eng) { const on = mode === 'drive'; eng.o.frequency.value = 42 + (Math.abs(car.v) * 7) % 48 + Math.abs(car.v) * 1.6; eng.g.gain.value = on ? .022 + pressed * .014 : 0; }
}

// ---- controls ----
const KEY = {ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down', ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', Space: 'brake'};
const indicate = d => { car.ind = car.ind === d ? 0 : d; };
const flip = (k, b) => { car[k] = !car[k]; $(b).classList.toggle('on', car[k]); beep(500, .05); };
const pause = () => { if (mode === 'drive') { mode = 'pause'; $('pause').hidden = false; $('resume').focus(); } else if (mode === 'pause') { mode = 'drive'; $('pause').hidden = true; } for (const k in keys) keys[k] = false; };
const ACT = {KeyQ: () => indicate(1), KeyE: () => indicate(-1), KeyB: () => flip('belt', 'bBelt'), KeyL: () => flip('light', 'bLight'), KeyC: () => { camMode = (camMode + 1) % 3; camSnap = true; }, KeyR: rescue};
addEventListener('keydown', e => { if (e.code === 'Escape') return pause(); if (mode !== 'drive' || e.ctrlKey || e.metaKey) return; if (KEY[e.code]) { keys[KEY[e.code]] = true; e.preventDefault(); } else if (ACT[e.code] && !e.repeat) ACT[e.code](); });
addEventListener('keyup', e => { if (KEY[e.code]) keys[KEY[e.code]] = false; }); addEventListener('blur', () => { for (const k in keys) keys[k] = false; if (mode === 'drive' && !window.__test) pause(); });
document.querySelectorAll('#touch button').forEach(b => { const k = b.dataset.k; b.addEventListener('pointerdown', e => { keys[k] = true; b.setPointerCapture(e.pointerId); e.preventDefault(); }); for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(n, () => { keys[k] = false; }); b.addEventListener('contextmenu', e => e.preventDefault()); });
for (const [b, k] of [['bL', 'KeyQ'], ['bR', 'KeyE'], ['bBelt', 'KeyB'], ['bLight', 'KeyL'], ['bCam', 'KeyC']]) $(b).addEventListener('click', e => { ACT[k](); e.currentTarget.blur(); });
const go = (ex, keep) => { $('bBelt').classList.remove('on'); $('bLight').classList.remove('on'); start(ex, keep); document.activeElement.blur(); };
const menu = () => { mode = 'menu'; $('hud').hidden = $('end').hidden = $('pause').hidden = true; $('menu').hidden = false; };
$('goExam').onclick = () => go(true); $('goFree').onclick = () => go(false); $('again').onclick = () => go(exam); $('same').onclick = () => go(exam, true); $('home').onclick = $('quit').onclick = menu; $('bPause').onclick = $('resume').onclick = pause; $('reset').onclick = rescue;

// ---- load ----
(async () => {
  try {
    const res = await fetch('map.json'); if (!res.ok) throw new Error(res.status); const rd = res.body.getReader(), parts = []; let n = 0;
    for (;;) { const {done: d, value} = await rd.read(); if (d) break; parts.push(value); n += value.length; $('load').textContent = `Се вчитува мапата… ${Math.round(n / 1024)} KB`; }
    map = JSON.parse(await new Blob(parts).text()); $('load').textContent = 'Се гради градот…'; await new Promise(r => setTimeout(r, 30)); if (document.fonts) await Promise.race([document.fonts.load('800 40px "Fira Sans Condensed"', 'АБВ 50'), new Promise(r => setTimeout(r, 1500))]).catch(() => {});
    st = new Streets(map); world = new World(map, st, scene); drawSheet(); me.position.set(0, -50, 0); $('load').hidden = true; $('goExam').disabled = $('goFree').disabled = false; requestAnimationFrame(loop);
    if (window.__test) window.__game = {car, keys, st, step, world, indicate, flip, setCam: m => { camMode = m; camSnap = true; }, get path() { return path; }, get s() { return routeS; }, get mode() { return mode; }, get clock() { return clock; }, get errs() { return errs; }, get peds() { return peds; }, get ais() { return ais; }, get zones() { return zones; }, info: () => R.info.render, freeze: v => { mode = v ? 'frozen' : 'drive'; }};
  } catch (e) { $('load').textContent = 'Мапата не се вчита. Освежи ја страницата.'; console.error(e); }
})();
}
