#!/usr/bin/env bash
# Builds the pinned FFmpeg into `bin/`. Run after prepare-build.mjs. On Windows, run it in an MSYS2
# UCRT64 shell.
set -euo pipefail

root=$(cd "$(dirname "$0")/.." && pwd)
build="$root/.build"
mkdir -p "$root/bin" "$build/ffmpeg-build"

args=()
while IFS= read -r line; do
  args+=("$line")
done <"$build/ffmpeg-configure-args"

# The copy below takes every `ffmpeg*` in the prefix, so remove what an earlier build installed.
rm -rf "$build/ffmpeg-install"
cd "$build/ffmpeg-build"
"$build/src/ffmpeg/configure" --prefix="$build/ffmpeg-install" "${args[@]}"
make -j"$(getconf _NPROCESSORS_ONLN)"
make install-progs

cp "$build"/ffmpeg-install/bin/ffmpeg* "$root/bin/"
