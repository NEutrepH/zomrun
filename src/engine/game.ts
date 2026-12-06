// Moteur d'une partie : zombies qui suivent les rues jusqu'au joueur, renforts, hordes, caisses,
// morsures, score. Tout est en mètres dans le repère local du réseau ; le temps est en secondes.
import { cardinal, type LngLat } from '../lib/geo';
import type { Anchor, Flow, RoadGraph } from './graph';
import { REF_SPEED, multiplier, type Settings } from './settings';

export type Outcome = 'devore' | 'extrait' | 'abandon' | 'disqualifie';
export type Dir = 'nord' | 'est' | 'sud' | 'ouest';

export interface Zombie {
  id: number;
  /** hors du réseau : fonce droit sur le joueur (dernier mètres, places, parcs) */
  free: boolean;
  fe: number;
  e: number;
  from: number;
  t: number;
  x: number;
  y: number;
  /** décalage latéral d'affichage, pour que deux zombies de la même rue ne se confondent pas */
  side: number;
  stunUntil: number;
  contact: number;
  born: number;
  alerted: boolean;
  /** distance à pied jusqu'au joueur */
  pd: number;
  lostFor: number;
  horde: boolean;
}

export interface Crate {
  id: number;
  x: number;
  y: number;
  born: number;
  until: number;
}

export type GameEvent =
  | { type: 'start' }
  | { type: 'spawn'; n: number; x: number; y: number }
  | { type: 'horde'; n: number; dir: Dir; index: number }
  | { type: 'alert'; x: number; y: number }
  | { type: 'bite'; vaccinesLeft: number }
  | { type: 'crate'; x: number; y: number }
  | { type: 'loot'; points: number; x: number; y: number }
  | { type: 'crateGone' }
  | { type: 'timeLeft'; min: number }
  | { type: 'tooFast' }
  | { type: 'end'; outcome: Outcome };

export interface GameResult {
  outcome: Outcome;
  survived: number;
  score: number;
  mult: number;
  distance: number;
  crates: number;
  bites: number;
  maxZombies: number;
  track: LngLat[];
  biteSpots: LngLat[];
}

const PICKUP = 10; // m, généreux à cause du GPS
const TRACK_EVERY = 5; // s

export class Game {
  readonly s: Settings;
  readonly g: RoadGraph;
  readonly demo: boolean;
  private rng: () => number;

  t = 0;
  px = 0;
  py = 0;
  zombies: Zombie[] = [];
  crates: Crate[] = [];
  vaccines: number;
  invulnUntil = -1;
  score = 0;
  crateCount = 0;
  bites = 0;
  speedNow: number;
  outcome: Outcome | null = null;
  events: GameEvent[] = [];
  anchor: Anchor | null = null;
  flow: Flow | null = null;
  nearestId = -1;
  nearestPd = Infinity;
  distance = 0;
  maxZombies = 0;
  track: [number, number][] = [];
  biteSpots: [number, number][] = [];
  waveIndex = 0;
  nextWave = Infinity;

  private staticMult: number;
  private multSum = 0;
  private flowT = -1e9;
  private flowVersion = -1;
  private nextReinforce = Infinity;
  private nextCrate = Infinity;
  private said5 = false;
  private said1 = false;
  private ids = 0;
  private lastDist: [number, number] = [0, 0];
  private trackT = -1e9;
  private speedSamples: [number, number, number][] = [];
  private sampleT = -1e9;
  private fastFor = 0;
  private warnedFast = false;
  private recycleT = 0;

  constructor(g: RoadGraph, s: Settings, opts: { demo?: boolean; rng?: () => number } = {}) {
    this.g = g;
    this.s = s;
    this.demo = !!opts.demo;
    this.rng = opts.rng ?? Math.random;
    this.vaccines = s.vaccines;
    this.speedNow = s.zombieSpeed;
    const m = multiplier(s);
    this.staticMult = m.pressure * m.lives * m.bite;
  }

  /** Multiplicateur en ce moment (suit la vitesse actuelle des zombies). */
  get mult() {
    return (this.speedNow / REF_SPEED) * this.staticMult;
  }

  get avgMult() {
    return this.t > 0 ? this.multSum / this.t : this.mult;
  }

  get invulnerable() {
    return this.t < this.invulnUntil;
  }

