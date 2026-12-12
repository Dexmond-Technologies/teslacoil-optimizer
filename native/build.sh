#!/bin/sh
# Build libcoil_evo.so against the Krittr flight archive already produced on this host.
# Unsets CMAKE_CXX_COMPILER_LAUNCHER so a stale ccache setting cannot be inherited.
# This is not the Debian GCC 14.2.0 gate build.
set -eu
ROOT=$(CDPATH= cd -- "$(dirname "$0")/.." && pwd)
KRITTR="/home/r/Documents/Dexmond Technologies/Krittr-cpp/cpp"
# The evo_run archive is not built -fPIC, so it cannot be linked into a shared object.
# This archive is the same flight sources built with CMAKE_POSITION_INDEPENDENT_CODE=ON.
FLIGHT="/tmp/krittr-flight-pic/libkrittr_flight.a"
OUT="$ROOT/native/build"
mkdir -p "$OUT"
unset CMAKE_CXX_COMPILER_LAUNCHER
g++ -std=c++20 -O2 \
  -march=x86-64 -msse2 -mfpmath=sse -mno-fma -ffp-contract=off \
  -fno-fast-math -fno-unsafe-math-optimizations -fno-associative-math \
  -fno-reciprocal-math -fno-finite-math-only -fsigned-zeros -ftrapping-math \
  -fno-math-errno -fexcess-precision=standard \
  -Wall -Wextra -Wpedantic -pedantic-errors \
  -Wconversion -Wsign-conversion -Wdouble-promotion -Wfloat-equal \
  -Wshadow -Wundef -Wcast-align -Wformat=2 -Werror \
  -fPIC -shared \
  -I "$KRITTR/evo/include" \
  -I "$KRITTR/flight/include" \
  -I "$KRITTR/share/include" \
  -o "$OUT/libcoil_evo.so" \
  "$ROOT/native/coil_evo.cpp" \
  "$FLIGHT"
echo "built $OUT/libcoil_evo.so"
