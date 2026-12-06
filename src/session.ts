// Une partie à l'écran : carte, GPS (ou doigt en mode démo), moteur, sons, calque, interface.
import { Map as MLMap, setWorkerUrl } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { Game, type GameEvent, type GameResult } from './engine/game';
import { RoadGraph, type Anchor, type Flow } from './engine/graph';
import type { Settings } from './engine/settings';
import { TileLoader } from './engine/tiles';
import { sound } from './io/audio';
import { Kalman, quickPosition, watchGps, type Fix, type GpsError } from './io/position';
import { keepAwake } from './io/wakelock';
import type { LngLat } from './lib/geo';
import { loadLastPos, saveLastPos } from './lib/storage';
import { Overlay } from './map/overlay';
import { buildStyle } from './map/style';

setWorkerUrl(workerUrl);

export const MAASTRICHT: LngLat = [5.6889, 50.8487];

export type Phase = 'gps' | 'loading' | 'playing' | 'resuming' | 'ended' | 'error';

export interface Flash {
  kind: 'bite' | 'horde' | 'loot' | 'crate' | 'fast' | 'time' | 'start' | 'end';
  text: string;
  sub?: string;
  id: number;
}

export interface Hud {
  phase: Phase;
  message: string;
  progress: number;
  acc: number;
  t: number;
  duration: number;
  score: number;
  mult: number;
  vaccines: number;
  invuln: boolean;
  zombies: number;
  nearest: number;
  nextWave: number | null;
  crate: { d: number; angle: number } | null;
  flash: Flash | null;
  danger: number;
  gpsLost: boolean;
  speed: number;
  demoSpeed: number;
  outcome: GameResult['outcome'] | null;
  /** la carte ne s'affiche pas (réseau, ou fichiers de l'appli introuvables) */
  mapProblem: boolean;
}

export interface SessionOpts {
  settings: Settings;
  demo: boolean;
  mapEl: HTMLElement;
  canvas: HTMLCanvasElement;
  onHud: (h: Hud) => void;
  onEnd: (r: GameResult, origin: LngLat, demo: boolean) => void;
}

const HORDE_FROM: Record<string, string> = { nord: 'AU NORD', sud: 'AU SUD', est: 'À L’EST', ouest: 'À L’OUEST' };
const LOAD_RADIUS = 900;

export class GameSession {
  readonly map: MLMap;
  private s: Settings;
  private demo: boolean;
  private o: SessionOpts;
  private phase: Phase = 'gps';
  private message = 'Recherche du GPS…';
  private progress = 0;
  private graph: RoadGraph | null = null;
  private loader: TileLoader | null = null;
  private overlay: Overlay | null = null;
  private game: Game | null = null;
  private kalman = new Kalman();
  private lastFix: Fix | null = null;
  private lastFixAt = 0;
  private gpsStart = 0;
  private stopGps: (() => void) | null = null;
  private raf = 0;
  private lastFrame = 0;
  private lastHud = 0;
  private lastTiles = 0;
  private flash: Flash | null = null;
  private flashN = 0;
  private demoPos: [number, number] = [0, 0];
  /** mode démo : le joueur roule sur les rues (tronçon, nœud de départ, mètres depuis ce nœud) */
  private demoRail: { e: number; from: number; t: number } | null = null;
  private demoHeading: number | null = null;
  /** mode démo : destination touchée sur la carte, rejointe par les rues */
  private dest: [number, number] | null = null;
  private destAnchor: Anchor | null = null;
  private destFlow: Flow | null = null;
  private destDirty = false;
  private destVersion = -1;
  private mapLoaded = false;
  private mapBroken = false;
  private createdAt = performance.now() / 1000;
  private keys = new Set<string>();
  demoSpeed = 10;
  private timeScale = 1;
  private gpsLostSaid = false;
  private hiddenAt = 0;
  private hiddenPos: [number, number] | null = null;
  private resumeTimer = 0;
  private endTimer = 0;
  private destroyed = false;
  private starting = false;
  private zoom = 16.8;

