// Sons de la partie : voix enregistrées (dossier public/audio) et effets synthétisés à la volée
// (grognements, cœur, morsure, corne de horde, caisse). Les graves sont doublés d'harmoniques pour
// rester audibles sur un haut-parleur de téléphone.

export const VOICE_TEXT = {
  start: 'L’invasion a commencé. Bon courage.',
  'horde-nord': 'Une horde arrive par le nord !',
  'horde-est': 'Une horde arrive par l’est !',
  'horde-sud': 'Une horde arrive par le sud !',
  'horde-ouest': 'Une horde arrive par l’ouest !',
  mordu: 'Tu as été mordu ! Vaccin injecté. Cours !',
  'mordu-dernier': 'Tu as été mordu ! C’était ton dernier vaccin. Cours !',
  devore: 'Tu as été dévoré.',
  extrait: 'Extraction réussie. Tu as survécu.',
  caisse: 'Ravitaillement largué près de toi.',
  cinq: 'Plus que cinq minutes.',
  une: 'Plus qu’une minute. Tiens bon !',
  vitesse: 'Vitesse anormale. Ralentis, ou ta partie sera annulée.',
  annule: 'Partie annulée. Trop rapide pour un humain.',
  abandon: 'Tu abandonnes. Eux, jamais.',
  gps: 'Signal GPS perdu.',
} as const;

export type VoiceId = keyof typeof VOICE_TEXT;

type AudioCtor = typeof AudioContext;

function distortion(k: number) {
  const n = 1024;
  const c = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / n - 1;
    c[i] = ((1 + k) * x) / (1 + k * Math.abs(x));
  }
  return c;
}

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

export class Sound {
  voiceOn = true;
  alertOn = true;
  heartOn = true;

  private ctx: AudioContext | null = null;
  private out!: GainNode;
  private noise!: AudioBuffer;
  private curve = distortion(6);
  private voices = new Map<string, AudioBuffer>();
  private loading: Promise<void> | null = null;
  private queue: VoiceId[] = [];
  private speaking = false;
  private lastGrowl = 0;
  private nextBeat = 0;

  /** À appeler pendant un toucher : iOS ne joue aucun son avant. */
  unlock(ignoreSilent: boolean) {
    try {
      const nav = navigator as Navigator & { audioSession?: { type: string } };
      // « ambient » : se mélange à la musique, suit le bouton silencieux ; « playback » : passe outre.
      if (nav.audioSession) nav.audioSession.type = ignoreSilent ? 'playback' : 'ambient';
    } catch {
      /* navigateur sans Audio Session API */
    }
    if (!this.ctx) {
      const AC: AudioCtor = window.AudioContext ?? (window as unknown as { webkitAudioContext: AudioCtor }).webkitAudioContext;
      const ctx = new AC();
      this.ctx = ctx;
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.knee.value = 10;
      comp.ratio.value = 6;
      comp.attack.value = 0.003;
      comp.release.value = 0.25;
      this.out = ctx.createGain();
      this.out.gain.value = 0.9;
      this.out.connect(comp).connect(ctx.destination);
      const len = ctx.sampleRate * 2;
      this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state !== 'running') void this.ctx.resume();
    // un son vide joué dans le geste finit de débloquer les vieux iOS
    const b = this.ctx.createBufferSource();
    b.buffer = this.ctx.createBuffer(1, 1, 22050);
    b.connect(this.ctx.destination);
    b.start();
  }

  loadVoices(): Promise<void> {
    if (!this.ctx) return Promise.resolve();
    this.loading ??= (async () => {
      const ctx = this.ctx!;
      await Promise.all(
        (Object.keys(VOICE_TEXT) as VoiceId[]).map(async (id) => {
          try {
            const res = await fetch(`./audio/${id}.m4a`);
            if (!res.ok) return;
            const buf = await ctx.decodeAudioData(await res.arrayBuffer());
            this.voices.set(id, buf);
          } catch {
            /* la voix de secours du téléphone prendra le relais */
          }
        }),
      );
    })();
    return this.loading;
  }

  /** Après une interruption (appel, autre appli), le contexte audio peut être suspendu. */
  resume() {
    if (this.ctx && this.ctx.state !== 'running') void this.ctx.resume();
  }

  say(id: VoiceId) {
    if (!this.voiceOn) return;
    this.queue.push(id);
    if (!this.speaking) this.nextVoice();
  }

