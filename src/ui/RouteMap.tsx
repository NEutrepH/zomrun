import { useEffect, useRef } from 'react';
import { LocalFrame, type LngLat } from '../lib/geo';

/** Tracé de la course (sans fond de carte) : départ, arrivée, morsures. */
export function RouteMap({ track, bites, height = 180 }: { track: LngLat[]; bites: LngLat[]; height?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current;
    if (!cv || track.length < 2) return;
    const w = cv.clientWidth;
    const h = height;
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    cv.width = w * dpr;
    cv.height = h * dpr;
    const c = cv.getContext('2d')!;
    c.scale(dpr, dpr);
    const fr = new LocalFrame(track[0]);
    const pts = track.map(([lng, lat]) => fr.toLocal(lng, lat));
    const bp = bites.map(([lng, lat]) => fr.toLocal(lng, lat));
    const xs = pts.map((p) => p.x);
    const ys = pts.map((p) => p.y);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    const span = Math.max(maxX - minX, maxY - minY, 120);
    const pad = 22;
    const k = Math.min((w - 2 * pad) / span, (h - 2 * pad) / span);
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    const P = (p: { x: number; y: number }): [number, number] => [w / 2 + (p.x - cx) * k, h / 2 - (p.y - cy) * k];
    // quadrillage discret, une case = 100 m
    c.strokeStyle = 'rgba(255,255,255,0.05)';
    c.lineWidth = 1;
    const g = 100 * k;
    if (g > 8) {
      for (let x = (w / 2) % g; x < w; x += g) {
        c.beginPath();
        c.moveTo(x, 0);
        c.lineTo(x, h);
        c.stroke();
      }
      for (let y = (h / 2) % g; y < h; y += g) {
        c.beginPath();
        c.moveTo(0, y);
        c.lineTo(w, y);
        c.stroke();
      }
    }
    c.strokeStyle = '#2f8cff';
    c.lineWidth = 3;
    c.lineJoin = 'round';
    c.lineCap = 'round';
    c.shadowColor = 'rgba(47,140,255,0.6)';
    c.shadowBlur = 8;
    c.beginPath();
    pts.forEach((p, i) => {
      const [x, y] = P(p);
      if (i === 0) c.moveTo(x, y);
      else c.lineTo(x, y);
    });
    c.stroke();
    c.shadowBlur = 0;
    const [sx, sy] = P(pts[0]);
    c.fillStyle = '#e9e7e1';
    c.beginPath();
    c.arc(sx, sy, 4.5, 0, Math.PI * 2);
    c.fill();
    const [ex, ey] = P(pts[pts.length - 1]);
    c.fillStyle = '#2f8cff';
    c.strokeStyle = '#fff';
    c.lineWidth = 2;
    c.beginPath();
    c.arc(ex, ey, 6, 0, Math.PI * 2);
    c.fill();
    c.stroke();
    for (const b of bp) {
      const [x, y] = P(b);
      c.strokeStyle = '#ff2d2d';
      c.lineWidth = 2.5;
      c.beginPath();
      c.moveTo(x - 6, y - 6);
      c.lineTo(x + 6, y + 6);
      c.moveTo(x + 6, y - 6);
      c.lineTo(x - 6, y + 6);
      c.stroke();
    }
  }, [track, bites, height]);
  if (track.length < 2) return <div className="route-empty">Pas assez de déplacement pour tracer la course.</div>;
  return <canvas ref={ref} className="route" style={{ height }} />;
}