  constructor(o: SessionOpts) {
    this.o = o;
    this.s = o.settings;
    this.demo = o.demo;
    const p = new URLSearchParams(location.search);
    if (this.demo) this.timeScale = Math.min(10, Math.max(1, Number(p.get('x')) || 1));
    this.map = new MLMap({
      container: o.mapEl,
      style: buildStyle(),
      center: loadLastPos() ?? MAASTRICHT,
      zoom: this.zoom,
      attributionControl: false,
      dragPan: false,
      dragRotate: false,
      keyboard: false,
      doubleClickZoom: false,
      pitchWithRotate: false,
      boxZoom: false,
      fadeDuration: 0,
      maxZoom: 19,
      minZoom: 14,
    });
    this.map.touchZoomRotate.enable({ around: 'center' });
    this.map.touchZoomRotate.disableRotation();
    this.map.scrollZoom.enable({ around: 'center' });
    this.map.on('zoomend', () => {
      this.zoom = this.map.getZoom();
    });
    this.map.once('load', () => {
      this.mapLoaded = true;
    });
    document.addEventListener('visibilitychange', this.onVisibility);
    window.addEventListener('error', this.onWindowError);
    window.addEventListener('resize', this.onResize);
    window.addEventListener('keydown', this.onKey);
    window.addEventListener('keyup', this.onKey);
  }

  // --- démarrage ------------------------------------------------------------------------------

  async begin() {
    keepAwake(true);
    void sound.loadVoices();
    sound.voiceOn = this.s.voiceOn;
    sound.alertOn = this.s.alertSoundOn;
    sound.heartOn = this.s.heartbeatOn;
    this.raf = requestAnimationFrame(this.frame);
    if (this.demo) {
      this.message = 'Placement du départ…';
      this.pushHud(true);
      const p = (await quickPosition(3500)) ?? loadLastPos() ?? MAASTRICHT;
      if (this.destroyed) return;
      void this.startAt(p);
      return;
    }
    this.gpsStart = performance.now() / 1000;
    this.pushHud(true);
    this.stopGps = watchGps(this.onFix, this.onGpsError);
  }

  private onFix = (f: Fix) => {
    this.lastFix = f;
    this.lastFixAt = f.t;
    this.gpsLostSaid = false;
    if (this.graph) {
      const p = this.graph.frame.toLocal(f.lng, f.lat);
      if (f.acc <= 60) this.kalman.update(p.x, p.y, f.acc, f.t);
      if (this.phase === 'resuming') this.finishResume();
      return;
    }
    if (this.phase !== 'gps' || this.starting) return;
    const waited = f.t - this.gpsStart;
    this.message = `Recherche du GPS… précision ${Math.round(f.acc)} m`;
    this.pushHud(true);
    const good = f.acc <= 20 || (waited > 12 && f.acc <= 50) || waited > 25;
    if (good) {
      saveLastPos([f.lng, f.lat]);
      void this.startAt([f.lng, f.lat]);
    }
  };

  private onGpsError = (e: GpsError) => {
    if (this.graph) return; // erreur passagère en cours de partie : on garde la dernière position
    const msg: Record<GpsError, string> = {
      denied: 'Position bloquée. Sur iPhone : Réglages > Confidentialité > Service de localisation > Safari. Sur ordinateur, joue en mode démo.',
      unavailable: 'Position introuvable. Va à découvert, loin des grands immeubles (sur ordinateur, joue en mode démo).',
      timeout: 'Le GPS met trop de temps à répondre. Réessaie dehors, ou joue en mode démo.',
      unsupported: 'Ce navigateur ne donne pas la position : joue en mode démo.',
    };
    this.fail(msg[e]);
  };

  private fail(message: string) {
    this.phase = 'error';
    this.message = message;
    this.pushHud(true);
  }

  private async startAt(p: LngLat) {
    if (this.starting) return;
    this.starting = true;
    this.phase = 'loading';
    this.message = 'Cartographie des rues…';
    this.pushHud(true);
    this.map.jumpTo({ center: p, zoom: this.zoom });
    const graph = new RoadGraph(p);
    this.graph = graph;
    this.loader = new TileLoader(graph);
    if (this.lastFix) {
      const q = graph.frame.toLocal(this.lastFix.lng, this.lastFix.lat);
      this.kalman.update(q.x, q.y, this.lastFix.acc, this.lastFix.t);
    }
    try {
      await this.loader.ensure(p[0], p[1], LOAD_RADIUS, (done, total) => {
        this.progress = total ? done / total : 1;
        this.message = `Cartographie des rues… ${done}/${total}`;
        this.pushHud(true);
      });
    } catch {
      if (this.destroyed) return;
      this.fail('Impossible de charger les rues (pas de réseau ?). Réessaie dans un instant.');
      return;
    }
    if (this.destroyed) return;
    if (graph.edgeCount < 20 || !graph.nearest(0, 0, 400)) {
      this.fail('Pas assez de rues autour de toi pour une invasion. Rapproche-toi d’une ville.');
      return;
    }
    this.overlay = new Overlay(this.o.canvas, this.map, graph);
    const game = new Game(graph, this.s, { demo: this.demo });
    this.game = game;
    let start: [number, number] = [0, 0];
    if (this.demo) {
      // en démo, on démarre pile sur la rue la plus proche
      const a = graph.nearest(0, 0, 400)!;
      start = [a.qx, a.qy];
      this.demoPos = start;
      this.demoRail = { e: a.e, from: a.a, t: a.s };
    } else if (this.kalman.ready) {
      start = this.kalman.at(performance.now() / 1000);
    }
    game.start(start[0], start[1]);
    this.phase = 'playing';
    this.lastFrame = performance.now() / 1000;
    this.setFlash('start', 'L’INVASION A COMMENCÉ', this.demo ? 'démo · touche la carte là où tu veux courir' : 'cours !');
    this.pushHud(true);
  }

