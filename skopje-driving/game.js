'use strict';
{
const $ = id => document.getElementById(id), FAIL_AT = 15, coarse = matchMedia('(pointer:coarse)').matches;
// cars and people out on the street, by hour of the day (0 to 1)
const BUSY = [.12, .08, .06, .05, .08, .2, .5, .85, 1, .8, .75, .85, 1, 1, .9, .95, 1, .95, .85, .7, .55, .42, .3, .2];
let st, world, map, path, area = 'debar', routeS = 0, mode = 'load', exam = true, clock = 0, runTime = 0, hour0 = 12, busy = 1;
const keys = {}, D = new Drive(), car = {x: 0, z: 0, a: 0, st: 0, belt: false, light: false, ind: 0, get v() { return D.v; }, set v(q) { D.v = q; }};
let points = 0, errs = [], camHits = 0, cool = {}, camMode = 0, ais = [], peds = [], walkers = [], matched = null, done = null, overT = 0, wrongT = 0, leftT = 0, offT = 0, lostT = 0, firstRoute = null, crashT = 0, parkT = 0, look = 0, lookX = 0, flagS = null;

// ---- scene ----
const canvas = $('view'), R = new THREE.WebGLRenderer({canvas, antialias: true, powerPreference: 'high-performance'});
R.shadowMap.enabled = true; R.shadowMap.type = THREE.PCFSoftShadowMap; R.shadowMap.autoUpdate = false; R.outputEncoding = THREE.sRGBEncoding; R.toneMapping = THREE.ACESFilmicToneMapping; R.toneMappingExposure = .82;
const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(62, 1, .06, 8000), back = new THREE.PerspectiveCamera(16, 3.55, .3, 8000), sky = new Daylight(scene);
Models.reflections();
const me = Models.school(); me.visible = false; scene.add(me); const crowd = new Crowd(scene);
const beam = new THREE.SpotLight(lin(0xfff0d0), 0, 60, .55, .6, 1.2); beam.position.set(0, .8, 1.9); beam.target.position.set(0, -.4, 14); me.add(beam, beam.target);
const routeLine = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({color: 0x2f7bff, transparent: true, opacity: .55, depthWrite: false})); routeLine.frustumCulled = false; routeLine.visible = false; scene.add(routeLine);
function size() { const w = innerWidth, h = innerHeight; R.setPixelRatio(Math.min(devicePixelRatio || 1, coarse ? 1.4 : 1.75)); R.setSize(w, h, false); cam.aspect = w / h; cam.fov = w < h ? 82 : 60; cam.updateProjectionMatrix(); }
addEventListener('resize', size); size();

// ---- sound and voice ----
let ac = null, eng = null, voice = null, mk = null; const LINES = {}, speaker = new Audio();
const findVoice = () => { mk = self.speechSynthesis ? speechSynthesis.getVoices().find(v => /^mk/i.test(v.lang)) || null : null; }; if (self.speechSynthesis) { findVoice(); speechSynthesis.addEventListener('voiceschanged', findVoice); }
function audio() { if (ac) return; try { ac = new AudioContext(); const g = ac.createGain(), f = ac.createBiquadFilter(), o = [1, 2, .5].map((k, i) => { const q = ac.createOscillator(), a = ac.createGain(); q.type = i ? 'triangle' : 'sawtooth'; a.gain.value = [.5, .35, .7][i]; q.connect(a).connect(f); q.start(); return [q, k]; }); f.type = 'lowpass'; f.frequency.value = 300; g.gain.value = 0; f.connect(g).connect(ac.destination); eng = {o, f, g}; } catch (e) { ac = null; } }
function beep(f, d = .08, v = .05) { if (!ac) return; const o = ac.createOscillator(), g = ac.createGain(); o.frequency.value = f; g.gain.setValueAtTime(v, ac.currentTime); g.gain.exponentialRampToValueAtTime(.0001, ac.currentTime + d); o.connect(g).connect(ac.destination); o.start(); o.stop(ac.currentTime + d); }
let lastSaid = 'prep', lineT = 0;
function say(id, keep = true) {
  if (keep) lastSaid = id; $('line').textContent = LINES[id] || ''; $('voice').hidden = false; lineT = 7; if (window.__test) { (window.__said ||= []).push(id); return; }
  try { if (mk) { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(LINES[id]); u.voice = mk; u.lang = mk.lang; speechSynthesis.speak(u); } else { speaker.src = `voice/${id}.mp3`; speaker.play().catch(() => {}); } } catch (e) { /* the line stays on screen */ }
}

