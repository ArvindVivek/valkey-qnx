#!/usr/bin/env bash
# quiet-ab.sh: the final A/B benchmark, in one command. Run it from WSL, in the
# repo, with the bundle built (`make qnx qnx-baseline qnx-tests bundle`, SDP
# environment sourced, WORK set) on a machine where nothing else is running.
#
#   scripts/quiet-ab.sh                 refuses to start if another QNX guest is running
#   scripts/quiet-ab.sh --allow-busy    runs anyway; the result is then "development numbers"
#
# What it does:
#   1. checks `qnx-guest.sh status`: only valkey-qnx may be running;
#   2. starts the valkey-qnx guest if it is not up (4 GB, ssh port 2303);
#   3. copies the bundle, sets net.inet.tcp.per_cpu_timers=0 (the io-sock hang
#      workaround, evidence/vm/hang/README.md), clears core dumps;
#   4. runs `REPS=5 ./run_ab.sh` on the guest in the background and watches it;
#      three failed polls in a row means the guest hung: it stops and says so;
#   5. copies ratios.csv and meta.txt to evidence/vm/ab/ and to media/ab-ratios.csv
#      (runs.csv and medians.csv hold absolute numbers and stay on the guest).
# Afterwards: CLIPS=5 video/make-clips.sh, and update the ratios in the README,
# docs/upstream-pr.md, submission/SUBMISSION.md, docs/voiceover-script.md and the
# codelab (`grep -rn 'development numbers' .` finds every place).
set -u

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WORK="${WORK:-/tmp/valkey-qnx-work}"
PORT="${GUEST_PORT:-2303}"
REPS="${REPS:-5}"
KEY="$HOME/.ssh/id_ed25519"
SSHO=(-o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o LogLevel=ERROR -o ConnectTimeout=8 -o ServerAliveInterval=10 -i "$KEY")
gssh() { ssh -n "${SSHO[@]}" -p "$PORT" root@127.0.0.1 "$@"; }

busy=$(qnx-guest.sh status | grep running | grep -v '^valkey-qnx:' || true)
if [ -n "$busy" ] && [ "${1:-}" != "--allow-busy" ]; then
    echo "other guests are running; stop them or pass --allow-busy (then the numbers are development numbers):"
    echo "$busy"
    exit 1
fi
[ -n "$busy" ] && echo "# other guests running: development numbers"

gssh true 2>/dev/null || qnx-guest.sh start valkey-qnx "$PORT" 6379:6379,6380:6380 || exit 1
[ -f "$WORK/valkey-qnx-vm.tgz" ] || { echo "no bundle at $WORK/valkey-qnx-vm.tgz (make bundle)"; exit 1; }
scp -q "${SSHO[@]}" -P "$PORT" "$WORK/valkey-qnx-vm.tgz" root@127.0.0.1:/data/ || exit 1
gssh 'rm -f /data/var/dumper/* ; cd /data && rm -rf qnx-x86_64 && tar -xzf valkey-qnx-vm.tgz && rm -f valkey-qnx-vm.tgz && sync' || exit 1
gssh 'sysctl net.inet.tcp.per_cpu_timers=0; df -k /data | tail -1'
gssh "cd /data/qnx-x86_64 && rm -rf evidence/ab && : > /data/ab.out && (REPS=$REPS nohup ./run_ab.sh > /data/ab.out 2>&1; echo FINISHED >> /data/ab.out) > /dev/null 2>&1 &"
echo "run_ab.sh started at $(date +%H:%M:%S); REPS=$REPS; 240 server runs at REPS=5, expect several hours"

fail=0
while :; do
    last=$(gssh 'tail -n 1 /data/ab.out' 2>/dev/null); rc=$?
    if [ $rc -ne 0 ]; then
        fail=$((fail + 1))
        [ $fail -ge 3 ] && { echo "the guest stopped answering at $(date +%H:%M:%S); last line seen: $last_ok"; echo "leave it as it is and see evidence/vm/hang/README.md"; exit 3; }
    else
        fail=0; last_ok=$last
        case $last in FINISHED) break ;; esac
    fi
    sleep 30
done
gssh 'tail -n 3 /data/ab.out'
mkdir -p "$ROOT/evidence/vm/ab" "$ROOT/media"
scp -q "${SSHO[@]}" -P "$PORT" 'root@127.0.0.1:/data/qnx-x86_64/evidence/ab/ratios.csv' 'root@127.0.0.1:/data/qnx-x86_64/evidence/ab/meta.txt' "$ROOT/evidence/vm/ab/" || exit 1
cp "$ROOT/evidence/vm/ab/ratios.csv" "$ROOT/media/ab-ratios.csv"
echo "ratios: $(($(wc -l < "$ROOT/evidence/vm/ab/ratios.csv") - 1)) rows in evidence/vm/ab/ratios.csv"
