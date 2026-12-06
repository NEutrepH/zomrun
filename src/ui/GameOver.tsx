import { useMemo } from 'react';
import type { Ended, Screen } from '../App';
import { fmtMult } from '../engine/settings';
import { fmtDist, fmtPace, fmtScore, fmtTime } from '../lib/format';
import { loadHistory } from '../lib/storage';
import { OUTCOME } from './kit';
import { RouteMap } from './RouteMap';

const TITLE = { devore: 'Dévoré', extrait: 'Extrait', abandon: 'Abandon', disqualifie: 'Annulée' } as const;
const SUB = {
  devore: 'Ils ont fini par t’avoir.',
  extrait: 'L’hélico est là. Tu as survécu.',
  abandon: 'Tu as quitté la zone.',
  disqualifie: 'Plus de 25 km/h pendant 20 s : vélo, bus ou voiture ?',
} as const;

const SENT = {
  pending: 'Envoi au classement…',
  sent: 'Score envoyé au classement.',
  queued: 'Pas de réseau : le score partira à la prochaine ouverture de l’appli.',
  off: 'Classement pas encore branché : le score est gardé sur ton téléphone.',
  demo: '',
} as const;

export function GameOver({ ended, onAgain, go }: { ended: Ended; onAgain: () => void; go: (s: Screen) => void }) {
  const r = ended.record;
  const record = useMemo(() => {
    if (r.demo || r.outcome === 'disqualifie') return false;
    const others = loadHistory().filter((h) => h.id !== r.id && !h.demo && h.outcome !== 'disqualifie');
    return others.length > 0 && others.every((h) => h.score < r.score);
  }, [r]);
  const note = ended.sent === 'demo' ? (r.demo ? 'Mode démo : cette partie ne compte pas au classement.' : 'Partie annulée : pas de classement.') : SENT[ended.sent];

  return (
    <main className={`screen over ${OUTCOME[r.outcome].cls}`}>
      <section className="over-head">
        <span className="over-kicker">{r.demo ? 'Démo terminée' : 'Fin de partie'}</span>
        <h1>{TITLE[r.outcome]}</h1>
        <p>{SUB[r.outcome]}</p>
      </section>

      <section className="over-score">
        <div>
          <span>Survie</span>
          <b>{fmtTime(r.survived)}</b>
        </div>
        <div className="big">
          <span>Score</span>
          <b>{fmtScore(r.score)}</b>
          <i>{fmtMult(r.mult)} en moyenne</i>
        </div>
      </section>
      {record && <p className="record">Nouveau record perso</p>}

      <RouteMap track={r.track ?? []} bites={r.biteSpots ?? []} />

      <section className="stats">
        <div>
          <span>Distance</span>
          <b>{fmtDist(r.distance)}</b>
        </div>
        <div>
          <span>Allure</span>
          <b>{fmtPace(r.survived, r.distance)}</b>
        </div>
        <div>
          <span>Caisses</span>
          <b>{r.crates}</b>
        </div>
        <div>
          <span>Morsures</span>
          <b>{r.bites}</b>
        </div>
        <div>
          <span>Zombies max</span>
          <b>{r.maxZombies}</b>
        </div>
        <div>
          <span>Réglages</span>
          <b className="small">{r.summary}</b>
        </div>
      </section>

      {note && <p className="sent-note">{note}</p>}

      <div className="over-actions">
        <button className="cta" onClick={onAgain}>
          <span className="cta-main">Rejouer</span>
        </button>
        <div className="row">
          <button onClick={() => go('board')}>Classement</button>
          <button onClick={() => go('home')}>Accueil</button>
        </div>
      </div>
    </main>
  );
}
