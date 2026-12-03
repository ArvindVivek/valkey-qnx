#!/usr/bin/env bash
# make-clips.sh: record the terminal clips for the video.
#
# Every clip is a real session: the commands run on the QNX 8.0 guest over
# ssh (clips 1-3) or on the host over files in evidence/ (clips 4-5).
# Nothing is typed or pasted in afterwards. For each clip this writes
#
#   video/clips/<name>.cast   asciinema recording (asciinema play <file>)
#   video/clips/<name>.txt    the same session as plain text
#
# Needs: asciinema, the guest running with the bundle unpacked in
# $GUEST_DIR, and for clips 4-5 the files in evidence/vm.
#
#   GUEST_SSH   how to reach the guest (default: the QEMU port forward)
#   GUEST_DIR   where the bundle is unpacked (default /data/qnx-x86_64)
#   CLIPS       which clips to record (default: all five)
set -eu

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUT="$ROOT/video/clips"
GUEST_SSH="${GUEST_SSH:-ssh -q -p 2303 -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null root@127.0.0.1}"
GUEST_DIR="${GUEST_DIR:-/data/qnx-x86_64}"
CLIPS="${CLIPS:-1 2 3 4 5}"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
mkdir -p "$OUT"

# A guest clip is a small sh script. `sh -v` echoes each line as it runs,
# so the recording shows the command and then its output.
guest_clip() { # name, script on stdin
    local name=$1
    cat > "$TMP/$name.sh"
    scp -q -P 2303 -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null \
        "$TMP/$name.sh" "root@127.0.0.1:$GUEST_DIR/.clip.sh"
    record "$name" "$GUEST_SSH 'cd $GUEST_DIR && sh -v ./.clip.sh 2>&1; rm -f ./.clip.sh'"
}

record() { # name, command
    local name=$1 cmd=$2
    asciinema rec --overwrite -q --cols 110 --rows 34 -c "$cmd" "$OUT/$name.cast"
    # plain text: the output events of the cast, without escape codes
    python3 - "$OUT/$name.cast" > "$OUT/$name.txt" <<'EOF'
import json, re, sys
out = []
with open(sys.argv[1]) as f:
    next(f)
    for line in f:
        ev = json.loads(line)
        if ev[1] == "o":
            out.append(ev[2])
text = re.sub(r"\x1b\[[0-9;?]*[A-Za-z]", "", "".join(out)).replace("\r\n", "\n").replace("\r", "")
sys.stdout.write(text)
EOF
    echo "recorded $name: $(wc -l < "$OUT/$name.txt") lines"
}

for c in $CLIPS; do
case $c in
1) guest_clip 1-stock-valkey-does-not-start <<'EOF'
# Clip 1. Valkey 9.2.1 built for QNX with its own select() backend.
uname -a
./valkey-server-select --port 6390 --save '' | tail -2
# It only starts when it is capped at 127 clients:
./valkey-server-select --port 6390 --save '' --maxclients 127 --daemonize yes --logfile /dev/null
sleep 1
./valkey-cli -p 6390 info server | grep multiplexing_api
./valkey-cli -p 6390 config get maxclients
./valkey-cli -p 6390 shutdown nosave
# One more client and it fails again:
./valkey-server-select --port 6390 --save '' --maxclients 128 | tail -1
EOF
;;
2) guest_clip 2-the-port-starts-and-holds-clients <<'EOF'
# Clip 2. The same Valkey with the ionotify backend, default settings.
ulimit -n 4200
./valkey-server --port 6390 --save '' --daemonize yes --logfile /dev/null
sleep 1
./valkey-cli -p 6390 info server | grep -E '^os:|multiplexing_api'
./valkey-cli -p 6390 config get maxclients
# 3000 idle clients, held for 15 seconds:
./idlehold 127.0.0.1 6390 3000 15 &
sleep 8
./valkey-cli -p 6390 info clients | grep connected_clients
./valkey-cli -p 6390 ping
./valkey-cli -p 6390 set hello qnx
./valkey-cli -p 6390 get hello
wait
./valkey-cli -p 6390 shutdown nosave
EOF
;;
3) guest_clip 3-event-loop-tests-on-qnx <<'EOF'
# Clip 3. The event-loop tests, on QNX, against the real ae_qnx.c.
ulimit -n 4200
./ae_conformance 1000 | tail -6
./ae_file_events | tail -12
# The same seven tests in upstream's own GoogleTest binary, if it is on
# the guest (scripts/gtest-qnx.sh builds it and copies it there):
[ -x /data/valkey-unit-gtests ] && /data/valkey-unit-gtests --gtest_color=no --gtest_filter='AeFileEventsTest.*' 2>&1 | tail -5
EOF
;;
4) record 4-valkey-test-suite-counts "bash '$ROOT/video/tcl-counts.sh'"
;;
5) record 5-ionotify-to-select-ratios "bash '$ROOT/video/show-ratios.sh'"
;;
esac
done
