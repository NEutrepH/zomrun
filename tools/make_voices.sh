#!/usr/bin/env bash
# Voix de la partie : synthèse macOS (voix Thomas), passée en « radio d'urgence » avec ffmpeg.
# Usage : bash tools/make_voices.sh   → public/audio/*.m4a
set -euo pipefail
cd "$(dirname "$0")/.."
OUT=public/audio
TMP=$(mktemp -d)
mkdir -p "$OUT"
VOICE="${VOICE:-Thomas}"
while IFS='|' read -r id text; do
  [ -z "$id" ] && continue
  say -v "$VOICE" -r 168 -o "$TMP/$id.aiff" "$text"
  # bande radio, légère saturation, un peu d'écho, puis normalisation
  ffmpeg -loglevel error -y -i "$TMP/$id.aiff" -af "highpass=f=260,lowpass=f=3600,acompressor=threshold=-18dB:ratio=4:attack=5:release=80,aecho=0.8:0.5:45:0.18,volume=1.6,loudnorm=I=-15:TP=-1.5:LRA=7" -ac 1 -ar 44100 -c:a aac -b:a 64k "$OUT/$id.m4a"
done <<'LIST'
start|L'invasion a commencé. Bon courage.
horde-nord|Une horde arrive par le nord !
horde-est|Une horde arrive par l'est !
horde-sud|Une horde arrive par le sud !
horde-ouest|Une horde arrive par l'ouest !
mordu|Tu as été mordu ! Vaccin injecté. Cours !
mordu-dernier|Tu as été mordu ! C'était ton dernier vaccin. Cours !
devore|Tu as été dévoré.
extrait|Extraction réussie. Tu as survécu.
caisse|Ravitaillement largué près de toi.
cinq|Plus que cinq minutes.
une|Plus qu'une minute. Tiens bon !
vitesse|Vitesse anormale. Ralentis, ou ta partie sera annulée.
annule|Partie annulée. Trop rapide pour un humain.
abandon|Tu abandonnes. Eux, jamais.
gps|Signal GPS perdu.
LIST
rm -rf "$TMP"
ls -la "$OUT"
