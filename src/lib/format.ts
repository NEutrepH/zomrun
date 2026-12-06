const pad = (n: number) => String(n).padStart(2, '0');

/** 754 s → « 12:34 » ; au-delà d'une heure « 1:02:03 ». */
export function fmtTime(sec: number) {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h > 0 ? `${h}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`;
}

export function fmtDist(m: number) {
  if (!Number.isFinite(m)) return '—';
  if (m < 1000) return `${Math.round(m)} m`;
  return `${(m / 1000).toFixed(m < 10000 ? 2 : 1).replace('.', ',')} km`;
}

/** Allure en min/km, ou « — » si trop peu de distance. */
export function fmtPace(sec: number, m: number) {
  if (m < 200 || sec <= 0) return '—';
  const p = sec / (m / 1000);
  return `${Math.floor(p / 60)}′${pad(Math.round(p % 60) % 60)}″/km`;
}

export function fmtSpeed(sec: number, m: number) {
  if (m < 200 || sec <= 0) return '—';
  return `${((m / sec) * 3.6).toFixed(1).replace('.', ',')} km/h`;
}

export const fmtScore = (n: number) => Math.round(n).toLocaleString('fr-FR');

export function fmtDate(ts: number) {
  const d = new Date(ts);
  const mois = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
  return `${d.getDate()} ${mois[d.getMonth()]} · ${pad(d.getHours())}h${pad(d.getMinutes())}`;
}

export const fmtNum = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(2).replace(/0+$/, '').replace('.', ','));
