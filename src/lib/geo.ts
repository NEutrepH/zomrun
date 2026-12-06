// Géométrie : repère local en mètres autour du point de départ, et calcul des tuiles Web Mercator.

export type LngLat = [number, number];
export interface Vec {
  x: number;
  y: number;
}

const R = 6371008.8;
const DEG = Math.PI / 180;

/** Repère plan en mètres (x vers l'est, y vers le nord), assez précis sur quelques kilomètres. */
export class LocalFrame {
  readonly lon0: number;
  readonly lat0: number;
  private readonly kx: number;
  private readonly ky: number;

  constructor(origin: LngLat) {
    this.lon0 = origin[0];
    this.lat0 = origin[1];
    this.kx = R * Math.cos(this.lat0 * DEG) * DEG;
    this.ky = R * DEG;
  }

  toLocal(lng: number, lat: number): Vec {
    return { x: (lng - this.lon0) * this.kx, y: (lat - this.lat0) * this.ky };
  }

  toLngLat(x: number, y: number): LngLat {
    return [this.lon0 + x / this.kx, this.lat0 + y / this.ky];
  }
}

// --- Tuiles vectorielles : zoom 14 (le plus détaillé chez OpenFreeMap), 4096 unités par tuile.
export const TILE_Z = 14;
export const EXTENT = 4096;
const WORLD = EXTENT * 2 ** TILE_Z;

/** Coordonnées « globales » en unités de tuile au zoom 14 (y vers le sud). */
export function lngLatToGlobal(lng: number, lat: number): Vec {
  const x = ((lng + 180) / 360) * WORLD;
  const s = Math.sin(lat * DEG);
  const y = (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * WORLD;
  return { x, y };
}

export function globalToLngLat(gx: number, gy: number): LngLat {
  const lng = (gx / WORLD) * 360 - 180;
  const n = Math.PI * (1 - (2 * gy) / WORLD);
  const lat = Math.atan(Math.sinh(n)) / DEG;
  return [lng, lat];
}

export interface TileId {
  x: number;
  y: number;
}

export const tileKey = (t: TileId) => `${t.x}/${t.y}`;

/** Tuiles (zoom 14) qui touchent le carré de demi-côté `radius` mètres autour du point. */
export function tilesAround(lng: number, lat: number, radius: number): TileId[] {
  const c = lngLatToGlobal(lng, lat);
  const unitsPerMeter = WORLD / (2 * Math.PI * R * Math.cos(lat * DEG));
  const r = radius * unitsPerMeter;
  const x0 = Math.floor((c.x - r) / EXTENT);
  const x1 = Math.floor((c.x + r) / EXTENT);
  const y0 = Math.floor((c.y - r) / EXTENT);
  const y1 = Math.floor((c.y + r) / EXTENT);
  const out: TileId[] = [];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) out.push({ x, y });
  // les plus proches d'abord
  out.sort((a, b) => {
    const da = (a.x + 0.5 - c.x / EXTENT) ** 2 + (a.y + 0.5 - c.y / EXTENT) ** 2;
    const db = (b.x + 0.5 - c.x / EXTENT) ** 2 + (b.y + 0.5 - c.y / EXTENT) ** 2;
    return da - db;
  });
  return out;
}

export const dist = (ax: number, ay: number, bx: number, by: number) => Math.hypot(bx - ax, by - ay);

/** Direction cardinale d'un vecteur (repère local : y vers le nord). */
export function cardinal(dx: number, dy: number): 'nord' | 'est' | 'sud' | 'ouest' {
  if (Math.abs(dx) > Math.abs(dy)) return dx > 0 ? 'est' : 'ouest';
  return dy > 0 ? 'nord' : 'sud';
}

/** Point le plus proche de P sur le segment AB : paramètre t (0..1) et distance. */
export function projectOnSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const dx = bx - ax;
  const dy = by - ay;
  const l2 = dx * dx + dy * dy;
  let t = l2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  const qx = ax + t * dx;
  const qy = ay + t * dy;
  return { t, qx, qy, d: Math.hypot(px - qx, py - qy) };
}
