// Essai sur de vraies rues (réseau requis) : BALANCE=1 npx vitest run tests/balance.test.ts
// Construit le réseau autour d'un point de Maastricht, vérifie qu'il est bien connecté, puis fait
// courir un coureur simulé qui fuit les zombies, pour régler la difficulté par défaut.
import { describe, expect, it } from 'vitest';
import { Game } from '../src/engine/game';
import { RoadGraph } from '../src/engine/graph';
import { DEFAULTS, sanitize, type Settings } from '../src/engine/settings';
import { TileLoader } from '../src/engine/tiles';
import type { LngLat } from '../src/lib/geo';

// (pas de types Node dans ce projet : process et fs sont lus sans eux)
const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env;
const fs = (await import(/* @vite-ignore */ 'node:fs' as string)) as { appendFileSync(p: string, d: string): void };
const RUN = !!env.BALANCE;
// vitest masque console.log : le compte rendu va aussi dans le fichier BALANCE_OUT s'il est donné
const log = (m: string) => {
  console.log(m);
  if (env.BALANCE_OUT) fs.appendFileSync(env.BALANCE_OUT, m + '\n');
};
const START: LngLat = [5.6889, 50.8487]; // Vrijthof

function seeded(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

class Heap {
  k: number[] = [];
  v: number[] = [];
  push(key: number, val: number) {
    const k = this.k;
    const v = this.v;
    let i = k.length;
    k.push(key);
    v.push(val);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (k[p] <= key) break;
      k[i] = k[p];
      v[i] = v[p];
      i = p;
    }
    k[i] = key;
    v[i] = val;
  }
  pop(): [number, number] {
    const k = this.k;
    const v = this.v;
    const top: [number, number] = [k[0], v[0]];
    const lk = k.pop()!;
    const lv = v.pop()!;
    if (k.length) {
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= k.length) break;
        if (c + 1 < k.length && k[c + 1] < k[c]) c++;
        if (k[c] >= lk) break;
        k[i] = k[c];
        v[i] = v[c];
        i = c;
      }
      k[i] = lk;
      v[i] = lv;
    }
    return top;
  }
  get size() {
    return this.k.length;
  }
}

/** Dijkstra multi-sources borné : sources = [nœud, distance de départ, premier tronçon]. */
function dijkstra(g: RoadGraph, sources: [number, number, number][], max: number) {
  const dist = new Float64Array(g.nodeCount).fill(Infinity);
  const first = new Int32Array(g.nodeCount).fill(-1);
  const parent = new Int32Array(g.nodeCount).fill(-1);
  const order: number[] = [];
  const h = new Heap();
  for (const [n, d, fe] of sources) {
    if (d < dist[n]) {
      dist[n] = d;
      first[n] = fe;
      h.push(d, n);
    }
  }
  while (h.size) {
    const [d, u] = h.pop();
    if (d > dist[u] || d > max) continue;
    order.push(u);
    for (let k = g.adjStart[u]; k < g.adjStart[u + 1]; k++) {
      const e = g.adjEdge[k];
      const w = g.other(e, u);
      const nd = d + g.el[e];
      if (nd < dist[w]) {
        dist[w] = nd;
        first[w] = first[u] < 0 ? e : first[u];
        parent[w] = u;
        h.push(nd, w);
      }
    }
  }
  return { dist, first, parent, order };
}

/**
 * Coureur simulé « malin » : à chaque carrefour, il regarde les rues à moins de 300 m et vise le point
 * où il a le plus d'avance sur le zombie le plus rapide à y arriver (comme quelqu'un qui lit la carte).
 */
function botRun(g: RoadGraph, s: Settings, kmh: number, seed: number) {
  const game = new Game(g, s, { rng: seeded(seed) });
  const a0 = g.nearest(0, 0, 200)!;
  let e = a0.e;
  let from = a0.a;
  let t = a0.s;
  game.start(a0.qx, a0.qy);
  const vp = kmh / 3.6;
  const choose = (n: number): number => {
    const vz = game.speedNow / 3.6;
    const zs: [number, number, number][] = [];
    for (const z of game.zombies) {
      if (z.free) {
        const an = g.nearest(z.x, z.y, 60);
        if (an) zs.push([an.a, an.s + an.off, -1], [an.b, an.len - an.s + an.off, -1]);
        continue;
      }
      const w = g.other(z.e, z.from);
      zs.push([z.from, z.t, -1], [w, g.el[z.e] - z.t, -1]);
    }
    const Z = dijkstra(g, zs, 900);
    const P = dijkstra(g, [[n, 0, -1]], 300);
    // avance (en secondes) sur le zombie le plus rapide, au pire point du chemin
    const safety = new Float64Array(g.nodeCount).fill(Infinity);
    let best = -1;
    let bestScore = -Infinity;
    for (const m of P.order) {
      const pd = P.dist[m];
      const margin = Z.dist[m] / vz - pd / vp;
      const par = P.parent[m];
      safety[m] = Math.min(margin, par >= 0 ? safety[par] : Infinity);
      if (pd < 60 || P.first[m] < 0) continue;
      const score = Math.min(safety[m], 90) + pd / 100;
      if (score > bestScore) {
        bestScore = score;
        best = P.first[m];
      }
    }
    return best;
  };
  while (!game.outcome && game.t < 60 * 60) {
    let step = vp * 0.1;
    while (step > 0) {
      const len = g.el[e];
      if (len - t > step) {
        t += step;
        step = 0;
      } else {
        step -= len - t;
        const n = g.other(e, from);
        const ne = choose(n);
        if (ne >= 0) e = ne;
        from = n;
        t = 0;
      }
    }
    const p = g.pointOn(e, from, t);
    game.setPlayer(p[0], p[1]);
    game.step(0.1);
    game.drain();
  }
  return game;
}

describe.skipIf(!RUN)('équilibrage sur de vraies rues', () => {
  it('réseau bien connecté et parties jouables', async () => {
    const g = new RoadGraph(START);
    const t0 = performance.now();
    await new TileLoader(g).ensure(START[0], START[1], 1200);
    const loadMs = performance.now() - t0;
    const a = g.nearest(0, 0, 200)!;
    const t1 = performance.now();
    const f = g.flow(a, 1e9);
    const flowMs = performance.now() - t1;
    let reach = 0;
    for (let i = 0; i < g.nodeCount; i++) if (Number.isFinite(f.dist[i])) reach++;
    const frac = reach / g.nodeCount;
    log(`tuiles ${g.tiles.size}, nœuds ${g.nodeCount}, tronçons ${g.edgeCount}, chargement ${loadMs.toFixed(0)} ms, Dijkstra complet ${flowMs.toFixed(1)} ms, joignables ${(frac * 100).toFixed(1)} %`);
    expect(frac).toBeGreaterThan(0.85);

    for (const zs of [DEFAULTS.zombieSpeed, 8]) {
      const s = sanitize({ ...DEFAULTS, zombieSpeed: zs, durationMin: 0, maxSpeed: 0 });
      for (const kmh of [9, 10.5, 12]) {
        const times: string[] = [];
        for (let seed = 1; seed <= 6; seed++) {
          const game = botRun(g, s, kmh, seed);
          times.push(`${(game.t / 60).toFixed(1)}′(${game.zombies.length}z)`);
        }
        log(`zombies ${zs} km/h · coureur ${kmh} km/h : ${times.join('  ')}`);
      }
    }
  }, 900_000);
});
