#!/usr/bin/env bash
# run-tests.sh: the host gate behind `make test`. Runs on macOS or Linux.
#
#  1. tarball      the pinned release downloads and matches its sha256
#  2. patches      every patch applies with no fuzz; 0002 matches src/ae_qnx.c
#  3. strict       our C files compile under -std=c11 -Wall -Wextra -Werror,
#                  ae_qnx.c against the qnxsim stand-in headers
#  4. host build   unpatched upstream builds on this machine
#  5. smoke        that build starts, answers PING/SET/GET, holds 200 idle
#                  clients from tools/idlehold, shuts down
#  6. conformance  the ae suite on the native backend (kqueue/epoll) and on
#                  ae_qnx.c over qnxsim, including 40 shared events
#  7. gtest file   patches/0000's tests, native and over qnxsim
#  8. probe        the day-1 probe builds and runs over qnxsim
#  9. bench        bench/run_ab.sh runs end to end here; run_vm_tests.sh parses
#
# qnxsim is a model of the QNX calls ae_qnx.c makes, not QNX. Passing here
# means the logic is right against that model; the VM decides the rest.
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export WORK="${WORK:-/tmp/valkey-qnx-work}"
BIN="$WORK/bin"
PORT="${SMOKE_PORT:-6479}"
CC="${CC:-cc}"
CXX="${CXX:-c++}"
STRICT=(-std=c11 -Wall -Wextra -Werror)
SIM=(-DQNXSIM -include "$ROOT/tests/qnxsim/qnxsim_prelude.h" -I "$ROOT/tests/qnxsim")

passed=0
failed=0
failures=()

step() { printf '\n== %s\n' "$1"; }
ok() { passed=$((passed + 1)); printf 'PASS %s\n' "$1"; }
bad() { failed=$((failed + 1)); failures+=("$1"); printf 'FAIL %s\n' "$1"; }

# tap_counts OUTPUT: the "N/M passed" line of a TAP run.
tap_counts() { grep -E '^# [0-9]+/[0-9]+ passed' <<<"$1" | tail -1 | cut -c3-; }

step "1. tarball"
if "$ROOT/scripts/fetch-and-build.sh" fetch; then ok "tarball sha256"; else bad "tarball sha256"; exit 1; fi

step "2. patches"
if "$ROOT/scripts/fetch-and-build.sh" prepare; then
    ok "$(grep -cvE '^(#|$)' "$ROOT/patches/series") patches apply cleanly to 9.2.1; 0002 matches src/ae_qnx.c"
else
    bad "patches"; exit 1
fi
P="$WORK/patched/src"
U="$WORK/pristine/src"
mkdir -p "$BIN"

step "3. strict compile"
strict_one() { # name, then compiler args
    local name="$1"; shift
    if "$CC" "${STRICT[@]}" -fsyntax-only "$@" 2>"$BIN/strict.log"; then ok "strict: $name"
    else cat "$BIN/strict.log"; bad "strict: $name"; fi
}
strict_one "src/ae_qnx.c (qnxsim headers)" "${SIM[@]}" -I "$P" "$ROOT/tests/ae_qnx_tu.c"
strict_one "src/ae_qnx.c -DAE_QNX_ANY_SERVER=1 (qnxsim headers)" "${SIM[@]}" -DAE_QNX_ANY_SERVER=1 -I "$P" "$ROOT/tests/ae_qnx_tu.c"
strict_one "tests/qnxsim/qnxsim.c" "${SIM[@]}" "$ROOT/tests/qnxsim/qnxsim.c"
strict_one "probes/ionotify_probe.c (qnxsim headers)" -D_DARWIN_C_SOURCE -D_GNU_SOURCE "${SIM[@]}" "$ROOT/probes/ionotify_probe.c"
strict_one "tests/ae_conformance.c" -D_DARWIN_C_SOURCE -D_GNU_SOURCE -I "$U" "$ROOT/tests/ae_conformance.c"
strict_one "tests/ae_deps_shim.c" "$ROOT/tests/ae_deps_shim.c"
if "$CC" "${STRICT[@]}" -O1 -o "$BIN/idlehold" "$ROOT/tools/idlehold.c" 2>"$BIN/strict.log"; then ok "strict: tools/idlehold.c"
else cat "$BIN/strict.log"; bad "strict: tools/idlehold.c"; fi
if "$CXX" -std=c++17 -Wall -Wextra -Werror -fsyntax-only -I "$ROOT/tests/gtest_lite" -I "$P" \
    "$P/unit/test_ae_file_events.cpp" 2>"$BIN/strict.log"; then ok "strict: patches/0000 test_ae_file_events.cpp"