// ---- street map, for practice and for the result sheet ----
let sheet = null; const MS = 1.25, PADM = 80;
function drawSheet() {
  const [x1, z1, x2, z2] = map.bounds, c = document.createElement('canvas'); c.width = (x2 - x1 + 2 * PADM) * MS; c.height = (z2 - z1 + 2 * PADM) * MS;
  const g = c.getContext('2d'); g.fillStyle = '#f1f0ec'; g.fillRect(0, 0, c.width, c.height); g.scale(MS, MS); g.translate(PADM - x1, PADM - z1); g.lineJoin = g.lineCap = 'round';
  const line = (p, w, s) => { g.beginPath(); p.forEach(([x, z], i) => i ? g.lineTo(x, z) : g.moveTo(x, z)); g.lineWidth = w; g.strokeStyle = s; g.stroke(); }, fill = (p, s) => { g.beginPath(); p.forEach(([x, z], i) => i ? g.lineTo(x, z) : g.moveTo(x, z)); g.closePath(); g.fillStyle = s; g.fill(); };
  for (const [k, f] of map.areas) if (k !== 'w') fill(pairs(f), k === 'g' ? '#cfe8c4' : '#e7e3da'); for (const [k, f] of map.areas) if (k === 'w') fill(pairs(f), '#9fd0ea'); if (!world.banks) for (const [w, f] of map.paths) if (w < 0) line(pairs(f), 45, '#9fd0ea');
  for (const p of world.polys) fill(p, '#dcd8d0'); const rs = [...st.roads].sort((a, b) => a.rank - b.rank), P = r => r.p.map(i => [st.nodes[i].x, st.nodes[i].z]);
  for (const r of rs) line(P(r), r.width + 4, r.rank >= 2.5 ? '#e0b64f' : '#c9c7c2'); for (const r of rs) line(P(r), r.width + 1.5, r.rank >= 2.5 ? '#ffe08a' : '#fff'); sheet = c;
}
// street names along the streets, turned so that they can be read
let tags = [];
function tagStreets() {
  tags = []; for (const s of [...st.segs].sort((a, b) => b.e.len - a.e.len)) { const e = s.e, r = s.r; if (!r.n || r.rank <= 0 || e.len < 14) continue; const A = st.nodes[e.a], x = A.x + e.dx * e.len / 2, z = A.z + e.dz * e.len / 2; if (!tags.some(t => t.n === r.n && Math.hypot(t.x - x, t.z - z) < 170)) tags.push({x, z, a: Math.atan2(e.dz, e.dx), n: r.n, k: r.rank}); } tags.sort((a, b) => b.k - a.k);
}
function labels(g, cx, cz, rot, scale, px, R, places) {
  g.save(); g.font = `600 ${px / scale}px "Fira Sans Condensed","Arial Narrow",Arial`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round'; const put = [];
  for (const t of tags) { if (Math.hypot(t.x - cx, t.z - cz) > R) continue; const w = g.measureText(t.n).width / 2 + 3 / scale; if (put.some(q => Math.abs(q.x - t.x) < (q.w + w) * .8 && Math.abs(q.z - t.z) < (q.w + w) * .45)) continue; put.push({x: t.x, z: t.z, w}); let a = t.a; if (Math.cos(a + rot) < 0) a += Math.PI; g.save(); g.translate(t.x, t.z); g.rotate(a); g.lineWidth = px * .28 / scale; g.strokeStyle = '#fff'; g.strokeText(t.n, 0, 0); g.fillStyle = '#26323c'; g.fillText(t.n, 0, 0); g.restore(); }
  if (places) { g.font = `500 ${px * .8 / scale}px "Fira Sans Condensed","Arial Narrow",Arial`; for (const [x, z, n] of map.shops) { if (Math.hypot(x - cx, z - cz) > R || n === n.toUpperCase()) continue; const w = g.measureText(n).width / 2 + 2 / scale; if (put.some(q => Math.abs(q.x - x) < (q.w + w) * .9 && Math.abs(q.z - z) < px * 1.5 / scale)) continue; put.push({x, z, w}); g.lineWidth = px * .22 / scale; g.strokeStyle = '#fff'; g.strokeText(n, x, z); g.fillStyle = '#8a3b12'; g.fillText(n, x, z); } }
  g.restore();
}
function drawMap(cv, cx, cz, rot, scale, whole, spot) {
  const g = cv.getContext('2d'), w = cv.width, h = cv.height, [x1, z1] = map.bounds, N = st.nodes; g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#f1f0ec'; g.fillRect(0, 0, w, h);
  g.translate(w / 2, whole ? h / 2 : h * .62); g.rotate(rot); g.scale(scale, scale); g.translate(-cx, -cz); g.drawImage(sheet, x1 - PADM, z1 - PADM, sheet.width / MS, sheet.height / MS); g.lineJoin = g.lineCap = 'round';
  g.beginPath(); if (spot) g.moveTo(cx, cz); else if (whole) path.edges.forEach((e, i) => { if (!i) g.moveTo(N[e.a].x, N[e.a].z); g.lineTo(N[e.b].x, N[e.b].z); }); else { const p = path.at(routeS); g.moveTo(p.cx, p.cz); for (let i = path.idx(routeS); i < path.edges.length; i++) { const b = N[path.edges[i].b]; g.lineTo(b.x, b.z); } } g.lineWidth = (whole ? 7 : 11) / scale; g.strokeStyle = '#1a62e0'; g.stroke();
  labels(g, cx, cz, rot, scale, whole ? 24 : 25, Math.hypot(w, h) * .6 / scale, spot);
  const dot = (x, z, r, c) => { g.beginPath(); g.arc(x, z, r / scale, 0, 7); g.fillStyle = c; g.fill(); g.lineWidth = 3 / scale; g.strokeStyle = '#fff'; g.stroke(); }, f = path.at(path.end); if (!spot) dot(f.cx, f.cz, 9, '#0c7a3e');
  if (whole && !spot) errs.forEach(e => dot(e.x, e.z, 8, e.cam ? '#10202e' : '#d0202b')); else { world.cams.forEach(q => dot(q.x, q.z, 7, '#10202e')); g.translate(car.x, car.z); g.rotate(-rot); g.scale(1 / scale, 1 / scale); g.beginPath(); g.moveTo(0, -20); g.lineTo(14, 16); g.lineTo(0, 8); g.lineTo(-14, 16); g.closePath(); g.fillStyle = '#d0202b'; g.fill(); g.lineWidth = 4; g.strokeStyle = '#fff'; g.stroke(); }
}

// ---- messages and penalties. In an exam the mistakes are only written down ----
function toast(title, sub = '', cls = '') { const d = document.createElement('div'); d.className = cls; const b = document.createElement('b'); b.textContent = title; d.append(b, sub); $('toasts').append(d); while ($('toasts').children.length > (innerWidth < 560 ? 1 : 3)) $('toasts').firstChild.remove(); setTimeout(() => d.remove(), 4800); }
function fault(key, text, pts, opt = {}) {
  if (mode !== 'drive' || clock < (cool[key] || 0)) return; cool[key] = clock + (opt.cool || 7); points += pts; errs.push({key, text, pts, x: car.x, z: car.z, st: matched && matched.s.r.n || 'улица без име на мапата', cam: opt.cam}); $('pts').textContent = points; if (opt.cam) camHits++;
  if (!exam) { toast(opt.cam ? 'Радарот те сними' : text, (opt.cam ? text + ', ' : '') + `${pts} казнени поени`, opt.cam ? 'cam' : 'bad'); beep(190, .3, .09); }
  if (exam && (opt.fatal || points >= FAIL_AT)) finish(false, opt.fatal ? text + '. Комисијата го прекина испитот.' : `Собра ${points} казнени поени, а границата е ${FAIL_AT}.`, true); else if (opt.say) say(opt.say, false);
}
function finish(ok, why, abort) {
  mode = 'end'; say(ok ? 'pass' : abort ? 'stop' : 'fail', false);
  setTimeout(() => {
    if (mode !== 'end') return; $('hud').hidden = true; $('end').hidden = false; $('end').className = 'sheet ' + (ok ? 'pass' : 'fail'); $('verdict').textContent = ok ? (exam ? 'Положи!' : 'Стигна') : 'Не положи';
    $('why').textContent = `${why} Возеше ${Math.floor(runTime / 60)}:${String(Math.floor(runTime % 60)).padStart(2, '0')}.` + (camHits ? ` Радар те сними ${camHits} пати.` : '');
    $('errs').replaceChildren(...errs.map(e => { const li = document.createElement('li'), s = document.createElement('span'), b = document.createElement('b'); s.textContent = `${e.text} (${e.st})`; b.textContent = `${e.pts} п.`; li.append(s, b); return li; }));
    const c = $('recap'); c.width = c.clientWidth * 2; c.height = c.clientHeight * 2; const xs = path.edges.map(e => st.nodes[e.a].x), zs = path.edges.map(e => st.nodes[e.a].z), a = Math.min(...xs), b = Math.max(...xs), d = Math.min(...zs), e = Math.max(...zs);
    drawMap(c, (a + b) / 2, (d + e) / 2, 0, Math.min(c.width / (b - a + 160), c.height / (e - d + 160)), true); $('again').focus({preventScroll: true});
  }, window.__test ? 300 : 2600);
}

