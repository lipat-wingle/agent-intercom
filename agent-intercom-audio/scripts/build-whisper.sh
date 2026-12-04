#!/usr/bin/env bash
# Builds the pinned whisper.cpp into `bin/` with every CPU backend variant, so that it picks the
# instruction set of the user's CPU at run time (design decision 12). Run after prepare-build.mjs.
#
# Usage: build-whisper.sh <win32|darwin|linux>
set -euo pipefail

os=${1:?Usage: build-whisper.sh <win32|darwin|linux>}
root=$(cd "$(dirname "$0")/.." && pwd)
build="$root/.build"
mkdir -p "$root/bin"
cd "$root"

args=(
  -S .build/src/whisper.cpp
  -B .build/whisper-build
  -DCMAKE_BUILD_TYPE=Release
  -DBUILD_SHARED_LIBS=ON
  -DGGML_BACKEND_DL=ON
  -DGGML_CPU_ALL_VARIANTS=ON
  -DGGML_NATIVE=OFF
  # CPU only, and no runtime that the host may lack.
  -DGGML_OPENMP=OFF
  -DGGML_METAL=OFF
  -DGGML_BLAS=OFF
  -DGGML_ACCELERATE=OFF
  -DGGML_CCACHE=OFF
  -DWHISPER_BUILD_EXAMPLES=ON
  -DWHISPER_BUILD_TESTS=OFF
  -DWHISPER_BUILD_SERVER=OFF
  -DWHISPER_SDL2=OFF
  -DWHISPER_CURL=OFF
)
case "$os" in
  linux)
    # `whisper-cli` and its libraries sit in one directory and find each other there. The C++
    # runtime is linked in so that the binaries need only the glibc and libstdc++ that VS Code needs.
    args+=(
      '-DCMAKE_INSTALL_RPATH=$ORIGIN'
      -DCMAKE_BUILD_WITH_INSTALL_RPATH=ON
      -DCMAKE_PLATFORM_NO_VERSIONED_SONAME=ON
      '-DCMAKE_EXE_LINKER_FLAGS=-static-libstdc++ -static-libgcc'
      '-DCMAKE_SHARED_LINKER_FLAGS=-static-libstdc++ -static-libgcc'
      '-DCMAKE_MODULE_LINKER_FLAGS=-static-libstdc++ -static-libgcc'
    )
    ;;
  darwin)
    args+=(
      '-DCMAKE_INSTALL_RPATH=@loader_path'
      -DCMAKE_BUILD_WITH_INSTALL_RPATH=ON
      -DCMAKE_PLATFORM_NO_VERSIONED_SONAME=ON
      -DCMAKE_OSX_DEPLOYMENT_TARGET=11.0
    )
    ;;
  win32)
    # Static C runtime, so that the binaries do not need the Visual C++ Redistributable.
    # CMP0091 makes CMake honor the runtime library setting, which whisper.cpp's old minimum
    # CMake version would otherwise leave to the default (the dynamic runtime).
    args+=(-DCMAKE_POLICY_DEFAULT_CMP0091=NEW -DCMAKE_MSVC_RUNTIME_LIBRARY=MultiThreaded)
    ;;
  *)
    echo "Unknown OS: $os" >&2
    exit 1
    ;;
esac

cmake "${args[@]}"
cmake --build .build/whisper-build --config Release --parallel "$(getconf _NPROCESSORS_ONLN)"
prefix="$build/whisper-install"
rm -rf "$prefix"
cmake --install .build/whisper-build --config Release --prefix "$prefix"

cp "$prefix"/bin/whisper-cli* "$root/bin/"
if [ "$os" = win32 ]; then
  cp "$prefix"/bin/whisper*.dll "$prefix"/bin/ggml*.dll "$root/bin/"
else
  # whisper.cpp's and ggml's shared libraries, including the CPU backend variants that whisper-cli
  # loads from its own directory. `cp -L` follows symbolic links.
  find "$prefix" \( -name 'libwhisper*' -o -name 'libggml*' \) \( -name '*.so' -o -name '*.dylib' \) \
    \( -type f -o -type l \) -exec cp -L {} "$root/bin/" \;
fi
