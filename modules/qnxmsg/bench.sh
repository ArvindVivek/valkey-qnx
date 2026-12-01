#!/bin/sh
# bench.sh: metric M5. One client, SET and GET of a 3-byte value, through
# the MsgSend front door and over TCP loopback, against the same server.
# Runs ON the QNX guest (ksh), next to qnxmsg.so and qnxmsg-cli.
#
#   sh bench.sh [dir with valkey-server and valkey-benchmark]
#   N=50000 REPS=5 OUT=./bench-out PORT=7412 are the defaults. SETUP="text" goes into meta.txt
#   (say whether other guests were running).
#
# Three clients are timed, in an order that rotates every repetition:
#   msg      qnxmsg-cli -b N              MsgSend to the module
#   tcp      valkey-benchmark -c 1 -P 1   upstream's tool, TCP loopback
#   tcploop  qnxmsg-cli -T port -b N      the SAME loop as msg, but write()
#                                         and read() on a TCP socket
# valkey-benchmark does more per request than a bare loop (an event loop,
# hiredis, a latency histogram), so msg/tcp flatters the door; msg/tcploop
# compares the two transports with the same client code around them.
#
# Output, in $OUT:
#   raw.csv      every run, absolute numbers      NOT for publication
#   medians.csv  medians of the repetitions       NOT for publication
#   ratios.csv   msg divided by tcp and tcploop   the publishable result
#   meta.txt     how and when it was measured
# Absolute numbers from a virtual guest say nothing about QNX on hardware.

HERE=$(cd "$(dirname "$0")" && pwd)
BIN=${1:-${VALKEY_BIN:-/data/qnx-x86_64}}
PORT=${PORT:-7412}
N=${N:-50000}
REPS=${REPS:-5}
OUT=${OUT:-$HERE/bench-out}
NAME=vk-bench-$$
KEY=key:__rand_int__ # the key valkey-benchmark uses when -r is not given
VAL=xxx              # and its default 3-byte value

rm -rf "$OUT"
mkdir -p "$OUT/work" || exit 2
"$BIN/valkey-server" --port "$PORT" --dir "$OUT/work" --save '' --appendonly no \
    --loadmodule "$HERE/qnxmsg.so" "$NAME" > "$OUT/work/server.log" 2>&1 &
SRV=$!
trap 'kill $SRV 2>/dev/null' EXIT
i=0
while [ $i -lt 20 ] && [ "$("$BIN/valkey-cli" -p "$PORT" PING 2>/dev/null)" != PONG ]; do
    sleep 1
    i=$((i + 1))
done
"$HERE/qnxmsg-cli" -n "$NAME" PING > /dev/null || { echo "bench.sh: the door does not answer"; exit 2; }

# run CLIENT CMD: one timed run; prints "rps,p50_us,p99_us"
run() {
    case $2 in
    SET) args="SET $KEY $VAL" ;;
    GET) args="GET $KEY" ;;
    esac
    case $1 in
    msg) "$HERE/qnxmsg-cli" -n "$NAME" -b "$N" $args ;;
    tcploop) "$HERE/qnxmsg-cli" -T "$PORT" -b "$N" $args ;;
    tcp)
        # "test","rps","avg_latency_ms","min_latency_ms","p50_latency_ms","p95_latency_ms","p99_latency_ms","max_latency_ms"
        "$BIN/valkey-benchmark" -p "$PORT" -c 1 -P 1 -n "$N" -t "$2" --csv | tr -d '"' |
            awk -F, -v t="$2" '$1 == t { printf "rps=%s p50_us=%.2f p99_us=%.2f errors=0 \n", $2, $5 * 1000, $7 * 1000 }'
        ;;
    esac | tee -a "$OUT/work/runs.log" | awk '
        /errors=0 / { for (i = 1; i <= NF; i++) { split($i, kv, "="); f[kv[1]] = kv[2] } printf "%s,%s,%s\n", f["rps"], f["p50_us"], f["p99_us"]; ok = 1 }
        END { if (!ok) print "FAILED,," }'
}

