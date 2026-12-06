import { useEffect, useRef, useState } from 'react';
import type { GameResult } from '../engine/game';
import { fmtMult, type Settings } from '../engine/settings';
import type { LngLat } from '../lib/geo';
import { fmtScore, fmtTime } from '../lib/format';
import { GameSession, type Flash, type Hud } from '../session';

interface Props {
  settings: Settings;
  demo: boolean;
  onEnd: (r: GameResult, origin: LngLat, demo: boolean) => void;
  onExit: () => void;
  /** relance la partie en mode démo (quand le GPS n'est pas disponible) */
  onDemo: () => void;
}

const DEMO_SPEEDS = [6, 8, 10, 12, 15];

export function GameScreen({ settings, demo, onEnd, onExit, onDemo }: Props) {
  const mapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const session = useRef<GameSession | null>(null);
  const [hud, setHud] = useState<Hud | null>(null);
  const [flash, setFlash] = useState<Flash | null>(null);
  const [holding, setHolding] = useState(false);
  const holdTimer = useRef(0);
  const pointer = useRef<number | null>(null);

  useEffect(() => {
    const s = new GameSession({ settings, demo, mapEl: mapRef.current!, canvas: canvasRef.current!, onHud: setHud, onEnd });
    session.current = s;
    // accès de débogage, en développement seulement : window.__zomrun
    if (import.meta.env.DEV) (window as unknown as { __zomrun: GameSession }).__zomrun = s;
    void s.begin();
    return () => {
      s.destroy();
      session.current = null;
    };
    // une partie garde les réglages de son lancement
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Bandeau d'annonce : reste affiché 2,6 s (plus longtemps pour la fin).
  const flashId = hud?.flash?.id ?? 0;
  useEffect(() => {
    if (!hud?.flash) return;
    setFlash(hud.flash);
    if (hud.flash.kind === 'end') return;
    const t = window.setTimeout(() => setFlash(null), 2600);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flashId]);

  const startHold = () => {
    setHolding(true);
    clearTimeout(holdTimer.current);
    holdTimer.current = window.setTimeout(() => {
      setHolding(false);
      session.current?.quit();
    }, 1200);
  };
  const stopHold = () => {
    setHolding(false);
    clearTimeout(holdTimer.current);
  };

  const steer = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    session.current?.steerTo([e.clientX - r.left, e.clientY - r.top]);
  };

  const phase = hud?.phase ?? 'gps';
  const playing = phase === 'playing' || phase === 'resuming' || phase === 'ended';
  const nearest = hud && Number.isFinite(hud.nearest) ? hud.nearest : null;
  const near = nearest !== null && nearest < settings.alertDist;
  const remaining = hud && hud.duration > 0 ? Math.max(0, hud.duration - hud.t) : null;

  return (
    <div className={`game ${hud?.invuln ? 'invuln' : ''}`}>
      <div ref={mapRef} className="map" />
      <canvas
        ref={canvasRef}
        className={`overlay ${demo && playing ? 'touch' : ''}`}
        onPointerDown={(e) => {
          if (!demo) return;
          pointer.current = e.pointerId;
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {
            /* pointeur déjà relâché */
          }
          steer(e);
        }}
        onPointerMove={(e) => {
          if (pointer.current === e.pointerId) steer(e);
        }}
        onPointerUp={(e) => {
          if (pointer.current === e.pointerId) pointer.current = null;
        }}
        onPointerCancel={() => {
          pointer.current = null;
        }}
      />
      <div className="vignette" style={{ opacity: hud ? hud.danger * 0.95 : 0 }} />
      <div className="grain" />
      {flash?.kind === 'bite' && <div key={flash.id} className="bite-flash" />}
      {flash?.kind === 'end' && hud?.outcome === 'devore' && <div className="dead-veil" />}

      {playing && hud && (
        <>
          <header className="hud-top">
            <div className="hud-time">
              <b>{fmtTime(hud.t)}</b>
              <span>{remaining !== null ? `extraction dans ${fmtTime(remaining)}` : 'survie'}</span>
            </div>
            <div className="hud-lives" aria-label={`${hud.vaccines} vaccin(s)`}>
              {Array.from({ length: settings.vaccines }, (_, i) => (
                <i key={i} className={i < hud.vaccines ? 'vax' : 'vax used'} />
              ))}
              <span>{hud.vaccines > 0 ? `${hud.vaccines} vaccin${hud.vaccines > 1 ? 's' : ''}` : 'aucun vaccin'}</span>
            </div>
            <div className="hud-score">
              <b>{fmtScore(hud.score)}</b>
              <span>pts {fmtMult(hud.mult)}</span>
            </div>
          </header>

          <div className="hud-side">
            <button onClick={() => session.current?.zoomBy(0.7)} aria-label="Zoomer">
              +
            </button>
            <button onClick={() => session.current?.zoomBy(-0.7)} aria-label="Dézoomer">
              −
            </button>
          </div>

          <footer className="hud-bottom">
            <div className={`threat ${near ? 'near' : ''}`}>
              <div className="threat-row">
                <span>zombie le plus proche</span>
                <b>{nearest !== null ? `${Math.round(nearest)} m` : '—'}</b>
              </div>
              <div className="threat-bar">
                <i style={{ width: `${nearest !== null ? Math.max(3, Math.min(100, 100 - (nearest / 200) * 100)) : 0}%` }} />
              </div>
            </div>
            <div className="chips">
              <span className="chip">
                <i className="dot red" /> {hud.zombies} zombies
              </span>
              {hud.nextWave !== null && (
                <span className="chip">
                  horde dans <b>{fmtTime(hud.nextWave)}</b>
                </span>
              )}
              {hud.crate && (
                <span className="chip amber">
                  <svg viewBox="0 0 16 16" width="14" height="14" style={{ transform: `rotate(${hud.crate.angle}rad)` }} aria-hidden>
                    <path d="M2 8h10M8 3l5 5-5 5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                  caisse {Math.round(hud.crate.d)} m
                </span>
              )}
              {!demo && (
                <span className={`chip ${hud.gpsLost || hud.acc > 25 ? 'warn' : ''}`}>{hud.gpsLost ? 'GPS perdu' : `GPS ±${Math.round(hud.acc)} m`}</span>
              )}
            </div>
            <div className="bottom-row">
              {demo ? (
                <div className="demo-speeds" aria-label="Vitesse de course en démo">
                  {DEMO_SPEEDS.map((v) => (
                    <button key={v} className={hud.demoSpeed === v ? 'on' : ''} onClick={() => session.current?.setDemoSpeed(v)}>
                      {v}
                    </button>
                  ))}
                  <span>km/h</span>
                </div>
              ) : (
                <div className="my-speed">
                  <b>{hud.speed.toFixed(1).replace('.', ',')}</b> km/h
                </div>
              )}
              <button
                className={`quit ${holding ? 'holding' : ''}`}
                onPointerDown={startHold}
                onPointerUp={stopHold}
                onPointerLeave={stopHold}
                onPointerCancel={stopHold}
                disabled={phase === 'ended'}
                aria-label="Maintenir appuyé pour abandonner"
              >
                <span>Maintenir · quitter</span>
              </button>
            </div>
          </footer>
        </>
      )}

      {flash && (
        <div key={flash.id} className={`flash f-${flash.kind}`}>
          <b>{flash.text}</b>
          {flash.sub && <span>{flash.sub}</span>}
        </div>
      )}

      {phase === 'resuming' && <div className="resume">Reprise… les zombies ont continué sans toi</div>}
      {playing && hud?.mapProblem && (
        <div className="resume map-problem">La carte ne s’affiche pas. Vérifie ta connexion, puis relance la page.</div>
      )}

      {(phase === 'gps' || phase === 'loading' || phase === 'error') && (
        <div className="boot">
          <div className={`boot-card ${phase === 'error' ? 'err' : ''}`}>
            {phase !== 'error' && <div className="scan" />}
            <p>{hud?.message ?? 'Recherche du GPS…'}</p>
            {phase === 'loading' && (
              <div className="bar">
                <i style={{ width: `${Math.round((hud?.progress ?? 0) * 100)}%` }} />
              </div>
            )}
            {phase === 'gps' && !demo && <small>Va dehors, à découvert. Garde l’écran allumé pendant toute la partie.</small>}
            {phase === 'error' && !demo && (
              <button className="boot-demo" onClick={onDemo}>
                Jouer en mode démo
              </button>
            )}
            <button onClick={onExit}>{phase === 'error' ? 'Retour' : 'Annuler'}</button>
          </div>
        </div>
      )}
    </div>
  );
}