// ---- start ----
function furnish() {
  const f = new Flat(); for (let s = 0; s < path.end; s += 5) { const a = path.at(s, path.laneAt(s)), b = path.at(Math.min(path.len, s + 2.6), path.laneAt(s + 2.6)), l = Math.hypot(b.x - a.x, b.z - a.z); if (l > .3 && l < 4) f.rect((a.x + b.x) / 2, (a.z + b.z) / 2, (b.x - a.x) / l, (b.z - a.z) / l, l, .28); }
  routeLine.geometry.dispose(); routeLine.geometry = f.geo(1); routeLine.renderOrder = -5;
}
const freshMarks = () => { done = {turn: new Set(), stop: new Set(), ind: new Set(), slow: new Map(), spawn: new Set(), told: new Set(), lane: new Set()}; };
function setTime(v) {
  const now = new Date(), p = new Intl.DateTimeFormat('en-GB', {timeZone: 'Europe/Skopje', hour: 'numeric', minute: 'numeric', hour12: false}).formatToParts(now), g = t => +p.find(q => q.type === t).value; hour0 = v === 'now' ? g('hour') % 24 + g('minute') / 60 : +v; busy = BUSY[Math.floor(hour0) % 24];
  sky.set(Daylight.sunAt(now, hour0), world); const n = sky.night > .3; beam.userData.n = n; Models.night = n;
}
const maxCars = () => Math.round((coarse ? 24 : 44) * busy);
function start(isExam, keep) { audio(); exam = isExam; path = keep && firstRoute || st.examRoute($('from').value); firstRoute = path; begin(); }
let newPlate = false;
function begin() { newPlate = true;
  points = camHits = runTime = 0; errs = []; cool = {}; overT = wrongT = leftT = offT = lostT = crashT = parkT = 0; routeS = Math.min(6, path.edges[0].len / 2); freshMarks(); peds = []; walkers = [];
  D.reset(); D.mode = $('opts').elements.gear.value; place(routeS); Object.assign(car, {belt: false, light: false, ind: 0}); matched = st.near(car.x, car.z, Math.sin(car.a), Math.cos(car.a), path.set); setTime($('opts').elements.hour.value);
  ais.forEach(a => scene.remove(a.m)); ais = []; furnish(); for (let i = 0; i < maxCars(); i++) spawn(32); for (let i = 0; i < 6000 && walkers.length < Math.round(70 * busy); i++) stroll(8);
  for (const i of ['menu', 'end', 'pause']) $(i).hidden = true; $('hud').hidden = false; $('hud').className = exam ? 'exam' : 'help'; $('pts').textContent = 0; $('toasts').replaceChildren(); $('tC').hidden = D.mode !== 'man'; gearPad(); mode = 'drive'; camMode = 0; look = lookX = 0; camSnap = true; me.visible = true; buttons(); say('prep');
}
function place(s) { const p = path.at(clamp(s, 0, path.len), path.laneAt(s)); car.x = p.x; car.z = p.z; car.a = Math.atan2(p.dx, p.dz); car.v = car.st = 0; me.position.set(car.x, 0, car.z); me.rotation.y = car.a; }
function rescue() { place(routeS); D.gear = 0; camSnap = true; crashT = 0; gearPad(); ais = ais.filter(a => { const n = Math.hypot(a.x - car.x, a.z - car.z) < 12; if (n) scene.remove(a.m); return !n; }); $('pause').hidden = true; if (mode === 'pause') mode = 'drive'; }

// ---- traffic ----
function spawn(min = 130) {
  for (let k = 0; k < 16; k++) {
    const e = st.edges[Math.random() * st.edges.length | 0]; if (!e.core || e.r.rank < 1.5 || e.len < 8 || Math.random() > e.r.rank / 3.2) continue; const A = st.nodes[e.a], d = Math.hypot(A.x - car.x, A.z - car.z), ah = (A.x - car.x) * Math.sin(car.a) + (A.z - car.z) * Math.cos(car.a);
    if (d < min || d > 300 || min > 100 && d < 170 && ah > 0 || ais.some(a => Math.hypot(a.x - A.x, a.z - A.z) < 15)) continue; const bus = e.r.rank >= 3 && Math.random() < .07 && ais.filter(a => a.bus).length < 3;
    const list = [e]; let L = e.len, c = e; while (L < 900) { const n = st.next(c).filter(o => o.core && (bus ? o.r.rank >= 2.5 : o.r.rank > 0)); if (!n.length) break; const w = n.map(o => (o.r.rank + .3) * (o.dx * c.dx + o.dz * c.dz > .7 ? 2.4 : .8)); let r = Math.random() * w.reduce((a, b) => a + b); c = n[w.findIndex(q => (r -= q) <= 0)] || n[0]; list.push(c); L += c.len; }
    if (L < 60) continue; const p = new Path(st, list), m = bus ? Models.bus() : Models.traffic(); scene.add(m); const a = {p, s: 3, v: 6, m, bus, half: m.userData.half, lane: bus ? 0 : Math.random() * 2 | 0, stuck: 0, still: 0, ghost: 0, wait: 0, lw: 0, k: .8 + Math.random() * .2, dx: e.dx, dz: e.dz}, q = p.smooth(3, 0); a.x = q.x; a.z = q.z; ais.push(a); return;
  }
}
let bodies = [];
function traffic(dt) {
  const hx = Math.sin(car.a), hz = Math.cos(car.a); bodies = ais.map(a => ({x: a.x, z: a.z, dx: a.dx, dz: a.dz, v: a.v, o: a, half: a.half})); if (mode === 'drive') bodies.push({x: car.x, z: car.z, dx: hx, dz: hz, v: car.v, o: null, half: 2.1}); for (const p of peds) if (p.on) bodies.push({x: p.x, z: p.z, dx: 0, dz: 0, v: 0, o: p, ped: true, half: .3});
  const flash = clock * 1.5 % 1 < .5;
  for (const a of ais) {
    const lane = a.p.laneAt(a.s, a.lane); let t = a.p.at(a.s).e.r.limit / 3.6 * a.k, lim = 1e9, held = false, by = null;
    const f = a.p.smooth(Math.min(a.p.len, a.s + 9 + a.v * .5), lane), bend = Math.abs(wrap(Math.atan2(f.dx, f.dz) - Math.atan2(a.dx, a.dz))); t = Math.min(t, 13.9 - Math.min(a.bus ? 11 : 9.5, bend * 9));
    for (const b of bodies) { if (b.o === a) continue; const rx = b.x - a.x, rz = b.z - a.z, fw = rx * a.dx + rz * a.dz; if (fw < (b.o === null ? -1.5 : 0) || fw > 36) continue; const la = Math.abs(rx * -a.dz + rz * a.dx), al = b.dx * a.dx + b.dz * a.dz; if (a.ghost > 0 && b.o && !b.ped) continue; if (la < (b.ped ? 2.9 : al < -.5 ? 1.3 : b.o === null ? 2.35 : 1.8) + (al > .5 ? 0 : fw * .02)) { const g = fw - a.half - (b.ped ? 2.6 : b.half + 1.6); if (g < lim) { lim = g; by = b; } } }
    if (by) held = by.ped || by.o === null || !!by.o.held;
    for (const o of a.p.stops) { const d = o.s - a.half - .4 - a.s; if (d < -1 || d > 60) continue; if (o.kind === 'sig') { const q = st.state(o.c, o.g, clock); if ((q >= 2 || q === 1 && d > a.v * a.v / 7) && d < lim) { lim = d; held = true; } } else if (d < 26) { t = Math.min(t, 2.6 + d * .35); if (d < 7 && a.wait < 13 && (st.busy(o, a.dx, a.dz, bodies, a) || o.kind === 'stop' && a.wait < 1)) { if (d < lim) lim = d; a.wait += dt; held = true; } } if (d < 0) a.wait = 0; }
    const lt = a.p.turns.find(q => q.side === 'L' && q.s - a.s > 2 && q.s - a.s < 26), at = lt && a.p.at(a.s); if (lt) { const d = Math.max(0, lt.s - a.s - a.half - 3.5); if (a.lw < 12 && st.oncoming(lt.n, at.dx, at.dz, bodies, a)) { if (d < lim) lim = d; if (d < 3) { a.lw += dt; held = true; } } } else a.lw = 0;
    if (car.v > 1 && mode === 'drive') for (const T of [.4, .8, 1.2, 1.7, 2.2]) { const rx = car.x + hx * car.v * T - a.x - a.dx * a.v * T, rz = car.z + hz * car.v * T - a.z - a.dz * a.v * T; if (Math.hypot(rx, rz) < a.half + 1 && (car.x - a.x) * a.dx + (car.z - a.z) * a.dz > -1) { lim = Math.min(lim, 1.5); break; } }
    t = Math.min(t, lim < 1e8 ? Math.sqrt(Math.max(0, lim) * 5.6) : 99); const dv = t - a.v; a.v += clamp(dv, -8 * dt, 1.9 * dt); if (a.v < .05) a.v = 0; a.held = a.v < 1 && held; a.still = a.v < .3 ? a.still + dt : 0; a.stuck = a.v < .3 && !held ? a.stuck + dt : 0; a.ghost = a.stuck > 8 ? 3 : a.ghost - dt; a.s += a.v * dt;
    const q = a.p.smooth(Math.min(a.p.len, a.s), a.p.laneAt(a.s, a.lane)), g = 1 - Math.exp(-dt * (a.bus ? 3 : 7)); a.x = q.x; a.z = q.z; a.dx += (q.dx - a.dx) * g; a.dz += (q.dz - a.dz) * g; const l = Math.hypot(a.dx, a.dz) || 1; a.dx /= l; a.dz /= l; a.m.position.set(a.x, 0, a.z); a.m.rotation.y = Math.atan2(a.dx, a.dz);
    const u = a.m.userData, tn = a.p.turns.find(q => q.s1 > a.s - 5 && q.s - a.s < 38 && q.side !== 'O'); u.brake.visible = dv < -.6 || a.v < .2; u.tail.visible = u.head.visible = !!Models.night; u.L.visible = !!tn && flash && tn.side === 'L'; u.R.visible = !!tn && flash && tn.side === 'R'; a.dead = a.s > a.p.len - 4 || Math.hypot(a.x - car.x, a.z - car.z) > 340 || a.stuck > 16 || a.still > 75;
  }
  ais = ais.filter(a => { if (a.dead) scene.remove(a.m); return !a.dead; }); if (ais.length < maxCars()) spawn();
}