else cat "$BIN/strict.log"; bad "strict: patches/0000 test_ae_file_events.cpp"; fi

step "4. host build of unpatched upstream"
if "$ROOT/scripts/fetch-and-build.sh" host; then ok "upstream 9.2.1 builds on $(uname -s)"; else bad "host build"; fi

step "5. smoke test"
if [ -x "$U/valkey-server" ]; then
    "$U/valkey-server" --port "$PORT" --save '' --appendonly no --daemonize no >"$BIN/smoke-server.log" 2>&1 &
    spid=$!
    for _ in $(seq 1 50); do "$U/valkey-cli" -p "$PORT" PING >/dev/null 2>&1 && break; sleep 0.1; done
    pong="$("$U/valkey-cli" -p "$PORT" PING 2>&1)"
    set_r="$("$U/valkey-cli" -p "$PORT" SET qnx:hello world 2>&1)"
    get_r="$("$U/valkey-cli" -p "$PORT" GET qnx:hello 2>&1)"
    api="$("$U/valkey-cli" -p "$PORT" INFO server 2>&1 | tr -d '\r' | grep '^multiplexing_api:' | cut -d: -f2)"
    # idlehold, the M2 tool: 200 idle clients come up and the server sees them.
    held=0
    if [ -x "$BIN/idlehold" ]; then
        "$BIN/idlehold" 127.0.0.1 "$PORT" 200 3 >"$BIN/idlehold.log" 2>&1 &
        hpid=$!
        for _ in $(seq 1 30); do grep -q '^held' "$BIN/idlehold.log" && break; sleep 0.1; done
        held="$("$U/valkey-cli" -p "$PORT" INFO clients 2>&1 | tr -d '\r' | grep '^connected_clients:' | cut -d: -f2)"
        kill "$hpid" 2>/dev/null
        wait "$hpid" 2>/dev/null
        echo "idlehold: $(cat "$BIN/idlehold.log"); connected_clients:$held"
        # 200 idle plus the valkey-cli asking.
        if [ "$held" = 201 ]; then ok "idlehold: 200 idle clients held"; else bad "idlehold"; fi
    fi
    "$U/valkey-cli" -p "$PORT" SHUTDOWN NOSAVE >/dev/null 2>&1
    wait "$spid" 2>/dev/null
    echo "PING -> $pong; SET -> $set_r; GET -> $get_r; multiplexing_api:$api"
    if [ "$pong" = PONG ] && [ "$set_r" = OK ] && [ "$get_r" = world ]; then ok "smoke: PING/SET/GET/SHUTDOWN ($api)"
    else tail -20 "$BIN/smoke-server.log"; bad "smoke"; fi
else
    bad "smoke (no server binary)"
fi

# Objects for the ae test programs: ae.c and the four files it needs.
# Upstream code, so upstream's leniency: -w, no -Werror.
build_ae_objs() { # tag, src dir, extra flags...
    local tag="$1" src="$2"; shift 2
    local f
    for f in ae anet zmalloc monotonic serverassert; do
        "$CC" -std=c11 -O1 -w -D_DARWIN_C_SOURCE -D_GNU_SOURCE "$@" -I "$src" -c "$src/$f.c" -o "$BIN/$tag-$f.o" || return 1
    done
    "$CC" -std=c11 -O1 -c "$ROOT/tests/ae_deps_shim.c" -o "$BIN/$tag-shim.o" || return 1
    if [ "$tag" != native ]; then
        "$CC" -std=c11 -O1 "${SIM[@]}" -c "$ROOT/tests/qnxsim/qnxsim.c" -o "$BIN/$tag-qnxsim.o" || return 1
    fi
}
ae_objs() { ls "$BIN/$1"-*.o; }

