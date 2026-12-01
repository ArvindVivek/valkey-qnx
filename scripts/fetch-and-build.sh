#!/usr/bin/env bash
# fetch-and-build.sh: get the pinned Valkey release, patch it, build it.
#
#   scripts/fetch-and-build.sh fetch     download and verify the tarball
#   scripts/fetch-and-build.sh prepare   extract pristine/ and patched/ trees
#   scripts/fetch-and-build.sh host      build pristine/ for this machine
#   scripts/fetch-and-build.sh qnx       cross-build patched/ for QNX 8.0
#
# Everything happens under $WORK (default /tmp/valkey-qnx-work). The work
# dir must not contain spaces: upstream's src/Makefile links the Lua module
# by absolute path, unquoted, and the build breaks on a path with spaces.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WORK="${WORK:-/tmp/valkey-qnx-work}"
JOBS="${JOBS:-$(getconf _NPROCESSORS_ONLN 2>/dev/null || echo 4)}"

# Pinned upstream: valkey-io/valkey tag 9.2.1,
# commit d1a551720f5feb1a2ff5b9a7b5e22520ae77eeef.
VERSION=9.2.1
URL="https://github.com/valkey-io/valkey/archive/refs/tags/${VERSION}.tar.gz"
SHA256=fec5d34ac6f5c7f35cddcaae368734d8a789f1af2f7c29853e790f093d848d71
TARBALL="$WORK/dl/valkey-${VERSION}.tar.gz"

die() { echo "fetch-and-build: $*" >&2; exit 1; }

# Git for Windows sets core.autocrlf=true system-wide, and git apply then
# writes every file it touches with CRLF. Patched files must stay LF.
APPLY=(git -c core.autocrlf=false apply)

case "$WORK" in *" "*) die "WORK must not contain spaces: '$WORK'" ;; esac

sha256_of() {
    if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1" | cut -d' ' -f1
    else shasum -a 256 "$1" | cut -d' ' -f1; fi
}

do_fetch() {
    mkdir -p "$WORK/dl"
    if [ ! -f "$TARBALL" ]; then
        echo "fetching $URL"
        curl -fsSL -o "$TARBALL.part" "$URL"
        mv "$TARBALL.part" "$TARBALL"
    fi
    local got
    got="$(sha256_of "$TARBALL")"
    [ "$got" = "$SHA256" ] || die "sha256 mismatch for $TARBALL: got $got"
    echo "tarball ok: valkey $VERSION sha256 $SHA256"
}

# extract DIR: a fresh copy of the release at $WORK/DIR
extract() {
    local dir="$WORK/$1"
    rm -rf "${dir:?}"
    mkdir -p "$dir"
    tar -xzf "$TARBALL" -C "$dir" --strip-components=1
}

do_prepare() {
    do_fetch
    # pristine/ is reused across runs (a build never edits its sources);
    # FRESH=1 starts it over. patched/ is always rebuilt from the tarball,
    # because applying the patches to it is the check.
    if [ ! -d "$WORK/pristine/src" ] || [ "${FRESH:-0}" = 1 ]; then extract pristine; fi
    extract patched
    local p
    while read -r p; do
        case "$p" in ''|'#'*) continue ;; esac
        # The work dir is not a git repo, so git apply acts like patch(1),
        # but refuses fuzz and offsets: "applies" means applies exactly.
        (cd "$WORK/patched" && "${APPLY[@]}" --check -p1 "$ROOT/patches/$p") ||
            die "patch does not apply cleanly: $p"
        (cd "$WORK/patched" && "${APPLY[@]}" -p1 "$ROOT/patches/$p")
        echo "applied $p"
    done < "$ROOT/patches/series"
    cmp -s "$ROOT/src/ae_qnx.c" "$WORK/patched/src/ae_qnx.c" ||
        die "patches/0002 is stale: its ae_qnx.c differs from src/ae_qnx.c (see patches/README.md)"
    echo "patched tree ready: $WORK/patched"
}

