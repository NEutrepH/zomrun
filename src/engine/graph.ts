// Réseau des rues en mètres (repère local), assemblé tuile par tuile, et carte des distances
// « à pied » jusqu'au joueur (Dijkstra) que suivent tous les zombies.
import { EXTENT, LocalFrame, globalToLngLat, type LngLat } from '../lib/geo';

/** Point du réseau le plus proche d'une position : tronçon e = (a → b), à s mètres de a. */
export interface Anchor {
  e: number;
  a: number;
  b: number;
  s: number;
  len: number;
  qx: number;
  qy: number;
  /** distance à vol d'oiseau entre la position et le réseau */
  off: number;
}

export interface Flow {
  /** distance à pied de chaque nœud jusqu'au joueur (Infinity hors de portée) */
  dist: Float64Array;
  /** tronçon à prendre depuis chaque nœud pour se rapprocher (-1 : aucun) */
  via: Int32Array;
  anchor: Anchor;
}

const SEAM_TOL = 1.5; // unités de tuile (~0,6 m) pour recoller deux tuiles voisines

class MinHeap {
  keys = new Float64Array(1024);
  vals = new Int32Array(1024);
  size = 0;

  clear() {
    this.size = 0;
  }

  push(k: number, v: number) {
    if (this.size === this.keys.length) {
      const nk = new Float64Array(this.size * 2);
      nk.set(this.keys);
      this.keys = nk;
      const nv = new Int32Array(this.size * 2);
      nv.set(this.vals);
      this.vals = nv;
    }
    let i = this.size++;
    const K = this.keys;
    const V = this.vals;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (K[p] <= k) break;
      K[i] = K[p];
      V[i] = V[p];
      i = p;
    }
    K[i] = k;
    V[i] = v;
  }

  /** Retire la racine ; sa clé est lue avant avec keys[0]. */
  pop(): number {
    const K = this.keys;
    const V = this.vals;
    const top = V[0];
    const n = --this.size;
    if (n > 0) {
      const k = K[n];
      const v = V[n];
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= n) break;
        if (c + 1 < n && K[c + 1] < K[c]) c++;
        if (K[c] >= k) break;
        K[i] = K[c];
        V[i] = V[c];
        i = c;
      }
      K[i] = k;
      V[i] = v;
    }
    return top;
  }
}

export class RoadGraph {
  readonly frame: LocalFrame;
  readonly xs: number[] = [];
  readonly ys: number[] = [];
  readonly ea: number[] = [];
  readonly eb: number[] = [];
  readonly el: number[] = [];
  adjStart = new Int32Array(1);
  adjEdge = new Int32Array(0);
  /** augmente à chaque ajout de tuile */
  version = 0;
  readonly tiles = new Set<string>();
  readonly cell = 30;

  private keys = new Map<string, number>();
  private seams = new Map<string, number[]>();
  private edgeKeys = new Set<number>();
  private grid = new Map<number, number[]>();
  private stampArr = new Int32Array(0);
  private stamp = 0;
  private heap = new MinHeap();
  /** deux tampons par usage (0 : zombies, 1 : coureur du mode démo), alternés à chaque calcul */
  private bufs: { dist: Float64Array; via: Int32Array }[][] = [[], []];
  private bufIdx = [0, 0];

  constructor(origin: LngLat) {
    this.frame = new LocalFrame(origin);
  }

  get nodeCount() {
    return this.xs.length;
  }

  get edgeCount() {
    return this.ea.length;
  }

  /** Ajoute les tronçons recollés d'une tuile (unités de tuile, voir noding.ts). */
  addTile(tx: number, ty: number, segs: ArrayLike<number>) {
    const key = `${tx}/${ty}`;
    if (this.tiles.has(key)) return;
    this.tiles.add(key);
    const ox = tx * EXTENT;
    const oy = ty * EXTENT;
    for (let i = 0; i + 3 < segs.length; i += 4) {
      const a = this.node(ox, oy, segs[i], segs[i + 1]);
      const b = this.node(ox, oy, segs[i + 2], segs[i + 3]);
      if (a !== b) this.addEdge(a, b);
    }
    this.rebuild();
  }