# warm up: the key exists, every code path has run once
for c in msg tcp tcploop; do
    run $c SET > /dev/null
    run $c GET > /dev/null
done

echo "rep,client,cmd,rps,p50_us,p99_us" > "$OUT/raw.csv"
rep=1
while [ $rep -le "$REPS" ]; do
    case $((rep % 3)) in
    1) order="msg tcp tcploop" ;;
    2) order="tcp tcploop msg" ;;
    0) order="tcploop msg tcp" ;;
    esac
    for cmd in SET GET; do
        for c in $order; do
            echo "$rep,$c,$cmd,$(run $c $cmd)" >> "$OUT/raw.csv"
        done
    done
    echo "repetition $rep of $REPS done"
    rep=$((rep + 1))
done

if grep -q FAILED "$OUT/raw.csv"; then
    echo "bench.sh: a run failed; see $OUT/raw.csv and $OUT/work/runs.log"
    exit 1
fi

# median COLUMN CLIENT CMD
median() {
    awk -F, -v col="$1" -v c="$2" -v cmd="$3" 'NR > 1 && $2 == c && $3 == cmd { print $col }' "$OUT/raw.csv" | sort -n |
        awk '{ a[NR] = $1 } END { if (NR % 2) print a[(NR + 1) / 2]; else print (a[NR / 2] + a[NR / 2 + 1]) / 2 }'
}

echo "client,cmd,rps,p50_us,p99_us" > "$OUT/medians.csv"
for cmd in SET GET; do
    for c in msg tcp tcploop; do
        echo "$c,$cmd,$(median 4 $c $cmd),$(median 5 $c $cmd),$(median 6 $c $cmd)" >> "$OUT/medians.csv"
    done
done

# ratios of the medians: msg divided by each TCP client
awk -F, '
    NR > 1 { rps[$1, $2] = $3; p50[$1, $2] = $4; p99[$1, $2] = $5 }
    END {
        print "cmd,ratio,throughput,p50_latency,p99_latency"
        n = split("SET GET", cmds, " ")
        for (i = 1; i <= n; i++) {
            c = cmds[i]
            printf "%s,msg/tcp,%.2f,%.3f,%.3f\n", c, rps["msg", c] / rps["tcp", c], p50["msg", c] / p50["tcp", c], p99["msg", c] / p99["tcp", c]
            printf "%s,msg/tcploop,%.2f,%.3f,%.3f\n", c, rps["msg", c] / rps["tcploop", c], p50["msg", c] / p50["tcploop", c], p99["msg", c] / p99["tcploop", c]
        }
    }' "$OUT/medians.csv" > "$OUT/ratios.csv"

{
    echo "M5: MsgSend front door against TCP loopback."
    echo "${SETUP:-Measured on a QEMU/KVM guest; set SETUP to say what else was running on the PC.}"
    echo "date: $(date -u '+%Y-%m-%d %H:%M:%S UTC')"
    echo "system: $(uname -s) $(uname -r) $(uname -m), $(pidin info | sed -n 1p)"
    echo "server: $("$BIN/valkey-server" --version)"
    echo "multiplexing: $("$BIN/valkey-cli" -p "$PORT" info server | grep multiplexing_api | tr -d '\r')"
    echo "one client, pipeline 1, $N requests per run, $REPS repetitions, medians; SET and GET of key '$KEY', value '$VAL'"
    echo "clients: msg = qnxmsg-cli -b; tcp = valkey-benchmark -c 1 -P 1; tcploop = qnxmsg-cli -T (same loop, TCP socket)"
    echo "order: rotated every repetition (msg tcp tcploop / tcp tcploop msg / tcploop msg tcp)"
    echo "ratios.csv: msg divided by the TCP client. throughput above 1 and latency below 1 favour the door."
    echo "persistence off (--save '' --appendonly no); server and clients on the same 2 virtual CPUs"
} > "$OUT/meta.txt"

"$BIN/valkey-cli" -p "$PORT" SHUTDOWN NOSAVE > /dev/null 2>&1
wait $SRV 2>/dev/null
trap - EXIT
echo "ratios (msg divided by TCP):"
cat "$OUT/ratios.csv"
