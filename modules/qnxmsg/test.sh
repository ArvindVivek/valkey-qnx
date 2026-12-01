#!/bin/sh
# test.sh: on-target checks for the qnxmsg front door. Runs ON the QNX
# guest (ksh), next to qnxmsg.so and qnxmsg-cli.
#
#   sh test.sh [dir with valkey-server, valkey-cli, valkey-benchmark]
#
# Prints PASS or FAIL per check and one summary line; exits non-zero if
# any check failed. Starts its own server on $PORT (default 7411) under
# its own name, so it does not disturb a server that is already running.

HERE=$(cd "$(dirname "$0")" && pwd)
BIN=${1:-${VALKEY_BIN:-/data/qnx-x86_64}}
PORT=${PORT:-7411}
NAME=vk-test-$$
W=$HERE/test-work
MAXREQ=65536

q() { "$HERE/qnxmsg-cli" -n "$NAME" "$@"; }
v() { "$BIN/valkey-cli" -p "$PORT" "$@"; }

n=0
fails=0
ok() {
    n=$((n + 1))
    echo "PASS $n $1"
}
bad() {
    n=$((n + 1))
    fails=$((fails + 1))
    echo "FAIL $n $1"
    [ -n "$2" ] && echo "       $2"
}
# expect DESC RC OUTPUT CMD...: exact exit status and exact output (stdout and stderr)
expect() {
    desc=$1 erc=$2 eout=$3
    shift 3
    out=$("$@" 2>&1)
    rc=$?
    if [ "$rc" = "$erc" ] && [ "$out" = "$eout" ]; then ok "$desc"; else bad "$desc" "rc=$rc (want $erc), output: $out"; fi
}
# like DESC RC PATTERN CMD...: exact exit status, output matches a shell pattern
like() {
    desc=$1 erc=$2 pat=$3
    shift 3
    out=$("$@" 2>&1)
    rc=$?
    case "$out" in
    $pat) m=1 ;;
    *) m=0 ;;
    esac
    if [ "$rc" = "$erc" ] && [ $m = 1 ]; then ok "$desc"; else bad "$desc" "rc=$rc (want $erc), output: $out"; fi
}
# stat FIELD: one counter from QNXMSG.INFO, read over TCP
stat() { v qnxmsg.info | awk -v k="$1" 'p { print; exit } $0 == k { p = 1 }'; }
# xs N: N bytes of 'x' on stdout
xs() { dd if=/dev/zero bs="$1" count=1 2>/dev/null | tr '\000' x; }
alive() { kill -0 "$SRV" 2>/dev/null; }

for f in "$HERE/qnxmsg.so" "$HERE/qnxmsg-cli" "$BIN/valkey-server" "$BIN/valkey-cli" "$BIN/valkey-benchmark"; do
    [ -f "$f" ] || { echo "test.sh: missing $f"; exit 2; }
done
rm -rf "$W"
mkdir -p "$W" || exit 2

"$BIN/valkey-server" --port "$PORT" --dir "$W" --save '' --appendonly yes --appendfsync always \
    --enable-debug-command yes --enable-module-command yes \
    --loadmodule "$HERE/qnxmsg.so" "$NAME" $MAXREQ > "$W/server.log" 2>&1 &
SRV=$!
trap 'kill $SRV 2>/dev/null' EXIT
i=0
while [ $i -lt 20 ] && [ "$(v PING 2>/dev/null)" != PONG ]; do
    sleep 1
    i=$((i + 1))
done

echo "# qnxmsg test, $(uname -s) $(uname -r) $(uname -m), $(date -u '+%Y-%m-%d %H:%M:%S UTC')"
echo "# server: $("$BIN/valkey-server" --version)"

# --- load ---------------------------------------------------------------
if grep -q "qnxmsg: listening on name \"$NAME\"" "$W/server.log"; then ok "server starts with --loadmodule qnxmsg.so"; else bad "server starts with --loadmodule qnxmsg.so" "$(tail -3 "$W/server.log")"; fi
if [ -e "/dev/name/local/$NAME" ]; then ok "the name is attached: /dev/name/local/$NAME"; else bad "the name is attached" "no /dev/name/local/$NAME"; fi