// ---- people: on the pavements, at bus stops and over the crossings ----
function stroll(min) {
  const s = st.segs[Math.random() * st.segs.length | 0], e = s.e; if (s.r.rank <= 0 || e.len < 12) return; const A = st.nodes[e.a], t = Math.random() * e.len, sd = Math.random() < .5 ? 1 : -1, w = (s.r.width / 2 + s.r.pads[sd * e.dir > 0 ? 1 : 0] + 1.5) * sd, x = A.x + e.dx * t - e.dz * w, z = A.z + e.dz * t + e.dx * w, d = Math.hypot(x - car.x, z - car.z); if (d < min || d > 130 || st.onRoad(x, z, .3) || world.hit(x, z)) return;
  const i = Math.random() * 1e4; walkers.push({x, z, e, t, w, dir: Math.random() < .5 ? 1 : -1, a: 0, sp: 1.05 + Math.random() * .5, look: Crowd.look(i), t0: i, moving: true});
}
function people(dt) {
  for (let i = 0; i < path.cross.length; i++) { const o = path.cross[i], d = o.s - routeS; if (d > 75 || d < 14 || done.spawn.has(i)) continue; if (d < (o.c ? 75 : 44)) { done.spawn.add(i); const n = o.c ? 1 + Math.floor(Math.random() * 3 * busy) : Math.random() < .3 + .4 * busy ? 1 + (Math.random() < .4) : 0; for (let k = 0; k < n; k++) { const e = o.e, w = e.r.width / 2 + 1.5 + Math.random() * .6; peds.push({n: o.n, e, side: Math.random() < .5 ? 1 : -1, w, o: -w, c: o.c, g: o.g, sh: (Math.random() - .5) * 2.4, i, t: Math.random() * 6, wait: Math.random() * 1.2, sp: 1.25 + Math.random() * .4, on: false, look: Crowd.look(Math.random() * 1e4)}); } } }
  for (const p of peds) {
    p.wait -= dt; let go = p.wait < 0 && p.o < p.w; if (go && p.o < -p.w + .3) { if (p.c) go = st.walk(p.c, p.g, clock); else go = !bodies.some(b => !b.ped && b.v > 2.5 && Math.hypot(b.x - p.x, b.z - p.z) < 6 + b.v * .55); } if (go) p.o += p.sp * dt; p.moving = go; p.on = p.o < p.w && p.o > -p.w + .3; p.road = p.on && Math.abs(p.o) < p.e.r.width / 2;
    const o = p.o * p.side; p.x = p.n.x - p.e.dz * o + p.e.dx * p.sh; p.z = p.n.z + p.e.dx * o + p.e.dz * p.sh; p.t += dt * 7; p.a = Math.atan2(-p.e.dz * p.side, p.e.dx * p.side); if (Math.hypot(p.x - car.x, p.z - car.z) > 95) p.gone = true;
  }
  peds = peds.filter(p => !p.gone);
  for (const p of walkers) { const e = p.e, A = st.nodes[e.a]; p.t += p.dir * p.sp * dt; if (p.t < 2 || p.t > e.len - 2) p.dir = p.t < 2 ? 1 : -1; p.t0 += dt * 6.5; const x = A.x + e.dx * p.t - e.dz * p.w, z = A.z + e.dz * p.t + e.dx * p.w; if (st.onRoad(x, z, .3) || world.hit(x, z)) { p.dir *= -1; p.t += p.dir * p.sp * dt * 2; if ((p.bad = (p.bad || 0) + 1) > 3) p.gone = true; } p.x = x; p.z = z; p.a = Math.atan2(e.dx * p.dir, e.dz * p.dir); if (Math.hypot(x - car.x, z - car.z) > 145) p.gone = true; }
  walkers = walkers.filter(p => !p.gone); for (let i = 0; i < 25 && walkers.length < 70 * busy; i++) stroll(45);
  const all = peds.map(p => p); for (const p of walkers) all.push({x: p.x, z: p.z, a: p.a, t: p.t0, moving: true, look: p.look}); world.stops.forEach(([x, z, nx, nz], i) => { if (Math.hypot(x - car.x, z - car.z) < 110) for (let k = 0; k < 1 + (rnd(i) * 3 * busy | 0); k++) { const q = (k - 1) * 1.15 + rnd(i + k) * .5; all.push({x: x + nx * .3 - nz * q, z: z + nz * .3 + nx * q, a: Math.atan2(nx, nz) + rnd(i * 3 + k) - .5, t: 0, moving: false, look: Crowd.look(i * 7 + k)}); } }); crowd.draw(all);
}

