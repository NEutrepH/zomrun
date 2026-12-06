// Classement partagé : Firestore via son API REST (pas besoin du SDK Firebase).
import { FIREBASE } from '../config';
import type { Outcome } from '../engine/game';
import { loadHistory, loadPending, markSent, savePending, type GameRecord } from '../lib/storage';

export interface BoardEntry {
  id: string;
  pseudo: string;
  score: number;
  survived: number;
  mult: number;
  outcome: Outcome;
  zombieSpeed: number;
  distance: number;
  crates: number;
  summary: string;
  at: number;
}

export const boardReady = () => !!(FIREBASE.projectId && FIREBASE.apiKey);

const base = () => `https://firestore.googleapis.com/v1/projects/${FIREBASE.projectId}/databases/(default)/documents`;

type FsValue = { stringValue?: string; integerValue?: string; doubleValue?: number; timestampValue?: string };

function toFields(r: GameRecord): Record<string, FsValue> {
  return {
    pseudo: { stringValue: r.pseudo.slice(0, 20) },
    score: { integerValue: String(Math.round(r.score)) },
    survived: { integerValue: String(Math.round(r.survived)) },
    mult: { doubleValue: Math.round(r.mult * 1000) / 1000 },
    outcome: { stringValue: r.outcome },
    zombieSpeed: { doubleValue: r.zombieSpeed },
    distance: { integerValue: String(Math.round(r.distance)) },
    crates: { integerValue: String(r.crates) },
    summary: { stringValue: r.summary.slice(0, 120) },
    createdAt: { timestampValue: new Date(r.at).toISOString() },
  };
}

function num(v: FsValue | undefined) {
  if (!v) return 0;
  if (v.integerValue !== undefined) return Number(v.integerValue);
  if (v.doubleValue !== undefined) return v.doubleValue;
  return 0;
}

function fromDoc(doc: { name: string; fields: Record<string, FsValue> }): BoardEntry {
  const f = doc.fields;
  return {
    id: doc.name.split('/').pop() ?? doc.name,
    pseudo: f.pseudo?.stringValue ?? '?',
    score: num(f.score),
    survived: num(f.survived),
    mult: num(f.mult),
    outcome: (f.outcome?.stringValue ?? 'abandon') as Outcome,
    zombieSpeed: num(f.zombieSpeed),
    distance: num(f.distance),
    crates: num(f.crates),
    summary: f.summary?.stringValue ?? '',
    at: f.createdAt?.timestampValue ? Date.parse(f.createdAt.timestampValue) : 0,
  };
}

async function submit(r: GameRecord) {
  // l'identifiant de la partie sert d'identifiant du document : un renvoi ne crée pas de doublon
  const url = `${base()}/scores?documentId=${encodeURIComponent(r.id)}&key=${FIREBASE.apiKey}`;
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fields: toFields(r) }) });
  if (res.status === 409) return; // déjà envoyé
  if (!res.ok) throw new Error(`classement : HTTP ${res.status}`);
}

/** Envoie une partie ; si ça échoue (hors ligne), elle part plus tard. */
export async function sendGame(r: GameRecord): Promise<'sent' | 'queued' | 'off'> {
  if (!boardReady()) return 'off';
  try {
    await submit(r);
    markSent(r.id);
    return 'sent';
  } catch {
    const p = loadPending();
    if (!p.includes(r.id)) savePending([...p, r.id]);
    return 'queued';
  }
}

export async function flushPending() {
  if (!boardReady()) return;
  const ids = loadPending();
  if (!ids.length) return;
  const hist = loadHistory();
  const left: string[] = [];
  for (const id of ids) {
    const r = hist.find((h) => h.id === id);
    if (!r) continue;
    try {
      await submit(r);
      markSent(id);
    } catch {
      left.push(id);
    }
  }
  savePending(left);
}

async function query(orderBy: string, limit: number): Promise<BoardEntry[]> {
  const res = await fetch(`${base()}:runQuery?key=${FIREBASE.apiKey}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      structuredQuery: { from: [{ collectionId: 'scores' }], orderBy: [{ field: { fieldPath: orderBy }, direction: 'DESCENDING' }], limit },
    }),
  });
  if (!res.ok) throw new Error(`classement : HTTP ${res.status}`);
  const rows = (await res.json()) as { document?: { name: string; fields: Record<string, FsValue> } }[];
  return rows.filter((r) => r.document).map((r) => fromDoc(r.document!));
}

export const fetchTop = () => query('score', 300);
export const fetchRecent = () => query('createdAt', 100);
