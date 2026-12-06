// Calque dessiné par-dessus la carte : zombies, joueur, caisses, chemin du zombie le plus proche,
// flèches au bord de l'écran pour ce qui approche hors champ.
import type { Map as MLMap } from 'maplibre-gl';
import type { Crate, Zombie } from '../engine/game';
import type { RoadGraph } from '../engine/graph';

export interface DrawState {
  t: number;
  player: [number, number] | null;
  acc: number;
  heading: number | null;
  invulnerable: boolean;
  zombies: Zombie[];
  crates: Crate[];
  crateLife: number;
  path: [number, number][] | null;
  /** mode démo : chemin prévu jusqu'à la destination touchée */
  route: [number, number][] | null;
}

const RED = '#ff2d2d';
const AMBER = '#ffb21e';
const BLUE = '#2f8cff';

function sprite(size: number, dpr: number, draw: (c: CanvasRenderingContext2D, r: number) => void) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = Math.ceil(size * dpr);
  const c = cv.getContext('2d')!;
  c.scale(dpr, dpr);
  c.translate(size / 2, size / 2);
  draw(c, size / 2);
  return cv;
}

function glow(c: CanvasRenderingContext2D, r: number, rgb: string, a: number) {
  const g = c.createRadialGradient(0, 0, 0, 0, 0, r);
  g.addColorStop(0, `rgba(${rgb},${a})`);
  g.addColorStop(0.35, `rgba(${rgb},${a * 0.45})`);
  g.addColorStop(1, `rgba(${rgb},0)`);
  c.fillStyle = g;
  c.beginPath();
  c.arc(0, 0, r, 0, Math.PI * 2);
  c.fill();
}

export class Overlay {
  private ctx: CanvasRenderingContext2D;
  private dpr = 1;
  private w = 0;
  private h = 0;
  private zSprite!: HTMLCanvasElement;
  private zHot!: HTMLCanvasElement;
  private zStun!: HTMLCanvasElement;
  private cSprite!: HTMLCanvasElement;
  private pSprite!: HTMLCanvasElement;

  constructor(
    private canvas: HTMLCanvasElement,
    private map: MLMap,
    private graph: RoadGraph,
  ) {
    this.ctx = canvas.getContext('2d')!;
    this.resize();
  }

  resize() {
    const r = this.canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    this.w = r.width;
    this.h = r.height;
    this.canvas.width = Math.round(r.width * dpr);
    this.canvas.height = Math.round(r.height * dpr);
    if (dpr !== this.dpr || !this.zSprite) {
      this.dpr = dpr;
      this.makeSprites();
    }
  }

  private makeSprites() {
    const d = this.dpr;
    this.zSprite = sprite(44, d, (c, r) => {
      glow(c, r, '255,40,40', 0.55);
      c.fillStyle = RED;
      c.strokeStyle = '#3a0000';
      c.lineWidth = 1.5;
      c.beginPath();
      c.arc(0, 0, 5.5, 0, Math.PI * 2);
      c.fill();
      c.stroke();
    });
    this.zHot = sprite(60, d, (c, r) => {
      glow(c, r, '255,30,30', 0.8);
      c.fillStyle = '#ff4a3a';
      c.strokeStyle = '#ffd0c8';
      c.lineWidth = 1.5;
      c.beginPath();
      c.arc(0, 0, 6.5, 0, Math.PI * 2);
      c.fill();
      c.stroke();
    });
    this.zStun = sprite(36, d, (c, r) => {
      glow(c, r, '150,20,20', 0.4);
      c.fillStyle = '#8a1414';
      c.beginPath();
      c.arc(0, 0, 5, 0, Math.PI * 2);
      c.fill();
    });
    this.cSprite = sprite(56, d, (c, r) => {
      glow(c, r, '255,178,30', 0.5);
      c.rotate(Math.PI / 4);
      c.fillStyle = AMBER;
      c.strokeStyle = '#3d2700';
      c.lineWidth = 2;
      c.fillRect(-7, -7, 14, 14);
      c.strokeRect(-7, -7, 14, 14);
      c.rotate(-Math.PI / 4);
      c.strokeStyle = '#3d2700';
      c.lineWidth = 2;
      c.beginPath();
      c.moveTo(-4, 0);
      c.lineTo(4, 0);
      c.moveTo(0, -4);
      c.lineTo(0, 4);
      c.stroke();
    });
    this.pSprite = sprite(40, d, (c, r) => {
      glow(c, r, '47,140,255', 0.5);
      c.fillStyle = BLUE;
      c.strokeStyle = '#fff';
      c.lineWidth = 3;
      c.beginPath();
      c.arc(0, 0, 7.5, 0, Math.PI * 2);
      c.fill();
      c.stroke();
    });
  }

