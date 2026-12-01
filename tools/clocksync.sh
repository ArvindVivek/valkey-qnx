#!/usr/bin/env bash
# clocksync.sh: make the QNX guest's clock agree with this machine's.
#
# The upstream Tcl suite computes absolute expiry times (GETEX PXAT, MSETEX
# PXAT) on the test client and checks the server's PTTL against them. With the
# server on another machine the two clocks must agree to a few milliseconds.
# QEMU's guest clock was 93 ms behind (evidence/vm/clock-offset.txt), and it
# keeps drifting by a few milliseconds in 20 minutes (evidence/vm/clock-sync.txt).
#
# Method, as NTP does it: ask the guest's clock over TCP, between two readings
# of this machine's clock, and keep the sample with the shortest round trip
# (0.1 ms through QEMU's port forward). The guest side is `guest-clock serve
# PORT`, a tiny time server, so the Valkey server under test sees no extra
# client. Then step the guest's CLOCK_REALTIME by the difference plus LEAD_MS
# with `guest-clock step` over ssh, and measure again. (An earlier version read
# the clock through an ssh command: the process start on the guest sits inside
# that round trip and biased the result by about 9 ms.)
#
#   tools/clocksync.sh [LEAD_MS]      one correction; prints before and after
#   env: GUEST_PORT (ssh, 2303), CLOCK_PORT (6380, forwarded by QEMU), GUEST_DIR, GUEST_KEY
# `guest-clock` is built by `make qnx-tests` and is in the bundle; start the
# time server on the guest first: `cd /data/qnx-x86_64 && ./guest-clock serve 6380 &`.
set -u
LEAD_MS="${1:-2}"
PORT="${GUEST_PORT:-2303}"
CPORT="${CLOCK_PORT:-6380}"
DIR="${GUEST_DIR:-/data/qnx-x86_64}"
KEY="${GUEST_KEY:-$HOME/.ssh/id_ed25519}"
SSH=(ssh -n -q -p "$PORT" -i "$KEY" -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o LogLevel=ERROR root@127.0.0.1)

measure() { # prints "offset_ms rtt_ms": guest minus host midpoint, best of 200
    python3 - "$CPORT" <<'PY'
import socket, sys, time
s = socket.create_connection(("127.0.0.1", int(sys.argv[1])), timeout=5)
s.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
best = None
for _ in range(200):
    t0 = time.time_ns(); s.sendall(b"x"); buf = b""
    while not buf.endswith(b"\n"): buf += s.recv(64)
    t1 = time.time_ns()
    guest = float(buf)
    mid = (t0 + t1) / 2e6
    rtt = (t1 - t0) / 1e6
    if best is None or rtt < best[1]: best = (guest - mid, rtt)
print(f"{best[0]:.3f} {best[1]:.3f}")
PY
}

read -r off rtt < <(measure) || { echo "no time server on port $CPORT"; exit 1; }
echo "before: guest minus host = $off ms (best round trip $rtt ms)"
for _ in 1 2; do
    step=$(python3 -c "print(f'{-($off) + $LEAD_MS:.3f}')")
    "${SSH[@]}" "$DIR/guest-clock step $step"
    read -r off rtt < <(measure)
    echo "after step $step ms: guest minus host = $off ms (best round trip $rtt ms)"
done
