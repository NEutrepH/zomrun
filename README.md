# ZomRun

Une invasion de zombies sur la vraie carte autour de toi. Les zombies (rouges) suivent les rues jusqu'à toi (bleu), à 5 km/h par défaut. Le but : tenir le plus longtemps possible sans te faire mordre.

Web app pour téléphone (à installer sur l'écran d'accueil), en français. Carte et rues : OpenStreetMap via OpenFreeMap, sans clé.

## Règles

- 10 zombies au départ, entre 150 et 350 m, puis 1 de plus chaque minute, à un endroit tiré au hasard autour de toi.
- Une horde toutes les 5 minutes, d'une seule direction, annoncée à la voix (4 zombies, puis 1 de plus à chaque horde).
- Les zombies savent toujours où tu es et prennent le plus court chemin par les rues. Dans les derniers mètres (places, parcs, trottoirs), ils foncent droit sur toi.
- Morsure : un zombie à moins de 3 m pendant 1 s. 1 vaccin = 2 vies. Après une morsure, 8 s de répit et le zombie reste sur place à mâcher.
- Caisses de ravitaillement (ambre) : passe à moins de 10 m pour les points.
- Score : chaque seconde de survie vaut le multiplicateur (×1 avec les réglages par défaut). Le multiplicateur est proportionnel à la vitesse des zombies (×2 à 10 km/h), et monte avec leur nombre, le rayon de capture, moins de vaccins… Les scores restent comparables entre les séances.
- Pas de pause : écran verrouillé ou autre appli, les zombies continuent (la partie rattrape le temps au retour).
- Plus de 25 km/h pendant 20 s (vélo, bus…) : partie annulée.
- Tout se règle dans Paramètres, avec trois préréglages (Balade, Normal, Cauchemar).

Mode démo : on touche la carte là où on veut aller, le coureur y va par les rues (trajet en pointillés bleus), sans GPS ni classement. Toucher son propre point pour s'arrêter. Sur ordinateur, flèches ou ZQSD marchent aussi. `?x=4` dans l'adresse accélère le temps en démo (tests).

## Développement

```bash
npm install
npm run dev        # http://localhost:5290
npm test           # moteur : rues, zombies, score
npm run build
```

- Équilibrage sur de vraies rues (réseau requis) : `BALANCE=1 BALANCE_OUT=/tmp/zomrun-balance.txt npx vitest run tests/balance.test.ts`. Construit le réseau autour du Vrijthof (Maastricht) et fait courir un coureur simulé qui fuit les zombies.
- Voix : `bash tools/make_voices.sh` (synthèse macOS, voix Thomas, passée en « radio » avec ffmpeg) → `public/audio/`.
- Icônes : `python3 tools/make_icons.py` → `public/icons/`.

## Comment ça marche

- `src/engine/tiles.ts` télécharge les tuiles vectorielles OpenFreeMap (zoom 14) et garde les voies praticables à pied.
- `src/engine/noding.ts` recolle le réseau : les tuiles sont simplifiées et perdent les points communs de beaucoup de carrefours (une rue qui s'arrête « sur » une autre, deux rues qui se croisent sans sommet partagé). Les ponts et tunnels ne sont pas collés aux rues qu'ils croisent.
- `src/engine/graph.ts` assemble les tuiles en un réseau en mètres et calcule, deux fois par seconde, la distance à pied de chaque carrefour jusqu'au joueur (Dijkstra). Chaque zombie suit simplement cette carte des distances.
- `src/engine/game.ts` : apparitions, hordes, caisses, morsures, score, contrôle de vitesse.
- `src/session.ts` : GPS lissé (filtre de Kalman), boucle d'affichage, sons, reprise après une pause.
- `src/map/` : style de carte de nuit et calque des zombies.

## Classement entre amis

Firestore (Firebase), lu et écrit par l'API REST. Le projet se configure dans `src/config.ts` (identifiant du projet et clé web, qui n'est pas un secret) ; les règles sont dans `firestore.rules` : lecture pour tous, ajout d'un score seulement, ni modification ni suppression. Tant que `src/config.ts` est vide, l'appli marche avec l'historique du téléphone.

## Mise en ligne

GitHub Pages : `npm run deploy` (tests, construction, `dist/` poussé sur la branche `gh-pages`).
