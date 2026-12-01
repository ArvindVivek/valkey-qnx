#!/bin/bash
# a64-guest.sh: the aarch64le QNX 8.0 guest for valkey-qnx under QEMU (TCG).
#
#   a64-guest.sh image     build the image with mkqnximage (needs the SDP package
#                          com.qnx.qnx800.target.qemuvirt, see evidence/aarch64le/RESULT.txt)
#   a64-guest.sh start     start QEMU daemonized, ssh on 127.0.0.1:2320
#   a64-guest.sh deploy    scp the bundle to /data and unpack it
#   a64-guest.sh run       uname, pidin info, run_vm_tests.sh, count_fds.sh; copy evidence back
#   a64-guest.sh stop      shut the guest down
#
# STATUS: only `image` has been run, and it failed (startup-qemu-virt is not
# in this SDP install). start/deploy/run/stop are untested; the QEMU command
# line is the one $QNX_HOST/../common/mkqnximage/qemu/runimage builds for
# aarch64le, with the bridge network replaced by user-mode networking.
set -u
A=$(cd "$(dirname "$0")/.." && pwd)/evidence/aarch64le   # evidence lands here
VM=$HOME/qnx-vm/vq-a64
PORT=2320
RAM=${RAM:-2G}        # the x86_64 guest needed 4G for M1 at 3900 clients (kern.ipc.maxsockets follows RAM)
BUNDLE=${BUNDLE:-${WORK:-/tmp/valkey-qnx-work}/valkey-qnx-vm.tgz}   # from: QNX_ARCH=aarch64le make qnx qnx-baseline qnx-tests bundle
KEY=$HOME/.ssh/id_ed25519
SSH_OPTS=(-o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o LogLevel=ERROR -o ConnectTimeout=20 -i "$KEY")
gssh() { ssh "${SSH_OPTS[@]}" -p "$PORT" root@127.0.0.1 "$@"; }
mkdir -p "$A"

case "${1:-}" in
image)
    source "$HOME/qnx800/qnxsdp-env.sh" >/dev/null
    mkdir -p "$VM" && cd "$VM" || exit 1
    mkqnximage --noprompt --type=qemu --arch=aarch64le --cpu=2 --ram="$RAM" \
        --secure-procfs=no --graphics=no --hostname=vq-a64 \
        --ssh-ident="$KEY.pub" --data-size=600 --data-inodes=20000
    ;;
start)
    cd "$VM" || exit 1
    [ -f output/ifs.bin ] || { echo "no output/ifs.bin: run '$0 image' first"; exit 1; }
    if [ -f output/qemu.pid ] && kill -0 "$(cat output/qemu.pid)" 2>/dev/null; then echo "already running"; exit 1; fi
    # OPT_AARCH64_VERSION=8 in output/options -> machine virt-4.2, cpu cortex-a57 (runimage).
    cmd=(qemu-system-aarch64 -machine virt-4.2 -cpu cortex-a57 -smp 2 -m "$RAM"
        -drive file=output/disk-qemu.vmdk,if=none,id=drv0 -device virtio-blk-device,drive=drv0
        -netdev "user,id=net0,hostfwd=tcp:127.0.0.1:${PORT}-:22" -device virtio-net-device,netdev=net0
        -object rng-random,filename=/dev/urandom,id=rng0 -device virtio-rng-device,rng=rng0
        -kernel output/ifs.bin -display none -serial file:output/console.log
        -pidfile output/qemu.pid -daemonize)
    [ -f output/build/qemu_options ] && cmd+=($(cat output/build/qemu_options))
    echo "${cmd[*]}" | tee "$A/qemu-cmdline.txt"
    "${cmd[@]}" || { echo "qemu failed to start"; exit 1; }
    for _ in $(seq 1 100); do      # TCG: allow 5 minutes
        if gssh -o BatchMode=yes true 2>/dev/null; then echo "vq-a64: up on port $PORT"; exit 0; fi
        sleep 3
    done
    echo "ssh did not answer; see $VM/output/console.log"; exit 1
    ;;
deploy)
    scp "${SSH_OPTS[@]}" -P "$PORT" "$BUNDLE" root@127.0.0.1:/data/ || exit 1
    gssh 'cd /data && tar -xzf valkey-qnx-vm.tgz && ls -l qnx-aarch64le'
    ;;
run)
    gssh 'uname -a' >"$A/uname.txt" 2>&1
    gssh 'pidin info' >"$A/pidin-info.txt" 2>&1
    gssh 'cd /data/qnx-aarch64le && ./run_vm_tests.sh; echo "RUN_VM_TESTS_RC=$?"' >"$A/run_vm_tests.txt" 2>&1
    gssh 'cd /data/qnx-aarch64le && ./count_fds.sh; echo "COUNT_FDS_RC=$?"' >"$A/count_fds.txt" 2>&1
    scp -r "${SSH_OPTS[@]}" -P "$PORT" root@127.0.0.1:/data/qnx-aarch64le/evidence "$A/guest"
    cp "$VM/output/console.log" "$A/console.log"
    tail -20 "$A/run_vm_tests.txt"; tail -3 "$A/count_fds.txt"
    ;;
stop)
    p=$VM/output/qemu.pid
    if [ -f "$p" ] && kill -0 "$(cat "$p")" 2>/dev/null; then
        gssh -o BatchMode=yes 'sync; shutdown -b' 2>/dev/null
        sleep 3
        kill "$(cat "$p")" 2>/dev/null
        echo "vq-a64: stopped"
    else
        echo "vq-a64: not running"
    fi
    ;;
*)
    echo "usage: $0 image|start|deploy|run|stop"; exit 2
    ;;
esac
