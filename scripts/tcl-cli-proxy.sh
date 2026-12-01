#!/bin/sh
# tcl-cli-proxy.sh: stands in for src/valkey-cli in the Tcl test tree of an
# external-server run against the QNX guest (scripts/tcl-external.sh installs it).
#
# Upstream's "Dumping an RDB" tests assume the test client and the server
# share one filesystem. They run `valkey-cli --rdb $dir/cli.rdb`, where $dir is
# the server's `dir`, then rename that file to $dir/dump.rdb in the client's
# Tcl process and ask the server to `debug reload` it. With the server on the
# guest and the client in WSL there is no shared filesystem, so for those
# invocations (and only those) this wrapper:
#   1. runs the guest's own valkey-cli over ssh against the server on the
#      guest's loopback, which writes cli.rdb in the server's dir on the guest;
#   2. copies it to dump.rdb there, which is what the client's rename does on a
#      shared filesystem, so the server's `debug reload` loads the file the
#      cli really received over replication;
#   3. copies cli.rdb back to the same path on this machine, so the client's own
#      `file rename` has a file to rename. This needs the server's dir (/data)
#      to exist here and be writable (docs/windows-runbook.md section 5).
# Every other invocation runs the real cli here, unchanged.
REAL="$(dirname "$0")/valkey-cli.real"
PORT="${GUEST_PORT:-2303}"
SSHO="-o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o LogLevel=ERROR -q"
for a in "$@"; do
    case "$a" in
        --rdb|--functions-rdb)
            args=""; path=""; prev=""
            while [ $# -gt 0 ]; do
                case "$1" in
                    -h|-p) shift 2; continue ;;
                esac
                case "$prev" in --rdb|--functions-rdb) path=$1 ;; esac
                args="$args '$1'"; prev=$1; shift
            done
            dir=$(dirname "$path")
            # shellcheck disable=SC2086
            ssh -n -p "$PORT" $SSHO root@127.0.0.1 \
                "cd ${GUEST_DIR:-/data/qnx-x86_64} && ./valkey-cli -h 127.0.0.1 -p ${QNX_SERVER_PORT:-6379} $args && cp '$path' '$dir/dump.rdb'" || exit $?
            # shellcheck disable=SC2086
            scp -q -P "$PORT" $SSHO "root@127.0.0.1:$path" "$path" || exit $?
            exit 0 ;;
    esac
done
exec "$REAL" "$@"