  start(x: number, y: number) {
    const s = this.s;
    this.px = x;
    this.py = y;
    this.lastDist = [x, y];
    this.refreshFlow(true);
    for (let i = 0; i < s.startZombies; i++) this.spawnZombie(s.spawnMin, s.spawnMax);
    this.nextReinforce = s.reinforceEvery > 0 ? s.reinforceEvery : Infinity;
    this.nextWave = s.wavesOn ? s.waveEvery * 60 : Infinity;
    this.nextCrate = s.cratesOn ? Math.min(40, s.crateEvery) : Infinity;
    this.track.push([x, y]);
    this.trackT = 0;
    this.events.push({ type: 'start' });
    this.maxZombies = this.zombies.length;
  }

  setPlayer(x: number, y: number) {
    this.px = x;
    this.py = y;
    const d = Math.hypot(x - this.lastDist[0], y - this.lastDist[1]);
    if (d >= 2) {
      if (d < 60) this.distance += d;
      this.lastDist = [x, y];
    }
  }

  quit() {
    this.end('abandon');
  }

  /** Avance de dt secondes, en petits pas. `at(f)` donne la position du joueur à la fraction f du pas. */
  advance(dt: number, at?: (f: number) => [number, number]) {
    const n = Math.max(1, Math.ceil(dt / 0.1));
    for (let i = 1; i <= n && !this.outcome; i++) {
      if (at) {
        const [x, y] = at(i / n);
        this.setPlayer(x, y);
      }
      this.step(dt / n);
    }
  }

  drain(): GameEvent[] {
    const e = this.events;
    this.events = [];
    return e;
  }

  // --- pas de simulation --------------------------------------------------------------------

