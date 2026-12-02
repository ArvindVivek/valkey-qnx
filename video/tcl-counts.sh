#!/usr/bin/env bash
# tcl-counts.sh: show the result of Valkey's own Tcl suite from the two logs in
# evidence/vm (clip 4). The numbers are the ones each log reports in its own
# "Test Summary" line. `runtest` colors its output even into a file, so the
# color codes are stripped first.
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT/evidence/vm"
plain() { sed 's/\x1b\[[0-9;]*m//g' "$1"; }
echo "# Valkey's own test suite, external-server mode, same tests on both sides"
for pair in "Linux:t1-linux.txt" "QNX:t1-qnx.txt"; do
    name=${pair%%:*}; f=${pair#*:}
    printf '%-6s %s   %s\n' "$name" "$(plain "$f" | grep -a 'Test Summary' | head -1 | sed 's/^Test Summary: //')" \
        "$(plain "$f" | grep -a 'All tests passed' | head -1)"
done
echo "# the tests that failed on QNX:"
failed=$(plain t1-qnx.txt | grep -a '^\[err\]' | sed 's/ in tests\/.*//' | cut -c1-100)
echo "${failed:-(none)}"
echo "# server under test on QNX:"
head -3 t1-qnx-server.txt
