#!/bin/sh
# loop.sh N [MODE]: repeat the cell that was running when the first A/B attempt
# hung (3000 idle, 50 active, pipeline 1; SEL then QNX, as in repetition 1),
# and every 10th iteration the whole 3000-idle block (its neighbours).
# MODE: ab (default, both servers), qnx (QNX backend on both sides), sel (select-4096 on both sides)
N=${1:-300}; MODE=${2:-ab}
cd /data/qnx-x86_64 || exit 1
mkdir -p /data/hang
case $MODE in
qnx) export A=/data/qnx-x86_64/valkey-server ;;
sel) export B=/data/qnx-x86_64/valkey-server-sel4096 ;;
esac
i=1
while [ $i -le "$N" ]; do
    if [ $((i % 10)) -eq 0 ]; then C="1 50 500"; P="1 16"; else C=50; P=1; fi
    echo "iter $i/$N mode $MODE clients '$C' pipe '$P' $(date -u +%H:%M:%S)" >>/data/hang/progress
    REPS=1 IDLE=3000 CLIENTS="$C" PIPE="$P" OUT=/data/hang/ab ./run_ab.sh >>/data/hang/out.log 2>&1
    rows=$(($(wc -l </data/hang/ab/runs.csv) - 1))
    echo "iter $i rows $rows" >>/data/hang/rows.log
    i=$((i + 1))
done
echo "DONE $N iterations mode $MODE $(date -u +%H:%M:%S)" >>/data/hang/progress
