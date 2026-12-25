#!/usr/bin/env bash
# Turn finished ClipCaptions exports into web-ready showcase reels.
#   npm run showcase -- ~/Downloads/export1.mp4 ~/Downloads/export2.mp4
# Each input becomes public/showcase/<slug>.mp4 (720px wide, H.264, ~1-3 MB,
# faststart, audio kept for tap-to-unmute) and a poster from the 1s frame
# (public/showcase/<slug>.webp with cwebp installed, else .jpg). Prints the entries to paste into src/data/showcase.ts.
set -euo pipefail
command -v ffmpeg >/dev/null || { echo "ffmpeg is required (brew install ffmpeg)"; exit 1; }
out="$(cd "$(dirname "$0")/.." && pwd)/public/showcase"
mkdir -p "$out"
echo "Paste into src/data/showcase.ts → reels:"
for f in "$@"; do
  name="$(basename "${f%.*}")"
  slug="$(echo "$name" | tr '[:upper:]' '[:lower:]' | sed -E 's/[^a-z0-9]+/-/g; s/^-|-$//g')"
  ffmpeg -loglevel error -y -i "$f" -vf "scale=720:-2" -c:v libx264 -preset slow -crf 27 -pix_fmt yuv420p \
    -c:a aac -b:a 96k -movflags +faststart "$out/$slug.mp4"
  # Poster: a JPEG frame (every ffmpeg build can write one), converted to WebP when cwebp is installed.
  ffmpeg -loglevel error -y -ss 1 -i "$f" -frames:v 1 -vf "scale=540:-2" -q:v 3 "$out/$slug.jpg"
  poster="$slug.jpg"
  if command -v cwebp >/dev/null; then
    cwebp -quiet -q 78 "$out/$slug.jpg" -o "$out/$slug.webp" && rm "$out/$slug.jpg" && poster="$slug.webp"
  fi
  size=$(du -h "$out/$slug.mp4" | cut -f1)
  echo "  { src: '/showcase/$slug.mp4', poster: '/showcase/$poster', title: '$name', style: 'Classic', language: 'English' }, // $size"
done
