import { useCallback, useEffect, useState } from 'react';
import { fmtMult } from '../engine/settings';
import { boardReady, fetchRecent, fetchTop, flushPending, type BoardEntry } from '../io/leaderboard';
import { fmtDate, fmtDist, fmtScore, fmtTime } from '../lib/format';
import { loadHistory } from '../lib/storage';
import { OUTCOME, TopBar } from './kit';

type Tab = 'best' | 'all' | 'recent';

export function Leaderboard({ pseudo, onBack }: { pseudo: string; onBack: () => void }) {
  const [tab, setTab] = useState<Tab>('best');
  const [top, setTop] = useState<BoardEntry[] | null>(null);
  const [recent, setRecent] = useState<BoardEntry[] | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const ready = boardReady();

  const load = useCallback(async () => {
    if (!ready) return;
    setLoading(true);
    setError('');
    try {
      await flushPending();
      const [t, r] = await Promise.all([fetchTop(), fetchRecent()]);
      setTop(t);
      setRecent(r);
    } catch {
      setError('Classement injoignable (pas de réseau ?).');
    } finally {
      setLoading(false);
    }
  }, [ready]);

  useEffect(() => {
    void load();
  }, [load]);

  let rows: BoardEntry[] = [];
  if (tab === 'best' && top) {
    const seen = new Set<string>();
    rows = top.filter((e) => {
      const k = e.pseudo.trim().toLowerCase();
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  } else if (tab === 'all' && top) rows = top.slice(0, 100);
  else if (tab === 'recent' && recent) rows = recent;

  const me = pseudo.trim().toLowerCase();

  return (
    <main className="screen board">
      <TopBar
        title="Classement"
        onBack={onBack}
        right={
          ready ? (
            <button className="refresh" onClick={() => void load()} disabled={loading} aria-label="Actualiser">
              ↻
            </button>
          ) : null
        }
      />
      {!ready ? (
        <NotReady />
      ) : (
        <>
          <div className="tabs" role="tablist">
            {(
              [
                ['best', 'Meilleurs'],
                ['all', 'Tous les scores'],
                ['recent', 'Récents'],
              ] as const
            ).map(([id, label]) => (
              <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)}>
                {label}
              </button>
            ))}
          </div>
          {error && <p className="empty">{error}</p>}
          {loading && !top && <p className="empty">Chargement…</p>}
          {!loading && top && rows.length === 0 && <p className="empty">Personne n’a encore joué. Montre l’exemple.</p>}
          <ol className="ranks">
            {rows.map((e, i) => (
              <li key={e.id} className={e.pseudo.trim().toLowerCase() === me ? 'me' : ''}>
                <span className="rank">{tab === 'recent' ? '' : i + 1}</span>
                <span className="who">
                  <b>{e.pseudo}</b>
                  <small>
                    {fmtTime(e.survived)} · {fmtMult(e.mult)} · {fmtDist(e.distance)} · {tab === 'recent' ? fmtDate(e.at) : OUTCOME[e.outcome]?.label}
                  </small>
                </span>
                <span className="pts">{fmtScore(e.score)}</span>
              </li>
            ))}
          </ol>
        </>
      )}
    </main>
  );
}

function NotReady() {
  const mine = loadHistory()
    .filter((h) => !h.demo && h.outcome !== 'disqualifie')
    .sort((a, b) => b.score - a.score)
    .slice(0, 10);
  return (
    <>
      <p className="empty">Le classement partagé entre potes n’est pas encore branché. En attendant, voici tes meilleures parties sur ce téléphone.</p>
      <ol className="ranks">
        {mine.map((h, i) => (
          <li key={h.id}>
            <span className="rank">{i + 1}</span>
            <span className="who">
              <b>{h.pseudo}</b>
              <small>
                {fmtTime(h.survived)} · {fmtMult(h.mult)} · {fmtDate(h.at)}
              </small>
            </span>
            <span className="pts">{fmtScore(h.score)}</span>
          </li>
        ))}
      </ol>
    </>
  );
}
