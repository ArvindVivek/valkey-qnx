#!/usr/bin/env bash
# clocksync.sh: make the QNX server's clock agree with this machine's.
#
# The upstream Tcl suite computes absolute expiry times (GETEX PXAT, MSETEX
# PXAT) on the test client and checks the server's PTTL against them. With the
# server on another machine the two clocks must agree to a few milliseconds.
# QEMU's guest clock was 93 ms behind (evidence/vm/clock-offset.txt).
#
# Method, as NTP does it: ask the running server for TIME over its own TCP
# port, between two readings of this machine's clock, and keep the sample
# with the shortest round trip (the server answers at once, so the path is
# symmetric to within the round trip). Then step the guest's CLOCK_REALTIME
# by the difference plus LEAD_MS with guest-clock, and measure again. An
# earlier version read the guest clock through an ssh command instead; the
# process start on the guest sits inside that round trip and biased the
# offset by 4 to 5 ms, which was enough to fail the PXAT tests.
#
#   tools/clocksync.sh [LEAD_MS]     (the server must be running)
#   env: GUEST_PORT (ssh, 2303), SERVER_PORT (6379), GUEST_DIR, GUEST_KEY
# The guest-clock binary is built by `make qnx-tests` and is in the bundle.
set -u
LEAD_MS="${1:-2}"
PORT="${GUEST_PORT:-2303}"
SPORT="${SERVER_PORT:-6379}"
DIR="${GUEST_DIR:-/data/qnx-x86_64}"
KEY="${GUEST_KEY:-$HOME/.ssh/id_ed25519}"
SSH=(ssh -n -q -p "$PORT" -i "$KEY" -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o LogLevel=ERROR root@127.0.0.1)

measure() { # prints "offset_ms rtt_ms": server minus host midpoint, best of 200
    python3 - "$SPORT" <<'PY'
import socket, sys, time
s = socket.create_connection(("127.0.0.1", int(sys.argv[1])))
s.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
best = None
for _ in range(200):
    t0 = time.time_ns(); s.sendall(b"*1\r\n$4\r\nTIME\r\n"); buf = b""
    while buf.count(b"\r\n") < 5: buf += s.recv(256)
    t1 = time.time_ns()
    parts = buf.split(b"\r\n")        # *2 $n sec $n usec
    sec, usec = int(parts[2]), int(parts[4])
    srv = sec * 1000.0 + usec / 1000.0
    mid = (t0 + t1) / 2e6
    rtt = (t1 - t0) / 1e6
    if best is None or rtt < best[1]: best = (srv - mid, rtt)
print(f"{best[0]:.3f} {best[1]:.3f}")
PY
}

read -r off rtt < <(measure)
echo "before: server minus host = $off ms (best round trip $rtt ms)"
for _ in 1 2; do
    step=$(python3 -c "print(f'{-($off) + $LEAD_MS:.3f}')")
    "${SSH[@]}" "$DIR/guest-clock step $step"
    read -r off rtt < <(measure)
    echo "after step $step ms: server minus host = $off ms (best round trip $rtt ms)"
done
