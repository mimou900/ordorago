#!/usr/bin/env bash
# Renders the hero film in each language and writes the web versions to public/site/film/.
# Usage: film/render.sh [en fr lt]   (needs ffmpeg; HyperFrames is fetched by npx)
set -euo pipefail
cd "$(dirname "$0")"
out=../public/site/film
mkdir -p "$out" .render
for l in "${@:-en}"; do
  npx --yes hyperframes@0.10.59 render --quality=high --fps=30 --workers=3 --variables="{\"lang\":\"$l\"}" --output=".render/$l.mp4"
  ffmpeg -v error -y -i ".render/$l.mp4" -an -c:v libx264 -preset slow -crf 23 -pix_fmt yuv420p -movflags +faststart "$out/$l.mp4"
  # Lighter copies for the browsers that play them (see FORMATS in HeroFilm.tsx)
  ffmpeg -v error -y -i ".render/$l.mp4" -an -c:v libsvtav1 -preset 4 -crf 44 -pix_fmt yuv420p10le -movflags +faststart "$out/$l.av1.mp4"
  ffmpeg -v error -y -i ".render/$l.mp4" -an -c:v libx265 -preset medium -crf 28 -pix_fmt yuv420p -tag:v hvc1 -movflags +faststart "$out/$l.hevc.mp4"
  ffmpeg -v error -y -ss 1.3 -i ".render/$l.mp4" -frames:v 1 -vf scale=864:-1 -c:v libwebp -quality 60 "$out/$l.webp"
done
