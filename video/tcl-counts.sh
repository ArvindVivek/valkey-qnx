#!/usr/bin/env bash
# tcl-counts.sh: count the results of Valkey's own Tcl suite in the two
# logs in evidence/vm (clip 4). `runtest` colors its output even into a
# file, so the color codes are stripped before counting.
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT/evidence/vm"
count() { sed 's/\x1b\[[0-9;]*m//g' "$2" | grep -c "^\[$1\]"; }
echo "# Valkey's own test suite, external-server mode, same tests on both sides"
for f in t1-linux.txt t1-qnx.txt; do
    printf '%-14s ok=%s err=%s exception=%s   %s\n' "$f" "$(count ok "$f")" "$(count err "$f")" \
        "$(count exception "$f")" "$(sed 's/\x1b\[[0-9;]*m//g' "$f" | grep -a 'All tests passed' | head -1)"
done
echo "# the tests that failed on QNX:"
failed=$(sed 's/\x1b\[[0-9;]*m//g' t1-qnx.txt | grep -a '^\[err\]' | sed 's/ in tests\/.*//' | cut -c1-100)
echo "${failed:-(none)}"
echo "# server under test in t1-qnx.txt:"
head -3 t1-qnx-server.txt