step "6. ae conformance suite"
NPAIRS="${NPAIRS:-1000}"
build_ae_objs native "$U" && build_ae_objs sim "$P" -DHAVE_QNX_IONOTIFY "${SIM[@]}" || bad "build ae objects"
# shellcheck disable=SC2046
"$CC" -std=c11 -O1 -D_DARWIN_C_SOURCE -D_GNU_SOURCE -I "$U" -o "$BIN/conf-native" "$ROOT/tests/ae_conformance.c" \
    $(ae_objs native) -lpthread && out="$("$BIN/conf-native" "$NPAIRS")"
rc=$?
echo "$out" | grep -E '^(not ok|# )'
if [ $rc -eq 0 ]; then ok "conformance native: $(tap_counts "$out")"; else bad "conformance native"; fi

# shellcheck disable=SC2046
"$CC" -std=c11 -O1 -D_DARWIN_C_SOURCE -D_GNU_SOURCE "${SIM[@]}" -I "$P" -o "$BIN/conf-sim" "$ROOT/tests/ae_conformance.c" \
    $(ae_objs sim) -lpthread && out="$("$BIN/conf-sim" "$NPAIRS")"
rc=$?
echo "$out" | grep -E '^(not ok|# )'
if [ $rc -eq 0 ] && grep -q '^# backend: qnx' <<<"$out"; then ok "conformance ae_qnx over qnxsim: $(tap_counts "$out")"
else bad "conformance ae_qnx over qnxsim"; fi

# The fallback build, for a system where probe P11 shows that bound events
# do not work: every event registered with _NTO_REGEVENT_ALLOW_ANY_SERVER.
ANY=(-DAE_QNX_ANY_SERVER=1)
build_ae_objs simany "$P" -DHAVE_QNX_IONOTIFY "${SIM[@]}" "${ANY[@]}" || bad "build ae objects (ALLOW_ANY_SERVER)"
# shellcheck disable=SC2046
"$CC" -std=c11 -O1 -D_DARWIN_C_SOURCE -D_GNU_SOURCE "${SIM[@]}" "${ANY[@]}" -I "$P" -o "$BIN/conf-simany" \
    "$ROOT/tests/ae_conformance.c" $(ae_objs simany) -lpthread && out="$("$BIN/conf-simany" "$NPAIRS")"
rc=$?
echo "$out" | grep -E '^(not ok|# )'
if [ $rc -eq 0 ] && grep -q '^# backend: qnx' <<<"$out"; then ok "conformance ae_qnx ALLOW_ANY_SERVER build over qnxsim: $(tap_counts "$out")"
else bad "conformance ae_qnx ALLOW_ANY_SERVER build over qnxsim"; fi

step "7. patches/0000 gtest file (gtest_lite runner)"
for tag in native sim; do
    src="$U"; [ $tag = sim ] && src="$P"
    # shellcheck disable=SC2046
    if "$CXX" -std=c++17 -O1 -I "$ROOT/tests/gtest_lite" -I "$src" -o "$BIN/gtl-$tag" \
        "$P/unit/test_ae_file_events.cpp" "$ROOT/tests/gtest_lite/main.cpp" $(ae_objs $tag) -lpthread; then
        out="$("$BIN/gtl-$tag")"; rc=$?
        echo "$out" | grep -E 'FAILED|^# '
        if [ $rc -eq 0 ]; then ok "test_ae_file_events.cpp $tag: $(grep '^# gtest_lite' <<<"$out" | cut -d: -f2-)"
        else bad "test_ae_file_events.cpp $tag"; fi
    else
        bad "build test_ae_file_events.cpp $tag"
    fi
done