  step(dt: number) {
    if (this.outcome) return;
    const s = this.s;
    this.t += dt;
    this.refreshFlow(false);

    // Renforts : un zombie de plus, à un endroit au hasard autour du joueur.
    while (this.t >= this.nextReinforce) {
      this.nextReinforce += s.reinforceEvery;
      for (let i = 0; i < s.reinforceCount; i++) {
        const z = this.spawnZombie(s.spawnMin, s.spawnMax);
        if (z) this.events.push({ type: 'spawn', n: 1, x: z.x, y: z.y });
      }
    }

    // Hordes : un groupe, d'une seule direction.
    if (this.t >= this.nextWave) {
      this.wave();
      this.nextWave += s.waveEvery * 60;
      if (s.durationMin > 0 && this.nextWave > s.durationMin * 60 - 30) this.nextWave = Infinity;
    }

    // Caisses.
    if (this.t >= this.nextCrate) {
      this.nextCrate += s.crateEvery;
      if (this.crates.length < s.crateMax) this.spawnCrate();
    }
    const before = this.crates.length;
    this.crates = this.crates.filter((c) => c.until > this.t);
    if (this.crates.length < before) this.events.push({ type: 'crateGone' });
    for (let i = this.crates.length - 1; i >= 0; i--) {
      const c = this.crates[i];
      if (Math.hypot(c.x - this.px, c.y - this.py) <= PICKUP) {
        const points = Math.round(s.crateValue * this.mult);
        this.score += points;
        this.crateCount++;
        this.crates.splice(i, 1);
        this.events.push({ type: 'loot', points, x: c.x, y: c.y });
      }
    }

    // Zombies.
    const step = (this.speedNow / 3.6) * dt;
    let nearest = Infinity;
    let nearestId = -1;
    for (const z of this.zombies) {
      if (this.t >= z.stunUntil) this.moveZombie(z, step);
      this.updatePd(z);
      if (!Number.isFinite(z.pd)) z.lostFor += dt;
      else z.lostFor = 0;
      if (z.pd < nearest) {
        nearest = z.pd;
        nearestId = z.id;
      }
      if (!z.alerted && z.pd <= s.alertDist) {
        z.alerted = true;
        this.events.push({ type: 'alert', x: z.x, y: z.y });
      } else if (z.alerted && z.pd > s.alertDist + 15) z.alerted = false;
    }
    this.nearestPd = nearest;
    this.nearestId = nearestId;

    // Morsures.
    for (const z of this.zombies) {
      if (this.t < z.stunUntil) {
        z.contact = 0;
        continue;
      }
      const d = Math.hypot(z.x - this.px, z.y - this.py);
      z.contact = d <= s.catchRadius ? z.contact + dt : 0;
      if (z.contact > 0 && z.contact >= s.contactTime && !this.invulnerable) {
        this.bite(z);
        if (this.outcome) return;
        break;
      }
    }

    // Zombies semés ou coincés : ils réapparaissent autour du joueur.
    this.recycleT += dt;
    if (this.recycleT >= 1) {
      this.recycleT = 0;
      for (const z of this.zombies) {
        const tooFar = s.recycleDist > 0 && z.pd > s.recycleDist && Number.isFinite(z.pd);
        if (tooFar || z.lostFor > 4) this.respawn(z);
      }
    }

    // Score : chaque seconde de survie vaut le multiplicateur du moment.
    const m = this.mult;
    this.score += dt * m;
    this.multSum += dt * m;

    // Temps restant.
    if (s.durationMin > 0) {
      const D = s.durationMin * 60;
      if (!this.said5 && D >= 600 && this.t >= D - 300) {
        this.said5 = true;
        this.events.push({ type: 'timeLeft', min: 5 });
      }
      if (!this.said1 && D >= 180 && this.t >= D - 60) {
        this.said1 = true;
        this.events.push({ type: 'timeLeft', min: 1 });
      }
      if (this.t >= D) {
        this.end('extrait');
        return;
      }
    }

    // Contrôle de vitesse (vélo, bus…).
    if (!this.demo && s.maxSpeed > 0) {
      if (this.t - this.sampleT >= 1) {
        this.sampleT = this.t;
        this.speedSamples.push([this.t, this.px, this.py]);
        while (this.speedSamples.length > 12) this.speedSamples.shift();
      }
      const a = this.speedSamples[0];
      const b = this.speedSamples[this.speedSamples.length - 1];
      let kmh = 0;
      if (a && b && b[0] - a[0] >= 8) kmh = (Math.hypot(b[1] - a[1], b[2] - a[2]) / (b[0] - a[0])) * 3.6;
      if (kmh > s.maxSpeed) this.fastFor += dt;
      else this.fastFor = Math.max(0, this.fastFor - dt);
      if (this.fastFor >= 6 && !this.warnedFast) {
        this.warnedFast = true;
        this.events.push({ type: 'tooFast' });
      }
      if (this.fastFor >= 20) {
        this.end('disqualifie');
        return;
      }
    }

    if (this.t - this.trackT >= TRACK_EVERY) {
      this.trackT = this.t;
      this.track.push([this.px, this.py]);
    }
  }

  // --- réseau -------------------------------------------------------------------------------

  private refreshFlow(force: boolean) {
    const prevE = this.anchor?.e ?? -1;
    let a = this.g.nearest(this.px, this.py, 80);
    if (!a) a = this.g.nearest(this.px, this.py, 400);
    this.anchor = a;
    if (!a) return;
    if (force || a.e !== prevE || this.g.version !== this.flowVersion || this.t - this.flowT >= 0.5) {
      this.flow = this.g.flow(a, Math.max(1500, this.s.recycleDist + 400));
      this.flowT = this.t;
      this.flowVersion = this.g.version;
    }
  }

  private distToEdge(x: number, y: number, e: number) {
    const g = this.g;
    const a = g.ea[e];
    const b = g.eb[e];
    const ax = g.xs[a];
    const ay = g.ys[a];
    const dx = g.xs[b] - ax;
    const dy = g.ys[b] - ay;
    const l2 = dx * dx + dy * dy;
    let t = l2 > 0 ? ((x - ax) * dx + (y - ay) * dy) / l2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    return Math.hypot(x - (ax + t * dx), y - (ay + t * dy));
  }

  /** Remet sur le réseau un zombie qui était en ligne droite. */
  private snap(z: Zombie): boolean {
    const an = this.g.nearest(z.x, z.y, 60);
    if (!an) return false;
    z.free = false;
    z.e = an.e;
    z.from = an.a;
    z.t = an.s;
    z.x = an.qx;
    z.y = an.qy;
    return true;
  }

