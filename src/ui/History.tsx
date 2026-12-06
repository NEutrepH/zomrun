import { useState } from 'react';
import { fmtMult } from '../engine/settings';
import { fmtDate, fmtDist, fmtPace, fmtScore, fmtTime } from '../lib/format';
import { clearHistory, loadHistory, type GameRecord } from '../lib/storage';
import { OUTCOME, TopBar } from './kit';
import { RouteMap } from './RouteMap';

export function History({ onBack }: { onBack: () => void }) {
  const [list, setList] = useState<GameRecord[]>(loadHistory);
  const [open, setOpen] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const real = list.filter((h) => !h.demo && h.outcome !== 'disqualifie');
  const best = real.length ? real.reduce((a, b) => (b.score > a.score ? b : a)) : null;
  const longest = real.length ? real.reduce((a, b) => (b.survived > a.survived ? b : a)) : null;
  const total = real.reduce((s, h) => s + h.distance, 0);

  return (
    <main className="screen history">
      <TopBar title="Historique" onBack={onBack} />
      {best && longest && (
        <section className="pb">
          <div>
            <span>Record</span>
            <b>{fmtScore(best.score)}</b>
            <i>pts</i>
          </div>
          <div>
            <span>Plus longue survie</span>
            <b>{fmtTime(longest.survived)}</b>
          </div>
          <div>
            <span>Parties · distance</span>
            <b>{real.length}</b>
            <i>{fmtDist(total)}</i>
          </div>
        </section>
      )}
      {list.length === 0 && <p className="empty">Aucune partie pour l’instant. Les zombies t’attendent.</p>}
      <ul className="hist">
        {list.map((h) => (
          <li key={h.id} className={open === h.id ? 'open' : ''}>
            <button className="hist-row" onClick={() => setOpen(open === h.id ? null : h.id)}>
              <span className={`badge ${OUTCOME[h.outcome].cls}`}>{h.demo ? 'Démo' : OUTCOME[h.outcome].label}</span>
              <span className="hist-main">
                <b>{fmtScore(h.score)} pts</b>
                <small>
                  {fmtTime(h.survived)} · {fmtMult(h.mult)} · {fmtDist(h.distance)}
                </small>
              </span>
              <span className="hist-date">{fmtDate(h.at)}</span>
            </button>
            {open === h.id && (
              <div className="hist-detail">
                {h.track ? <RouteMap track={h.track} bites={h.biteSpots ?? []} height={150} /> : null}
                <p>
                  Allure {fmtPace(h.survived, h.distance)} · {h.crates} caisse{h.crates > 1 ? 's' : ''} · {h.bites} morsure{h.bites > 1 ? 's' : ''} · jusqu’à{' '}
                  {h.maxZombies} zombies
                </p>
                <p className="muted">{h.summary}</p>
              </div>
            )}
          </li>
        ))}
      </ul>
      {list.length > 0 &&
        (confirm ? (
          <div className="confirm">
            <span>Effacer tout l’historique de ce téléphone ? Les scores déjà envoyés restent au classement.</span>
            <div className="row">
              <button
                className="danger"
                onClick={() => {
                  clearHistory();
                  setList([]);
                  setConfirm(false);
                }}
              >
                Effacer
              </button>
              <button onClick={() => setConfirm(false)}>Garder</button>
            </div>
          </div>
        ) : (
          <button className="reset" onClick={() => setConfirm(true)}>
            Effacer l’historique
          </button>
        ))}
    </main>
  );
}