  /** Construit directement un réseau en mètres (tests). */
  static fromLocal(nodes: [number, number][], edges: [number, number][]): RoadGraph {
    const g = new RoadGraph([0, 0]);
    for (const [x, y] of nodes) {
      g.xs.push(x);
      g.ys.push(y);
    }
    for (const [a, b] of edges) g.addEdge(a, b);
    g.rebuild();
    return g;
  }

  private node(ox: number, oy: number, lx: number, ly: number): number {
    const gx = ox + lx;
    const gy = oy + ly;
    const onX = lx <= 1e-6 || lx >= EXTENT - 1e-6;
    const onY = ly <= 1e-6 || ly >= EXTENT - 1e-6;
    if (onX || onY) {
      const lists: [string, number][] = [];
      if (onX) lists.push(['v' + Math.round(gx), gy]);
      if (onY) lists.push(['h' + Math.round(gy), gx]);
      for (const [lk, pos] of lists) {
        const arr = this.seams.get(lk);
        if (!arr) continue;
        for (let i = 0; i < arr.length; i += 2) if (Math.abs(arr[i] - pos) < SEAM_TOL) return arr[i + 1];
      }
      const n = this.newNode(gx, gy);
      for (const [lk, pos] of lists) {
        let arr = this.seams.get(lk);
        if (!arr) this.seams.set(lk, (arr = []));
        arr.push(pos, n);
      }
      return n;
    }
    const k = Math.round(gx * 100) + '_' + Math.round(gy * 100);
    let n = this.keys.get(k);
    if (n === undefined) {
      n = this.newNode(gx, gy);
      this.keys.set(k, n);
    }
    return n;
  }

  private newNode(gx: number, gy: number): number {
    const [lng, lat] = globalToLngLat(gx, gy);
    const p = this.frame.toLocal(lng, lat);
    this.xs.push(p.x);
    this.ys.push(p.y);
    return this.xs.length - 1;
  }

