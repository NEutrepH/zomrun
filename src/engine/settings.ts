// Paramètres d'une partie, préréglages, et multiplicateur de points qui équilibre les séances.

export interface Settings {
  durationMin: number; // 0 = illimitée
  zombieSpeed: number; // km/h
  startZombies: number;
  spawnMin: number; // m
  spawnMax: number; // m
  reinforceEvery: number; // s, 0 = aucun renfort
  reinforceCount: number;
  wavesOn: boolean;
  waveEvery: number; // min
  waveSize: number;
  waveGrowth: number;
  waveSpeedUp: number; // km/h ajoutés à chaque horde
  recycleDist: number; // m, 0 = jamais
  maxZombies: number;
  vaccines: number;
  catchRadius: number; // m
  contactTime: number; // s
  invulnTime: number; // s
  maxSpeed: number; // km/h, 0 = pas de contrôle
  cratesOn: boolean;
  crateEvery: number; // s
  crateValue: number; // points de base
  crateLife: number; // s
  crateMax: number;
  alertDist: number; // m
  voiceOn: boolean;
  alertSoundOn: boolean;
  heartbeatOn: boolean;
  ignoreSilent: boolean;
  showPath: boolean;
  fps60: boolean;
}

export const DEFAULTS: Settings = {
  durationMin: 30,
  zombieSpeed: 5,
  startZombies: 10,
  spawnMin: 150,
  spawnMax: 350,
  reinforceEvery: 60,
  reinforceCount: 1,
  wavesOn: true,
  waveEvery: 5,
  waveSize: 4,
  waveGrowth: 1,
  waveSpeedUp: 0,
  recycleDist: 800,
  maxZombies: 80,
  vaccines: 1,
  catchRadius: 3,
  contactTime: 1,
  invulnTime: 8,
  maxSpeed: 25,
  cratesOn: true,
  crateEvery: 120,
  crateValue: 30,
  crateLife: 180,
  crateMax: 2,
  alertDist: 50,
  voiceOn: true,
  alertSoundOn: true,
  heartbeatOn: true,
  ignoreSilent: false,
  showPath: true,
  fps60: false,
};

export type NumKey = { [K in keyof Settings]: Settings[K] extends number ? K : never }[keyof Settings];
export type BoolKey = { [K in keyof Settings]: Settings[K] extends boolean ? K : never }[keyof Settings];

export interface NumField {
  kind: 'num';
  key: NumKey;
  label: string;
  min: number;
  max: number;
  step: number;
  unit?: string;
  help?: string;
  /** affiché à la place de la valeur quand elle vaut 0 */
  zero?: string;
  /** seulement si ce réglage oui/non est actif */
  when?: BoolKey;
}

export interface BoolField {
  kind: 'bool';
  key: BoolKey;
  label: string;
  help?: string;
}

export interface Group {
  title: string;
  fields: (NumField | BoolField)[];
}

