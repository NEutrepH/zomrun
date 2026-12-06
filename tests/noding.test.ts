import { describe, expect, it } from 'vitest';
import { nodeTile } from '../src/engine/noding';
import { RoadGraph } from '../src/engine/graph';
import { globalToLngLat } from '../src/lib/geo';

// Une tuile de Maastricht (zoom 14), pour avoir des coordonnées réalistes.
const TX = 8451;
const TY = 5495;
const origin = globalToLngLat(TX * 4096 + 2048, TY * 4096 + 2048);

function reachableCount(g: RoadGraph, x: number, y: number) {
  const a = g.nearest(x, y, 5000)!;
  const f = g.flow(a, 1e9);
  let n = 0;
  for (let i = 0; i < g.nodeCount; i++) if (Number.isFinite(f.dist[i])) n++;
  return n;
}

describe('nodeTile', () => {
  it('recolle une rue qui s’arrête juste à côté d’une autre (T sans point commun)', () => {
    const segs = nodeTile([
      { pts: [1000, 1000, 1400, 1000], brunnel: false },
      { pts: [1200, 600, 1200, 998], brunnel: false },
    ]);
    const g = new RoadGraph(origin);
    g.addTile(TX, TY, segs);
    expect(g.nodeCount).toBe(5);
    expect(reachableCount(g, g.xs[0], g.ys[0])).toBe(5);
  });

  it('découpe deux rues qui se croisent sans sommet commun', () => {
    const segs = nodeTile([
      { pts: [1000, 1000, 1400, 1000], brunnel: false },
      { pts: [1200, 800, 1200, 1200], brunnel: false },
    ]);
    // 4 demi-rues autour du croisement
    expect(segs.length / 4).toBe(4);
    const g = new RoadGraph(origin);
    g.addTile(TX, TY, segs);
    expect(g.nodeCount).toBe(5);
    expect(reachableCount(g, g.xs[0], g.ys[0])).toBe(5);
  });

  it('ne colle pas un pont à la rue qu’il enjambe', () => {
    const segs = nodeTile([
      { pts: [1000, 1000, 1400, 1000], brunnel: false },
      { pts: [1200, 800, 1200, 1200], brunnel: true },
    ]);
    expect(segs.length / 4).toBe(2);
  });

  it('coupe aux bords de la tuile et recolle les tuiles voisines', () => {
    const left = nodeTile([{ pts: [3900, 2000, 4300, 2000], brunnel: false }]);
    const right = nodeTile([{ pts: [-200, 2000, 200, 2000], brunnel: false }]);
    expect(left).toEqual([3900, 2000, 4096, 2000]);
    expect(right).toEqual([0, 2000, 200, 2000]);
    const g = new RoadGraph(origin);
    g.addTile(TX, TY, left);
    g.addTile(TX + 1, TY, right);
    expect(g.nodeCount).toBe(3);
    expect(reachableCount(g, g.xs[0], g.ys[0])).toBe(3);
  });
});
