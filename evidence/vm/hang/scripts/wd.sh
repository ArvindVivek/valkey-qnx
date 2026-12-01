#!/bin/sh
# wd.sh: guest watchdog, run at priority 30 (above io-sock's 21). Every 10 s
# it writes one status block to the serial console, which QEMU logs on the host.
while :; do
    {
        echo "WD $(date -u +%H:%M:%S) socks=$(sysctl -n kern.ipc.numopensockets 2>/dev/null) $(pidin info | sed -n 1p | sed 's/.*\(FreeMem:[^ ]*\).*/\1/') | $(tail -1 /data/hang/progress 2>/dev/null) | $(tail -1 /data/hang/out.log 2>/dev/null)"
        pidin -F "%N %J" | grep -e valkey -e idlehold -e io-sock | sort | uniq -c | tr '\n' ';'
        echo
        pidin -F "%a %b %N %p %J" | grep -e RUNNING -e READY | grep -v -e pidin -e grep | tr '\n' ';'
        echo
    } >/dev/ser1 2>&1
    sleep 10
done