// ---- the learner's car ----
function drive(dt) {
  if (crashT > 0) { crashT -= dt; D.v *= .8; } D.step(dt, keys.up && crashT <= 0, keys.down, keys.clutch); if (D.event === 'stall') { beep(70, .4, .12); fault('stall', 'Моторот изгасна', 2, {cool: 2, say: 'stall'}); buttons(); }
  const v = D.v, max = clamp(16 / Math.max(6, v * v), .025, .62), want = ((keys.left ? 1 : 0) - (keys.right ? 1 : 0)) * max; car.st += clamp((car.auto != null ? clamp(car.auto, -.62, .62) : want) - car.st, -1.35 * dt, 1.35 * dt); car.a += v * Math.tan(car.st) / 2.6 * dt;
  const px = car.x, pz = car.z; car.x += Math.sin(car.a) * v * dt; car.z += Math.cos(car.a) * v * dt; const hx = Math.sin(car.a), hz = Math.cos(car.a), F = [car.x + hx * 1.95, car.z + hz * 1.95], B = [car.x - hx * 1.95, car.z - hz * 1.95];
  for (const [x, z] of [F, B]) { const w = !st.onRoad(x, z, 0) && world.hit(x, z), c = !w && world.car(x - (x - car.x) * .45, z - (z - car.z) * .45, 1.62); if (w || c) { if (Math.abs(v) > 1.2) fault('wall', w ? 'Удри во зграда' : 'Удри паркирано возило', 15, {fatal: true}); car.x = px; car.z = pz; D.v *= -.15; break; } }
  for (const a of ais) { let hit = false; for (const s of [-1.1, 1.1]) for (const q of a.bus ? [-4, -1.4, 1.4, 4] : [-1.1, 1.1]) if (Math.hypot(car.x + hx * s - a.x - a.dx * q, car.z + hz * s - a.z - a.dz * q) < 1.7) hit = true; if (hit) { const rx = a.x - car.x, rz = a.z - car.z, side = Math.abs(rx * -hz + rz * hx), fw = rx * hx + rz * hz, al = a.dx * hx + a.dz * hz, mine = D.v > 1.2 && !(a.v > 2 && fw < 2.2 && side > 1.5 && al < .8 || al > .5 && fw < -2.5 || al > .5 && fw < (a.v > D.v ? 3 : 1.5) && side > 1.2 && a.v > 1 && Math.abs(car.st) < .12); car.x = px; car.z = pz; a.stuck = 99; D.v = 0; if (mine) { crashT = 1; if (path.turns.some(q => q.side === 'L' && Math.abs(q.s - routeS) < 14) && a.dx * hx + a.dz * hz < -.2) fault('left0', 'Лево вртење без да пропуштиш возило од спротива', 8); fault('crash', 'Судир со друго возило', 15, {fatal: true}); } else toast('Те удри друго возило', 'Не е твоја грешка, продолжи.'); break; } }
  for (const p of peds) if (p.on && Math.abs(D.v) > .6 && Math.hypot(p.x - F[0] + hx * .4, p.z - F[1] + hz * .4) < 1.1) { crashT = 1.5; D.v = 0; p.gone = true; fault('ped', 'Удри пешак', 15, {fatal: true}); }
  const u = me.userData; me.position.set(car.x, 0, car.z); me.rotation.y = car.a; u.wheels.forEach((o, i) => { o.rotation.x += v * dt / .32; if (i < 2) o.rotation.y = car.st; }); u.rim.rotation.z = -car.st * 11 * -1;
  const bl = clock * 1.5 % 1 < .5, on = car.ind && bl; u.L.visible = !!on && car.ind > 0; u.R.visible = !!on && car.ind < 0; u.brake.visible = !!keys.down; u.tail.visible = u.head.visible = car.light; beam.intensity = car.light && beam.userData.n ? 5 : 0; if (car.ind && bl !== car.bl) beep(bl ? 900 : 700, .02, .03); car.bl = bl; $('bL').classList.toggle('blink', !!on && car.ind > 0); $('bR').classList.toggle('blink', !!on && car.ind < 0);
}

// ---- examiner ----
const turnLine = (t, s) => t.side === 'O' ? 'O' + Math.min(3, t.exit) : t.sharp ? 'U1' : t.side + Math.min(3, 1 + t.exits.filter(x => x > s + 4).length);
function examine(dt) {
  const hx = Math.sin(car.a), hz = Math.cos(car.a), kmh = car.v * 3.6, prevS = routeS; matched = st.near(car.x, car.z, hx, hz, path.set) || matched; if (!matched) return; const m = matched, r = m.s.r, lim = r.limit;
  if (car.v > 1.5) { if (!car.belt) fault('belt', 'Тргна без појас', 3, {cool: 1e9}); if (!car.light) fault('light', 'Тргна без светла', 2, {cool: 1e9}); if (D.hand && car.v > 2) fault('hand', 'Возиш со крената рачна', 2, {cool: 20}); }
  if (!done.go && (car.belt && car.light && D.on || car.v > 1.5)) { done.go = true; say('go'); }
  overT = kmh > lim + 4 ? overT + dt : 0; $('limit').textContent = lim; $('limit').classList.toggle('over', kmh > lim + 1);
  for (const c of world.cams) { const rx = c.px - car.x, rz = c.pz - car.z, d = Math.hypot(rx, rz); if (d < 40 && c.e.dx * hx + c.e.dz * hz > .8 && (c.e.r === r || c.e.r.n && c.e.r.n === r.n) && (rx * hx + rz * hz) / d > .7 && kmh > c.lim + 4 && !(clock < (c.t || 0))) { c.t = clock + 25; fault('cam' + c.px, `Радар: ${Math.round(kmh)} km/h каде што важи ${c.lim}`, kmh > c.lim + 20 ? 10 : 4, {cam: true}); overT = -5; } }
  if (overT > 1.5) { fault('speed', `Брзо возење, ограничувањето е ${lim}`, kmh > lim + 20 ? 8 : 3, {cool: 11, say: 'speed'}); overT = 0; }
  const dir = m.dot >= 0 ? 1 : -1, right = m.lat * dir > 0, pad = r.pads[dir * m.s.e.dir * (right ? 1 : -1) > 0 ? 1 : 0], atJ = [m.s.e.a, m.s.e.b].some(i => { const n = st.nodes[i]; return n.nb.size > 2 && Math.hypot(n.x - car.x, n.z - car.z) < n.w / 2 + 10; });
  wrongT = r.o && r.rank > 0 && Math.abs(m.dot) > .75 && dir < 0 && car.v > 1.5 && !atJ && m.off < 0 ? wrongT + dt : 0; if (wrongT > 1) { fault('wrong', 'Спротивно во еднонасочна улица', 15, {cool: 12, fatal: true}); wrongT = 0; }
  leftT = !r.o && r.rank > 0 && Math.abs(m.dot) > .9 && m.lat * dir < -.9 && car.v > 2 && !atJ && m.off < 0 ? leftT + dt : 0; if (leftT > 2.4) { fault('left', 'Возење во спротивната лента', 5, {cool: 10}); leftT = 0; }
  const edge = (atJ ? 2.4 : .7) + pad; offT = m.off > edge ? offT + dt : 0; if (offT > .5) { fault('off', 'Излезе од коловозот', 4, {cool: 9}); offT = -3; }
  const pr = path.project(car.x, car.z, routeS), away = pr.d > 24; if (!away) routeS = pr.s; const p = path.at(routeS), left = path.end - routeS; lostT = !done.park && (away || hx * p.dx + hz * p.dz < -.5 && car.v > 1) ? lostT + dt : 0;
  if (lostT > 1.2) { lostT = 0; const e = m.dot >= 0 ? m.s.fwd : m.s.back, np = e && e.core && st.route(e, path.edges[path.edges.length - 1]); if (np && np.length > 1) { const g = done.go; path = new Path(st, np); routeS = path.project(car.x, car.z, 0).s; freshMarks(); done.go = g; furnish(); say('off', false); return; } }
  const passed = s => prevS < s && routeS >= s && routeS - prevS < 25, nose = 2;
  path.turns.forEach((t, i) => {
    if (t.side === 'O') { if (t.s1 - routeS < 22 && car.ind === -1) done.ind.add(i); if (passed(t.s1 - 1) && !done.ind.has(i)) fault('ind' + i, 'Без десен трепкач на излез од кружен тек', 3); return; }
    const d = t.s - routeS, want = t.side === 'L' ? 1 : -1; if (d < 50 && d > 1 && car.ind === want) done.ind.add(i);
    if (passed(t.s - 6) && !done.lane.has(i)) { done.lane.add(i); const per = perDir(p.e.r); const q = path.turns[i - 1], from = path.at(Math.max(0, t.s - 55)); if (per > 1 && p.e.len > 5 && perDir(from.e.r) === per && perDir(path.at(Math.max(0, t.s - 25)).e.r) === per && t.s - 80 > (q ? q.s1 : 0)) { const A = st.nodes[p.e.a], la = (car.x - A.x) * -p.e.dz + (car.z - A.z) * p.e.dx, w = p.e.r.width, l = (w / 2 - la) / (w / (p.e.r.o ? per : 2 * per)); if (want > 0 ? l < per - 1.15 : l > 1.15) fault('lane' + i, `Вртење ${want > 0 ? 'лево' : 'десно'} од погрешна лента`, 3); } }
    if (passed(t.s - .5) && !done.turn.has(i)) { done.turn.add(i); if (!done.ind.has(i)) fault('ind' + i, `Без ${want > 0 ? 'лев' : 'десен'} трепкач на свртување`, 3); } if (passed(t.s1 + 9) && car.ind === want) indicate(0);
  });
  path.stops.forEach((o, i) => {
    const d = o.s - routeS - nose; if (d < 14 && d > -3) done.slow.set(i, Math.min(done.slow.get(i) ?? 99, Math.abs(car.v))); if (!passed(o.s - nose + .6) || done.stop.has(i) || car.v < .3) return; done.stop.add(i);
    if (o.kind === 'sig') { if (st.state(o.c, o.g, clock) >= 2) fault('red', 'Помина на црвено светло', 15, {fatal: true}); }
    else { if (o.kind === 'stop' && (done.slow.get(i) ?? 99) > .7) fault('stop', 'Не застана на STOP', 8); if (car.v > 2 && st.busy(o, p.dx, p.dz, bodies, null)) fault('yield', o.kind === 'right' ? 'Не го почитуваше десното правило' : 'Не отстапи предимство', 8); }
  });
  path.cross.forEach((o, i) => { if (passed(o.s - nose - 1) && car.v > .8 && peds.some(q => q.i === i && q.road && Math.hypot(q.x - car.x - hx * 2, q.z - car.z - hz * 2) < 5)) fault('pass' + i, 'Не го пропушти пешакот', 8, {say: 'ped'}); });
  // what the examiner says next
  const t = path.turns.find(t => t.s > routeS - 2), d = t ? t.s - routeS : left;
  if (t && done.go && !done.told.has(t)) { const k = path.turns.indexOf(t), prev = path.turns[k - 1], n = t.exits.filter(x => x > routeS + 4).length; if ((!prev || routeS > prev.s1 + 4) && (d < Math.max(75, 45 + car.v * 7) && n < 3 || d < 45)) { done.told.add(t); t.line = turnLine(t, routeS); say(t.line); } else if (d > 240 && !t.straight && (!prev || routeS > prev.s1 + 8)) { t.straight = true; say('S'); } }
  if (!t && left < 95 && !done.park) { done.park = true; say('park'); }
  if (!exam) { let sh = t ? (t.side === 'O' ? 'O' : t.sharp ? 'U' + t.side : t.side) : 'F', tx = t ? (t.side === 'O' ? `кружен тек, излез ${t.exit}` : (t.sharp ? 'полукружно ' : 'сврти ') + (t.side === 'L' ? 'лево' : 'десно')) + (t.name ? ', ' + t.name : '') : 'паркирај десно'; if (d > 260 && t) { sh = 'S'; tx = 'вози право'; } $('dist').textContent = d < 12 ? 'Сега' : `По ${Math.round(d / 10) * 10} m`; $('say').textContent = tx; arrow(sh); }
  // parked at the end: standing, handbrake up, engine off
  if (done.park && Math.abs(car.v) < .15) { parkT += dt; if (car.ind === -1) done.pind = true; if (parkT > 1.2 && !done.brake) { done.brake = true; say('brake'); }
    if (D.hand && !D.on && parkT > 1) { if (atJ || st.nodes.some(n => n.f & 2 && Math.hypot(n.x - car.x, n.z - car.z) < 5)) fault('pk', 'Застана на крстосница или пешачки', 5); else if (m.off < -2.6) fault('pk', 'Застана далеку од десниот раб', 3); if (!done.pind) fault('pi', 'Без десен трепкач пред застанување', 2); if (mode === 'drive') { const ok = !exam || points < FAIL_AT; finish(ok, points ? `Собра ${points} казнени поени.` : 'Без ниту една грешка.'); } } } else { parkT = 0; if (done.park && car.ind === -1) done.pind = true; }
  $('kmh').textContent = Math.round(Math.abs(kmh)); $('rpm').textContent = D.on ? Math.round(D.rpm / 50) * 50 + ' врт/мин' : 'изгаснат'; $('speed').classList.toggle('lug', D.on && D.mode !== 'auto' && (D.rpm < 1000 && car.v > 3 || D.rpm > 4200));
}
const ARR = {S: 'M24 42V8M12 20 24 8l12 12', L: 'M34 42V20H10M20 9 9 20l11 11', R: 'M14 42V20h24M28 9l11 11-11 11', UL: 'M36 42V18q0-9-9-9t-9 9v16M8 25l10 10 10-10', UR: 'M12 42V18q0-9 9-9t9 9v16M20 25l10 10 10-10', F: 'M16 42V8h11a9 9 0 0 1 0 19H16', O: 'M24 44V34M24 34a11 11 0 1 1 11-11M29 18l6 6 6-6'}; let lastA = ''; const arrow = k => { if (k !== lastA) { lastA = k; $('arrow').firstElementChild.setAttribute('d', ARR[k]); } };