# --- reply types --------------------------------------------------------
expect "PING answers PONG" 0 "PONG" q PING
expect "SET of a value with spaces" 0 "OK" q SET greeting "hello  wide world"
expect "GET returns it unchanged" 0 "hello  wide world" q GET greeting
expect "nil reply (GET of a missing key)" 0 "(nil)" q GET no-such-key
expect "integer reply (INCR)" 0 "(integer) 1" q INCR counter
expect "integer reply (INCRBY)" 0 "(integer) 42" q INCRBY counter 41
q RPUSH list one "two words" three > /dev/null
expect "array reply (LRANGE)" 0 "1) one
2) two words
3) three" q LRANGE list 0 -1
expect "array reply with a nil in it (MGET)" 0 "1) hello  wide world
2) (nil)
3) 42" q MGET greeting no-such-key counter
expect "empty array reply" 0 "(empty array)" q LRANGE no-such-list 0 -1
expect "error reply: wrong arity, exit status 1" 1 "(error) ERR wrong number of arguments for 'get' command" q GET
like "error reply: unknown command, exit status 1" 1 "(error) ERR unknown command*" q NOSUCHCOMMAND a b
like "error reply: wrong type" 1 "(error) WRONGTYPE*" q INCR list
expect "empty argument is kept (SET k '')" 0 "(integer) 0" sh -c "'$HERE/qnxmsg-cli' -n '$NAME' SET empty '' >/dev/null && '$HERE/qnxmsg-cli' -n '$NAME' STRLEN empty"

# --- binary safety ------------------------------------------------------
{
    printf 'sp ace\000nul\r\ncrlf\377\001'
    dd if=/dev/urandom bs=3000 count=1 2>/dev/null
} > "$W/bin.dat"
{
    cat "$W/bin.dat"
    echo
} > "$W/bin.exp"
size=$(wc -c < "$W/bin.dat" | tr -d ' ')
nuls=$(od -An -v -tx1 "$W/bin.dat" | tr ' ' '\n' | grep -c '^00$')
expect "SET of $size binary bytes ($nuls of them NUL) from stdin" 0 "OK" sh -c "'$HERE/qnxmsg-cli' -n '$NAME' -x SET bin < '$W/bin.dat'"
expect "STRLEN sees every byte" 0 "(integer) $size" q STRLEN bin
q GET bin > "$W/bin.out" 2>&1
if cmp -s "$W/bin.exp" "$W/bin.out"; then ok "GET returns the same bytes"; else bad "GET returns the same bytes" "cmp differs"; fi
v GET bin > "$W/bin.tcp" 2>&1
if cmp -s "$W/bin.exp" "$W/bin.tcp"; then ok "the same bytes over TCP (valkey-cli)"; else bad "the same bytes over TCP (valkey-cli)" "cmp differs"; fi

