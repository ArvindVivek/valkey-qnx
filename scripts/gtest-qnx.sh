#!/usr/bin/env bash
# gtest-qnx.sh: cross-build upstream's own unit-test binary, valkey-unit-gtests,
# for QNX 8.0 x86_64 from the patched tree (task D6, evidence/vm/gtest/).
#
#   scripts/gtest-qnx.sh            build; the binary is printed at the end
#   scripts/gtest-qnx.sh run        also copy it to the guest (port 2303) and run it
#
# Needs the SDP environment sourced, GoogleTest sources in /usr/src/googletest
# (Ubuntu: apt install libgtest-dev libgmock-dev), and a prepared work dir:
# `make prepare` (WORK, default /tmp/valkey-qnx-work) makes $WORK/patched.
#
# Workarounds outside the patches, each because the build or link stopped
# without it (docs/build-plan.md, D6):
#   - GoogleTest and GoogleMock are built here with q++ (QNX has no package);
#   - CFLAGS "-D_QNX_SOURCE -include qnx_bzero.h": upstream's
#     test_bgiteration.cpp calls bzero, which QNX 8.0 does not declare;
#   - empty libdl.a and librt.a, because src/unit/Makefile links -lrt -ldl and
#     QNX has them in libc;
#   - -lsocket -lregex on the link line;
#   - -Wl,-z,stack-size=8388608, as the server itself needs.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WORK="${WORK:-/tmp/valkey-qnx-work}"
B="$WORK/gtest-qnx"
S=/usr/src/googletest
[ -n "${QNX_TARGET:-}" ] || { echo "source qnxsdp-env.sh first"; exit 1; }
[ -d "$WORK/patched/src" ] || { echo "no $WORK/patched: run 'make prepare' first"; exit 1; }
# shellcheck source=../build/qnx-toolchain.env
. "$ROOT/build/qnx-toolchain.env"

mkdir -p "$B/gt" "$B/stub"
if [ ! -f "$B/gt/libgmock.a" ]; then
    $QNX_CXX -std=c++17 -O1 -D_QNX_SOURCE -I$S/googletest/include -I$S/googletest -c $S/googletest/src/gtest-all.cc -o "$B/gt/gtest-all.o"
    $QNX_CXX -std=c++17 -O1 -D_QNX_SOURCE -I$S/googletest/include -I$S/googlemock/include -I$S/googlemock -c $S/googlemock/src/gmock-all.cc -o "$B/gt/gmock-all.o"
    $QNX_AR rcs "$B/gt/libgtest.a" "$B/gt/gtest-all.o"
    $QNX_AR rcs "$B/gt/libgmock.a" "$B/gt/gmock-all.o"
    $QNX_AR rcs "$B/stub/libdl.a"
    $QNX_AR rcs "$B/stub/librt.a"
    printf '#include <string.h>\n#ifndef bzero\n#define bzero(p, n) memset((p), 0, (n))\n#endif\n' > "$B/qnx_bzero.h"
fi

# A copy of the patched tree: the build leaves objects in it.
rm -rf "$B/tree"
cp -r "$WORK/patched" "$B/tree"
make -C "$B/tree/src" -j"$(getconf _NPROCESSORS_ONLN)" uname_S=QNX CC="$QNX_CC" CXX="$QNX_CXX" AR="$QNX_AR" \
    RANLIB="$QNX_RANLIB" SERVER_AR="$QNX_AR" MALLOC=libc BUILD_TLS=no USE_SYSTEMD=no OPTIMIZATION=-O2 \
    CFLAGS="-D_QNX_SOURCE -include $B/qnx_bzero.h" LDFLAGS="-L$B/stub -Wl,-z,stack-size=8388608" \
    GTEST_CFLAGS="-I$S/googletest/include -I$S/googlemock/include" \
    GTEST_LIBS="$B/gt/libgmock.a $B/gt/libgtest.a -lsocket -lregex" \
    valkey-unit-gtests > "$B/build.log" 2>&1 || { tail -30 "$B/build.log"; exit 1; }
BIN="$B/tree/src/unit/valkey-unit-gtests"
echo "built: $BIN"

if [ "${1:-}" = run ]; then
    SSHO=(-o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o LogLevel=ERROR -i "$HOME/.ssh/id_ed25519")
    scp -q "${SSHO[@]}" -P 2303 "$BIN" root@127.0.0.1:/data/
    ssh -n "${SSHO[@]}" -p 2303 root@127.0.0.1 'sysctl net.inet.tcp.per_cpu_timers=0 >/dev/null; cd /data && ./valkey-unit-gtests --gtest_color=no --gtest_filter=-CmdFlagsTest.* 2>&1 | grep -E "^\[==========\] [0-9]+ tests|^\[  PASSED|^\[  FAILED  \] [0-9]|^\[  SKIPPED \] [0-9]"'
    echo "(CmdFlagsTest is left out: it crashes the binary on pristine Linux too, evidence/vm/gtest/cmdflags-crash-linux.txt)"
fi