// ---- dials in the dashboard ----
function dials() {
  const u = me.userData, c = u.dial.getContext('2d'); c.fillStyle = '#0b0d0f'; c.fillRect(0, 0, 512, 160); c.textAlign = 'center'; c.textBaseline = 'middle';
  const dial = (x, max, step, v, div, red) => { const A = q => Math.PI * (.8 + 1.4 * q / max); c.lineWidth = 3; for (let q = 0; q <= max; q += step) { const a = A(q); c.strokeStyle = q >= red ? '#ff5040' : '#dfe6ea'; c.beginPath(); c.moveTo(x + Math.cos(a) * 66, 84 + Math.sin(a) * 66); c.lineTo(x + Math.cos(a) * 74, 84 + Math.sin(a) * 74); c.stroke(); c.fillStyle = '#dfe6ea'; c.font = `700 17px ${FONT}`; c.fillText(q / div, x + Math.cos(a) * 52, 84 + Math.sin(a) * 52); } const a = A(clamp(v, 0, max)); c.strokeStyle = '#ff6a3d'; c.lineWidth = 5; c.beginPath(); c.moveTo(x, 84); c.lineTo(x + Math.cos(a) * 62, 84 + Math.sin(a) * 62); c.stroke(); c.fillStyle = '#333a40'; c.beginPath(); c.arc(x, 84, 9, 0, 7); c.fill(); };
  dial(94, 7000, 1000, D.rpm, 1000, 6000); dial(418, 160, 20, Math.abs(car.v) * 3.6, 1, 999); const T = hour0 + clock / 3600, hh = Math.floor(T) % 24, mm = Math.floor(T % 1 * 60); c.fillStyle = '#9fd8ff'; c.font = `700 30px ${FONT}`; c.fillText(`${hh}:${String(mm).padStart(2, '0')}`, 256, 34); c.fillStyle = '#fff'; c.font = `800 54px ${FONT}`; c.fillText(D.mode === 'auto' ? (D.gear < 0 ? 'R' : D.gear ? 'D' : 'N') : D.gear < 0 ? 'R' : D.gear || 'N', 256, 84);
  const bl = clock * 1.5 % 1 < .5; c.font = `800 30px ${FONT}`; c.fillStyle = car.ind > 0 && bl ? '#2cff7a' : '#1c2a22'; c.fillText('◀', 192, 40); c.fillStyle = car.ind < 0 && bl ? '#2cff7a' : '#1c2a22'; c.fillText('▶', 320, 40); c.font = `700 19px ${FONT}`; c.fillStyle = D.hand ? '#ff4030' : '#2a1412'; c.fillText('(P)', 206, 138); c.fillStyle = car.belt ? '#2a1412' : '#ff4030'; c.fillText('ПОЈАС', 262, 138); c.fillStyle = car.light ? '#2cff7a' : '#1c2a22'; c.fillText('ЅD', 316, 138); u.dialT.needsUpdate = true;
}

