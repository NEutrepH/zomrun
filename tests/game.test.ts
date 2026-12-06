import { describe, expect, it } from 'vitest';
import { Game } from '../src/engine/game';
import { RoadGraph } from '../src/engine/graph';
import { DEFAULTS, multiplier, sanitize, type Settings } from '../src/engine/settings';

/** Quadrillage de rues : n × n carrefours espacés de `step` mètres, centré sur 0. */
function grid(n = 21, step = 50) {
  const nodes: [number, number][] = [];
  const edges: [number, number][] = [];
  const off = ((n - 1) * step) / 2;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) nodes.push([i * step - off, j * step - off]);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      if (i + 1 < n) edges.push([j * n + i, j * n + i + 1]);
      if (j + 1 < n) edges.push([j * n + i, (j + 1) * n + i]);
    }
  return RoadGraph.fromLocal(nodes, edges);
}

function seeded(seed = 1) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const quiet = (patch: Partial<Settings> = {}): Settings =>
  sanitize({ ...DEFAULTS, reinforceEvery: 0, wavesOn: false, cratesOn: false, maxSpeed: 0, ...patch });

function onStreet(g: RoadGraph, x: number, y: number) {
  return g.nearest(x, y, 5)!.off;
}

describe('multiplicateur', () => {
  it('vaut 1 avec les réglages par défaut', () => {
    expect(multiplier(DEFAULTS).total).toBeCloseTo(1, 6);
  });
  it('est proportionnel à la vitesse des zombies', () => {
    expect(DEFAULTS.zombieSpeed).toBe(5);
    expect(multiplier({ ...DEFAULTS, zombieSpeed: 10 }).total).toBeCloseTo(2, 6);
    expect(multiplier({ ...DEFAULTS, zombieSpeed: 7.5 }).total).toBeCloseTo(1.5, 6);
    expect(multiplier({ ...DEFAULTS, zombieSpeed: 4 }).total).toBeCloseTo(0.8, 6);
  });
  it('monte quand c’est plus dur, baisse quand c’est plus facile', () => {
    expect(multiplier({ ...DEFAULTS, vaccines: 0 }).total).toBeGreaterThan(1);
    expect(multiplier({ ...DEFAULTS, vaccines: 3 }).total).toBeLessThan(1);
    expect(multiplier({ ...DEFAULTS, startZombies: 20 }).total).toBeGreaterThan(1);
    expect(multiplier({ ...DEFAULTS, reinforceEvery: 0, wavesOn: false, startZombies: 0 }).total).toBe(0);
  });
});

describe('zombies', () => {
  it('suivent les rues et mordent un joueur immobile ; 1 vaccin = 2 vies', () => {
    const g = grid();
    const game = new Game(g, quiet({ startZombies: 6, vaccines: 1 }), { rng: seeded(3) });
    game.start(10, 0); // sur la rue y = 0, entre deux carrefours
    const events: string[] = [];
    for (let i = 0; i < 20 * 60 * 10 && !game.outcome; i++) {
      game.step(0.1);
      for (const z of game.zombies) {
        if (!z.free) expect(onStreet(g, z.x, z.y)).toBeLessThan(0.01);
        else expect(Math.hypot(z.x - game.px, z.y - game.py)).toBeLessThan(15);
      }
      for (const e of game.drain()) events.push(e.type);
    }
    expect(events).toContain('bite');
    expect(game.outcome).toBe('devore');
    expect(game.bites).toBe(2);
  });

  it('un zombie à 8 km/h ne rattrape pas un joueur à 11 km/h qui file droit', () => {
    const g = grid(41, 50);
    const game = new Game(g, quiet({ startZombies: 0, zombieSpeed: 8 }), { rng: seeded(5) });
    game.start(-900, 0);
    // un seul zombie, 60 m derrière, posé à la main
    (game as unknown as { spawnZombie: (a: number, b: number, d: number) => unknown }).spawnZombie(55, 65, Math.PI);
    expect(game.zombies.length).toBe(1);
    let x = -900;
    for (let i = 0; i < 4 * 60 * 10; i++) {
      x += (11 / 3.6) * 0.1;
      game.setPlayer(x, 0);
      game.step(0.1);
    }
    expect(game.outcome).toBeNull();
    expect(game.zombies[0].pd).toBeGreaterThan(60);
  });

  it('les renforts arrivent au bon rythme et le score suit le temps × multiplicateur', () => {
    const g = grid();
    const s = { ...quiet({ startZombies: 0, reinforceEvery: 60, reinforceCount: 1 }), zombieSpeed: 0.01 };
    const game = new Game(g, s, { rng: seeded(9) });
    game.start(10, 0);
    for (let i = 0; i < 5 * 60 * 10 + 5; i++) game.step(0.1);
    expect(game.zombies.length).toBe(5);
    expect(game.score).toBeCloseTo(game.t * multiplier(s).total, 3);
  });

  it('une caisse ramassée donne ses points', () => {
    const g = grid();
    const game = new Game(g, quiet({ startZombies: 0, cratesOn: true, crateEvery: 30, crateValue: 30 }), { rng: seeded(2) });
    game.start(10, 0);
    for (let i = 0; i < 45 * 10; i++) game.step(0.1);
    expect(game.crates.length).toBe(1);
    const c = game.crates[0];
    const before = game.score;
    game.setPlayer(c.x, c.y);
    game.step(0.1);
    expect(game.crateCount).toBe(1);
    expect(game.score - before).toBeGreaterThanOrEqual(Math.round(30 * game.mult));
  });

  it('une horde arrive d’une seule direction', () => {
    const g = grid(41, 50);
    const game = new Game(g, quiet({ startZombies: 0, wavesOn: true, waveEvery: 2, waveSize: 6, waveGrowth: 0 }), { rng: seeded(4) });
    game.start(10, 0);
    let horde = null as null | { dir: string; n: number };
    for (let i = 0; i < 121 * 10 && !horde; i++) {
      game.step(0.1);
      for (const e of game.drain()) if (e.type === 'horde') horde = e;
    }
    expect(horde?.n).toBe(6);
    const angles = game.zombies.map((z) => Math.atan2(z.y - game.py, z.x - game.px));
    const mean = Math.atan2(
      angles.reduce((a, b) => a + Math.sin(b), 0),
      angles.reduce((a, b) => a + Math.cos(b), 0),
    );
    for (const a of angles) expect(Math.abs(Math.atan2(Math.sin(a - mean), Math.cos(a - mean)))).toBeLessThan(0.9);
  });

  it('la partie se termine par une extraction à la durée prévue', () => {
    const g = grid();
    const game = new Game(g, quiet({ startZombies: 0, durationMin: 10 }), { rng: seeded(1) });
    game.start(10, 0);
    const said: number[] = [];
    while (!game.outcome) {
      game.step(0.1);
      for (const e of game.drain()) if (e.type === 'timeLeft') said.push(e.min);
    }
    expect(game.outcome).toBe('extrait');
    expect(said).toEqual([5, 1]);
    expect(game.t).toBeCloseTo(600, 0);
  });

  it('trop vite pendant 20 s (vélo, bus) : partie annulée', () => {
    const g = grid(41, 50);
    const game = new Game(g, quiet({ startZombies: 0, maxSpeed: 25 }), { rng: seeded(1) });
    game.start(-900, 0);
    let x = -900;
    for (let i = 0; i < 60 * 10 && !game.outcome; i++) {
      x += (35 / 3.6) * 0.1;
      game.setPlayer(x, 0);
      game.step(0.1);
    }
    expect(game.outcome).toBe('disqualifie');
  });
});
