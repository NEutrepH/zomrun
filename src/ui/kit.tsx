import { useEffect, useRef, type ReactNode } from 'react';
import type { Outcome } from '../engine/game';

export const OUTCOME: Record<Outcome, { label: string; cls: string }> = {
  devore: { label: 'Dévoré', cls: 'o-dead' },
  extrait: { label: 'Extrait', cls: 'o-win' },
  abandon: { label: 'Abandon', cls: 'o-quit' },
  disqualifie: { label: 'Annulée', cls: 'o-dq' },
};

export function TopBar({ title, onBack, right }: { title: string; onBack: () => void; right?: ReactNode }) {
  return (
    <header className="topbar">
      <button className="back" onClick={onBack} aria-label="Retour">
        <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden>
          <path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      <h1>{title}</h1>
      <div className="topbar-right">{right}</div>
    </header>
  );
}

export function Toggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button className={`toggle ${on ? 'on' : ''}`} role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)}>
      <span className="knob" />
    </button>
  );
}

/** Bouton − valeur + ; maintenir appuyé fait défiler. */
export function Stepper({
  value,
  min,
  max,
  step,
  format,
  onChange,
}: {
  value: number;
  min: number;
  max: number;
  step: number;
  format: (v: number) => string;
  onChange: (v: number) => void;
}) {
  const timer = useRef<number>(0);
  const val = useRef(value);
  val.current = value;
  useEffect(() => () => clearInterval(timer.current), []);
  const clampRound = (v: number) => Math.min(max, Math.max(min, Math.round(v / step) * step));
  const press = (dir: number) => {
    onChange(clampRound(val.current + dir * step));
    clearInterval(timer.current);
    let n = 0;
    timer.current = window.setInterval(() => {
      n++;
      if (n < 4) return; // petite attente avant de défiler
      const next = clampRound(val.current + dir * step);
      if (next === val.current) return;
      val.current = next;
      onChange(next);
    }, 110);
  };
  const release = () => clearInterval(timer.current);
  return (
    <div className="stepper">
      <button
        aria-label="Moins"
        disabled={value <= min}
        onPointerDown={() => press(-1)}
        onPointerUp={release}
        onPointerLeave={release}
        onPointerCancel={release}
      >
        −
      </button>
      <output>{format(value)}</output>
      <button
        aria-label="Plus"
        disabled={value >= max}
        onPointerDown={() => press(1)}
        onPointerUp={release}
        onPointerLeave={release}
        onPointerCancel={release}
      >
        +
      </button>
    </div>
  );
}

/** Petit dessin de l'accueil : un point bleu, des points rouges qui convergent par les rues. */
export function Radar() {
  const streets = [
    'M100 100 L100 8',
    'M100 100 L178 54',
    'M100 100 L190 130',
    'M100 100 L132 192',
    'M100 100 L40 186',
    'M100 100 L12 112',
    'M100 100 L36 26',
  ];
  return (
    <svg className="radar" viewBox="0 0 200 200" aria-hidden>
      <circle cx="100" cy="100" r="92" className="ring" />
      <circle cx="100" cy="100" r="62" className="ring" />
      <circle cx="100" cy="100" r="32" className="ring" />
      {streets.map((d, i) => (
        <path key={i} d={d} className="street" />
      ))}
      {streets.map((d, i) => {
        const inward = d.replace(/M100 100 L(\d+) (\d+)/, 'M$1 $2 L100 100');
        const begin = `${-((i * 1.3) % 6)}s`;
        return (
          <circle key={`z${i}`} r="3.6" className="z">
            <animateMotion dur="6s" begin={begin} repeatCount="indefinite" path={inward} keyPoints="0;0.82" keyTimes="0;1" calcMode="linear" />
            <animate attributeName="opacity" dur="6s" begin={begin} repeatCount="indefinite" values="0;1;1;0" keyTimes="0;0.15;0.85;1" />
          </circle>
        );
      })}
      <circle cx="100" cy="100" r="9" className="me-pulse" />
      <circle cx="100" cy="100" r="5.5" className="me" />
    </svg>
  );
}
