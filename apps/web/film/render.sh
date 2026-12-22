#!/usr/bin/env bash
# Renders the hero film in each language and writes the web versions to public/site/film/.
# Usage: film/render.sh [en fr lt]   (needs ffmpeg; HyperFrames is fetched by npx)
set -euo pipefail
cd "$(dirname "$0")"
out=../public/site/film
mkdir -p "$out" .render
for l in "${@:-en}"; do
  npx --yes hyperframes@0.10.59 render --quality=high --fps=30 --workers=3 --variables="{\"lang\":\"$l\"}" --output=".render/$l.mp4"
  ffmpeg -v error -y -i ".render/$l.mp4" -an -vf scale=864:1080:flags=lanczos -c:v libx264 -preset slow -crf 25 -pix_fmt yuv420p -movflags +faststart "$out/$l.mp4"
  ffmpeg -v error -y -ss 1.3 -i ".render/$l.mp4" -frames:v 1 -vf scale=864:1080:flags=lanczos -c:v libwebp -quality 82 "$out/$l.webp"
done
