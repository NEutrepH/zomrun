// Rues tirées des tuiles vectorielles OpenFreeMap (mêmes données que la carte affichée).
import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import { EXTENT, tileKey, tilesAround } from '../lib/geo';
import type { RoadGraph } from './graph';
import { nodeTile, type RawLine } from './noding';

const TILEJSON = 'https://tiles.openfreemap.org/planet';

// Classes OpenMapTiles praticables à pied. Exclues : autoroutes, rails, ferries, bus en site propre…
const WALKABLE = new Set(['trunk', 'primary', 'secondary', 'tertiary', 'minor', 'service', 'track', 'path', 'pier']);
// Tunnels routiers : pas pour les piétons (ni pour les zombies).
const CAR_ONLY_TUNNEL = new Set(['trunk', 'primary', 'secondary']);
const INDOOR = new Set(['platform', 'corridor', 'elevator']);

let templateP: Promise<string> | null = null;

function tileTemplate(): Promise<string> {
  templateP ??= fetch(TILEJSON)
    .then((r) => {
      if (!r.ok) throw new Error(`TileJSON HTTP ${r.status}`);
      return r.json() as Promise<{ tiles: string[] }>;
    })
    .then((j) => j.tiles[0])
    .catch((e) => {
      templateP = null;
      throw e;
    });
  return templateP;
}

/** Lignes praticables d'une tuile, en unités 0..4096. */
export function decodeRoads(buf: Uint8Array): RawLine[] {
  if (buf.length === 0) return [];
  const vt = new VectorTile(new PbfReader(buf));
  const layer = vt.layers.transportation;
  if (!layer) return [];
  const k = EXTENT / layer.extent;
  const out: RawLine[] = [];
  for (let i = 0; i < layer.length; i++) {
    const f = layer.feature(i);
    if (f.type !== 2) continue;
    const p = f.properties as Record<string, string | number | boolean | undefined>;
    const cls = String(p.class ?? '');
    if (!WALKABLE.has(cls)) continue;
    if (INDOOR.has(String(p.subclass ?? ''))) continue;
    const brunnel = typeof p.brunnel === 'string' && p.brunnel !== '';
    if (p.brunnel === 'tunnel' && CAR_ONLY_TUNNEL.has(cls)) continue;
    for (const ring of f.loadGeometry()) {
      if (ring.length < 2) continue;
      const pts: number[] = [];
      for (const q of ring) pts.push(Math.round(q.x * k), Math.round(q.y * k));
      out.push({ pts, brunnel });
    }
  }
  return out;
}

const segCache = new Map<string, Promise<number[]>>();

/** Tronçons recollés d'une tuile (gardés en mémoire pour la session). */
export function roadTile(x: number, y: number): Promise<number[]> {
  const key = `${x}/${y}`;
  let p = segCache.get(key);
  if (!p) {
    p = (async () => {
      const url = (await tileTemplate()).replace('{z}', '14').replace('{x}', String(x)).replace('{y}', String(y));
      let lastErr: unknown = null;
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const res = await fetch(url);
          if (res.status === 204 || res.status === 404) return [];
          if (!res.ok) throw new Error(`tuile ${key} : HTTP ${res.status}`);
          const buf = new Uint8Array(await res.arrayBuffer());
          return nodeTile(decodeRoads(buf));
        } catch (e) {
          lastErr = e;
          await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
        }
      }
      throw lastErr;
    })();
    p.catch(() => segCache.delete(key));
    segCache.set(key, p);
  }
  return p;
}

/** Charge dans le réseau les tuiles qui couvrent `radius` mètres autour du point. */
export class TileLoader {
  private loading = new Set<string>();

  constructor(private graph: RoadGraph) {}

  missing(lng: number, lat: number, radius: number) {
    return tilesAround(lng, lat, radius).filter((t) => !this.graph.tiles.has(tileKey(t)) && !this.loading.has(tileKey(t)));
  }

  async ensure(lng: number, lat: number, radius: number, onProgress?: (done: number, total: number) => void) {
    const todo = this.missing(lng, lat, radius);
    let done = 0;
    onProgress?.(0, todo.length);
    let next = 0;
    const worker = async () => {
      while (next < todo.length) {
        const t = todo[next++];
        const key = tileKey(t);
        this.loading.add(key);
        try {
          const segs = await roadTile(t.x, t.y);
          this.graph.addTile(t.x, t.y, segs);
        } finally {
          this.loading.delete(key);
        }
        onProgress?.(++done, todo.length);
      }
    };
    await Promise.all([worker(), worker(), worker()]);
  }
}