step "7b. exact long double formatting (patch 0001, util.c)"
mkdir -p "$BIN/ld"
awk '/^#if defined\(__QNX__\) \|\| defined\(LD2STRING_EXACT_FIXED\)$/ && !done {on=1} on {print} on && /^#endif$/ {on=0; done=1}' "$P/util.c" >"$BIN/ld/ld_fixed17_gen.h"
if "$CC" -O2 -Wall -Wextra -I "$BIN/ld" -o "$BIN/ld/ld_fixed17_test" "$ROOT/tests/ld_fixed17_test.c" -lm 2>"$BIN/strict.log"; then
    out="$("$BIN/ld/ld_fixed17_test" 300000)"; rc=$?
    echo "$out"
    if [ $rc -eq 0 ]; then ok "ld2stringFixed17: $(sed 's/^ld_fixed17 against libc %.17Lf: //' <<<"$out")"; else bad "ld2stringFixed17 differs from libc"; fi
else
    cat "$BIN/strict.log"; bad "build ld_fixed17_test"
fi

step "8. day-1 probe over qnxsim"
if "$CC" "${STRICT[@]}" -D_DARWIN_C_SOURCE -D_GNU_SOURCE "${SIM[@]}" -o "$BIN/probe-sim" "$ROOT/probes/ionotify_probe.c" \
    "$ROOT/tests/qnxsim/qnxsim.c" -lpthread; then
    out="$("$BIN/probe-sim")"; rc=$?
    echo "$out" | sed 's/^/  SIM /'
    lines="$(grep -cE '^P[0-9]+[a-z]? ' <<<"$out")"
    if [ $rc -eq 0 ] && grep -q '^# done' <<<"$out"; then ok "probe ran over qnxsim: $lines observations"; else bad "probe"; fi
else
    bad "probe build"
fi

step "9. bench scripts (dry run on this host)"
# The VM scripts, run here against the host build on both sides of the A/B,
# so a broken script is found before the VM session, not during it.
AB="$WORK/ab-dry"
if [ -x "$U/valkey-benchmark" ] && [ -x "$BIN/idlehold" ]; then
    A="$U/valkey-server" B="$U/valkey-server" BENCH="$U/valkey-benchmark" CLI="$U/valkey-cli" \
        IDLEHOLD="$BIN/idlehold" REPS=1 IDLE="0 50" CLIENTS="1" PIPE="1" REQUESTS=2000 MAXCLIENTS=500 \
        PORT="$((PORT + 1))" OUT="$AB" sh "$ROOT/bench/run_ab.sh" >"$BIN/ab-dry.log" 2>&1
    rows="$(($(wc -l <"$AB/medians.csv") - 1))"
    ratios="$(tail -n +2 "$AB/ratios.csv" | grep -cE '^[0-9]+,[0-9]+,[0-9]+,[A-Z]+,[0-9]+\.[0-9]{2},[0-9]+\.[0-9]{2},')"
    # 2 backends x 2 idle counts x 1 client count x 1 pipeline x 2 tests
    # medians, and one numeric QNX/SEL ratio row per (idle, test): 4.
    if [ "$rows" -eq 8 ] && [ "$ratios" -eq 4 ]; then ok "bench/run_ab.sh dry run: $rows median rows, $ratios ratio rows"
    else tail -5 "$BIN/ab-dry.log"; bad "bench/run_ab.sh dry run ($rows median rows, $ratios ratio rows)"; fi
else
    bad "bench dry run (no valkey-benchmark or idlehold)"
fi
if sh -n "$ROOT/bench/run_vm_tests.sh" && sh -n "$ROOT/bench/count_fds.sh"; then ok "bench/run_vm_tests.sh and count_fds.sh parse"; else bad "bench/run_vm_tests.sh or count_fds.sh syntax"; fi

printf '\n== summary: %d passed, %d failed\n' "$passed" "$failed"
for f in "${failures[@]+"${failures[@]}"}"; do echo "  failed: $f"; done
[ "$failed" -eq 0 ]
