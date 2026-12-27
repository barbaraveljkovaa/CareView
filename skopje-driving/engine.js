'use strict';
// Engine, clutch and gearbox. Torque goes engine -> clutch -> gear -> wheels, so it can slip, lug and stall.
const RATIO = {'-1': -3.4, 1: 3.6, 2: 2.05, 3: 1.36, 4: 1.0, 5: .79}, FINAL = 4.1, WHEEL = .32, MASS = 1150, IDLE = 86;
class Drive {
  constructor() { this.mode = 'man'; this.reset(); }
  reset() { this.v = 0; this.w = 0; this.on = false; this.gear = 0; this.cl = 1; this.thr = 0; this.hand = true; this.shift = 0; this.event = null; }
  get rpm() { return this.w * 9.549; }
  get bite() { return this.cl * this.cl; }
  get geared() { return this.gear ? RATIO[this.gear] * FINAL : 0; }
  // starts the engine; returns a reason if it did not
  start(clutch) {
    if (this.on) { this.on = false; return null; }
    if (this.mode === 'man' && this.gear && !clutch && this.cl > .4) { this.v += .5 * Math.sign(this.gear); return 'jump'; }
    this.on = true; this.w = IDLE; if (this.mode !== 'man') this.cl = 0; if (this.mode === 'auto' && !this.gear) this.gear = 1; return null;
  }
  // returns false when the gear grinds because the clutch is not down
  select(g, clutch) {
    if (g === this.gear) return true; if (this.mode === 'man' && g && !clutch && this.cl > .35) return false;
    if (g === -1 && this.v > 1.5) return false; this.gear = g; this.shift = .3; return true;
  }
  step(dt, up, down, clutch) {
    this.event = null; this.thr += Math.max(-dt * 5, Math.min(dt * 1.8, (up ? 1 : 0) - this.thr)); const wheel = this.v / WHEEL * this.geared; this.shift -= dt;
    if (this.mode === 'auto') { if (this.gear > 0) { const r = this.rpm; if (r > (this.thr > .7 ? 3900 : 2500) && this.gear < 5 && this.shift < -.4) { this.gear++; this.shift = .25; } else if (r < 1350 && this.gear > 1 && this.shift < -.4) { this.gear--; this.shift = .25; } } }
    if (this.mode !== 'man') { const t = this.shift > 0 ? 0 : wheel > 100 ? 1 : this.thr > .04 ? .62 : this.mode === 'auto' && !down && this.gear ? .24 : 0; this.cl += Math.max(-dt * 9, Math.min(dt * 3.5, t - this.cl)); }
    else if (clutch) this.cl = Math.max(0, this.cl - dt * 7); else this.cl = Math.min(1, this.cl + dt * (this.cl < .22 ? 3 : this.cl < .75 ? .62 : 2.5)); // a foot that comes up slowly through the biting point
    const n = Math.max(1, Math.ceil(dt * 240)), h = dt / n, cap = 240 * this.bite;
    for (let i = 0; i < n; i++) {
      const g = this.geared, r = this.rpm, curve = Math.max(.35, 1 - ((r - 3500) / 4300) ** 2);
      let T = this.on ? (r > 6200 ? 0 : this.thr * 118 * curve) + Math.max(0, Math.min(30, (IDLE - this.w) * 1.6 + 8)) : 0; const fr = this.w > 1 ? 7 + .036 * this.w : 0;
      const Tc = g ? Math.max(-cap, Math.min(cap, 13 * (this.w - this.v / WHEEL * g))) : 0; this.w = Math.max(0, this.w + (T - fr - Tc) / .17 * h);
      this.v += Tc * g / WHEEL / MASS * h; const drag = .13 + .0005 * this.v * this.v + (down ? 7.6 : 0) + (this.hand ? 5.5 : 0), d = drag * h; this.v = Math.abs(this.v) <= d ? 0 : this.v - Math.sign(this.v) * d;
      if (this.on && this.mode !== 'man') this.w = Math.max(this.w, 70); // these gearboxes free the clutch by themselves
      if (this.on && this.w < 34) { this.on = false; this.event = 'stall'; }
    }
  }
}
if (typeof module !== 'undefined') module.exports = {Drive};