  private nextVoice() {
    const id = this.queue.shift();
    if (!id) {
      this.speaking = false;
      return;
    }
    this.speaking = true;
    const ctx = this.ctx;
    const buf = this.voices.get(id);
    if (ctx && buf) {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const g = ctx.createGain();
      g.gain.value = 1.1;
      src.connect(g).connect(this.out);
      src.onended = () => setTimeout(() => this.nextVoice(), 150);
      src.start();
      return;
    }
    // secours : synthèse vocale du téléphone
    try {
      const u = new SpeechSynthesisUtterance(VOICE_TEXT[id]);
      u.lang = 'fr-FR';
      u.rate = 1.05;
      u.onend = () => this.nextVoice();
      u.onerror = () => this.nextVoice();
      speechSynthesis.speak(u);
    } catch {
      this.nextVoice();
    }
  }

  // --- effets ---------------------------------------------------------------------------------

  private noiseSrc(at: number, dur: number) {
    const s = this.ctx!.createBufferSource();
    s.buffer = this.noise;
    s.loop = true;
    s.start(at, Math.random() * 1.5);
    s.stop(at + dur);
    return s;
  }

  private panner(pan: number) {
    const p = this.ctx!.createStereoPanner();
    p.pan.value = clamp(pan, -1, 1);
    p.connect(this.out);
    return p;
  }

  /** Grognement de zombie. `pan` : -1 à gauche, 1 à droite. */
  growl(pan = 0, intensity = 1, force = false) {
    const c = this.ctx;
    if (!c || (!this.alertOn && !force)) return;
    const t = c.currentTime;
    if (!force && t - this.lastGrowl < 1.2) return;
    this.lastGrowl = t;
    const dur = 0.9 + Math.random() * 0.5;
    const f0 = 70 + Math.random() * 25;
    const osc = c.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(f0 * 1.25, t);
    osc.frequency.exponentialRampToValueAtTime(f0, t + 0.25);
    osc.frequency.exponentialRampToValueAtTime(f0 * 0.78, t + dur);
    const lfo = c.createOscillator();
    lfo.frequency.value = 7 + Math.random() * 6;
    const lfoG = c.createGain();
    lfoG.gain.value = f0 * 0.1;
    lfo.connect(lfoG).connect(osc.frequency);
    // rugosité : modulation d'amplitude rapide
    const am = c.createGain();
    am.gain.value = 0.65;
    const amL = c.createOscillator();
    amL.frequency.value = 26 + Math.random() * 12;
    const amG = c.createGain();
    amG.gain.value = 0.35;
    amL.connect(amG).connect(am.gain);
    const shaper = c.createWaveShaper();
    shaper.curve = this.curve;
    const f1 = c.createBiquadFilter();
    f1.type = 'bandpass';
    f1.frequency.value = 420 + Math.random() * 180;
    f1.Q.value = 2.5;
    const f2 = c.createBiquadFilter();
    f2.type = 'bandpass';
    f2.frequency.value = 1000 + Math.random() * 300;
    f2.Q.value = 4;
    const env = c.createGain();
    const peak = 0.9 * intensity;
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(peak, t + 0.1);
    env.gain.setValueAtTime(peak, t + dur * 0.55);
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    const nz = this.noiseSrc(t, dur);
    const nzG = c.createGain();
    nzG.gain.value = 0.22;
    osc.connect(am).connect(shaper);
    nz.connect(nzG).connect(shaper);
    shaper.connect(f1);
    shaper.connect(f2);
    f1.connect(env);
    f2.connect(env);
    env.connect(this.panner(pan));
    for (const o of [osc, lfo, amL]) {
      o.start(t);
      o.stop(t + dur + 0.05);
    }
  }

  private thump(at: number, gain: number) {
    const c = this.ctx!;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(gain, at + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, at + 0.17);
    g.connect(this.out);
    for (const [f, k] of [
      [110, 1],
      [220, 0.45],
    ] as const) {
      const o = c.createOscillator();
      o.frequency.setValueAtTime(f, at);
      o.frequency.exponentialRampToValueAtTime(f / 2, at + 0.12);
      const og = c.createGain();
      og.gain.value = k;
      o.connect(og).connect(g);
      o.start(at);
      o.stop(at + 0.2);
    }
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 500;
    const ng = c.createGain();
    ng.gain.value = 0.25;
    this.noiseSrc(at, 0.06).connect(lp).connect(ng).connect(g);
  }

