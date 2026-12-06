import { useMemo, useState } from 'react';
import type { Screen } from '../App';
import { fmtMult, type Settings } from '../engine/settings';
import { boardReady } from '../io/leaderboard';
import { fmtScore, fmtTime } from '../lib/format';
import { loadHistory, summarize } from '../lib/storage';
import { Radar, Toggle } from './kit';

interface Props {
  settings: Settings;
  mult: number;
  pseudo: string;
  setPseudo: (p: string) => void;
  demo: boolean;
  setDemo: (d: boolean) => void;
  onStart: () => void;
  go: (s: Screen) => void;
}

export function Home({ settings, mult, pseudo, setPseudo, demo, setDemo, onStart, go }: Props) {
  const [draft, setDraft] = useState(pseudo);
  const best = useMemo(() => {
    const real = loadHistory().filter((h) => !h.demo && h.outcome !== 'disqualifie');
    if (!real.length) return null;
    return real.reduce((a, b) => (b.score > a.score ? b : a));
  }, []);
  const needName = !pseudo.trim();

  const launch = () => {
    const name = draft.trim().slice(0, 20);
    if (!name) return;
    if (name !== pseudo) setPseudo(name);
    onStart();
  };

  return (
    <main className="home">
      <div className="alert-strip">
        <span className="blink" /> ALERTE · ZONE CONTAMINÉE
      </div>

      <section className="hero">
        <Radar />
        <h1 className="logo">
          ZOM<span>RUN</span>
        </h1>
        <p className="tagline">
          Ils courent à {String(settings.zombieSpeed).replace('.', ',')} km/h. <b>Et toi ?</b>
        </p>
      </section>

      <label className="name">
        <span>Ton nom de survivant</span>
        <input
          value={draft}
          maxLength={20}
          placeholder="Pseudo"
          autoComplete="nickname"
          autoCapitalize="words"
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => draft.trim() && draft.trim() !== pseudo && setPseudo(draft.trim().slice(0, 20))}
        />
      </label>

      <button className="cta" onClick={launch} disabled={!draft.trim()}>
        <span className="cta-main">Lancer l’invasion</span>
        <span className="cta-sub">{demo ? 'mode démo · au doigt, sans bouger' : 'GPS · écran allumé · son'}</span>
      </button>
      {needName && !draft.trim() && <p className="hint">Choisis un pseudo : c’est lui qui apparaît au classement.</p>}

      <div className="demo-row">
        <div>
          <b>Mode démo</b>
          <span>Pour tester chez toi : tu cours en glissant le doigt sur la carte. Pas de classement.</span>
        </div>
        <Toggle on={demo} onChange={setDemo} label="Mode démo" />
      </div>

      <button className="game-card" onClick={() => go('settings')}>
        <div className="gc-head">
          <span>Ta partie</span>
          <span className="mult">{fmtMult(mult)}</span>
        </div>
        <p>
          {summarize(settings)} · {settings.durationMin ? `${settings.durationMin} min` : 'durée illimitée'}
        </p>
        <span className="gc-link">Paramètres →</span>
      </button>

      <div className="home-links">
        <button onClick={() => go('board')}>
          <b>Classement</b>
          <span>{boardReady() ? 'toi et tes potes' : 'bientôt en ligne'}</span>
        </button>
        <button onClick={() => go('history')}>
          <b>Historique</b>
          <span>{best ? `record ${fmtScore(best.score)} pts · ${fmtTime(best.survived)}` : 'aucune partie'}</span>
        </button>
      </div>

      <footer className="home-foot">
        <p>Regarde où tu cours : les voitures, elles, sont bien réelles.</p>
        <p className="ver">
          v. {__BUILD__} · carte © OpenStreetMap · OpenFreeMap
        </p>
      </footer>
    </main>
  );
}