  // --- boucle ---------------------------------------------------------------------------------

  private frame = (ms: number) => {
    if (this.destroyed) return;
    this.raf = requestAnimationFrame(this.frame);
    const now = ms / 1000;
    if (this.phase !== 'playing') return;
    const real = now - this.lastFrame;
    if (!this.s.fps60 && real < 1 / 30 - 0.004) return;
    this.lastFrame = now;
    const game = this.game!;
    if (real > 1.5) {
      // la page était en pause (écran verrouillé, autre appli) : on rattrape le temps perdu
      this.handleGap(now - real, now);
      return;
    }
    const dt = real * this.timeScale;
    const pos = this.playerPos(now, dt);
    game.setPlayer(pos[0], pos[1]);
    game.advance(dt);
    this.handleEvents(game.drain());
    sound.heartbeat(game.nearestPd, this.s.alertDist);
    this.render(now, pos);
    if (now - this.lastHud > 0.2) this.pushHud(false, now);
    if (now - this.lastTiles > 3) {
      this.lastTiles = now;
      const ll = this.graph!.frame.toLngLat(pos[0], pos[1]);
      this.loader!.ensure(ll[0], ll[1], LOAD_RADIUS).catch(() => {});
    }
  };

  private playerPos(now: number, dt: number): [number, number] {
    if (!this.demo) return this.kalman.at(now);
    const r = this.demoRail;
    if (!r) return this.demoPos;
    const g = this.graph!;
    const before = this.demoPos;
    const m = (this.demoSpeed / 3.6) * dt;
    let kx = 0;
    let ky = 0;
    if (this.keys.has('ArrowUp') || this.keys.has('KeyW') || this.keys.has('KeyZ')) ky += 1;
    if (this.keys.has('ArrowDown') || this.keys.has('KeyS')) ky -= 1;
    if (this.keys.has('ArrowLeft') || this.keys.has('KeyA') || this.keys.has('KeyQ')) kx -= 1;
    if (this.keys.has('ArrowRight') || this.keys.has('KeyD')) kx += 1;
    if (kx || ky) {
      this.dest = null;
      this.keyRail(kx, ky, m);
    } else if (this.dest) {
      if (this.destDirty || this.destVersion !== g.version) this.planDest();
      if (this.destFlow) this.followDest(m);
    }
    const p = g.pointOn(r.e, r.from, r.t);
    this.demoPos = p;
    const mx = p[0] - before[0];
    const my = p[1] - before[1];
    this.demoHeading = Math.hypot(mx, my) > 1e-4 ? Math.atan2(my, mx) : null;
    return p;
  }

  /** Calcule le chemin par les rues jusqu'à la destination touchée. */
  private planDest() {
    const g = this.graph!;
    this.destDirty = false;
    this.destVersion = g.version;
    const d = this.dest!;
    const a = g.nearest(d[0], d[1], 250);
    if (!a) {
      this.dest = null;
      this.destFlow = null;
      return;
    }
    this.destAnchor = a;
    this.destFlow = g.flow(a, 4000, 1);
  }

