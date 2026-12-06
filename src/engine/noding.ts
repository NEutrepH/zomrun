// Mise en réseau des rues d'une tuile vectorielle.
// Les tuiles sont simplifiées : beaucoup de carrefours perdent leur point commun (une rue s'arrête
// « sur » une autre sans la toucher, deux rues se croisent sans sommet partagé). On découpe donc chaque
// tuile à ses bords, puis on recolle : croisements au même niveau, et bouts de rue à moins de `snap`
// unités d'une autre rue. Les ponts et tunnels ne sont jamais recollés aux rues qu'ils croisent.

export interface RawLine {
  /** Sommets à plat [x0, y0, x1, y1, …], en unités de la tuile (0..extent). */
  pts: number[];
  /** Pont, tunnel ou gué. */
  brunnel: boolean;
}

interface Seg {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  line: number;
  k: number;
  br: boolean;
  splits: number[]; // [t, x, y, t, x, y, …]
}

const CELL = 64;
const NEAR = 0.01;

function clip(x1: number, y1: number, x2: number, y2: number, E: number): [number, number, number, number] | null {
  let t0 = 0;
  let t1 = 1;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const p = [-dx, dx, -dy, dy];
  const q = [x1, E - x1, y1, E - y1];
  for (let i = 0; i < 4; i++) {
    if (p[i] === 0) {
      if (q[i] < 0) return null;
    } else {
      const r = q[i] / p[i];
      if (p[i] < 0) {
        if (r > t1) return null;
        if (r > t0) t0 = r;
      } else {
        if (r < t0) return null;
        if (r < t1) t1 = r;
      }
    }
  }
  if (t1 - t0 < 1e-9) return null;
  const snapEdge = (v: number) => (Math.abs(v) < 1e-6 ? 0 : Math.abs(v - E) < 1e-6 ? E : v);
  return [snapEdge(x1 + t0 * dx), snapEdge(y1 + t0 * dy), snapEdge(x1 + t1 * dx), snapEdge(y1 + t1 * dy)];
}

