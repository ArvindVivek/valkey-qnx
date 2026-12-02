#!/usr/bin/env bash
# run-ports-recipe.sh: run the qnx-ports recipe in qnx-ports/valkey for real.
#
# Lays out a workspace the way qnx-ports expects it,
#
#   $PORTS_WORK/build-files   clone of qnx-ports/build-files, plus our
#                             ports/valkey (recipe, patches 0001 and 0002)
#   $PORTS_WORK/valkey        upstream Valkey 9.2.1, unpatched
#   $PORTS_WORK/stage         install root (so the SDP is not touched)
#
# and runs `make -C build-files/ports/valkey install` for both variants.
# Needs qnxsdp-env.sh sourced. Output: file(1) of every installed binary.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WORK="${WORK:-/tmp/valkey-qnx-work}"
PORTS_WORK="${PORTS_WORK:-$WORK/ports}"
JOBS="${JOBS:-$(getconf _NPROCESSORS_ONLN 2>/dev/null || echo 4)}"
[ -n "${QNX_TARGET:-}" ] || { echo "source qnxsdp-env.sh first" >&2; exit 1; }

WORK="$WORK" bash "$ROOT/scripts/fetch-and-build.sh" fetch
mkdir -p "$PORTS_WORK"
cd "$PORTS_WORK"
[ -d build-files ] || git clone -q --depth 1 https://github.com/qnx-ports/build-files.git
echo "build-files at $(git -C build-files rev-parse --short HEAD)"
rm -rf valkey stage build-files/ports/valkey
mkdir -p valkey stage
tar -xzf "$WORK/dl/valkey-9.2.1.tar.gz" -C valkey --strip-components=1
cp -r "$ROOT/qnx-ports/valkey" build-files/ports/valkey
mkdir -p build-files/ports/valkey/patches
cp "$ROOT"/patches/0001-*.patch "$ROOT"/patches/0002-*.patch build-files/ports/valkey/patches/

make -C build-files/ports/valkey install -j"$JOBS" \
    INSTALL_ROOT_nto="$PORTS_WORK/stage" USE_INSTALL_ROOT=true

echo "== installed"
(cd stage && find . -type f | sort | while read -r f; do printf '%s: %s\n' "$f" "$(file -b "$f" | sed 's/, BuildID.*//')"; done)
