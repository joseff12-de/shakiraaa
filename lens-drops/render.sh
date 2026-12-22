#!/bin/sh
# render.sh [frame]: the whole take to out/lens-drops.mp4, or one PNG proof (frames 0-143).
# STUDY_CONTROL=1 makes the two large beads optically inert, for comparison.
set -eu
cd "$(dirname "$0")"
mkdir -p out
${CXX:-c++} -std=c++20 -O3 -ffp-contract=fast -fno-math-errno -pthread shot.cpp -o out/shot
name=lens-drops${STUDY_CONTROL:+-control}
raw="ffmpeg -hide_banner -loglevel error -y -f rawvideo -pix_fmt rgb24 -s 1280x720 -framerate 24 -i pipe:0"
if [ $# -gt 0 ]; then
  out/shot 1280 720 "$1" 1 | $raw -frames:v 1 "out/$name-$1.png"
else
  out/shot 1280 720 0 144 | $raw -vf scale=out_color_matrix=bt709:out_range=tv,format=yuv420p \
    -c:v libx264 -preset slow -crf 19 -colorspace bt709 -color_trc bt709 -color_primaries bt709 \
    -movflags +faststart "out/$name.mp4"
fi
