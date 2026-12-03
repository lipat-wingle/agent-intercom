#!/usr/bin/env bash
# Builds the Linux binaries inside a manylinux_2_28 container, whose glibc is the oldest that VS Code
# supports on Linux. Run it from the repository root. Needs the output of prepare-build.mjs.
set -euo pipefail

yum install -y pulseaudio-libs-devel pkgconf-pkg-config xz make
if ! command -v cmake >/dev/null; then
  /opt/python/cp312-cp312/bin/pip install cmake
  export PATH="/opt/python/cp312-cp312/bin:$PATH"
fi

scripts=$(cd "$(dirname "$0")" && pwd)
"$scripts/build-ffmpeg.sh"
"$scripts/build-whisper.sh" linux
