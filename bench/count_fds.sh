#!/bin/sh
# count_fds.sh: day-0 check of the `maxclients 200` fallback (design.md
# section 4, "Fallback if sharing fails"). Run on the QNX 8.0 VM from the
# unpacked bundle, next to run_vm_tests.sh. POSIX sh for the QNX ksh.
#
# The fallback is safe only if every descriptor the server ever registers
# has a number below the bucket count (223 by default), so that no two fds
# share a bucket. This script measures that instead of assuming "about two
# dozen" descriptors of Valkey's own:
#
#   own     descriptors an idle server holds before any client connects.
#           Descriptors are handed out lowest-first, so the fd of the first
#           client (CLIENT LIST, field fd=) is that count.
#   maxfd   the highest client fd while MAXCLIENTS clients are connected
#           (MAXCLIENTS - 1 from idlehold plus the valkey-cli that asks).
#   margin  NBUCKETS - 1 - maxfd: how many more descriptors the server may
#           open (a BGSAVE pipe, a log file) before two fds share a bucket.
#
# It needs only valkey-server, valkey-cli and idlehold, so it also runs on
# Linux or macOS against a host build (there it measures that host, not QNX).
# Output: ./evidence/fds.txt and one PASS/FAIL line on stdout.
#
#   SERVER=./valkey-server MAXCLIENTS=200 NBUCKETS=223 ./count_fds.sh
set -u

HERE=$(cd "$(dirname "$0")" && pwd)
EV=${EV:-$HERE/evidence}
PORT=${PORT:-6391}
SERVER=${SERVER:-$HERE/valkey-server}
CLI=${CLI:-$HERE/valkey-cli}
IDLEHOLD=${IDLEHOLD:-$HERE/idlehold}
MAXCLIENTS=${MAXCLIENTS:-200}
NBUCKETS=${NBUCKETS:-223}
mkdir -p "$EV"
OUT=$EV/fds.txt

cli() { "$CLI" -p "$PORT" "$@" 2>/dev/null | tr -d '\r'; }
nap() { sleep "$1" 2>/dev/null || sleep 1; }
# client_fds: the fd= field of every line of CLIENT LIST, one per line.
client_fds() { cli CLIENT LIST | tr ' ' '\n' | sed -n 's/^fd=//p'; }
max_of() { sort -n | tail -1; }

"$SERVER" --port "$PORT" --protected-mode no --save '' --maxclients "$MAXCLIENTS" >"$EV/fds-server.log" 2>&1 &
SPID=$!
i=0
while [ "$(cli PING)" != PONG ]; do
    if ! kill -0 "$SPID" 2>/dev/null || [ $i -ge 50 ]; then
        echo "FAIL fds: server did not start (see $EV/fds-server.log)"
        exit 1
    fi
    nap 0.1
    i=$((i + 1))
done

{
    date
    uname -a
    echo "server: $SERVER  maxclients: $(cli CONFIG GET maxclients | tail -1)  nbuckets assumed: $NBUCKETS"
    echo "multiplexing_api: $(cli INFO server | awk -F: '$1 == "multiplexing_api" { print $2 }')"
} >"$OUT"

own=$(client_fds | max_of)
echo "own descriptors of an idle server (fd of the first client): $own" >>"$OUT"

# Reported only: the system's own view of the idle server's descriptors.
# `pidin -p PID fds` is the QNX form (not yet run by us; if the option
# differs, the numbers above do not depend on it).
if command -v pidin >/dev/null 2>&1; then
    { echo "--- pidin -p $SPID fds"; pidin -p "$SPID" fds 2>&1; } >>"$OUT"
elif [ -d "/proc/$SPID/fd" ]; then
    { echo "--- ls /proc/$SPID/fd"; ls "/proc/$SPID/fd" | sort -n | tr '\n' ' '; echo; } >>"$OUT"
fi

"$IDLEHOLD" 127.0.0.1 "$PORT" "$((MAXCLIENTS - 1))" 30 >"$EV/fds-idlehold.log" 2>&1 &
HP=$!
i=0
while ! grep -q '^held' "$EV/fds-idlehold.log" 2>/dev/null && [ $i -lt 300 ]; do
    nap 0.1
    i=$((i + 1))
done
connected=$(cli INFO clients | awk -F: '$1 == "connected_clients" { print $2 }')
maxfd=$(client_fds | max_of)
margin=$((NBUCKETS - 1 - maxfd))
{
    echo "idlehold: $(cat "$EV/fds-idlehold.log")"
    echo "connected_clients: $connected (asked $MAXCLIENTS: $((MAXCLIENTS - 1)) idle plus this valkey-cli)"
    echo "highest client fd: $maxfd"
    echo "margin below bucket $((NBUCKETS - 1)): $margin"
    echo "largest maxclients with every client fd below nbuckets: $((MAXCLIENTS + margin))"
} >>"$OUT"

kill "$HP" 2>/dev/null
wait "$HP" 2>/dev/null
cli SHUTDOWN NOSAVE >/dev/null
wait "$SPID" 2>/dev/null

cat "$OUT"
if [ "$connected" = "$MAXCLIENTS" ] && [ "$margin" -ge 0 ]; then
    echo "PASS fds: $own own descriptors; with $MAXCLIENTS clients the highest fd is $maxfd, $margin below the last bucket"
    exit 0
fi
echo "FAIL fds: connected=$connected of $MAXCLIENTS, highest fd $maxfd, margin $margin (lower maxclients by at least $((0 - margin)))"
exit 1
