#!/usr/bin/env bash
# tcl-external.sh: Valkey's own Tcl suite in external-server mode (T1),
# against the QNX guest and against a Linux server on this host, with the
# same test selection on both sides.
#
#   scripts/tcl-external.sh qnx   [extra runtest options]
#   scripts/tcl-external.sh linux [extra runtest options]
#
# The test client is $WORK/pristine (the unpatched 9.2.1 tree `make test`
# builds); it runs here in both cases. Output: $OUT/t1-qnx.txt or
# $OUT/t1-linux.txt, and for QNX the server's own INFO lines in
# $OUT/t1-qnx-server.txt.
#
# Two helpers for the QNX side only, both explained in docs/windows-runbook.md:
# tools/clocksync.sh (server clock) and scripts/tcl-cli-proxy.sh (RDB dump).
#
# Left out on both sides (docs/windows-runbook.md section 5 says why):
#   --tags -slow    as upstream's external-server CI job does
#   --tags -ipv6    QEMU's user network forwards IPv4 only
#   tests/tcl-external-skip.txt   tests that assume the server shares the
#                                 test client's machine
#   --skipunit unit/qos           its admission tests tell clients apart by
#                                 source address (127.0.0.1 and 127.0.0.2);
#                                 through QEMU's NAT all come from 10.0.2.2
set -u

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WORK="${WORK:-/tmp/valkey-qnx-work}"
OUT="${OUT:-$WORK/t1}"
GUEST_SSH="${GUEST_SSH:-ssh -n -q -p 2303 -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null root@127.0.0.1}"
GUEST_DIR="${GUEST_DIR:-/data/qnx-x86_64}"
QNX_PORT="${QNX_PORT:-6379}"       # forwarded to the guest by QEMU
LINUX_PORT="${LINUX_PORT:-26381}"
which="${1:?qnx or linux}"
shift
mkdir -p "$OUT"
SERVER_FLAGS='--save "" --protected-mode no --daemonize yes --enable-protected-configs yes --enable-debug-command yes --enable-module-command yes'
SELECT=(--verbose --tags "-slow -ipv6" --skipfile "$ROOT/tests/tcl-external-skip.txt" --skipunit unit/qos)

# Each side gets its own copy of the test tree, so both can run at once.
rm -rf "$WORK/tcl-$which"
cp -r "$WORK/pristine" "$WORK/tcl-$which"
cd "$WORK/tcl-$which" || exit 1

if [ "$which" = qnx ]; then
    # "Dumping an RDB" writes a file with valkey-cli and reloads it in the
    #    server: both must see one filesystem, so those cli calls run on the
    #    guest (scripts/tcl-cli-proxy.sh).
    mv src/valkey-cli src/valkey-cli.real
    cp "$ROOT/scripts/tcl-cli-proxy.sh" src/valkey-cli
    chmod +x src/valkey-cli
    $GUEST_SSH "cd $GUEST_DIR && { ./valkey-cli -p 6379 shutdown nosave 2>/dev/null; sleep 1; ulimit -n 4200; \
        ./valkey-server --port 6379 --dir /data --logfile /data/t1-server.log $SERVER_FLAGS; sleep 1; \
        ./valkey-cli -p 6379 info server | grep -E '^(os|multiplexing_api|valkey_version|arch_bits):'; }" \
        | tr -d '\r' > "$OUT/t1-qnx-server.txt"
    cat "$OUT/t1-qnx-server.txt"
    # The suite computes absolute expiry times on this machine and the server
    # checks them on the guest, so the guest clock must stay within a few ms
    # of ours. It drifts by about 4 ms in 20 minutes, so a time server runs on
    # the guest (it needs the 6380 port forward) and tools/clocksync.sh
    # corrects the clock every 20 seconds while the suite runs
    # (evidence/vm/clock-sync.txt).
    $GUEST_SSH "cd $GUEST_DIR && { slay -f guest-clock 2>/dev/null; (nohup ./guest-clock serve 6380 >/dev/null 2>&1 &); sleep 1; }"
    "$ROOT/tools/clocksync.sh" 2 | tee "$OUT/clock-sync.txt"
    ( while sleep 20; do "$ROOT/tools/clocksync.sh" 2 | tail -1 | sed "s/^/$(date +%H:%M:%S) /"; done >> "$OUT/clock-sync.txt" 2>&1 ) &
    SYNCPID=$!
    # --baseport: the helper servers the suite starts must not collide
    # with a second run on this host.
    ./runtest --host 127.0.0.1 --port "$QNX_PORT" --baseport 41000 "${SELECT[@]}" "$@" > "$OUT/t1-qnx.txt" 2>&1
    echo "runtest rc=$?" >> "$OUT/t1-qnx.txt"
    kill "$SYNCPID" 2>/dev/null
    $GUEST_SSH "slay -f guest-clock" 2>/dev/null
    $GUEST_SSH "cd $GUEST_DIR && ./valkey-cli -p 6379 shutdown nosave" 2>/dev/null
else
    ./src/valkey-cli -p "$LINUX_PORT" shutdown nosave 2>/dev/null
    eval "./src/valkey-server --port $LINUX_PORT --dir $WORK/tcl-$which --logfile $OUT/t1-linux-server.log $SERVER_FLAGS"
    sleep 1
    ./runtest --host 127.0.0.1 --port "$LINUX_PORT" "${SELECT[@]}" "$@" > "$OUT/t1-linux.txt" 2>&1
    echo "runtest rc=$?" >> "$OUT/t1-linux.txt"
    ./src/valkey-cli -p "$LINUX_PORT" shutdown nosave
fi

count() { sed 's/\x1b\[[0-9;]*m//g' "$2" | grep -c "^\[$1\]"; }
f="$OUT/t1-$which.txt"
printf '%s  ok=%s err=%s exception=%s  %s\n' "$f" "$(count ok "$f")" "$(count err "$f")" \
    "$(count exception "$f")" "$(tail -1 "$f")"