  private px(x: number, y: number): [number, number] {
    const p = this.map.project(this.graph.frame.toLngLat(x, y));
    return [p.x, p.y];
  }

  /** Position d'affichage d'un zombie : légèrement décalé sur le côté de sa rue. */
  private zpos(z: Zombie): [number, number] {
    if (z.free) return [z.x, z.y];
    const g = this.graph;
    const a = g.ea[z.e];
    const b = g.eb[z.e];
    const dx = g.xs[b] - g.xs[a];
    const dy = g.ys[b] - g.ys[a];
    const L = Math.hypot(dx, dy) || 1;
    return [z.x - (dy / L) * z.side, z.y + (dx / L) * z.side];
  }

  draw(s: DrawState, now: number) {
    const c = this.ctx;
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    c.clearRect(0, 0, this.w, this.h);
    if (!s.player) return;
    const [ppx, ppy] = this.px(s.player[0], s.player[1]);
    const east = this.px(s.player[0] + 10, s.player[1]);
    const ppm = Math.hypot(east[0] - ppx, east[1] - ppy) / 10;
    const margin = 40;
    const onScreen = (x: number, y: number) => x > -margin && y > -margin && x < this.w + margin && y < this.h + margin;
    const offscreen: { x: number; y: number; d: number; kind: 'z' | 'c' }[] = [];

    // Chemin que suit le zombie le plus proche.
    if (s.path && s.path.length > 1) {
      c.save();
      c.strokeStyle = 'rgba(255,45,45,0.55)';
      c.lineWidth = 2.5;
      c.lineJoin = 'round';
      c.setLineDash([7, 7]);
      c.lineDashOffset = -((now * 22) % 14);
      c.beginPath();
      s.path.forEach(([x, y], i) => {
        const p = this.px(x, y);
        if (i === 0) c.moveTo(p[0], p[1]);
        else c.lineTo(p[0], p[1]);
      });
      c.stroke();
      c.restore();
    }

    // Mode démo : chemin prévu et destination.
    if (s.route && s.route.length > 1) {
      c.save();
      c.strokeStyle = 'rgba(47,140,255,0.8)';
      c.lineWidth = 3;
      c.lineJoin = 'round';
      c.lineCap = 'round';
      c.setLineDash([2, 7]);
      c.beginPath();
      s.route.forEach(([x, y], i) => {
        const p = this.px(x, y);
        if (i === 0) c.moveTo(p[0], p[1]);
        else c.lineTo(p[0], p[1]);
      });
      c.stroke();
      c.setLineDash([]);
      const [dx, dy] = s.route[s.route.length - 1];
      const [qx, qy] = this.px(dx, dy);
      const k = 1 + Math.sin(now * 5) * 0.12;
      c.strokeStyle = '#2f8cff';
      c.lineWidth = 2.5;
      c.beginPath();
      c.arc(qx, qy, 11 * k, 0, Math.PI * 2);
      c.stroke();
      c.fillStyle = '#2f8cff';
      c.beginPath();
      c.arc(qx, qy, 3.5, 0, Math.PI * 2);
      c.fill();
      c.restore();
    }

    // Caisses.
    for (const cr of s.crates) {
      const [x, y] = this.px(cr.x, cr.y);
      const left = cr.until - s.t;
      if (!onScreen(x, y)) {
        offscreen.push({ x, y, d: Math.hypot(cr.x - s.player[0], cr.y - s.player[1]), kind: 'c' });
        continue;
      }
      if (left < 20 && Math.floor(now * 4) % 2 === 0) continue;
      const S = 56;
      const bob = Math.sin(now * 3) * 1.5;
      c.drawImage(this.cSprite, x - S / 2, y - S / 2 + bob, S, S);
      c.strokeStyle = 'rgba(255,178,30,0.85)';
      c.lineWidth = 2;
      c.beginPath();
      c.arc(x, y + bob, 15, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0, left / s.crateLife));
      c.stroke();
      // zone de ramassage
      const pr = 10 * ppm;
      if (pr > 18) {
        c.strokeStyle = 'rgba(255,178,30,0.25)';
        c.setLineDash([3, 5]);
        c.beginPath();
        c.arc(x, y, pr, 0, Math.PI * 2);
        c.stroke();
        c.setLineDash([]);
      }
    }

