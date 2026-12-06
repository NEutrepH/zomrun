// Ce qui reste sur le téléphone : réglages, pseudo, historique des parties.
import type { Outcome } from '../engine/game';
import { sanitize, type Settings } from '../engine/settings';
import type { LngLat } from './geo';

const K = {
  settings: 'zomrun.settings.v2',
  settingsV1: 'zomrun.settings.v1',
  pseudo: 'zomrun.pseudo',
  history: 'zomrun.history.v1',
  pending: 'zomrun.pending.v1',
  lastPos: 'zomrun.lastpos',
  demo: 'zomrun.demo',
};

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw == null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* stockage plein ou bloqué : tant pis */
  }
}

export function loadSettings(): Settings {
  const v2 = read<Record<string, unknown> | null>(K.settings, null);
  if (v2) return sanitize(v2);
  // Réglages d'avant le 6/12 : les zombies passent de 8 à 5 km/h par défaut (sa demande),
  // sauf si quelqu'un avait choisi une autre vitesse.
  const v1 = read<Record<string, unknown> | null>(K.settingsV1, null);
  if (!v1) return sanitize(null);
  if (v1.zombieSpeed === 8) v1.zombieSpeed = 5;
  const s = sanitize(v1);
  write(K.settings, s);
  return s;
}
export const saveSettings = (s: Settings) => write(K.settings, s);

export const loadPseudo = () => read<string>(K.pseudo, '');
export const savePseudo = (p: string) => write(K.pseudo, p);

export const loadDemo = () => read<boolean>(K.demo, false);
export const saveDemo = (d: boolean) => write(K.demo, d);

export const loadLastPos = () => read<LngLat | null>(K.lastPos, null);
export const saveLastPos = (p: LngLat) => write(K.lastPos, p);

export interface GameRecord {
  id: string;
  at: number;
  pseudo: string;
  demo: boolean;
  outcome: Outcome;
  survived: number;
  score: number;
  mult: number;
  distance: number;
  crates: number;
  bites: number;
  maxZombies: number;
  /** réglages résumés : « 8 km/h · 10 + 1/min · hordes · 1 vaccin » */
  summary: string;
  zombieSpeed: number;
  track?: LngLat[];
  biteSpots?: LngLat[];
  /** envoyé au classement partagé */
  sent?: boolean;
}

const KEEP = 200;
const KEEP_TRACKS = 30;

export const loadHistory = () => read<GameRecord[]>(K.history, []);

export function addHistory(rec: GameRecord) {
  const list = [rec, ...loadHistory()].slice(0, KEEP);
  list.forEach((r, i) => {
    if (i >= KEEP_TRACKS) {
      delete r.track;
      delete r.biteSpots;
    }
  });
  write(K.history, list);
}

export function markSent(id: string) {
  const list = loadHistory();
  const r = list.find((x) => x.id === id);
  if (r) {
    r.sent = true;
    write(K.history, list);
  }
}

export const clearHistory = () => write(K.history, []);

/** Parties pas encore envoyées au classement (hors ligne au moment de la fin). */
export const loadPending = () => read<string[]>(K.pending, []);
export const savePending = (ids: string[]) => write(K.pending, ids);

export function summarize(s: Settings) {
  const parts = [`${String(s.zombieSpeed).replace('.', ',')} km/h`];
  const flow = s.reinforceEvery > 0 ? ` + ${s.reinforceCount}/${s.reinforceEvery === 60 ? 'min' : s.reinforceEvery + ' s'}` : '';
  parts.push(`${s.startZombies} zombies${flow}`);
  if (s.wavesOn) parts.push(`hordes ${s.waveEvery} min`);
  parts.push(s.vaccines === 0 ? 'sans vaccin' : `${s.vaccines} vaccin${s.vaccines > 1 ? 's' : ''}`);
  return parts.join(' · ');
}
