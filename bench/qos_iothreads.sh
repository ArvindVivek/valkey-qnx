#!/bin/sh
# qos_iothreads.sh: the QoS loop under io-threads, on the guest.
#
#   ./qos_iothreads.sh [SERVER] [PORT] [SECONDS]
#
# OPTS replaces the server options under test, NORMAL_N and PRIO_N the request
# counts (for baselines: OPTS='--io-threads 4' or OPTS='--priority-subnets 127.0.0.0/8').
#
# With io-threads, ae.c may run the main poll on an IO thread while the main
# thread polls the high-priority (QoS) state. On QNX the two states are a
# linked pair that share a channel and each other's lists (ae_qnx.c, rule 5),
# so the two polls must not overlap. This runs normal clients against the
# guest's external address, which keeps the IO threads busy and the poll
# offloaded, and priority clients on loopback at the same time. A lost pulse
# leaves a priority client waiting for a reply that never comes, so the
# check is that every benchmark finishes within the time limit.
SERVER=${1:-./valkey-server}
PORT=${2:-6393}
LIMIT=${3:-120}
OPTS=${OPTS:---io-threads 4 --priority-subnets 127.0.0.0/8}
NORMAL_N=${NORMAL_N:-2000000}
PRIO_N=${PRIO_N:-400000}
CLI="./valkey-cli -p $PORT"
IP=$(ifconfig | awk '/inet / && $2 != "127.0.0.1" { print $2; exit }')
[ -n "$IP" ] || { echo "FAIL no external address"; exit 1; }

$SERVER --port $PORT --save '' --appendonly no --daemonize yes --protected-mode no \
    $OPTS --logfile /data/qos_iothreads.log
sleep 1
$CLI ping >/dev/null || { echo "FAIL server did not start"; exit 1; }
echo "server $SERVER $OPTS, external address $IP, limit ${LIMIT}s"

./valkey-benchmark -h "$IP" -p $PORT -c 100 -n $NORMAL_N -P 8 -t set,get -q > /data/qos_normal.txt 2>&1 &
NORMAL=$!
./valkey-benchmark -h 127.0.0.1 -p $PORT -c 20 -n $PRIO_N -t set,get -q > /data/qos_prio.txt 2>&1 &
PRIO=$!

t=0
while [ $t -lt $LIMIT ]; do
    kill -0 $NORMAL 2>/dev/null || kill -0 $PRIO 2>/dev/null || break
    sleep 1
    t=$((t + 1))
done
status=PASS
for pid in $NORMAL $PRIO; do
    if kill -0 $pid 2>/dev/null; then
        status=FAIL
        kill $pid
    fi
done

echo "-- normal clients ($IP)"
tr '\r' '\n' < /data/qos_normal.txt | grep -E '^(SET|GET):' | tail -2
echo "-- priority clients (127.0.0.1)"
tr '\r' '\n' < /data/qos_prio.txt | grep -E '^(SET|GET):' | tail -2
$CLI info stats | tr -d '\r' | grep -E '^(io_threaded_poll_processed|eventloop_priority_cycles|rejected_priority_connections):'
$CLI shutdown nosave >/dev/null 2>&1
echo "$status both benchmarks finished in ${t}s (limit ${LIMIT}s)"
[ $status = PASS ]
