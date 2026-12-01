#!/usr/bin/env bash
# check-unstable.sh: do the patches apply to valkey-io/valkey `unstable`, and
# does that tree cross-build for QNX?
#
#   scripts/check-unstable.sh [COMMIT]        apply the three patches, no build
#   BUILD=1 scripts/check-unstable.sh [COMMIT] also cross-build (SDP env sourced)
#
# COMMIT defaults to 5804dbf, the `unstable` commit of 2026-11-30 that was
# built and run on the QNX guest (evidence/vm/unstable/). The clone goes to
# $WORK/unstable-check; nothing from upstream is committed here.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WORK="${WORK:-/tmp/valkey-qnx-work}"
COMMIT="${1:-5804dbf}"
DIR="$WORK/unstable-check"
APPLY=(git -c core.autocrlf=false apply)

mkdir -p "$WORK"
if [ ! -d "$DIR/.git" ]; then git clone -q https://github.com/valkey-io/valkey "$DIR"; fi
git -C "$DIR" fetch -q origin
git -C "$DIR" checkout -q -f "$COMMIT"
git -C "$DIR" clean -fdxq
echo "unstable at $(git -C "$DIR" rev-parse HEAD)"

while read -r p; do
    case "$p" in '' | '#'*) continue ;; esac
    (cd "$DIR" && "${APPLY[@]}" --check -p1 "$ROOT/patches/$p") || { echo "DOES NOT APPLY: $p"; exit 1; }
    (cd "$DIR" && "${APPLY[@]}" -p1 "$ROOT/patches/$p")
    echo "applied $p"
done < "$ROOT/patches/series"
cmp -s "$ROOT/src/ae_qnx.c" "$DIR/src/ae_qnx.c" || { echo "src/ae_qnx.c differs from patch 0002"; exit 1; }

if [ "${BUILD:-0}" = 1 ]; then
    [ -n "${QNX_TARGET:-}" ] || { echo "QNX_TARGET is not set: source qnxsdp-env.sh first"; exit 1; }
    # shellcheck source=../build/qnx-toolchain.env
    . "$ROOT/build/qnx-toolchain.env"
    make -C "$DIR/src" -j"$(getconf _NPROCESSORS_ONLN)" \
        uname_S=QNX CC="$QNX_CC" CXX="$QNX_CXX" AR="$QNX_AR" RANLIB="$QNX_RANLIB" \
        MALLOC=libc BUILD_TLS=no USE_SYSTEMD=no OPTIMIZATION=-O2 \
        valkey-server valkey-cli valkey-benchmark > "$WORK/unstable-build.log" 2>&1 ||
        { tail -30 "$WORK/unstable-build.log"; exit 1; }
    echo "QNX build ok: $DIR/src/valkey-server"
    # The ae tests and guest tools build against this tree's src/ with
    #   make -f build/qnx.mk WORK=<dir whose `patched` is a symlink to $DIR>
fi
echo "unstable: patches apply"