  private moveZombie(z: Zombie, d: number) {
    const g = this.g;
    const a = this.anchor;
    const f = this.flow;
    if (!a || !f) return;
    for (let guard = 0; d > 1e-6 && guard < 64; guard++) {
      if (z.free) {
        if (a.e !== z.fe) {
          if (this.distToEdge(z.x, z.y, a.e) <= 6) z.fe = a.e;
          else if (this.snap(z)) continue;
        }
        const dx = this.px - z.x;
        const dy = this.py - z.y;
        const L = Math.hypot(dx, dy);
        if (L > Math.max(14, a.off + 8) && this.snap(z)) continue;
        if (L < 0.01) return;
        const m = Math.min(d, L);
        z.x += (dx / L) * m;
        z.y += (dy / L) * m;
        return;
      }
      const e = z.e;
      const len = g.el[e];
      const u = z.from;
      const w = g.other(e, u);
      if (e === a.e) {
        // Même tronçon que le joueur : on va droit au point le plus proche de lui, puis on quitte la rue.
        const target = u === a.a ? a.s : len - a.s;
        const delta = target - z.t;
        if (Math.abs(delta) <= d) {
          d -= Math.abs(delta);
          z.t = target;
          z.free = true;
          z.fe = a.e;
          z.x = a.qx;
          z.y = a.qy;
          continue;
        }
        z.t += Math.sign(delta) * d;
        break;
      }
      const cu = z.t + f.dist[u];
      const cw = len - z.t + f.dist[w];
      if (!Number.isFinite(cu) && !Number.isFinite(cw)) break;
      // à égalité (zombie posé sur un carrefour), on avance : sinon il hésiterait sur place
      if (cu < cw - 1e-9) {
        if (z.t <= d) {
          d -= z.t;
          if (!this.enterNode(z, u)) {
            z.t = 0;
            break;
          }
        } else {
          z.t -= d;
          break;
        }
      } else {
        const rem = len - z.t;
        if (rem <= d) {
          d -= rem;
          if (!this.enterNode(z, w)) {
            z.t = len;
            break;
          }
        } else {
          z.t += d;
          break;
        }
      }
    }
    if (!z.free) {
      const p = g.pointOn(z.e, z.from, z.t);
      z.x = p[0];
      z.y = p[1];
    }
  }

  private enterNode(z: Zombie, n: number): boolean {
    const next = this.flow!.via[n];
    if (next < 0) return false;
    z.e = next;
    z.from = n;
    z.t = 0;
    return true;
  }

  private updatePd(z: Zombie) {
    const a = this.anchor;
    const f = this.flow;
    if (z.free || !a || !f) {
      z.pd = Math.hypot(this.px - z.x, this.py - z.y);
      return;
    }
    const g = this.g;
    const len = g.el[z.e];
    const u = z.from;
    if (z.e === a.e) {
      const target = u === a.a ? a.s : len - a.s;
      z.pd = Math.abs(target - z.t) + a.off;
      return;
    }
    const w = g.other(z.e, u);
    z.pd = Math.min(z.t + f.dist[u], len - z.t + f.dist[w]) + a.off;
  }

  /** Chemin (points du repère local) que suit le zombie le plus proche jusqu'au joueur. */
  nearestPath(): [number, number][] | null {
    const z = this.zombies.find((q) => q.id === this.nearestId);
    const a = this.anchor;
    const f = this.flow;
    if (!z || !a || !f || !Number.isFinite(z.pd)) return null;
    const pts: [number, number][] = [[z.x, z.y]];
    if (!z.free) {
      const g = this.g;
      if (z.e === a.e) pts.push([a.qx, a.qy]);
      else {
        const u = z.from;
        const w = g.other(z.e, u);
        let n = z.t + f.dist[u] <= g.el[z.e] - z.t + f.dist[w] ? u : w;
        pts.push([g.xs[n], g.ys[n]]);
        for (let i = 0; i < 400; i++) {
          const e = f.via[n];
          if (e < 0) break;
          if (e === a.e) {
            pts.push([a.qx, a.qy]);
            break;
          }
          n = g.other(e, n);
          pts.push([g.xs[n], g.ys[n]]);
        }
      }
    }
    pts.push([this.px, this.py]);
    return pts;
  }

  // --- apparitions --------------------------------------------------------------------------

