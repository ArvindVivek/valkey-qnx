#!/usr/bin/env bash
# show-ratios.sh: print media/ab-ratios.csv as a table (clip 5). Ratios
# are ionotify (ae_qnx.c) over select() rebuilt for 4096 fds, medians of
# one interleaved run on one QNX guest. Above 1 is higher: good for
# requests per second, bad for p99 latency and CPU.
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
f="$ROOT/media/ab-ratios.csv"
echo "# ionotify / select(4096) on the same QNX 8.0 guest (QEMU/KVM), $(grep -c . "$f") lines incl. header"
grep '^#' "$ROOT/media/ab-ratios.meta.txt" 2>/dev/null
echo
echo "# GET, pipeline 1"
awk -F, 'NR == 1 || ($3 == 1 && $4 == "GET")' "$f" | column -s, -t
echo
echo "# GET, pipeline 16"
awk -F, 'NR == 1 || ($3 == 16 && $4 == "GET")' "$f" | column -s, -t