export const GROUPS: Group[] = [
  {
    title: 'Partie',
    fields: [
      { kind: 'num', key: 'durationMin', label: 'Durée prévue', min: 0, max: 120, step: 5, unit: 'min', zero: 'Illimitée', help: 'À la fin, extraction : tu as survécu. Illimitée = jusqu’à la dernière morsure.' },
      { kind: 'num', key: 'vaccines', label: 'Vaccins', min: 0, max: 3, step: 1, help: 'Chaque vaccin encaisse une morsure. 1 vaccin = 2 vies.' },
    ],
  },
  {
    title: 'Zombies',
    fields: [
      { kind: 'num', key: 'zombieSpeed', label: 'Vitesse', min: 4, max: 16, step: 0.5, unit: 'km/h', help: 'Les points sont proportionnels à leur vitesse.' },
      { kind: 'num', key: 'startZombies', label: 'Au départ', min: 0, max: 40, step: 1 },
      { kind: 'num', key: 'spawnMin', label: 'Apparition à partir de', min: 60, max: 400, step: 10, unit: 'm' },
      { kind: 'num', key: 'spawnMax', label: 'Apparition jusqu’à', min: 100, max: 800, step: 10, unit: 'm' },
      { kind: 'num', key: 'reinforceEvery', label: 'Renfort toutes les', min: 0, max: 300, step: 10, unit: 's', zero: 'Jamais', help: 'Un zombie de plus, à un endroit tiré au hasard autour de toi.' },
      { kind: 'num', key: 'reinforceCount', label: 'Zombies par renfort', min: 1, max: 5, step: 1 },
      { kind: 'num', key: 'recycleDist', label: 'Semés au-delà de', min: 0, max: 2000, step: 100, unit: 'm', zero: 'Jamais', help: 'Un zombie trop loin derrière toi réapparaît autour de toi.' },
      { kind: 'num', key: 'maxZombies', label: 'Maximum en même temps', min: 10, max: 150, step: 5 },
    ],
  },
  {
    title: 'Hordes',
    fields: [
      { kind: 'bool', key: 'wavesOn', label: 'Hordes', help: 'Un groupe arrive d’une seule direction, annoncée à la voix.' },
      { kind: 'num', key: 'waveEvery', label: 'Toutes les', min: 2, max: 20, step: 1, unit: 'min', when: 'wavesOn' },
      { kind: 'num', key: 'waveSize', label: 'Taille de la 1re horde', min: 2, max: 20, step: 1, when: 'wavesOn' },
      { kind: 'num', key: 'waveGrowth', label: 'En plus à chaque horde', min: 0, max: 5, step: 1, when: 'wavesOn' },
      { kind: 'num', key: 'waveSpeedUp', label: 'Accélération par horde', min: 0, max: 2, step: 0.25, unit: 'km/h', zero: 'Aucune', when: 'wavesOn' },
    ],
  },
  {
    title: 'Morsure',
    fields: [
      { kind: 'num', key: 'catchRadius', label: 'Rayon de capture', min: 2, max: 10, step: 0.5, unit: 'm' },
      { kind: 'num', key: 'contactTime', label: 'Contact avant morsure', min: 0, max: 3, step: 0.25, unit: 's', zero: 'Immédiat', help: 'Évite les morsures dues à un saut du GPS.' },
      { kind: 'num', key: 'invulnTime', label: 'Répit après morsure', min: 2, max: 20, step: 1, unit: 's' },
      { kind: 'num', key: 'maxSpeed', label: 'Vitesse max autorisée', min: 0, max: 40, step: 1, unit: 'km/h', zero: 'Pas de contrôle', help: 'Au-delà pendant 20 s (vélo, bus…), partie annulée.' },
    ],
  },
  {
    title: 'Caisses',
    fields: [
      { kind: 'bool', key: 'cratesOn', label: 'Caisses de ravitaillement' },
      { kind: 'num', key: 'crateEvery', label: 'Une caisse toutes les', min: 30, max: 600, step: 30, unit: 's', when: 'cratesOn' },
      { kind: 'num', key: 'crateValue', label: 'Valeur', min: 5, max: 120, step: 5, unit: 'pts', help: 'Multipliée comme le reste.', when: 'cratesOn' },
      { kind: 'num', key: 'crateLife', label: 'Disparaît après', min: 60, max: 600, step: 30, unit: 's', when: 'cratesOn' },
      { kind: 'num', key: 'crateMax', label: 'En même temps', min: 1, max: 5, step: 1, when: 'cratesOn' },
    ],
  },
  {
    title: 'Son et affichage',
    fields: [
      { kind: 'bool', key: 'voiceOn', label: 'Voix', help: '« L’invasion a commencé », hordes, morsures…' },
      { kind: 'bool', key: 'alertSoundOn', label: 'Grognement quand un zombie approche' },
      { kind: 'num', key: 'alertDist', label: 'Alerte à', min: 20, max: 150, step: 5, unit: 'm', help: 'Distance à pied, par les rues.' },
      { kind: 'bool', key: 'heartbeatOn', label: 'Battements de cœur', help: 'De plus en plus rapides quand un zombie se rapproche.' },
      { kind: 'bool', key: 'ignoreSilent', label: 'Sons même en mode silencieux', help: 'Sur iPhone, coupe ta musique pendant la partie.' },
      { kind: 'bool', key: 'showPath', label: 'Chemin du zombie le plus proche' },
      { kind: 'bool', key: 'fps60', label: 'Carte fluide (60 i/s)', help: 'Plus joli, consomme plus de batterie.' },
    ],
  },
];