  private addEdge(a: number, b: number) {
    const k = Math.min(a, b) * 67108864 + Math.max(a, b);
    if (this.edgeKeys.has(k)) return;
    this.edgeKeys.add(k);
    const e = this.ea.length;
    this.ea.push(a);
    this.eb.push(b);
    const len = Math.max(0.01, Math.hypot(this.xs[b] - this.xs[a], this.ys[b] - this.ys[a]));
    this.el.push(len);
    const c = this.cell;
    const cx0 = Math.floor(Math.min(this.xs[a], this.xs[b]) / c);
    const cx1 = Math.floor(Math.max(this.xs[a], this.xs[b]) / c);
    const cy0 = Math.floor(Math.min(this.ys[a], this.ys[b]) / c);
    const cy1 = Math.floor(Math.max(this.ys[a], this.ys[b]) / c);
    for (let cy = cy0; cy <= cy1; cy++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        const key = (cx + 32768) * 65536 + (cy + 32768);
        let arr = this.grid.get(key);
        if (!arr) this.grid.set(key, (arr = []));
        arr.push(e);
      }
    }
  }

  private rebuild() {
    const n = this.xs.length;
    const m = this.ea.length;
    const deg = new Int32Array(n + 1);
    for (let e = 0; e < m; e++) {
      deg[this.ea[e] + 1]++;
      deg[this.eb[e] + 1]++;
    }
    for (let i = 0; i < n; i++) deg[i + 1] += deg[i];
    const fill = deg.slice(0, n);
    const adj = new Int32Array(2 * m);
    for (let e = 0; e < m; e++) {
      adj[fill[this.ea[e]]++] = e;
      adj[fill[this.eb[e]]++] = e;
    }
    this.adjStart = deg;
    this.adjEdge = adj;
    if (this.stampArr.length < m) this.stampArr = new Int32Array(Math.max(m, this.stampArr.length * 2));
    this.version++;
  }

  other(e: number, n: number) {
    return this.ea[e] === n ? this.eb[e] : this.ea[e];
  }

  /** Position à `t` mètres du nœud `from` sur le tronçon e. */
  pointOn(e: number, from: number, t: number): [number, number] {
    const to = this.other(e, from);
    const f = Math.min(1, Math.max(0, t / this.el[e]));
    return [this.xs[from] + (this.xs[to] - this.xs[from]) * f, this.ys[from] + (this.ys[to] - this.ys[from]) * f];
  }

  /** Point du réseau le plus proche (cherché jusqu'à maxR mètres). */
  nearest(x: number, y: number, maxR = 80): Anchor | null {
    const c = this.cell;
    const r = Math.ceil(maxR / c);
    const cx = Math.floor(x / c);
    const cy = Math.floor(y / c);
    this.stamp++;
    let best: Anchor | null = null;
    let bestD = maxR;
    for (let ring = 0; ring <= r; ring++) {
      // une fois un candidat trouvé, inutile d'aller au-delà de sa distance
      if (best && (ring - 1) * c > bestD) break;
      for (let dy = -ring; dy <= ring; dy++) {
        for (let dx = -ring; dx <= ring; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== ring) continue;
          const arr = this.grid.get((cx + dx + 32768) * 65536 + (cy + dy + 32768));
          if (!arr) continue;
          for (const e of arr) {
            if (this.stampArr[e] === this.stamp) continue;
            this.stampArr[e] = this.stamp;
            const a = this.ea[e];
            const b = this.eb[e];
            const ax = this.xs[a];
            const ay = this.ys[a];
            const ddx = this.xs[b] - ax;
            const ddy = this.ys[b] - ay;
            const l2 = ddx * ddx + ddy * ddy;
            let t = l2 > 0 ? ((x - ax) * ddx + (y - ay) * ddy) / l2 : 0;
            t = t < 0 ? 0 : t > 1 ? 1 : t;
            const qx = ax + t * ddx;
            const qy = ay + t * ddy;
            const d = Math.hypot(x - qx, y - qy);
            if (d < bestD) {
              bestD = d;
              best = { e, a, b, s: t * this.el[e], len: this.el[e], qx, qy, off: d };
            }
          }
        }
      }
    }
    return best;
  }

  /**
   * Distances à pied jusqu'au point d'ancrage, limitées à maxDist mètres.
   * `slot` sépare les tampons de deux utilisateurs : un résultat reste valable jusqu'au deuxième
   * calcul suivant du même slot.
   */
  flow(anchor: Anchor, maxDist = 1500, slot = 0): Flow {
    const n = this.xs.length;
    this.bufIdx[slot] ^= 1;
    const set = this.bufs[slot];
    let buf = set[this.bufIdx[slot]];
    if (!buf || buf.dist.length < n) {
      const cap = Math.max(n, 1024) * 2;
      buf = { dist: new Float64Array(cap), via: new Int32Array(cap) };
      set[this.bufIdx[slot]] = buf;
    }
    const dist = buf.dist;
    const via = buf.via;
    dist.fill(Infinity, 0, n);
    via.fill(-1, 0, n);
    const heap = this.heap;
    heap.clear();
    dist[anchor.a] = anchor.s;
    via[anchor.a] = anchor.e;
    heap.push(anchor.s, anchor.a);
    const sb = anchor.len - anchor.s;
    if (sb < dist[anchor.b]) {
      dist[anchor.b] = sb;
      via[anchor.b] = anchor.e;
      heap.push(sb, anchor.b);
    }
    const S = this.adjStart;
    const A = this.adjEdge;
    while (heap.size > 0) {
      const d = heap.keys[0];
      const u = heap.pop();
      if (d > dist[u]) continue;
      if (d > maxDist) break;
      for (let k = S[u]; k < S[u + 1]; k++) {
        const e = A[k];
        const v = this.ea[e] === u ? this.eb[e] : this.ea[e];
        const nd = d + this.el[e];
        if (nd < dist[v]) {
          dist[v] = nd;
          via[v] = e;
          heap.push(nd, v);
        }
      }
    }
    return { dist, via, anchor };
  }
}
