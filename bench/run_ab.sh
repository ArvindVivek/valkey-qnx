#!/bin/sh
# run_ab.sh: interleaved A/B benchmark of two valkey-server builds.
# POSIX sh, so it runs under the QNX ksh as well as on a Linux or macOS host.
#
#   A (SEL)  valkey-server-sel4096  upstream select() with FD_SETSIZE=4096
#   B (QNX)  valkey-server          ae_qnx.c, the ionotify backend
#
# For every repetition, idle count, active client count and pipeline depth
# both servers run back to back; the order flips each repetition so drift
# (thermal, host load on the VM) hits both sides alike. Each run:
#   1. start the server (same flags for both sides),
#   2. open IDLE quiet connections with ./idlehold,
#   3. run valkey-benchmark SET and GET with CLIENTS active connections,
#   4. read the server's own CPU time (INFO cpu) before and after.
#
# Output:
#   $OUT/ratios.csv   the only file to publish: QNX / SEL per (idle, clients,
#                     pipeline, test), from the medians of one run on one
#                     guest. Above 1 means QNX is higher: better for
#                     rps, worse for p99 and CPU.
#   $OUT/runs.csv     raw rows, one per test per run, and
#   $OUT/medians.csv  medians per backend. Both hold absolute numbers of
#                     QNX on a virtual guest: kept as evidence for our own
#                     checks, never published.
# runs.csv columns:
#   rep,backend,idle,clients,pipeline,test,rps,p50_ms,p99_ms,cpu_ms_per_100k
#
# Settings (environment): A, B, REPS, IDLE, CLIENTS, PIPE, REQUESTS, PORT,
# OUT, MAXCLIENTS. Defaults below. Every idle + clients pair must stay under
# MAXCLIENTS, and MAXCLIENTS + 128 under 4096 for the SEL build.
set -u

HERE=$(cd "$(dirname "$0")" && pwd)
A=${A:-$HERE/valkey-server-sel4096}
B=${B:-$HERE/valkey-server}
BENCH=${BENCH:-$HERE/valkey-benchmark}
CLI=${CLI:-$HERE/valkey-cli}
IDLEHOLD=${IDLEHOLD:-$HERE/idlehold}
REPS=${REPS:-5}
IDLE=${IDLE:-0 100 1000 3000}
CLIENTS=${CLIENTS:-1 50 500}
PIPE=${PIPE:-1 16}
REQUESTS=${REQUESTS:-100000}
PORT=${PORT:-6400}
MAXCLIENTS=${MAXCLIENTS:-3900}
OUT=${OUT:-$HERE/evidence/ab}

mkdir -p "$OUT"
# io-sock (the QNX network stack) can deadlock under sustained loopback load
# on a multi-vCPU guest when TCP timers migrate between CPUs; this setting
# avoids it (evidence/vm/hang/README.md). It is not persistent across boots.
sysctl net.inet.tcp.per_cpu_timers=0 >/dev/null 2>&1 || echo "# note: could not set net.inet.tcp.per_cpu_timers=0"

ulimit -n 4200 2>/dev/null || echo "# note: could not raise open-file limit; now $(ulimit -n)"
for f in "$A" "$B" "$BENCH" "$CLI" "$IDLEHOLD"; do
    [ -x "$f" ] || { echo "missing: $f" >&2; exit 2; }
done

cli() { "$CLI" -p "$PORT" "$@" 2>/dev/null | tr -d '\r'; }

# cpu_ms: the server's user + system CPU so far, in milliseconds.
cpu_ms() {
    cli INFO cpu | awk -F: '/^used_cpu_(sys|user):/ { t += $2 } END { printf "%d", t * 1000 }'
}

start_server() { # binary
    "$1" --port "$PORT" --save '' --appendonly no --daemonize no \
        --maxclients "$MAXCLIENTS" --protected-mode no >"$OUT/server.log" 2>&1 &
    SPID=$!
    i=0
    while [ $i -lt 100 ]; do
        [ "$(cli PING)" = PONG ] && return 0
        sleep 0.1 2>/dev/null || sleep 1
        i=$((i + 1))
    done
    echo "server did not start: $1" >&2
    tail -5 "$OUT/server.log" >&2
    return 1
}

stop_server() {
    cli SHUTDOWN NOSAVE >/dev/null
    wait "$SPID" 2>/dev/null
}