export const PRESETS: { id: string; name: string; tag: string; patch: Partial<Settings> }[] = [
  {
    id: 'balade',
    name: 'Balade',
    tag: 'pour reprendre',
    patch: { zombieSpeed: 4, startZombies: 6, reinforceEvery: 90, reinforceCount: 1, wavesOn: false, vaccines: 2, waveSpeedUp: 0 },
  },
  {
    id: 'normal',
    name: 'Normal',
    tag: 'la référence',
    patch: {
      zombieSpeed: DEFAULTS.zombieSpeed,
      startZombies: DEFAULTS.startZombies,
      reinforceEvery: DEFAULTS.reinforceEvery,
      reinforceCount: DEFAULTS.reinforceCount,
      wavesOn: DEFAULTS.wavesOn,
      waveEvery: DEFAULTS.waveEvery,
      waveSize: DEFAULTS.waveSize,
      waveGrowth: DEFAULTS.waveGrowth,
      waveSpeedUp: DEFAULTS.waveSpeedUp,
      vaccines: DEFAULTS.vaccines,
    },
  },
  {
    id: 'cauchemar',
    name: 'Cauchemar',
    tag: 'bonne chance',
    patch: { zombieSpeed: 7, startZombies: 15, reinforceEvery: 45, reinforceCount: 1, wavesOn: true, waveEvery: 4, waveSize: 6, waveGrowth: 2, waveSpeedUp: 0.25, vaccines: 0 },
  },
];

export function sanitize(raw: unknown): Settings {
  const s: Settings = { ...DEFAULTS };
  if (raw && typeof raw === 'object') {
    for (const k of Object.keys(DEFAULTS) as (keyof Settings)[]) {
      const v = (raw as Record<string, unknown>)[k];
      if (typeof v === typeof DEFAULTS[k]) (s as unknown as Record<string, unknown>)[k] = v;
    }
  }
  for (const g of GROUPS) {
    for (const f of g.fields) {
      if (f.kind === 'num') s[f.key] = Math.min(f.max, Math.max(f.min, s[f.key]));
    }
  }
  if (s.spawnMax < s.spawnMin + 50) s.spawnMax = s.spawnMin + 50;
  return s;
}

// --- Multiplicateur -------------------------------------------------------------------------
// Vitesse : strictement proportionnelle, par rapport à la vitesse par défaut (à 10 km/h, deux fois
// plus de points qu'à 5 km/h).
// Le reste est volontairement plus doux (racines), pour qu'un réglage extrême ne casse pas tout.

/** Zombies par minute qui arrivent en continu (renforts + hordes). */
function inflow(s: Settings) {
  const reinforce = s.reinforceEvery > 0 ? (s.reinforceCount * 60) / s.reinforceEvery : 0;
  const waves = s.wavesOn ? (s.waveSize + 2 * s.waveGrowth) / s.waveEvery : 0;
  return reinforce + waves;
}

const INFLOW_REF = inflow(DEFAULTS);
/** vitesse de référence du multiplicateur (×1) */
export const REF_SPEED = DEFAULTS.zombieSpeed;

export interface MultParts {
  speed: number;
  pressure: number;
  lives: number;
  bite: number;
  total: number;
}

export function multiplier(s: Settings, speedNow = s.zombieSpeed): MultParts {
  const speed = speedNow / REF_SPEED;
  const pressure = Math.sqrt(0.4 * (s.startZombies / DEFAULTS.startZombies) + 0.6 * (inflow(s) / INFLOW_REF));
  const lives = Math.sqrt(2 / (s.vaccines + 1));
  const bite =
    Math.pow(s.catchRadius / 3, 0.3) *
    Math.pow(1.5 / (s.contactTime + 0.5), 0.25) *
    Math.pow(8 / Math.max(1, s.invulnTime), 0.1) *
    (s.recycleDist > 0 ? 1 : 0.9);
  return { speed, pressure, lives, bite, total: speed * pressure * lives * bite };
}

export const fmtMult = (m: number) => '×' + m.toFixed(2).replace('.', ',');