# --- one keyspace -------------------------------------------------------
expect "a key set through the door is read over TCP" 0 "hello  wide world" v GET greeting
v SET from-tcp "set by valkey-cli" > /dev/null
expect "a key set over TCP is read through the door" 0 "set by valkey-cli" q GET from-tcp
if grep -q greeting "$W"/appendonlydir/*.incr.aof 2>/dev/null; then ok "writes through the door reach the AOF"; else bad "writes through the door reach the AOF" "key not found in appendonlydir/*.incr.aof"; fi

# --- refused commands ---------------------------------------------------
like "SHUTDOWN is refused" 1 "(error) ERR*not allowed*" q SHUTDOWN NOSAVE
like "MULTI is refused" 1 "(error) ERR*not allowed*" q MULTI
like "DEBUG is refused" 1 "(error) ERR*not allowed*" q DEBUG SLEEP 0
expect "a blocking command answers at once (BLPOP, nil)" 0 "(nil)" q BLPOP no-such-list 0

# --- oversize requests --------------------------------------------------
# header 24 + SET (4+3) + key "big" (4+3) + value (4+L): L = MAXREQ - 42 fills the limit exactly
fit=$((MAXREQ - 42))
xs $fit > "$W/fit.dat"
xs $((fit + 1)) > "$W/over.dat"
xs 300000 > "$W/huge.dat"
expect "a request of exactly max-request-bytes ($MAXREQ) is accepted" 0 "OK" sh -c "'$HERE/qnxmsg-cli' -n '$NAME' -x SET big < '$W/fit.dat'"
expect "and stored whole" 0 "(integer) $fit" q STRLEN big
like "one byte more fails with EMSGSIZE, exit status 2" 2 "*larger than the server accepts*" sh -c "'$HERE/qnxmsg-cli' -n '$NAME' -x SET over < '$W/over.dat'"
like "a 300000-byte request fails the same way" 2 "*larger than the server accepts*" sh -c "'$HERE/qnxmsg-cli' -n '$NAME' -x SET huge < '$W/huge.dat'"
expect "neither oversize request was executed" 0 "(integer) 0" q EXISTS over huge
expect "the door still answers after them" 0 "PONG" q PING

# --- oversize replies ---------------------------------------------------
xs 5000 > "$W/v5000.dat"
q -x SET v5000 < "$W/v5000.dat" > /dev/null
# the RESP reply is "$5000\r\n" + 5000 bytes + "\r\n" = 5009 bytes
like "a reply one byte larger than the reply buffer fails with ERANGE, exit status 2" 2 "*larger than the reply buffer*" q -r 5008 GET v5000
like "a tiny reply buffer fails the same way, nothing is cut" 2 "*larger than the reply buffer*" q -r 16 LRANGE list 0 -1
q -r 5009 GET v5000 > "$W/v5000.out" 2>&1
rc=$?
if [ $rc = 0 ] && [ "$(wc -c < "$W/v5000.out" | tr -d ' ')" = 5001 ]; then ok "the same reply fits a buffer of exactly its size"; else bad "the same reply fits a buffer of exactly its size" "rc=$rc"; fi
expect "the door still answers after them" 0 "PONG" q PING
expect "the door counted 2 oversize replies" 0 "2" stat replies_too_big
expect "and 2 oversize requests" 0 "2" stat requests_too_big

# --- malformed frames ---------------------------------------------------
m=0
mbad=""
for how in magic version argc0 argc+ argchuge total short cut len type; do
    q -M $how SET mal formed > /dev/null 2>&1
    if [ $? = 2 ]; then m=$((m + 1)); else mbad="$mbad $how"; fi
done
if [ $m = 10 ]; then ok "10 kinds of malformed frame are each refused"; else bad "10 kinds of malformed frame are each refused" "not refused:$mbad"; fi
expect "the door counted 10 bad frames" 0 "10" stat bad_frames
expect "none was executed" 0 "(integer) 0" q EXISTS mal
expect "the door still answers after them" 0 "PONG" q PING

# --- concurrency --------------------------------------------------------
pids=""
i=0
while [ $i -lt 8 ]; do
    q -b 1000 INCR conc > "$W/conc.$i" 2>&1 &
    pids="$pids $!"
    i=$((i + 1))
done
crc=0
for p in $pids; do wait $p || crc=1; done
errs=$(cat "$W"/conc.* | grep -c 'errors=0 ')
if [ $crc = 0 ] && [ "$errs" = 8 ]; then ok "8 concurrent clients x 1000 INCR: no errors"; else bad "8 concurrent clients x 1000 INCR: no errors" "$(cat "$W"/conc.*)"; fi
expect "the counter is exactly 8000" 0 "8000" q GET conc

# both doors at once, on one key
pids=""
i=0
while [ $i -lt 4 ]; do
    q -b 2000 INCR mixed > "$W/mixed.$i" 2>&1 &
    pids="$pids $!"
    i=$((i + 1))
done
"$BIN/valkey-benchmark" -p "$PORT" -c 4 -n 8000 -q INCR mixed > "$W/mixed.tcp" 2>&1 &
pids="$pids $!"
crc=0
for p in $pids; do wait $p || crc=1; done
if [ $crc = 0 ]; then ok "4 door clients x 2000 and 4 TCP clients x 2000 INCR the same key together"; else bad "4 door clients and 4 TCP clients together" "$(cat "$W"/mixed.*)"; fi
expect "the counter is exactly 16000" 0 "16000" q GET mixed

# --- a client killed in mid-request -------------------------------------
# DEBUG SLEEP over TCP keeps the main thread, and so the GIL, busy for 4 s.
# Client A is received and waits for its reply; B and C queue behind it.
v DEBUG SLEEP 4 > /dev/null 2>&1 &
SLP=$!
sleep 1
"$HERE/qnxmsg-cli" -n "$NAME" SET killed-a 1 > "$W/kill.a" 2>&1 &
A=$!
sleep 1
"$HERE/qnxmsg-cli" -n "$NAME" SET killed-b 1 > "$W/kill.b" 2>&1 &
B=$!
"$HERE/qnxmsg-cli" -n "$NAME" SET survivor-c 1 > "$W/kill.c" 2>&1 &
C=$!
sleep 1
sa=$(pidin -p $A -F "%J" | sed -n 2p | tr -d ' ')
sb=$(pidin -p $B -F "%J" | sed -n 2p | tr -d ' ')
kill -9 $A $B
wait $C
crc=$?
wait $SLP
wait $A 2>/dev/null
wait $B 2>/dev/null
if alive; then ok "the server survives two clients killed in mid-request"; else bad "the server survives two clients killed in mid-request" "server exited"; fi
if [ $crc = 0 ] && [ "$(cat "$W/kill.c")" = OK ]; then ok "the client queued behind them is answered"; else bad "the client queued behind them is answered" "rc=$crc $(cat "$W/kill.c")"; fi
expect "the door answers afterwards" 0 "PONG" q PING
expect "TCP answers afterwards" 0 "PONG" v PING
if [ "$sa" = REPLY ] && [ "$sb" = SEND ]; then ok "when killed, client A was REPLY-blocked (received) and B SEND-blocked (queued)"; else bad "when killed, client A was REPLY-blocked and B SEND-blocked" "A=$sa B=$sb"; fi
expect "the killed queued client's command never ran" 0 "(integer) 0" q EXISTS killed-b
echo "# killed clients: killed-a exists=$(v EXISTS killed-a) killed-b exists=$(v EXISTS killed-b) survivor-c exists=$(v EXISTS survivor-c); replies_to_dead_clients=$(stat replies_to_dead_clients)"

# --- a save through the server while the door is in use -----------------
q -b 20000 INCR during-save > "$W/save.msg" 2>&1 &
P=$!
r1=$(v BGSAVE 2>&1)
sleep 2
r2=$(v SAVE 2>&1)
wait $P
crc=$?
if [ $crc = 0 ] && [ "$r2" = OK ] && [ -s "$W/dump.rdb" ]; then ok "BGSAVE and SAVE over TCP while a door client runs 20000 INCR"; else bad "BGSAVE and SAVE over TCP while a door client runs" "rc=$crc bgsave: $r1 save: $r2"; fi
expect "the counter is exactly 20000" 0 "20000" q GET during-save

# --- unload is refused while a request is in hand ------------------------
# DEBUG SLEEP and MODULE UNLOAD arrive in one TCP write, so the main thread
# runs them back to back without letting go of the GIL. The door client
# sent during the sleep is in the receiver's hands when the unload runs.
printf '*3\r\n$5\r\nDEBUG\r\n$5\r\nSLEEP\r\n$1\r\n3\r\n*3\r\n$6\r\nMODULE\r\n$6\r\nUNLOAD\r\n$6\r\nqnxmsg\r\n' |
    "$BIN/valkey-cli" -p "$PORT" --pipe > "$W/busy.pipe" 2>&1 &
PP=$!
sleep 1
"$HERE/qnxmsg-cli" -n "$NAME" SET in-hand 1 > "$W/busy.cli" 2>&1 &
D=$!
wait $PP
wait $D
drc=$?
if grep -q 'errors: 1, replies: 2' "$W/busy.pipe" && grep -q 'a request is in progress, not unloading' "$W/server.log"; then ok "MODULE UNLOAD is refused while the receiver holds a request"; else bad "MODULE UNLOAD is refused while the receiver holds a request" "$(cat "$W/busy.pipe")"; fi
if [ $drc = 0 ] && [ "$(cat "$W/busy.cli")" = OK ]; then ok "that request is then answered"; else bad "that request is then answered" "rc=$drc $(cat "$W/busy.cli")"; fi
expect "the door still answers" 0 "PONG" q PING

# --- a daemonized server, and a shutdown with a request in hand ---------
DPORT=$((PORT + 1))
DNAME=$NAME-d
mkdir -p "$W/d"
"$BIN/valkey-server" --port "$DPORT" --dir "$W/d" --save '' --daemonize yes --pidfile "$W/d.pid" --logfile "$W/d.log" \
    --enable-debug-command yes --loadmodule "$HERE/qnxmsg.so" "$DNAME" > /dev/null 2>&1
i=0
while [ $i -lt 20 ] && [ "$("$BIN/valkey-cli" -p "$DPORT" PING 2>/dev/null)" != PONG ]; do
    sleep 1
    i=$((i + 1))
done
DPID=$(cat "$W/d.pid" 2>/dev/null)
expect "a server started with --daemonize yes answers through the door" 0 "PONG" "$HERE/qnxmsg-cli" -n "$DNAME" PING
printf '*3\r\n$5\r\nDEBUG\r\n$5\r\nSLEEP\r\n$1\r\n3\r\n*2\r\n$8\r\nSHUTDOWN\r\n$6\r\nNOSAVE\r\n' |
    "$BIN/valkey-cli" -p "$DPORT" --pipe > "$W/dshut.pipe" 2>&1 &
PP=$!
sleep 1
"$HERE/qnxmsg-cli" -n "$DNAME" SET in-hand-d 1 > "$W/dshut.cli" 2>&1 &
D=$!
wait $PP
wait $D
drc=$?
i=0
while [ $i -lt 10 ] && kill -0 "$DPID" 2>/dev/null; do
    sleep 1
    i=$((i + 1))
done
if [ -n "$DPID" ] && ! kill -0 "$DPID" 2>/dev/null; then ok "SHUTDOWN with a request in hand: the server exits"; else bad "SHUTDOWN with a request in hand: the server exits" "pid $DPID still running"; kill -9 "$DPID" 2>/dev/null; fi
if grep -q 'ready to exit' "$W/d.log" && ! grep -q 'BUG REPORT\|ASSERTION' "$W/d.log"; then ok "it exits cleanly: no assertion, 'ready to exit' in its log"; else bad "it exits cleanly: no assertion, 'ready to exit' in its log" "$(grep -i 'assert' "$W/d.log" | head -2)"; fi
if [ $drc = 2 ] && grep -q 'shutting down' "$W/dshut.cli"; then ok "the waiting client is told ESHUTDOWN instead of hanging, exit status 2"; else bad "the waiting client is told ESHUTDOWN instead of hanging" "rc=$drc $(cat "$W/dshut.cli")"; fi
echo "# that client printed: $(cat "$W/dshut.cli")"

# --- unload and load again ----------------------------------------------
expect "MODULE UNLOAD qnxmsg" 0 "OK" v MODULE UNLOAD qnxmsg
if [ ! -e "/dev/name/local/$NAME" ]; then ok "the name is gone"; else bad "the name is gone" "/dev/name/local/$NAME still there"; fi
like "a client now fails in name_open, exit status 2" 2 "*name_open*" q PING
expect "TCP still answers" 0 "PONG" v PING
expect "MODULE LOAD again" 0 "OK" v MODULE LOAD "$HERE/qnxmsg.so" "$NAME"
expect "the door answers again, with the data" 0 "8000" q GET conc

# --- health and shutdown ------------------------------------------------
total=$(stat requests)
echo "# requests served since the reload: $total"
if grep -qi 'assert\|crash\|bug report\|segmentation' "$W/server.log" "$W/d.log"; then bad "no crash or assertion in either server log" "$(grep -i 'assert\|crash' "$W/server.log" "$W/d.log" | head -3)"; else ok "no crash or assertion in either server log"; fi
v SHUTDOWN NOSAVE > /dev/null 2>&1
i=0
while [ $i -lt 10 ] && alive; do
    sleep 1
    i=$((i + 1))
done
if alive; then bad "the server exits on SHUTDOWN" "still running after 10 s"; else ok "the server exits on SHUTDOWN"; fi
if [ "$(grep -c 'qnxmsg: stopped' "$W/server.log")" = 2 ]; then ok "the module stopped cleanly both times (log)"; else bad "the module stopped cleanly both times (log)" "$(grep -c 'qnxmsg: stopped' "$W/server.log") stop lines"; fi
if [ ! -e "/dev/name/local/$NAME" ]; then ok "the name is gone after exit"; else bad "the name is gone after exit" "still there"; fi

echo "# $((n - fails)) passed, $fails failed, $n checks"
[ $fails = 0 ]