// ---- camera ----
let camSnap = true; const cp = new THREE.Vector3(), cl = new THREE.Vector3(), tp = new THREE.Vector3(), tl = new THREE.Vector3();
function view(dt) {
  const hx = Math.sin(car.a), hz = Math.cos(car.a), u = me.userData, inside = camMode === 0 && mode !== 'menu'; u.shell.visible = u.sign.visible = !inside; u.cabin.visible = inside; u.hood.visible = inside;
  if (mode === 'menu') { const a = clock * .025 + 2.3, [x, z] = flagS || [0, 0]; cam.position.set(x + Math.cos(a) * 150, 52, z + Math.sin(a) * 150); cam.lookAt(x, 6, z); sky.follow(x, z, cam.position); return; }
  if (inside) { const want = (keys.lookL ? 1.05 : 0) - (keys.lookR ? 1.05 : 0) + lookX; look += (want - look) * (1 - Math.exp(-dt * 9)); const lx = .37 + Math.sin(look) * .05, lz = -.2 + Math.abs(look) * .05, a = car.a + look; cam.position.set(car.x + hz * lx + hx * lz, 1.245 + Math.sin(clock * 9) * .0012 * Math.min(8, Math.abs(car.v)), car.z - hx * lx + hz * lz); cam.lookAt(cam.position.x + Math.sin(a) * 10, cam.position.y - .55, cam.position.z + Math.cos(a) * 10); }
  else { if (camMode === 1) { let k = 1; for (const q of [.4, .6, .8, 1]) if (world.hit(car.x - hx * 7 * q, car.z - hz * 7 * q)) { k = q - .2; break; } tp.set(car.x - hx * 7 * k, 2.9, car.z - hz * 7 * k); tl.set(car.x + hx * 9, 1.1, car.z + hz * 9); } else { tp.set(car.x - hx * 8, 58, car.z - hz * 8); tl.set(car.x + hx * 14, 0, car.z + hz * 14); } const k = camSnap ? 1 : 1 - Math.exp(-dt * 7); camSnap = false; cp.lerp(tp, k); cl.lerp(tl, k); cam.position.copy(cp); cam.lookAt(cl); }
  sky.follow(car.x + hx * 28, car.z + hz * 28, cam.position);
}
function mirrors(f) {
  const u = me.userData, hx = Math.sin(car.a), hz = Math.cos(car.a), shoot = (rt, lx, y, lz, yaw, fov) => { back.aspect = rt.width / rt.height; back.fov = fov; back.updateProjectionMatrix(); back.position.set(car.x + hz * lx + hx * lz, y, car.z - hx * lx + hz * lz); const a = car.a + Math.PI + yaw; back.lookAt(back.position.x + Math.sin(a) * 10, y - .35, back.position.z + Math.cos(a) * 10); R.setRenderTarget(rt); R.render(scene, back); R.setRenderTarget(null); };
  me.visible = false; const tm = R.toneMapping; if (f % 2 === 0) shoot(u.mid, 0, 1.3, -1.8, 0, 21); else if (!coarse && level < 2) shoot(u.side, 1, 1.05, .5, -.16, 26); me.visible = true; R.toneMapping = tm;
}

// ---- loop ----
let last = 0, frame = 0, slow = 0, seen = 0, level = 0;
// keeps it smooth on weaker devices: first fewer pixels, then no side mirror, then rarer shadows
function pace(ms) { if (ms > 400 || mode === 'pause' || window.__test) return; slow += ms; if (++seen < 80) return; const avg = slow / seen; slow = seen = 0; if (avg > 27 && level < 4) { level++; R.setPixelRatio(R.getPixelRatio() * (level < 4 ? .8 : .9)); } }
function step(dt) { clock += dt; if (mode === 'drive') { runTime += dt; drive(dt); traffic(dt); people(dt); if (mode === 'drive') examine(dt); } else if (mode === 'end') { traffic(dt); D.v *= 1 - Math.min(1, dt * 3); } if (lineT > 0 && (lineT -= dt) <= 0) $('voice').hidden = true; }
function loop(t) {
  requestAnimationFrame(loop); if (mode === 'load') return; pace(t - last); const dt = Math.min(.1, (t - last) / 1000 || 0); last = t; frame++; if (mode !== 'pause' && !window.__hold) { const n = Math.ceil(dt / .034) || 1; for (let i = 0; i < n; i++) step(dt / n); }
  world.tick(clock); view(dt); if (frame % 15 === 1) world.cull(cam.position.x, cam.position.z); routeLine.visible = !exam && mode === 'drive'; R.shadowMap.needsUpdate = frame % (coarse || level > 2 ? 2 : 1) === 0; const inside = camMode === 0 && mode !== 'menu'; if (inside) { if (frame % 2 === 0) dials(); mirrors(frame); } R.render(scene, cam);
  if (mode === 'drive' && (frame % 12 === 0 || newPlate)) { newPlate = false; const [a, b] = path.where(routeS); if ($('street').textContent !== a) $('street').textContent = a; const q = b ? 'Следна: ' + b : ''; if ($('cross').textContent !== q) $('cross').textContent = q; }
  if (mode === 'drive' && !exam && frame % 3 === 0) drawMap($('mini'), car.x, car.z, car.a - Math.PI, 1.7);
  if (eng) { const f = D.rpm / 60 * 2, on = mode === 'drive' && D.on; for (const [o, k] of eng.o) o.frequency.setTargetAtTime(Math.max(12, f * k), ac.currentTime, .03); eng.f.frequency.setTargetAtTime(160 + D.rpm * .09 + D.thr * 260, ac.currentTime, .05); eng.g.gain.setTargetAtTime(on ? .035 + D.thr * .035 : 0, ac.currentTime, .06); }
}

