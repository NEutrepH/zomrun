// Position du joueur : GPS du téléphone lissé par un filtre de Kalman (position + vitesse),
// pour que le point bleu glisse entre deux mesures et ne saute pas au moindre écart.

export interface Fix {
  lng: number;
  lat: number;
  /** précision annoncée (m) */
  acc: number;
  /** horloge performance.now() en secondes */
  t: number;
}

/** Filtre à vitesse constante, en mètres, identique sur les deux axes. */
export class Kalman {
  x = 0;
  y = 0;
  vx = 0;
  vy = 0;
  private p00 = 0;
  private p01 = 0;
  private p11 = 0;
  private t = -1;
  /** bruit d'accélération (m/s²) : un coureur change souvent d'allure et de direction */
  private q = 1.6;

  get ready() {
    return this.t >= 0;
  }

  update(mx: number, my: number, acc: number, t: number) {
    const r = Math.max(3, acc) ** 2;
    if (this.t < 0) {
      this.x = mx;
      this.y = my;
      this.vx = this.vy = 0;
      this.p00 = r;
      this.p01 = 0;
      this.p11 = 9;
      this.t = t;
      return;
    }
    const dt = Math.min(10, Math.max(0, t - this.t));
    this.t = t;
    // prédiction
    const q2 = this.q * this.q;
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    const p00 = this.p00 + 2 * dt * this.p01 + dt * dt * this.p11 + (q2 * dt ** 4) / 4;
    const p01 = this.p01 + dt * this.p11 + (q2 * dt ** 3) / 2;
    const p11 = this.p11 + q2 * dt * dt;
    // correction
    const s = p00 + r;
    const k0 = p00 / s;
    const k1 = p01 / s;
    const ix = mx - this.x;
    const iy = my - this.y;
    this.x += k0 * ix;
    this.y += k0 * iy;
    this.vx += k1 * ix;
    this.vy += k1 * iy;
    this.p00 = (1 - k0) * p00;
    this.p01 = (1 - k0) * p01;
    this.p11 = p11 - k1 * p01;
  }

  /** Position estimée à l'instant t (sans modifier le filtre). */
  at(t: number): [number, number] {
    if (this.t < 0) return [this.x, this.y];
    const dt = t - this.t;
    // au-delà de 2 s sans mesure, on cesse d'extrapoler
    const k = dt <= 0 ? 0 : Math.min(dt, 2);
    return [this.x + this.vx * k, this.y + this.vy * k];
  }

  get speed() {
    return Math.hypot(this.vx, this.vy);
  }
}

export type GpsError = 'denied' | 'unavailable' | 'timeout' | 'unsupported';

/** Suit le GPS. Renvoie une fonction d'arrêt. */
export function watchGps(onFix: (f: Fix) => void, onError: (e: GpsError) => void): () => void {
  if (!('geolocation' in navigator)) {
    onError('unsupported');
    return () => {};
  }
  const id = navigator.geolocation.watchPosition(
    (p) => onFix({ lng: p.coords.longitude, lat: p.coords.latitude, acc: p.coords.accuracy, t: performance.now() / 1000 }),
    (e) => onError(e.code === e.PERMISSION_DENIED ? 'denied' : e.code === e.TIMEOUT ? 'timeout' : 'unavailable'),
    { enableHighAccuracy: true, maximumAge: 0, timeout: 30000 },
  );
  return () => navigator.geolocation.clearWatch(id);
}

/** Une position, vite (pour placer le départ du mode démo). */
export function quickPosition(timeoutMs = 4000): Promise<[number, number] | null> {
  return new Promise((resolve) => {
    if (!('geolocation' in navigator)) return resolve(null);
    const timer = setTimeout(() => resolve(null), timeoutMs);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        clearTimeout(timer);
        resolve([p.coords.longitude, p.coords.latitude]);
      },
      () => {
        clearTimeout(timer);
        resolve(null);
      },
      { enableHighAccuracy: false, maximumAge: 600000, timeout: timeoutMs },
    );
  });
}
