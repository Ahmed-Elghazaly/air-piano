#!/usr/bin/env bash
# Builds a fake-camera video for the optional end-to-end test "real hands on
# camera play real notes": two of MediaPipe's own sample photos (a V sign and
# a pointing finger) alternate every 0.6 s, so the middle finger "taps".
# Needs curl and ffmpeg. Usage: scripts/make-hand-video.sh [output.y4m]
set -euo pipefail
out="${1:-hands.y4m}"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
for f in victory pointing_up; do
  curl -sSfL -o "$work/$f.jpg" "https://storage.googleapis.com/mediapipe-assets/$f.jpg"
  ffmpeg -loglevel error -y -i "$work/$f.jpg" -vf "scale=-2:420,pad=640:480:(ow-iw)/2:(oh-ih)/2:color=0x202020" "$work/$f.png"
done
: > "$work/list.txt"
for _ in $(seq 1 10); do
  printf "file '%s'\nduration 0.6\nfile '%s'\nduration 0.6\n" "$work/victory.png" "$work/pointing_up.png" >> "$work/list.txt"
done
printf "file '%s'\n" "$work/victory.png" >> "$work/list.txt"
ffmpeg -loglevel error -y -f concat -safe 0 -i "$work/list.txt" -vf "fps=30,format=yuv420p" -t 12 "$out"
echo "Wrote $out"
