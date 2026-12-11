# Sourced by the host shell of every pane in the valkey-qnx take (see lib.sh, TAKE_RC) and by demo.sh.
# Every pane is a shell on the QNX 8.0 guest: demo.sh runs `guest_shell` in it before frame 0.
GUEST_PORT=${GUEST_PORT:-2303}
SSH_OPTS=(-o LogLevel=ERROR -o BatchMode=yes -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o ConnectTimeout=5)
# guest: run one command on the guest (off camera: setup and checks).
guest() { ssh -n "${SSH_OPTS[@]}" -p "$GUEST_PORT" root@127.0.0.1 "$@"; }
# guest_shell: an interactive shell on the guest, in this pane.
guest_shell() { exec ssh -tt "${SSH_OPTS[@]}" -p "$GUEST_PORT" root@127.0.0.1; }