  /** Avance de m mètres vers la destination, en suivant les rues (comme un zombie vers le joueur). */
  private followDest(m: number) {
    const g = this.graph!;
    const r = this.demoRail!;
    const a = this.destAnchor!;
    const f = this.destFlow!;
    for (let guard = 0; m > 1e-6 && guard < 64; guard++) {
      const len = g.el[r.e];
      const u = r.from;
      const w = g.other(r.e, u);
      if (r.e === a.e) {
        const target = u === a.a ? a.s : len - a.s;
        const delta = target - r.t;
        if (Math.abs(delta) <= m) {
          r.t = target;
          this.dest = null; // arrivé
          return;
        }
        r.t += Math.sign(delta) * m;
        return;
      }
      const cu = r.t + f.dist[u];
      const cw = len - r.t + f.dist[w];
      if (!Number.isFinite(cu) && !Number.isFinite(cw)) {
        this.dest = null; // pas de chemin par les rues
        return;
      }
      if (cu < cw - 1e-9) {
        if (r.t > m) {
          r.t -= m;
          return;
        }
        m -= r.t;
        const next = f.via[u];
        r.t = 0;
        if (next < 0) return;
        r.e = next;
        r.from = u;
      } else {
        const rem = len - r.t;
        if (rem > m) {
          r.t += m;
          return;
        }
        m -= rem;
        const next = f.via[w];
        if (next < 0) {
          r.t = len;
          return;
        }
        r.e = next;
        r.from = w;
        r.t = 0;
      }
    }
  }

  /** Flèches du clavier (ordinateur) : à chaque carrefour, la rue la mieux orientée. */
  private keyRail(kx: number, ky: number, m: number) {
    const g = this.graph!;
    const r = this.demoRail!;
    const L = Math.hypot(kx, ky);
    const ux = kx / L;
    const uy = ky / L;
    for (let guard = 0; m > 1e-6 && guard < 32; guard++) {
      const len = g.el[r.e];
      const w = g.other(r.e, r.from);
      const along = (ux * (g.xs[w] - g.xs[r.from])) / len + (uy * (g.ys[w] - g.ys[r.from])) / len;
      if (Math.abs(along) < 0.1) return;
      const forward = along > 0;
      const room = forward ? len - r.t : r.t;
      if (room > m) {
        r.t += forward ? m : -m;
        return;
      }
      m -= room;
      const n = forward ? w : r.from;
      let best = -1;
      let bestDot = 0.05;
      for (let k = g.adjStart[n]; k < g.adjStart[n + 1]; k++) {
        const e = g.adjEdge[k];
        const o = g.other(e, n);
        const l = g.el[e];
        const d = (ux * (g.xs[o] - g.xs[n])) / l + (uy * (g.ys[o] - g.ys[n])) / l;
        if (d > bestDot) {
          bestDot = d;
          best = e;
        }
      }
      if (best < 0) {
        r.t = forward ? len : 0;
        return;
      }
      r.e = best;
      r.from = n;
      r.t = 0;
    }
  }

  /** Chemin prévu du coureur (mode démo), pour l'afficher. */
  private demoRoute(): [number, number][] | null {
    const r = this.demoRail;
    const a = this.destAnchor;
    const f = this.destFlow;
    if (!this.dest || !r || !a || !f) return null;
    const g = this.graph!;
    const pts: [number, number][] = [g.pointOn(r.e, r.from, r.t)];
    if (r.e !== a.e) {
      const u = r.from;
      const w = g.other(r.e, u);
      let n = r.t + f.dist[u] < g.el[r.e] - r.t + f.dist[w] - 1e-9 ? u : w;
      pts.push([g.xs[n], g.ys[n]]);
      for (let i = 0; i < 800; i++) {
        const e = f.via[n];
        if (e < 0 || e === a.e) break;
        n = g.other(e, n);
        pts.push([g.xs[n], g.ys[n]]);
      }
    }
    pts.push([a.qx, a.qy]);
    return pts;
  }

  private heading(): number | null {
    if (this.demo) return this.demoHeading;
    return this.kalman.speed > 0.8 ? Math.atan2(this.kalman.vy, this.kalman.vx) : null;
  }

  private render(now: number, pos: [number, number]) {
    const game = this.game!;
    const ll = this.graph!.frame.toLngLat(pos[0], pos[1]);
    this.map.jumpTo({ center: ll });
    this.overlay!.draw(
      {
        t: game.t,
        player: pos,
        acc: this.demo ? 0 : (this.lastFix?.acc ?? 0),
        heading: this.heading(),
        invulnerable: game.invulnerable,
        zombies: game.zombies,
        crates: game.crates,
        crateLife: this.s.crateLife,
        path: this.s.showPath && game.nearestPd < 400 ? game.nearestPath() : null,
        route: this.demo ? this.demoRoute() : null,
      },
      now,
    );
  }

