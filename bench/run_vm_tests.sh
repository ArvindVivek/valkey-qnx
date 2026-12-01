#!/bin/sh
# run_vm_tests.sh: the on-target checks, run on the QNX 8.0 VM from the
# unpacked bundle (make bundle). POSIX sh for the QNX ksh.
#
#   D3   ionotify_probe        kernel facts the design depends on
#   T3   ae_conformance        the ae suite against the real ae_qnx.c
#   T2   ae_file_events        patches/0000's gtest file (gtest_lite runner)
#   T5   ld_fixed17_test       patch 0001's exact "%.17Lf" against vectors made on the host
#   T4   valkey-server-select  stock backend fails at default maxclients,
#                              starts at maxclients 127
#   S    valkey-server         patched build: multiplexing_api:qnx, SET/GET
#   M1   max idle clients held, per backend
#   D4   BGSAVE with fork, then with forkless saves
#
# Everything lands in ./evidence/, with one PASS/FAIL line per check in
# ./evidence/summary.txt. T1 (the upstream Tcl suite) runs from the host;
# see docs/windows-runbook.md.
set -u

HERE=$(cd "$(dirname "$0")" && pwd)
EV=$HERE/evidence
PORT=${PORT:-6390}
CLI=$HERE/valkey-cli
mkdir -p "$EV"
: >"$EV/summary.txt"
pass() { echo "PASS $1" | tee -a "$EV/summary.txt"; }
fail() { echo "FAIL $1" | tee -a "$EV/summary.txt"; }
cli() { "$CLI" -p "$PORT" "$@" 2>/dev/null | tr -d '\r'; }
nap() { sleep "$1" 2>/dev/null || sleep 1; }
info_field() { cli INFO "$1" | awk -F: -v k="$2" '$1 == k { print $2 }'; }

# io-sock (the QNX network stack) can deadlock under sustained loopback load
# on a multi-vCPU guest when TCP timers migrate between CPUs; this setting
# avoids it (evidence/vm/hang/README.md). It is not persistent across boots.
sysctl net.inet.tcp.per_cpu_timers=0 >/dev/null 2>&1 || echo "# note: could not set net.inet.tcp.per_cpu_timers=0"

ulimit -n 4200 2>/dev/null
{
    date
    uname -a
    echo "open files: $(ulimit -n)"
    # io-sock caps sockets system-wide, and the cap follows the guest's RAM
    # (7408 at 2 GB, 9456 at 4 GB; it cannot be raised at run time). M1
    # holds client and server ends on one guest: 3900 clients need 7800.
    echo "kern.ipc.maxsockets: $(sysctl -n kern.ipc.maxsockets 2>/dev/null || echo unknown)"
    pidin info 2>/dev/null | head -1
} >"$EV/env.txt"

# start_server LOG BINARY ARGS...: returns 0 once PING answers.
start_server() {
    log=$1
    shift
    "$@" --port "$PORT" --protected-mode no >"$log" 2>&1 &
    SPID=$!
    i=0
    while [ $i -lt 50 ]; do
        [ "$(cli PING)" = PONG ] && return 0
        kill -0 "$SPID" 2>/dev/null || return 1
        nap 0.1
        i=$((i + 1))
    done
    return 1
}
stop_server() {
    cli SHUTDOWN NOSAVE >/dev/null
    wait "$SPID" 2>/dev/null
}

echo "== D3 probe"
if "$HERE/ionotify_probe" >"$EV/probe.txt" 2>&1; then pass "D3 probe ran ($(grep -c '^P[0-9]' "$EV/probe.txt") observations)"
else fail "D3 probe (see evidence/probe.txt)"; fi

echo "== T3 ae conformance"
"$HERE/ae_conformance" 1000 >"$EV/conformance.txt" 2>&1
rc=$?
counts=$(grep -E '^# [0-9]+/[0-9]+ passed' "$EV/conformance.txt" | tail -1)
if [ $rc -eq 0 ]; then pass "T3 conformance $counts"; else fail "T3 conformance $counts"; fi

echo "== T2 gtest file"
"$HERE/ae_file_events" >"$EV/gtest.txt" 2>&1
rc=$?
counts=$(grep '^# gtest_lite' "$EV/gtest.txt" | tail -1)
if [ $rc -eq 0 ]; then pass "T2 test_ae_file_events $counts"; else fail "T2 test_ae_file_events $counts"; fi

echo "== T5 exact long double formatting (patch 0001)"
if [ -x "$HERE/ld_fixed17_test" ] && [ -f "$HERE/ld_vectors.txt" ]; then
    "$HERE/ld_fixed17_test" check "$HERE/ld_vectors.txt" >"$EV/ld_fixed17.txt" 2>&1
    rc=$?
    line=$(grep '^ld_fixed17 vectors' "$EV/ld_fixed17.txt" | tail -1)
    if [ $rc -eq 0 ]; then pass "T5 $line"; else fail "T5 $line"; fi
else
    fail "T5 ld_fixed17_test or ld_vectors.txt missing from the bundle"
fi

echo "== T4 stock select backend"
if start_server "$EV/t4-default.log" "$HERE/valkey-server-select" --save ''; then
    stop_server
    fail "T4 stock server started at default maxclients (expected a startup failure)"