do_host() {
    [ -d "$WORK/pristine/src" ] || do_prepare
    # BUILD_TLS=no keeps the host build free of an OpenSSL dependency.
    # One make, in src/. The top-level Makefile forwards each goal with its
    # own "cd src && make", and with -j three of those run at once and race
    # on the shared deps/ build (seen on Linux: jemalloc/jemalloc.h missing).
    make -C "$WORK/pristine/src" -j"$JOBS" BUILD_TLS=no valkey-server valkey-cli valkey-benchmark > "$WORK/host-build.log" 2>&1 ||
        { tail -30 "$WORK/host-build.log"; die "host build failed (log: $WORK/host-build.log)"; }
    [ -x "$WORK/pristine/src/valkey-server" ] || die "host build produced no valkey-server"
    echo "host build ok: $WORK/pristine/src/valkey-server"
}

do_qnx() {
    [ -n "${QNX_TARGET:-}" ] || die "QNX_TARGET is not set: source qnxsdp-env.sh from the SDP 8.0 install first"
    # Always from a fresh patched/ tree: an old one may hold objects built
    # from earlier patches or for the other QNX_ARCH (seen 2026-11-30).
    do_prepare
    # shellcheck source=../build/qnx-toolchain.env
    . "$ROOT/build/qnx-toolchain.env"
    # In src/, like the host build: one make, so no race on deps/.
    make -C "$WORK/patched/src" -j"$JOBS" \
        uname_S=QNX CC="$QNX_CC" CXX="$QNX_CXX" AR="$QNX_AR" RANLIB="$QNX_RANLIB" \
        MALLOC=libc BUILD_TLS=no USE_SYSTEMD=no OPTIMIZATION=-O2 \
        valkey-server valkey-cli valkey-benchmark > "$WORK/qnx-build.log" 2>&1 ||
        { tail -40 "$WORK/qnx-build.log"; die "QNX build failed (log: $WORK/qnx-build.log)"; }
    mkdir -p "$WORK/out/qnx-$QNX_ARCH"
    cp "$WORK/patched/src/valkey-server" "$WORK/patched/src/valkey-cli" "$WORK/patched/src/valkey-benchmark" \
        "$WORK/out/qnx-$QNX_ARCH/"
    echo "QNX build ok: $WORK/out/qnx-$QNX_ARCH"
}

# The two baselines, both on upstream's select() backend (patches 0000 and
# 0001 only, so ae_qnx.c is absent):
#   valkey-server-select   stock FD_SETSIZE (256); test T4 expects it to
#                          fail at startup with the default maxclients
#   valkey-server-sel4096  -DFD_SETSIZE=4096, the "SEL" side of the A/B runs
do_qnx_baseline() {
    do_fetch
    [ -n "${QNX_TARGET:-}" ] || die "QNX_TARGET is not set: source qnxsdp-env.sh from the SDP 8.0 install first"
    # shellcheck source=../build/qnx-toolchain.env
    . "$ROOT/build/qnx-toolchain.env"
    mkdir -p "$WORK/out/qnx-$QNX_ARCH"
    local name extra p
    for name in select sel4096; do
        extract "base-$name"
        for p in 0000-ae-file-event-unit-tests.patch 0001-qnx-build-support.patch; do
            (cd "$WORK/base-$name" && "${APPLY[@]}" -p1 "$ROOT/patches/$p") || die "patch does not apply: $p"
        done
        extra=""
        [ "$name" = sel4096 ] && extra="-DFD_SETSIZE=4096"
        make -C "$WORK/base-$name" -j"$JOBS" \
            uname_S=QNX CC="$QNX_CC" CXX="$QNX_CXX" AR="$QNX_AR" RANLIB="$QNX_RANLIB" \
            MALLOC=libc BUILD_TLS=no USE_SYSTEMD=no OPTIMIZATION=-O2 CFLAGS="$extra" \
            valkey-server > "$WORK/qnx-base-$name.log" 2>&1 ||
            { tail -40 "$WORK/qnx-base-$name.log"; die "baseline build failed: $name"; }
        cp "$WORK/base-$name/src/valkey-server" "$WORK/out/qnx-$QNX_ARCH/valkey-server-$name"
        echo "baseline ok: $WORK/out/qnx-$QNX_ARCH/valkey-server-$name"
    done
}

case "${1:-}" in
    fetch) do_fetch ;;
    prepare) do_prepare ;;
    host) do_host ;;
    qnx) do_qnx ;;
    qnx-baseline) do_qnx_baseline ;;
    *) echo "usage: $0 fetch|prepare|host|qnx|qnx-baseline" >&2; exit 2 ;;
esac
