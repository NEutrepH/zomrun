import { DEFAULTS, GROUPS, PRESETS, fmtMult, multiplier, sanitize, type NumField, type Settings } from '../engine/settings';
import { fmtNum } from '../lib/format';
import { Stepper, Toggle, TopBar } from './kit';

interface Props {
  settings: Settings;
  setSettings: (s: Settings) => void;
  onBack: () => void;
}

function fmtField(f: NumField, v: number) {
  if (v === 0 && f.zero) return f.zero;
  return `${fmtNum(v)}${f.unit ? ` ${f.unit}` : ''}`;
}

export function SettingsScreen({ settings, setSettings, onBack }: Props) {
  const m = multiplier(settings);
  const set = (patch: Partial<Settings>) => setSettings(sanitize({ ...settings, ...patch }));
  const activePreset = PRESETS.find((p) => Object.entries(p.patch).every(([k, v]) => settings[k as keyof Settings] === v));

  return (
    <main className="screen settings">
      <TopBar title="Paramètres" onBack={onBack} right={<span className="tb-mult">{fmtMult(m.total)}</span>} />

      <section className="mult-panel">
        <div className="mp-total">
          <span>Multiplicateur de points</span>
          <b>{fmtMult(m.total)}</b>
        </div>
        <div className="mp-parts">
          <span>
            vitesse <b>{fmtMult(m.speed)}</b>
          </span>
          <span>
            nombre <b>{fmtMult(m.pressure)}</b>
          </span>
          <span>
            vies <b>{fmtMult(m.lives)}</b>
          </span>
          <span>
            morsure <b>{fmtMult(m.bite)}</b>
          </span>
        </div>
        <p className="mp-help">
          Chaque seconde de survie vaut ce multiplicateur. Il est proportionnel à la vitesse des zombies et monte avec le nombre de zombies, le rayon de
          capture… Les scores restent comparables d’une séance à l’autre.
        </p>
      </section>

      <div className="presets">
        {PRESETS.map((p) => {
          const pm = multiplier(sanitize({ ...settings, ...p.patch })).total;
          return (
            <button key={p.id} className={activePreset?.id === p.id ? 'on' : ''} onClick={() => set(p.patch)}>
              <b>{p.name}</b>
              <span>{p.tag}</span>
              <i>{fmtMult(pm)}</i>
            </button>
          );
        })}
      </div>

      {GROUPS.map((g) => (
        <section key={g.title} className="group">
          <h2>{g.title}</h2>
          {g.fields.map((f) => {
            if (f.kind === 'num' && f.when && !settings[f.when]) return null;
            return (
              <div key={f.key} className="field">
                <div className="field-label">
                  <span>{f.label}</span>
                  {f.help && <small>{f.help}</small>}
                </div>
                {f.kind === 'bool' ? (
                  <Toggle on={settings[f.key]} onChange={(v) => set({ [f.key]: v } as Partial<Settings>)} label={f.label} />
                ) : (
                  <Stepper
                    value={settings[f.key]}
                    min={f.min}
                    max={f.max}
                    step={f.step}
                    format={(v) => fmtField(f, v)}
                    onChange={(v) => set({ [f.key]: v } as Partial<Settings>)}
                  />
                )}
              </div>
            );
          })}
        </section>
      ))}

      <button className="reset" onClick={() => setSettings({ ...DEFAULTS })}>
        Remettre les réglages par défaut
      </button>
    </main>
  );
}