else
    wait "$SPID" 2>/dev/null
    if grep -q "Failed creating the event loop" "$EV/t4-default.log"; then
        pass "T4 stock server refuses to start: $(grep -m1 'Failed creating the event loop' "$EV/t4-default.log" | cut -c1-120)"
    else
        fail "T4 stock server failed for another reason (see evidence/t4-default.log)"
    fi
fi
if start_server "$EV/t4-127.log" "$HERE/valkey-server-select" --save '' --maxclients 127; then
    pass "T4 stock server starts with maxclients 127 ($(info_field server multiplexing_api))"
    stop_server
else
    fail "T4 stock server at maxclients 127"
fi
# The boundary: 128 + 128 = 256 = FD_SETSIZE must fail again.
if start_server "$EV/t4-128.log" "$HERE/valkey-server-select" --save '' --maxclients 128; then
    stop_server
    fail "T4 stock server started with maxclients 128 (expected the same startup failure)"
else
    wait "$SPID" 2>/dev/null
    if grep -q "Failed creating the event loop" "$EV/t4-128.log"; then pass "T4 stock server refuses to start with maxclients 128"
    else fail "T4 stock server at maxclients 128 failed for another reason (see evidence/t4-128.log)"; fi
fi

echo "== S patched server"
if start_server "$EV/server.log" "$HERE/valkey-server" --save ''; then
    api=$(info_field server multiplexing_api)
    s=$(cli SET qnx:hello world)
    g=$(cli GET qnx:hello)
    mc=$(cli CONFIG GET maxclients | tail -1)
    echo "multiplexing_api:$api SET:$s GET:$g maxclients:$mc" >"$EV/smoke.txt"
    if [ "$api" = qnx ] && [ "$s" = OK ] && [ "$g" = world ]; then pass "S patched server: $(cat "$EV/smoke.txt")"
    else fail "S patched server: $(cat "$EV/smoke.txt")"; fi
    stop_server
else
    fail "S patched server did not start (see evidence/server.log)"
fi

echo "== M1 idle clients held"
# hold BINARY MAXCLIENTS N...: how many clients the server reports at each N.
hold() {
    bin=$1
    mcl=$2
    shift 2
    start_server "$EV/m1-server.log" "$bin" --save '' --maxclients "$mcl" || { echo "no start"; return; }
    for n in "$@"; do
        "$HERE/idlehold" 127.0.0.1 "$PORT" "$n" 30 >"$EV/m1-idlehold.log" 2>&1 &
        hp=$!
        i=0
        while ! grep -q '^held' "$EV/m1-idlehold.log" 2>/dev/null && [ $i -lt 600 ]; do nap 0.1; i=$((i + 1)); done
        c=$(info_field clients connected_clients)
        echo "$(basename "$bin") maxclients=$mcl asked=$n connected=$((c - 1)) ping=$(cli PING)"
        kill "$hp" 2>/dev/null
        wait "$hp" 2>/dev/null
        nap 1
    done
    stop_server
}
{
    hold "$HERE/valkey-server-select" 127 100 126 200
    hold "$HERE/valkey-server-sel4096" 3900 1000 3000 3800
    hold "$HERE/valkey-server" 4000 224 225 1000 3000 3900
} | tee "$EV/m1.txt"
if grep -q 'valkey-server maxclients=4000 asked=3900 connected=3900 ping=PONG' "$EV/m1.txt"; then
    pass "M1 patched server holds 3900 idle clients and still answers"
else
    fail "M1 patched server at 3900 idle clients (see evidence/m1.txt)"
fi

echo "== D4 BGSAVE"
mkdir -p "$EV/d4"
# bgsave_check LABEL ARGS...: one BGSAVE, then its status.
bgsave_check() {
    label=$1
    shift
    if ! start_server "$EV/d4/$label.log" "$HERE/valkey-server" --save '' --dir "$EV/d4" "$@"; then
        fail "D4 $label: server did not start"
        return
    fi
    cli DEBUG POPULATE 100000 >/dev/null
    cli SET qnx:bgsave "$label" >/dev/null
    # A value long enough for lzf_compress(), whose 512 KB hash table on
    # the stack killed the save before the main thread got an 8 MB stack.
    cli SET qnx:compressible aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa >/dev/null
    cli BGSAVE >/dev/null
    i=0
    while [ "$(info_field persistence rdb_bgsave_in_progress)" = 1 ] && [ $i -lt 300 ]; do nap 0.1; i=$((i + 1)); done
    st=$(info_field persistence rdb_last_bgsave_status)
    if [ "$st" = ok ]; then pass "D4 $label: BGSAVE ok"; else fail "D4 $label: BGSAVE status '$st' (see evidence/d4/$label.log)"; fi
    # A foreground SAVE runs the same compression on the server's own stack.
    sv=$(cli SAVE)
    if [ "$sv" = OK ] && [ "$(cli PING)" = PONG ]; then pass "D4 $label: SAVE ok, server still answers"
    else fail "D4 $label: SAVE said '$sv' (see evidence/d4/$label.log)"; fi
    stop_server
}
bgsave_check fork --enable-debug-command yes
bgsave_check forkless --enable-debug-command yes --forkless-infrastructure-enabled yes --forkless-policy prefer-forkless

echo
echo "== summary"
cat "$EV/summary.txt"
grep -q '^FAIL' "$EV/summary.txt" && exit 1
exit 0