    // Zombies.
    for (const z of s.zombies) {
      const [lx, ly] = this.zpos(z);
      let [x, y] = this.px(lx, ly);
      if (!onScreen(x, y)) {
        if (z.pd < 300) offscreen.push({ x, y, d: z.pd, kind: 'z' });
        continue;
      }
      const age = s.t - z.born;
      const stunned = s.t < z.stunUntil;
      // démarche chaloupée
      const sway = Math.sin(now * 5 + z.id * 1.7) * 0.9;
      x += sway;
      y += Math.cos(now * 4.3 + z.id) * 0.5;
      if (age < 1.6) {
        const k = age / 1.6;
        c.strokeStyle = `rgba(255,45,45,${(1 - k) * 0.9})`;
        c.lineWidth = 2;
        c.beginPath();
        c.arc(x, y, 6 + k * 34, 0, Math.PI * 2);
        c.stroke();
      }
      const sp = stunned ? this.zStun : z.alerted ? this.zHot : this.zSprite;
      const base = stunned ? 36 : z.alerted ? 60 : 44;
      const scale = (age < 0.5 ? age / 0.5 : 1) * (z.alerted ? 1 + Math.sin(now * 9 + z.id) * 0.08 : 1);
      const S = base * scale;
      if (stunned) {
        x += Math.sin(now * 30) * 1.2;
      }
      c.drawImage(sp, x - S / 2, y - S / 2, S, S);
    }

    // Joueur.
    if (s.acc > 0) {
      const r = s.acc * ppm;
      if (r > 10) {
        c.fillStyle = 'rgba(47,140,255,0.10)';
        c.strokeStyle = 'rgba(47,140,255,0.35)';
        c.lineWidth = 1;
        c.beginPath();
        c.arc(ppx, ppy, r, 0, Math.PI * 2);
        c.fill();
        c.stroke();
      }
    }
    const pulse = (now % 2) / 2;
    c.strokeStyle = `rgba(47,140,255,${0.6 * (1 - pulse)})`;
    c.lineWidth = 2;
    c.beginPath();
    c.arc(ppx, ppy, 9 + pulse * 26, 0, Math.PI * 2);
    c.stroke();
    if (s.heading !== null) {
      const a = -s.heading; // repère local (y vers le nord) → écran (y vers le bas)
      const g = c.createRadialGradient(ppx, ppy, 4, ppx, ppy, 34);
      g.addColorStop(0, 'rgba(47,140,255,0.55)');
      g.addColorStop(1, 'rgba(47,140,255,0)');
      c.fillStyle = g;
      c.beginPath();
      c.moveTo(ppx, ppy);
      c.arc(ppx, ppy, 34, a - 0.45, a + 0.45);
      c.closePath();
      c.fill();
    }
    if (s.invulnerable) {
      const on = Math.floor(now * 6) % 2 === 0;
      c.strokeStyle = on ? 'rgba(124,255,160,0.95)' : 'rgba(124,255,160,0.35)';
      c.lineWidth = 3;
      c.beginPath();
      c.arc(ppx, ppy, 15, 0, Math.PI * 2);
      c.stroke();
    }
    c.drawImage(this.pSprite, ppx - 20, ppy - 20, 40, 40);

    // Flèches au bord pour ce qui approche hors de l'écran.
    const cx = this.w / 2;
    const cy = this.h / 2;
    const top = 150;
    const bottom = this.h - 150;
    c.font = '700 12px "Barlow Condensed", system-ui, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    offscreen.sort((a, b) => b.d - a.d);
    for (const o of offscreen) {
      const dx = o.x - cx;
      const dy = o.y - cy;
      const kx = dx !== 0 ? (dx > 0 ? this.w - 22 - cx : 22 - cx) / dx : Infinity;
      const ky = dy !== 0 ? (dy > 0 ? bottom - cy : top - cy) / dy : Infinity;
      const k = Math.min(Math.abs(kx), Math.abs(ky));
      const x = cx + dx * k;
      const y = cy + dy * k;
      const ang = Math.atan2(dy, dx);
      const col = o.kind === 'z' ? RED : AMBER;
      const near = o.kind === 'z' ? Math.max(0.35, 1 - o.d / 300) : 0.9;
      c.save();
      c.translate(x, y);
      c.rotate(ang);
      c.globalAlpha = near;
      c.fillStyle = col;
      c.beginPath();
      c.moveTo(10, 0);
      c.lineTo(-6, -8);
      c.lineTo(-3, 0);
      c.lineTo(-6, 8);
      c.closePath();
      c.fill();
      c.restore();
      c.globalAlpha = near;
      c.fillStyle = col;
      c.fillText(`${Math.round(o.d)} m`, x - Math.cos(ang) * 22, y - Math.sin(ang) * 16);
      c.globalAlpha = 1;
    }
  }
}
