import { useCallback, useEffect, useState } from 'react';
import type { GameResult } from './engine/game';
import type { Settings } from './engine/settings';
import { multiplier } from './engine/settings';
import { flushPending, sendGame } from './io/leaderboard';
import { sound } from './io/audio';
import { keepAwake } from './io/wakelock';
import type { LngLat } from './lib/geo';
import { addHistory, loadDemo, loadPseudo, loadSettings, saveDemo, savePseudo, saveSettings, summarize, type GameRecord } from './lib/storage';
import { GameOver } from './ui/GameOver';
import { GameScreen } from './ui/GameScreen';
import { History } from './ui/History';
import { Home } from './ui/Home';
import { Leaderboard } from './ui/Leaderboard';
import { SettingsScreen } from './ui/SettingsScreen';

export type Screen = 'home' | 'settings' | 'game' | 'over' | 'history' | 'board';

export interface Ended {
  record: GameRecord;
  origin: LngLat;
  sent: 'sent' | 'queued' | 'off' | 'demo' | 'pending';
}

export function App() {
  const [screen, setScreen] = useState<Screen>('home');
  const [settings, setSettingsState] = useState<Settings>(loadSettings);
  const [pseudo, setPseudoState] = useState(loadPseudo);
  const [demo, setDemoState] = useState(loadDemo);
  const [ended, setEnded] = useState<Ended | null>(null);
  const [run, setRun] = useState(0);

  useEffect(() => {
    void flushPending();
  }, []);

  const setSettings = useCallback((s: Settings) => {
    setSettingsState(s);
    saveSettings(s);
  }, []);
  const setPseudo = useCallback((p: string) => {
    setPseudoState(p);
    savePseudo(p);
  }, []);
  const setDemo = useCallback((d: boolean) => {
    setDemoState(d);
    saveDemo(d);
  }, []);

  /** Appelé dans le toucher du bouton : le son et l'écran allumé doivent être demandés dans un geste. */
  const start = useCallback(() => {
    sound.unlock(settings.ignoreSilent);
    keepAwake(true);
    setRun((n) => n + 1);
    setScreen('game');
  }, [settings.ignoreSilent]);

  const onEnd = useCallback(
    (r: GameResult, origin: LngLat, wasDemo: boolean) => {
      const record: GameRecord = {
        id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
        at: Date.now(),
        pseudo: pseudo || 'Survivant',
        demo: wasDemo,
        outcome: r.outcome,
        survived: r.survived,
        score: r.score,
        mult: r.mult,
        distance: r.distance,
        crates: r.crates,
        bites: r.bites,
        maxZombies: r.maxZombies,
        summary: summarize(settings),
        zombieSpeed: settings.zombieSpeed,
        track: r.track,
        biteSpots: r.biteSpots,
      };
      addHistory(record);
      const counts = !wasDemo && r.outcome !== 'disqualifie';
      setEnded({ record, origin, sent: counts ? 'pending' : 'demo' });
      setScreen('over');
      if (counts) {
        void sendGame(record).then((sent) => setEnded((e) => (e && e.record.id === record.id ? { ...e, sent } : e)));
      }
    },
    [pseudo, settings],
  );

  const mult = multiplier(settings).total;

  return (
    <div className="app">
      {screen === 'home' && (
        <Home
          settings={settings}
          mult={mult}
          pseudo={pseudo}
          setPseudo={setPseudo}
          demo={demo}
          setDemo={setDemo}
          onStart={start}
          go={setScreen}
        />
      )}
      {screen === 'settings' && <SettingsScreen settings={settings} setSettings={setSettings} onBack={() => setScreen('home')} />}
      {screen === 'game' && (
        <GameScreen
          key={run}
          settings={settings}
          demo={demo}
          onEnd={onEnd}
          onExit={() => setScreen('home')}
          onDemo={() => {
            setDemo(true);
            start();
          }}
        />
      )}
      {screen === 'over' && ended && <GameOver ended={ended} onAgain={start} go={setScreen} />}
      {screen === 'history' && <History onBack={() => setScreen('home')} />}
      {screen === 'board' && <Leaderboard pseudo={pseudo} onBack={() => setScreen('home')} />}
    </div>
  );
}