/** Retourne les tronçons recollés, à plat [x1, y1, x2, y2, …], en unités de la tuile. */
export function nodeTile(lines: RawLine[], extent = 4096, snap = 3): number[] {
  const E = extent;
  const segs: Seg[] = [];

  // Combien de fois chaque sommet d'origine apparaît (un bout de rue partagé est déjà relié).
  const count = new Map<string, number>();
  for (const l of lines) {
    for (let i = 0; i + 1 < l.pts.length; i += 2) {
      const k = l.pts[i] + ',' + l.pts[i + 1];
      count.set(k, (count.get(k) ?? 0) + 1);
    }
  }

  lines.forEach((l, li) => {
    for (let i = 0, k = 0; i + 3 < l.pts.length; i += 2, k++) {
      const c = clip(l.pts[i], l.pts[i + 1], l.pts[i + 2], l.pts[i + 3], E);
      if (!c) continue;
      segs.push({ x1: c[0], y1: c[1], x2: c[2], y2: c[3], line: li, k, br: l.brunnel, splits: [] });
    }
  });

  // Grille des tronçons.
  const grid = new Map<number, number[]>();
  const cellsOf = (s: Seg, pad: number, fn: (key: number) => void) => {
    const cx0 = Math.floor((Math.min(s.x1, s.x2) - pad) / CELL);
    const cx1 = Math.floor((Math.max(s.x1, s.x2) + pad) / CELL);
    const cy0 = Math.floor((Math.min(s.y1, s.y2) - pad) / CELL);
    const cy1 = Math.floor((Math.max(s.y1, s.y2) + pad) / CELL);
    for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++) fn((cx + 8) * 1024 + (cy + 8));
  };
  segs.forEach((s, i) =>
    cellsOf(s, 0, (key) => {
      let a = grid.get(key);
      if (!a) grid.set(key, (a = []));
      a.push(i);
    }),
  );

  const isInterior = (s: Seg, x: number, y: number) =>
    Math.hypot(x - s.x1, y - s.y1) > NEAR && Math.hypot(x - s.x2, y - s.y2) > NEAR;

  // 1. Croisements au même niveau (aucun des deux n'est un pont ou un tunnel).
  const mark = new Int32Array(segs.length).fill(-1);
  for (let i = 0; i < segs.length; i++) {
    const A = segs[i];
    if (A.br) continue;
    cellsOf(A, 0, (key) => {
      const cand = grid.get(key);
      if (!cand) return;
      for (const j of cand) {
        if (j <= i || mark[j] === i) continue;
        mark[j] = i;
        const B = segs[j];
        if (B.br) continue;
        if (A.line === B.line && Math.abs(A.k - B.k) <= 1) continue;
        const dx1 = A.x2 - A.x1;
        const dy1 = A.y2 - A.y1;
        const dx2 = B.x2 - B.x1;
        const dy2 = B.y2 - B.y1;
        const den = dx1 * dy2 - dy1 * dx2;
        if (Math.abs(den) < 1e-9) continue;
        const ex = B.x1 - A.x1;
        const ey = B.y1 - A.y1;
        const t = (ex * dy2 - ey * dx2) / den;
        const u = (ex * dy1 - ey * dx1) / den;
        if (t < -1e-9 || t > 1 + 1e-9 || u < -1e-9 || u > 1 + 1e-9) continue;
        const px = A.x1 + t * dx1;
        const py = A.y1 + t * dy1;
        if (isInterior(A, px, py)) A.splits.push(t, px, py);
        if (isInterior(B, px, py)) B.splits.push(u, px, py);
      }
    });
  }

  // 2. Bouts de rue isolés recollés à la rue la plus proche (à moins de `snap` unités).
  const connectors: number[] = [];
  let stamp = 0;
  const seen = new Int32Array(segs.length).fill(-1);
  lines.forEach((l, li) => {
    const n = l.pts.length / 2;
    if (n < 2) return;
    for (const end of [0, n - 1]) {
      const ex = l.pts[end * 2];
      const ey = l.pts[end * 2 + 1];
      if (ex <= 0 || ey <= 0 || ex >= E || ey >= E) continue;
      if ((count.get(ex + ',' + ey) ?? 0) > 1) continue;
      const ownK = end === 0 ? 0 : n - 2;
      stamp++;
      let best = snap;
      let bj = -1;
      let bt = 0;
      let bx = 0;
      let by = 0;
      const probe: Seg = { x1: ex, y1: ey, x2: ex, y2: ey, line: li, k: ownK, br: l.brunnel, splits: [] };
      cellsOf(probe, snap, (key) => {
        const cand = grid.get(key);
        if (!cand) return;
        for (const j of cand) {
          if (seen[j] === stamp) continue;
          seen[j] = stamp;
          const S = segs[j];
          if (S.br !== l.brunnel) continue;
          if (S.line === li && Math.abs(S.k - ownK) <= 0) continue;
          const dx = S.x2 - S.x1;
          const dy = S.y2 - S.y1;
          const l2 = dx * dx + dy * dy;
          let t = l2 > 0 ? ((ex - S.x1) * dx + (ey - S.y1) * dy) / l2 : 0;
          t = t < 0 ? 0 : t > 1 ? 1 : t;
          const qx = S.x1 + t * dx;
          const qy = S.y1 + t * dy;
          const d = Math.hypot(qx - ex, qy - ey);
          if (d < best) {
            best = d;
            bj = j;
            bt = t;
            bx = qx;
            by = qy;
          }
        }
      });
      if (bj < 0) continue;
      const S = segs[bj];
      if (isInterior(S, bx, by)) S.splits.push(bt, bx, by);
      if (Math.hypot(bx - ex, by - ey) > NEAR) connectors.push(ex, ey, bx, by);
    }
  });

  // 3. Découpe finale.
  const out: number[] = [];
  for (const s of segs) {
    if (s.splits.length === 0) {
      out.push(s.x1, s.y1, s.x2, s.y2);
      continue;
    }
    const pts: [number, number, number][] = [];
    for (let i = 0; i < s.splits.length; i += 3) pts.push([s.splits[i], s.splits[i + 1], s.splits[i + 2]]);
    pts.sort((a, b) => a[0] - b[0]);
    let px = s.x1;
    let py = s.y1;
    for (const [, x, y] of pts) {
      if (Math.hypot(x - px, y - py) > NEAR) {
        out.push(px, py, x, y);
        px = x;
        py = y;
      }
    }
    if (Math.hypot(s.x2 - px, s.y2 - py) > NEAR) out.push(px, py, s.x2, s.y2);
  }
  for (const c of connectors) out.push(c);
  return out;
}
