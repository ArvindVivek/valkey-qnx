#!/bin/bash
# hmon2.sh <guest> <remote-log>: poll every 20 s; 3 failed polls in a row = hang (exit 3, guest left as is).
name=$1; rlog=$2
D=/home/arvind/scratch/valkey-qnx
log=$D/hang/$name.mon.txt
fail=0
echo "--- monitor start $(date +%H:%M:%S) $rlog" >>"$log"
while :; do
    line=$(timeout 15 bash $D/qd.sh ssh $name "tail -n 1 $rlog" 2>/dev/null); rc=$?
    if [ $rc -ne 0 ]; then fail=$((fail + 1)); echo "$(date +%H:%M:%S) NO ANSWER rc=$rc ($fail)" >>"$log"
    else fail=0; echo "$(date +%H:%M:%S) $line" >>"$log"; fi
    case $line in DONE*) echo "finished: $line"; exit 0 ;; esac
    if [ $fail -ge 3 ]; then echo "HANG on $name at $(date +%H:%M:%S); last good line:"; grep -v 'NO ANSWER' "$log" | tail -n 1; exit 3; fi
    sleep 20
done