// ---- controls ----
const KEY = {ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down', ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', ShiftLeft: 'clutch', ShiftRight: 'clutch', KeyZ: 'lookL', KeyX: 'lookR'};
const indicate = d => { car.ind = car.ind === d ? 0 : d; };
function buttons() { for (const [b, v] of [['bEng', D.on], ['bBelt', car.belt], ['bLight', car.light]]) $(b).classList.toggle('on', v); $('bHand').classList.toggle('warn', D.hand); }
function gearPad() { const G = D.mode === 'auto' ? [[-1, 'R'], [0, 'N'], [1, 'D']] : [[-1, 'R'], [0, 'N'], [1, '1'], [2, '2'], [3, '3'], [4, '4'], [5, '5']]; if ($('gears').dataset.m !== D.mode) { $('gears').dataset.m = D.mode; $('gears').replaceChildren(...G.map(([g, t]) => { const b = document.createElement('button'); b.textContent = t; b.dataset.g = g; b.id = 'gear' + g; b.onclick = () => { shift(g); b.blur(); }; return b; })); } const cur = D.mode === 'auto' ? Math.sign(D.gear) : D.gear; for (const b of $('gears').children) b.classList.toggle('on', +b.dataset.g === cur); }
function shift(g) { if (D.mode === 'auto' && g > 1) return; if (D.mode === 'auto' && g === 1 && D.gear > 0) return; if (!D.select(g, keys.clutch)) { beep(95, .35, .12); if (g === -1 && D.v > 1.5) { if (!exam) toast('Прво застани', 'Рикверц оди само во место.'); } else { fault('grind', 'Менување брзина без куплунг', 1, {cool: 3}); if (!exam) toast('Притисни куплунг', coarse ? 'Држи го копчето Куплунг.' : 'Држи Shift додека менуваш.'); } } else beep(150, .04, .05); gearPad(); }
function ignite() { const r = D.start(keys.clutch); if (r === 'jump') fault('jump', 'Палење во брзина без куплунг', 2, {cool: 3}); else beep(D.on ? 120 : 80, .25, .08); buttons(); gearPad(); }
const pause = () => { if (mode === 'drive') { mode = 'pause'; $('pause').hidden = false; const c = $('spot'); c.width = c.clientWidth * 2; c.height = c.clientHeight * 2; drawMap(c, car.x, car.z, 0, 1.9, true, true); { const g = c.getContext('2d'); g.setTransform(1, 0, 0, 1, c.width / 2, c.height / 2); g.rotate(Math.PI - car.a); g.beginPath(); g.moveTo(0, -24); g.lineTo(17, 19); g.lineTo(0, 9); g.lineTo(-17, 19); g.closePath(); g.fillStyle = '#d0202b'; g.fill(); g.lineWidth = 4; g.strokeStyle = '#fff'; g.stroke(); } $('resume').focus(); } else if (mode === 'pause') { mode = 'drive'; $('pause').hidden = true; } for (const k in keys) keys[k] = false; };
const ACT = {KeyQ: () => indicate(1), KeyE: () => indicate(-1), KeyB: () => { car.belt = !car.belt; beep(500, .05); buttons(); }, KeyL: () => { car.light = !car.light; beep(500, .05); buttons(); }, KeyI: ignite, Space: () => { D.hand = !D.hand; beep(260, .06); buttons(); }, KeyC: () => { camMode = (camMode + 1) % (exam ? 2 : 3); camSnap = true; }, KeyT: () => say(lastSaid), KeyR: () => shift(-1), Digit0: () => shift(0), KeyN: () => shift(0)}; for (let g = 1; g < 6; g++) ACT['Digit' + g] = ACT['Numpad' + g] = () => shift(g); ACT.Numpad0 = ACT.Digit0;
addEventListener('keydown', e => { if (e.code === 'Escape') return pause(); if (mode !== 'drive' || e.ctrlKey || e.metaKey) return; if (KEY[e.code]) { keys[KEY[e.code]] = true; e.preventDefault(); } else if (ACT[e.code]) { e.preventDefault(); if (!e.repeat) ACT[e.code](); } });
addEventListener('keyup', e => { if (KEY[e.code]) keys[KEY[e.code]] = false; }); addEventListener('blur', () => { for (const k in keys) keys[k] = false; if (mode === 'drive' && !window.__test) pause(); });
document.querySelectorAll('#touch button').forEach(b => { const k = b.dataset.k; b.addEventListener('pointerdown', e => { keys[k] = true; b.classList.add('on'); b.setPointerCapture(e.pointerId); e.preventDefault(); }); for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(n, () => { keys[k] = false; b.classList.remove('on'); }); b.addEventListener('contextmenu', e => e.preventDefault()); });
canvas.addEventListener('pointerdown', e => { if (mode !== 'drive') return; const x0 = e.clientX; canvas.setPointerCapture(e.pointerId); const mv = q => { lookX = clamp((x0 - q.clientX) / innerWidth * -4, -1.5, 1.5); }, up = () => { lookX = 0; canvas.removeEventListener('pointermove', mv); }; canvas.addEventListener('pointermove', mv); canvas.addEventListener('lostpointercapture', up, {once: true}); });
for (const [b, k] of [['bL', 'KeyQ'], ['bR', 'KeyE'], ['bBelt', 'KeyB'], ['bLight', 'KeyL'], ['bCam', 'KeyC'], ['bEng', 'KeyI'], ['bHand', 'Space'], ['bRep', 'KeyT']]) $(b).addEventListener('click', e => { if (mode === 'drive') ACT[k](); e.currentTarget.blur(); });
const menu = () => { mode = 'menu'; $('hud').hidden = $('end').hidden = $('pause').hidden = true; $('menu').hidden = false; me.visible = false; setTime($('opts').elements.hour.value); };
const go = (ex, keep) => { start(ex, keep); document.activeElement.blur(); };
$('goExam').onclick = () => go(true); $('goFree').onclick = () => go(false); $('again').onclick = () => go(exam); $('same').onclick = () => go(exam, true); $('home').onclick = $('quit').onclick = menu; $('bPause').onclick = $('resume').onclick = pause; $('reset').onclick = rescue;

// ---- load a district ----
let job = 0; const keep = () => { try { localStorage.setItem('polozi', JSON.stringify({area: $('opts').elements.area.value, hour: $('opts').elements.hour.value, gear: $('opts').elements.gear.value})); } catch (e) { /* fine without */ } };
async function load(name) {
  const id = ++job; $('goExam').disabled = $('goFree').disabled = true; $('load').hidden = false; $('load').textContent = 'Се вчитува мапата…';
  try {
    const res = await fetch(`maps/${name}.json`); if (!res.ok) throw new Error(res.status); const rd = res.body.getReader(), parts = []; let n = 0; for (;;) { const {done: d, value} = await rd.read(); if (d) break; parts.push(value); n += value.length; if (id === job) $('load').textContent = `Се вчитува мапата… ${Math.round(n / 1024)} KB`; }
    const data = JSON.parse(await new Blob(parts).text()); if (id !== job) return; $('load').textContent = 'Се гради населбата…'; await new Promise(r => setTimeout(r, 40)); if (id !== job) return; mode = 'load'; firstRoute = null; ais.forEach(a => scene.remove(a.m)); ais = []; crowd.draw([]);
    if (world) { scene.remove(world.scene); world.scene.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.dispose) o.dispose(); }); } map = data; st = new Streets(map); world = new World(map, st); scene.add(world.scene); drawSheet(); tagStreets(); area = name; $('from').replaceChildren(new Option('Комисијата избира', ''), ...st.starts().map(n => new Option(n, n)));
    flagS = st.clusters.length ? (c => [c.x, c.z])(st.clusters.reduce((a, b) => Math.hypot(a.x, a.z) < Math.hypot(b.x, b.z) ? a : b)) : [0, 0]; menu(); $('load').hidden = true; $('goExam').disabled = $('goFree').disabled = false;
  } catch (e) { if (id === job) $('load').textContent = 'Мапата не се вчита. Освежи ја страницата.'; console.error(e); }
}
$('opts').addEventListener('change', e => { keep(); if (e.target.name === 'area') load(e.target.value); if (e.target.name === 'hour' && world) setTime(e.target.value); if (e.target.name === 'from' && e.target.value) { const t = tags.find(t => t.n === e.target.value); if (t) flagS = [t.x, t.z]; } }); $('opts').addEventListener('submit', e => e.preventDefault());
(async () => {
  try { const s = JSON.parse(localStorage.getItem('polozi') || '{}'); for (const k of ['area', 'hour', 'gear']) { const i = [...$('opts').elements[k]].find(q => q.value === s[k]); if (i) i.checked = true; } } catch (e) { /* defaults */ }
  try { Object.assign(LINES, await (await fetch('voice.json')).json()); } catch (e) { console.error(e); }
  if (document.fonts) await Promise.race([document.fonts.load('800 40px "Fira Sans Condensed"', 'АБВ 50'), new Promise(r => setTimeout(r, 1500))]).catch(() => {});
  requestAnimationFrame(loop); await load($('opts').elements.area.value);
  if (window.__test) window.__game = {me, car, keys, D, step, shift, ignite, buttons, load, setTime, setCam: m => { camMode = m; camSnap = true; }, setLook: v => { lookX = look = v; }, jump: s => { routeS = s; place(s); }, get st() { return st; }, get world() { return world; }, get path() { return path; }, get s() { return routeS; }, get mode() { return mode; }, get clock() { return clock; }, get errs() { return errs; }, get peds() { return peds; }, get ais() { return ais; }, get bodies() { return bodies; }, get done() { return done; }, get walkers() { return walkers; }, info: () => ({...R.info.render, tex: R.info.memory.textures})};
})();
}