  private handleGap(from: number, now: number) {
    const game = this.game!;
    const start = this.hiddenPos ?? [game.px, game.py];
    if (this.demo) {
      game.advance((now - from) * this.timeScale, () => start);
      this.handleEvents(game.drain());
      this.lastFrame = now;
      return;
    }
    // On attend une position fraîche pour savoir où le joueur est allé pendant la pause.
    this.phase = 'resuming';
    this.message = 'Reprise… les zombies ont continué sans toi';
    this.hiddenAt = from;
    this.hiddenPos = start;
    this.pushHud(true);
    clearTimeout(this.resumeTimer);
    this.resumeTimer = window.setTimeout(() => this.finishResume(), 5000);
  }

  private finishResume() {
    if (this.phase !== 'resuming' || !this.game) return;
    clearTimeout(this.resumeTimer);
    const game = this.game;
    const now = performance.now() / 1000;
    const from = this.hiddenAt || now;
    const a = this.hiddenPos ?? [game.px, game.py];
    const b = this.kalman.ready ? this.kalman.at(now) : a;
    game.advance(Math.max(0, now - from), (f) => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]);
    this.hiddenAt = 0;
    this.hiddenPos = null;
    this.lastFrame = now;
    if (!game.outcome) this.phase = 'playing';
    this.handleEvents(game.drain());
    this.pushHud(true);
  }

  private onVisibility = () => {
    if (!this.game || this.phase === 'ended') return;
    if (document.hidden) {
      this.hiddenAt = performance.now() / 1000;
      this.hiddenPos = [this.game.px, this.game.py];
    } else {
      sound.resume();
    }
  };

  private onResize = () => this.overlay?.resize();

  private onWindowError = (e: ErrorEvent) => {
    if (/worker/i.test(String(e.message))) {
      this.mapBroken = true;
      this.pushHud(true);
    }
  };

  private onKey = (e: KeyboardEvent) => {
    if (!this.demo) return;
    if (e.type === 'keydown') this.keys.add(e.code);
    else this.keys.delete(e.code);
  };

  // --- événements -----------------------------------------------------------------------------

  private pan(x: number, y: number) {
    const g = this.game!;
    const d = Math.hypot(x - g.px, y - g.py) || 1;
    return (x - g.px) / d;
  }

  private setFlash(kind: Flash['kind'], text: string, sub?: string) {
    this.flash = { kind, text, sub, id: ++this.flashN };
  }

  private handleEvents(events: GameEvent[]) {
    const g = this.game!;
    for (const ev of events) {
      switch (ev.type) {
        case 'start':
          sound.say('start');
          sound.growl(0.6, 0.6, true);
          break;
        case 'spawn':
          sound.growl(this.pan(ev.x, ev.y), 0.35);
          break;
        case 'horde':
          sound.horn({ est: 1, ouest: -1, nord: 0, sud: 0 }[ev.dir]);
          sound.say(`horde-${ev.dir}`);
          this.setFlash('horde', `HORDE ${HORDE_FROM[ev.dir]}`, `${ev.n} zombies en approche`);
          break;
        case 'alert':
          sound.growl(this.pan(ev.x, ev.y), 1);
          break;
        case 'bite':
          sound.bite();
          sound.say(ev.vaccinesLeft > 0 ? 'mordu' : 'mordu-dernier');
          this.setFlash('bite', 'MORDU !', ev.vaccinesLeft > 0 ? `vaccin injecté · encore ${ev.vaccinesLeft}` : 'dernier vaccin · cours !');
          break;
        case 'crate': {
          sound.blip();
          sound.say('caisse');
          this.setFlash('crate', 'RAVITAILLEMENT', `à ${Math.round(Math.hypot(ev.x - g.px, ev.y - g.py))} m`);
          break;
        }
        case 'loot':
          sound.loot();
          this.setFlash('loot', `+${ev.points}`, 'caisse récupérée');
          break;
        case 'timeLeft':
          sound.say(ev.min === 5 ? 'cinq' : 'une');
          this.setFlash('time', ev.min === 5 ? 'PLUS QUE 5 MIN' : 'DERNIÈRE MINUTE', 'tiens bon');
          break;
        case 'tooFast':
          sound.say('vitesse');
          this.setFlash('fast', 'TROP RAPIDE', 'ralentis, sinon la partie est annulée');
          break;
        case 'end':
          this.onGameEnd(ev.outcome);
          break;
        default:
          break;
      }
    }
    // GPS perdu depuis plus de 15 s
    if (!this.demo && this.phase === 'playing' && performance.now() / 1000 - this.lastFixAt > 15 && !this.gpsLostSaid) {
      this.gpsLostSaid = true;
      sound.say('gps');
    }
  }

  private onGameEnd(outcome: GameResult['outcome']) {
    const g = this.game!;
    this.phase = 'ended';
    if (outcome === 'devore') {
      sound.death();
      sound.say('devore');
      this.setFlash('end', 'DÉVORÉ', 'fin de la partie');
    } else if (outcome === 'extrait') {
      sound.loot();
      sound.say('extrait');
      this.setFlash('end', 'EXTRAIT', 'tu as survécu');
    } else if (outcome === 'disqualifie') {
      sound.say('annule');
      this.setFlash('end', 'ANNULÉE', 'trop rapide pour un humain');
    } else {
      sound.say('abandon');
      this.setFlash('end', 'ABANDON', '');
    }
    this.pushHud(true);
    this.stopGps?.();
    this.stopGps = null;
    keepAwake(false);
    const result = g.result();
    const origin: LngLat = [this.graph!.frame.lon0, this.graph!.frame.lat0];
    this.endTimer = window.setTimeout(() => this.o.onEnd(result, origin, this.demo), outcome === 'abandon' ? 600 : 2600);
  }

  // --- commandes ------------------------------------------------------------------------------

  quit() {
    if (this.game && !this.game.outcome) {
      this.game.quit();
      this.handleEvents(this.game.drain());
    }
  }

  /** Mode démo : le joueur rejoint par les rues le point touché (toucher son propre point = s'arrêter). */
  steerTo(screen: [number, number]) {
    if (!this.graph || !this.demoRail) return;
    const ll = this.map.unproject(screen);
    const p = this.graph.frame.toLocal(ll.lng, ll.lat);
    this.dest = [p.x, p.y];
    this.destDirty = true;
  }

  zoomBy(d: number) {
    this.zoom = Math.min(19, Math.max(14, this.map.getZoom() + d));
    this.map.easeTo({ zoom: this.zoom, duration: 200 });
  }

  private pushHud(force: boolean, now = performance.now() / 1000) {
    if (!force && now - this.lastHud < 0.2) return;
    this.lastHud = now;
    const g = this.game;
    let crate: Hud['crate'] = null;
    if (g && g.crates.length) {
      let best = Infinity;
      for (const c of g.crates) {
        const d = Math.hypot(c.x - g.px, c.y - g.py);
        if (d < best) {
          best = d;
          crate = { d, angle: Math.atan2(-(c.y - g.py), c.x - g.px) };
        }
      }
    }
    this.o.onHud({
      phase: this.phase,
      message: this.message,
      progress: this.progress,
      acc: this.lastFix?.acc ?? 0,
      t: g?.t ?? 0,
      duration: this.s.durationMin * 60,
      score: g?.score ?? 0,
      mult: g?.mult ?? 0,
      vaccines: g?.vaccines ?? this.s.vaccines,
      invuln: g?.invulnerable ?? false,
      zombies: g?.zombies.length ?? 0,
      nearest: g?.nearestPd ?? Infinity,
      nextWave: g && Number.isFinite(g.nextWave) ? g.nextWave - g.t : null,
      crate,
      flash: this.flash,
      danger: g ? Math.max(0, Math.min(1, 1 - g.nearestPd / this.s.alertDist)) : 0,
      gpsLost: !this.demo && !!g && now - this.lastFixAt > 15,
      speed: this.demo ? (this.demoHeading !== null ? this.demoSpeed : 0) : this.kalman.speed * 3.6,
      demoSpeed: this.demoSpeed,
      outcome: g?.outcome ?? null,
      mapProblem: this.mapBroken || (!this.mapLoaded && now - this.createdAt > 15),
    });
  }

  setDemoSpeed(v: number) {
    this.demoSpeed = v;
    this.pushHud(true);
  }

  destroy() {
    this.destroyed = true;
    cancelAnimationFrame(this.raf);
    clearTimeout(this.resumeTimer);
    clearTimeout(this.endTimer);
    this.stopGps?.();
    keepAwake(false);
    document.removeEventListener('visibilitychange', this.onVisibility);
    window.removeEventListener('error', this.onWindowError);
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('keydown', this.onKey);
    window.removeEventListener('keyup', this.onKey);
    this.map.remove();
  }
}