  /** Battements de cœur, de plus en plus rapides quand un zombie approche (appelé à chaque image). */
  heartbeat(nearest: number, alertDist: number) {
    const c = this.ctx;
    if (!c || !this.heartOn || !(nearest < alertDist)) return;
    const t = c.currentTime;
    if (t < this.nextBeat) return;
    const k = clamp((alertDist - nearest) / Math.max(1, alertDist - 5), 0, 1);
    const interval = 1.0 - 0.66 * k;
    const g = 0.45 + 0.45 * k;
    this.thump(t, g);
    this.thump(t + 0.16, g * 0.7);
    this.nextBeat = t + interval;
  }

  bite() {
    const c = this.ctx;
    if (!c) return;
    const t = c.currentTime;
    // craquements
    let at = t;
    for (let i = 0; i < 5; i++) {
      const bp = c.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1800 + Math.random() * 1600;
      bp.Q.value = 1.2;
      const g = c.createGain();
      const d = 0.025 + Math.random() * 0.03;
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(0.9, at + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, at + d);
      this.noiseSrc(at, d + 0.01).connect(bp).connect(g).connect(this.out);
      at += 0.045 + Math.random() * 0.06;
    }
    // déchirure
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(3500, t);
    lp.frequency.exponentialRampToValueAtTime(400, t + 0.5);
    const tg = c.createGain();
    tg.gain.setValueAtTime(0.0001, t);
    tg.gain.exponentialRampToValueAtTime(0.6, t + 0.05);
    tg.gain.exponentialRampToValueAtTime(0.0001, t + 0.55);
    this.noiseSrc(t, 0.6).connect(lp).connect(tg).connect(this.out);
    this.thump(t, 1);
    this.growl(0, 1.2, true);
  }

  death() {
    const c = this.ctx;
    if (!c) return;
    const t = c.currentTime;
    this.bite();
    const o = c.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(160, t + 0.3);
    o.frequency.exponentialRampToValueAtTime(38, t + 3);
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(1500, t + 0.3);
    lp.frequency.exponentialRampToValueAtTime(180, t + 3);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t + 0.3);
    g.gain.exponentialRampToValueAtTime(0.5, t + 0.8);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 3.2);
    o.connect(lp).connect(g).connect(this.out);
    o.start(t + 0.3);
    o.stop(t + 3.3);
    setTimeout(() => this.growl(-0.4, 1, true), 700);
    setTimeout(() => this.growl(0.5, 0.9, true), 1300);
  }

  /** Corne grave à l'arrivée d'une horde. */
  horn(pan = 0) {
    const c = this.ctx;
    if (!c) return;
    const t = c.currentTime;
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 2;
    lp.frequency.setValueAtTime(200, t);
    lp.frequency.exponentialRampToValueAtTime(1500, t + 0.35);
    lp.frequency.exponentialRampToValueAtTime(600, t + 2.2);
    const shaper = c.createWaveShaper();
    shaper.curve = this.curve;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.55, t + 0.25);
    g.gain.setValueAtTime(0.55, t + 1.6);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 2.6);
    for (const f of [55, 55.7, 110.4, 165]) {
      const o = c.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = f;
      o.connect(shaper);
      o.start(t);
      o.stop(t + 2.7);
    }
    shaper.connect(lp).connect(g).connect(this.panner(pan * 0.6));
  }

  loot() {
    const c = this.ctx;
    if (!c) return;
    const t = c.currentTime;
    [784, 988, 1175, 1568].forEach((f, i) => {
      const at = t + i * 0.065;
      const o = c.createOscillator();
      o.type = 'triangle';
      o.frequency.value = f;
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(0.35, at + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, at + 0.3);
      o.connect(g).connect(this.out);
      o.start(at);
      o.stop(at + 0.32);
    });
  }

  /** Bip radio (caisse larguée). */
  blip() {
    const c = this.ctx;
    if (!c) return;
    const t = c.currentTime;
    [1200, 1600].forEach((f, i) => {
      const at = t + i * 0.11;
      const o = c.createOscillator();
      o.type = 'square';
      o.frequency.value = f;
      const bp = c.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1400;
      bp.Q.value = 1;
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(0.25, at + 0.005);
      g.gain.setValueAtTime(0.25, at + 0.07);
      g.gain.exponentialRampToValueAtTime(0.0001, at + 0.09);
      o.connect(bp).connect(g).connect(this.out);
      o.start(at);
      o.stop(at + 0.1);
    });
  }
}

export const sound = new Sound();