one_run() { # rep backend-label binary idle clients pipeline
    start_server "$3" || return 1
    HPID=""
    if [ "$4" -gt 0 ]; then
        "$IDLEHOLD" 127.0.0.1 "$PORT" "$4" >"$OUT/idlehold.log" 2>&1 &
        HPID=$!
        i=0
        while ! grep -q '^held' "$OUT/idlehold.log" 2>/dev/null && [ $i -lt 600 ]; do
            sleep 0.1 2>/dev/null || sleep 1
            i=$((i + 1))
        done
        grep -q "^held $4\$" "$OUT/idlehold.log" || { echo "idlehold failed: $(cat "$OUT/idlehold.log")" >&2; }
    fi
    before=$(cpu_ms)
    "$BENCH" -p "$PORT" -t set,get -n "$REQUESTS" -c "$5" -P "$6" --csv >"$OUT/bench.csv" 2>/dev/null
    after=$(cpu_ms)
    [ -n "$HPID" ] && { kill "$HPID" 2>/dev/null; wait "$HPID" 2>/dev/null; }
    stop_server
    # Both tests share the CPU delta; it is reported per 100k requests.
    awk -F, -v rep="$1" -v be="$2" -v idle="$4" -v cl="$5" -v pp="$6" \
        -v cpu=$((after - before)) -v n="$REQUESTS" '
        NR == 1 { for (i = 1; i <= NF; i++) { gsub(/"/, "", $i); col[$i] = i }; next }
        { gsub(/"/, "")
          printf "%s,%s,%s,%s,%s,%s,%s,%s,%s,%.1f\n", rep, be, idle, cl, pp, $col["test"],
              $col["rps"], $col["p50_latency_ms"], $col["p99_latency_ms"], cpu / 2 * 100000 / n }
    ' "$OUT/bench.csv" >>"$OUT/runs.csv"
}

echo "rep,backend,idle,clients,pipeline,test,rps,p50_ms,p99_ms,cpu_ms_per_100k" >"$OUT/runs.csv"
echo "# A=$A" >"$OUT/meta.txt"
echo "# B=$B" >>"$OUT/meta.txt"
echo "# reps=$REPS idle=$IDLE clients=$CLIENTS pipe=$PIPE requests=$REQUESTS maxclients=$MAXCLIENTS" >>"$OUT/meta.txt"
uname -a >>"$OUT/meta.txt"
# QNX only: the system-wide socket cap (each connection uses two sockets
# here, because the clients run on the same guest) and the machine line.
echo "# kern.ipc.maxsockets=$(sysctl -n kern.ipc.maxsockets 2>/dev/null || echo unknown)" >>"$OUT/meta.txt"
pidin info 2>/dev/null | head -1 >>"$OUT/meta.txt"
date >>"$OUT/meta.txt"

rep=1
while [ $rep -le "$REPS" ]; do
    for idle in $IDLE; do
        for cl in $CLIENTS; do
            for pp in $PIPE; do
                if [ $((rep % 2)) -eq 1 ]; then
                    one_run $rep SEL "$A" "$idle" "$cl" "$pp"
                    one_run $rep QNX "$B" "$idle" "$cl" "$pp"
                else
                    one_run $rep QNX "$B" "$idle" "$cl" "$pp"
                    one_run $rep SEL "$A" "$idle" "$cl" "$pp"
                fi
                echo "rep $rep idle $idle clients $cl pipeline $pp done"
            done
        done
    done
    rep=$((rep + 1))
done

# Medians per (backend, idle, clients, pipeline, test). For each group the
# rows are sorted by one metric at a time and the middle row is taken.
median() { # column number -> lines "key,value"
    tail -n +2 "$OUT/runs.csv" |
        awk -F, -v c="$1" '{ print $2 "," $3 "," $4 "," $5 "," $6 "," $c }' |
        sort -t, -k1,1 -k2,2n -k3,3n -k4,4n -k5,5 -k6,6n |
        awk -F, '
            { key = $1 "," $2 "," $3 "," $4 "," $5
              if (key != last && last != "") { print last "," v[int((n + 1) / 2)]; n = 0 }
              last = key; v[++n] = $6 }
            END { if (last != "") print last "," v[int((n + 1) / 2)] }'
}
median 7 >"$OUT/m_rps"
median 9 >"$OUT/m_p99"
median 10 >"$OUT/m_cpu"
echo "backend,idle,clients,pipeline,test,rps,p99_ms,cpu_ms_per_100k" >"$OUT/medians.csv"
paste -d, "$OUT/m_rps" "$OUT/m_p99" "$OUT/m_cpu" |
    awk -F, '{ print $1 "," $2 "," $3 "," $4 "," $5 "," $6 "," $12 "," $18 }' >>"$OUT/medians.csv"
rm -f "${OUT:?}/m_rps" "${OUT:?}/m_p99" "${OUT:?}/m_cpu" "${OUT:?}/bench.csv"

# Ratios QNX / SEL. A zero or missing SEL value gives "n/a", not a number.
echo "idle,clients,pipeline,test,rps_qnx_over_sel,p99_qnx_over_sel,cpu_qnx_over_sel" >"$OUT/ratios.csv"
tail -n +2 "$OUT/medians.csv" | awk -F, '
    function r(q, s) { return (s + 0 > 0 && q != "") ? sprintf("%.2f", q / s) : "n/a" }
    { key = $2 "," $3 "," $4 "," $5
      if (!(key in seen)) { seen[key] = 1; order[++n] = key }
      rps[$1, key] = $6; p99[$1, key] = $7; cpu[$1, key] = $8 }
    END { for (i = 1; i <= n; i++) { k = order[i]
            print k "," r(rps["QNX", k], rps["SEL", k]) "," r(p99["QNX", k], p99["SEL", k]) "," r(cpu["QNX", k], cpu["SEL", k]) } }
' >>"$OUT/ratios.csv"
echo "wrote $OUT/ratios.csv (publish) and $OUT/runs.csv, $OUT/medians.csv (evidence only)"