  private spawnPoint(minD: number, maxD: number, dir?: number, spread = 0.4) {
    const f = this.flow;
    if (!f) return null;
    for (let tries = 0; tries < 40; tries++) {
      const ang = dir === undefined ? this.rng() * Math.PI * 2 : dir + (this.rng() - 0.5) * 2 * spread;
      const r = minD + this.rng() * (maxD - minD);
      const an = this.g.nearest(this.px + Math.cos(ang) * r, this.py + Math.sin(ang) * r, 70);
      if (!an) continue;
      if (Math.hypot(an.qx - this.px, an.qy - this.py) < minD * 0.85) continue;
      const pd = Math.min(an.s + f.dist[an.a], an.len - an.s + f.dist[an.b]);
      if (!Number.isFinite(pd)) continue;
      return an;
    }
    return null;
  }

  private spawnZombie(minD: number, maxD: number, dir?: number, horde = false): Zombie | null {
    if (this.zombies.length >= this.s.maxZombies) return null;
    const an = this.spawnPoint(minD, maxD, dir);
    if (!an) return null;
    const z: Zombie = {
      id: ++this.ids,
      free: false,
      fe: -1,
      e: an.e,
      from: an.a,
      t: an.s,
      x: an.qx,
      y: an.qy,
      side: (this.rng() - 0.5) * 3,
      stunUntil: -1,
      contact: 0,
      born: this.t,
      alerted: false,
      pd: Infinity,
      lostFor: 0,
      horde,
    };
    this.zombies.push(z);
    this.updatePd(z);
    this.maxZombies = Math.max(this.maxZombies, this.zombies.length);
    return z;
  }

  private respawn(z: Zombie) {
    const an = this.spawnPoint(this.s.spawnMin, this.s.spawnMax);
    if (!an) return;
    z.free = false;
    z.e = an.e;
    z.from = an.a;
    z.t = an.s;
    z.x = an.qx;
    z.y = an.qy;
    z.born = this.t;
    z.alerted = false;
    z.contact = 0;
    z.lostFor = 0;
    this.updatePd(z);
  }

  private wave() {
    const s = this.s;
    this.waveIndex++;
    const n = s.waveSize + (this.waveIndex - 1) * s.waveGrowth;
    const dir = this.rng() * Math.PI * 2;
    const minD = Math.max(s.spawnMin, 250);
    const maxD = Math.max(s.spawnMax, minD + 150);
    let spawned = 0;
    for (let i = 0; i < n; i++) if (this.spawnZombie(minD, maxD, dir, true)) spawned++;
    this.speedNow += s.waveSpeedUp;
    this.events.push({ type: 'horde', n: spawned, dir: cardinal(Math.cos(dir), Math.sin(dir)), index: this.waveIndex });
  }

  private spawnCrate() {
    const an = this.spawnPoint(100, 300);
    if (!an) return;
    const c: Crate = { id: ++this.ids, x: an.qx, y: an.qy, born: this.t, until: this.t + this.s.crateLife };
    this.crates.push(c);
    this.events.push({ type: 'crate', x: c.x, y: c.y });
  }

  private bite(z: Zombie) {
    this.bites++;
    this.biteSpots.push([this.px, this.py]);
    for (const q of this.zombies) q.contact = 0;
    if (this.vaccines > 0) {
      this.vaccines--;
      this.invulnUntil = this.t + this.s.invulnTime;
      z.stunUntil = this.t + this.s.invulnTime + 3; // il mâche
      this.events.push({ type: 'bite', vaccinesLeft: this.vaccines });
    } else {
      this.end('devore');
    }
  }

  private end(outcome: Outcome) {
    if (this.outcome) return;
    this.outcome = outcome;
    this.track.push([this.px, this.py]);
    this.events.push({ type: 'end', outcome });
  }

  result(): GameResult {
    const fr = this.g.frame;
    return {
      outcome: this.outcome ?? 'abandon',
      survived: this.t,
      score: Math.round(this.score),
      mult: this.avgMult,
      distance: this.distance,
      crates: this.crateCount,
      bites: this.bites,
      maxZombies: this.maxZombies,
      track: this.track.map(([x, y]) => fr.toLngLat(x, y)),
      biteSpots: this.biteSpots.map(([x, y]) => fr.toLngLat(x, y)),
    };
  }
}
