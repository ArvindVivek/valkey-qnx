# Windows runbook

How the QNX phase was run on the Windows PC on 2026-11-30 and 12-01,
written so the same steps can be repeated. Every command below was run as
shown unless a line says otherwise. Task numbers refer to
[build-plan.md](build-plan.md).

**The target is a QEMU/KVM guest under WSL2 on Windows 11**, not VMware
and not hardware. VMware Workstation does not boot QNX on this PC while
Hyper-V is on, so the guest runs under QEMU 10.2 with KVM inside WSL2
(nested under Hyper-V). Every result in `evidence/vm/` comes from that
guest.

## 0. What you need

- Windows 11 with WSL2 (Ubuntu 26.04 here) and `qemu-system-x86_64` with
  `/dev/kvm` usable inside WSL.
- A myQNX account with a QNX SDP 8.0 license (the free non-commercial one
  is enough), installed through QNX Software Center **inside WSL** at
  `~/qnx800`.
- In WSL: `sudo apt install build-essential git tcl curl asciinema`. For
  the upstream checks also `pkg-config libgtest-dev libgmock-dev
  clang-format-18`.
- A work directory without spaces: `export WORK=~/work/valkey-qnx` (the
  default is `/tmp/valkey-qnx-work`). Never build on `/mnt/c`.
- A writable `/data` in WSL (`sudo install -d -o $USER -g $USER /data`).
  The Tcl suite's "Dumping an RDB" tests use the server's `dir`, which is
  `/data` on the guest, as a path on the test client too (section 5).
- Windows checkouts: `.gitattributes` keeps every file LF.

## 1. The guest (task 15)

The portfolio's launcher, `~/bin/qnx-guest.sh`, wraps `mkqnximage` and
QEMU. This entry needs more than the default image:

```sh
qnx-guest.sh build valkey-qnx --ram=4G --data-size=600 --data-inodes=20000
qnx-guest.sh start valkey-qnx 2303 6379:6379,6380:6380
qnx-guest.sh ssh valkey-qnx uname -a      # QNX valkey-qnx 8.0.0 ... x86pc x86_64
```

- **4 GB of RAM, because of sockets.** io-sock sizes `kern.ipc.maxsockets`
  from the RAM: 7408 with 2 GB, 9456 with 4 GB, and `sysctl` cannot raise
  it at run time (`EINVAL`). Our idle clients run on the guest too, so
  every connection uses two sockets. With 2 GB the 3900-client check
  stopped near 3600.
- **`/data`, 600 MB.** The bundle, the logs and the RDB files go to
  `/data`; `/tmp` on the image is too small.
- **Ports.** ssh is forwarded from 127.0.0.1:2303, 6379 for the Tcl suite
  and 6380 for the guest's clock server (section 5). QEMU's user network
  forwards IPv4 only, and the guest sees every host client as 10.0.2.2.
  Both matter in section 5.
- **After every boot, before any network load:**
  `sysctl net.inet.tcp.per_cpu_timers=0`. Without it a two-vCPU guest can
  stop answering on the network under sustained loopback load, because
  `io-sock` deadlocks inside itself (proof, reproducer and the one-line
  avoidance: [evidence/vm/hang/README.md](../evidence/vm/hang/README.md)). The
  setting is not persistent. `bench/run_vm_tests.sh` and `bench/run_ab.sh`
  set it themselves. If a guest does hang, leave it alone and capture it
  with `evidence/vm/hang/scripts/` before restarting.
- **Core dumps fill `/data`.** A crashing test (the gtest binary's
  `CmdFlagsTest` crash, upstream's) leaves 60 MB in `/data/var/dumper`; with
  600 MB of `/data` that stops the next `tar -xzf` with "No space left on
  device". `rm -f /data/var/dumper/*` and `sync` first.

## 2. Host gate and cross-build (tasks 16-19)

```sh
source ~/qnx800/qnxsdp-env.sh
qcc -V 2>&1 | grep gcc_ntox86_64
make test                                  # host gate: 21 passed, 0 failed
make qnx qnx-baseline qnx-tests bundle     # into $WORK/out/qnx-x86_64
```

`make qnx` always starts from a freshly patched tree. Logs:
`$WORK/qnx-build.log`, `qnx-base-select.log`, `qnx-base-sel4096.log`.
What the first `qcc` build needed is listed in
[patches/README.md](../patches/README.md).

## 3. Onto the guest (task 20)

```sh
scp -P 2303 $WORK/valkey-qnx-vm.tgz root@127.0.0.1:/data/
ssh -p 2303 root@127.0.0.1 'cd /data && tar -xzf valkey-qnx-vm.tgz && ls qnx-x86_64'
```

## 4. Probe and on-target checks (tasks 21-22)

```sh
ssh -p 2303 root@127.0.0.1 'cd /data/qnx-x86_64 && ./run_vm_tests.sh && ./count_fds.sh'
```

`run_vm_tests.sh` runs D3 (probe), T3, T2, T5 (the exact `long double`
formatting of patch 0001 against 20000 vectors made on the host), T4, the
patched server smoke test, M1 and D4, and writes `evidence/summary.txt` on
the guest: 13 lines, all PASS; about 3 minutes. The probe's answers and the decisions taken from them are in
[day1-probes.md](day1-probes.md). `count_fds.sh` counts the server's own
descriptors for the `maxclients 200` fallback, which turned out not to be
needed.

A note for scripts that run on the guest: QNX `grep` has no `\|`
alternation in basic patterns. Use `grep -E 'a|b'`.

## 5. Upstream Tcl suite (task 23)

```sh
scripts/tcl-external.sh qnx        # server on the guest, test client in WSL
scripts/tcl-external.sh linux      # same tests against a Linux server in WSL
```

Both write to `$WORK/t1/` (WORK must hold a built pristine tree: `make
test` makes one). The script starts the server the way upstream's
external-server CI job does and runs the same selection on both sides, so
the two counts can be compared. Four things are left out, each because of
how the test client reaches the guest and not because of the server:

| Left out | Why |
|---|---|
| `--tags -ipv6` (3 tests) | They connect to `::1`. QEMU's user network forwards IPv4 only, so the connection is refused and the whole run aborts |
| `CONFIG SET rollback on apply error` | The test occupies a port on its own machine and expects the server to fail to bind it. The server is on another machine, binds it, moves there, and every later test loses the server |
| `XADD/XTRIM strip redundant LIMIT when rewriting for propagation` and `... strip every repeated LIMIT ...` | They open the server's AOF file by its path, on the test client's own disk. The file is on the guest |
| `unit/qos` | Its admission tests tell clients apart by source address (127.0.0.1 and 127.0.0.2). Through QEMU's NAT all of them arrive from 10.0.2.2 |

Each was found by a run that stopped there: they end the whole run with
an exception instead of failing one test.

Two more things are about having two machines, and the script handles them
for the QNX side so that the tests run instead of being skipped:

- **The clock.** The `GETEX PXAT` and `MSETEX PXAT` tests compute an absolute
  expiry on the client and check the server's `PTTL` against it, so the two
  clocks must agree to a few milliseconds. The guest's clock was 93 ms behind;
  it fell 9.8 ms further behind in about 10 minutes while the guest sat idle,
  and drifted at most 0.04 ms in 20 seconds while the suite ran. The script starts a tiny
  time server on the guest (`tools/guest-clock.c`, through the 6380 port
  forward), steps the guest clock to ours with `tools/clocksync.sh` before the
  run and again every 20 seconds, and keeps the log in
  `$OUT/clock-sync.txt`. It measures through a TCP time server and not through
  an ssh command: starting a process on the guest sits inside an ssh round trip
  and made the first attempt wrong by about 9 ms, which is why the two PXAT
  tests still failed after a first sync (`evidence/vm/clock-sync.txt`).
- **The RDB dump.** The two "Dumping an RDB" tests have `valkey-cli --rdb` write
  to the server's `dir`, rename the file in the Tcl client's own process, and
  tell the server to reload it: they need one filesystem. In the Tcl tree the
  script replaces `src/valkey-cli` with `scripts/tcl-cli-proxy.sh`, which for
  those two calls (and only those) runs the guest's own `valkey-cli` over ssh,
  copies `cli.rdb` to `dump.rdb` on the guest, and copies it back to the same
  path on this machine so the client's rename has a file. Every other cli call
  runs the real binary here.

Count the results (the `sed` strips the color codes that `runtest` writes
even into a file):

```sh
video/tcl-counts.sh
```

Result of the last run, 2026-12-01: see [the README](../README.md) and
`evidence/vm/t1-qnx.txt`.

## 6. Benchmarks (task 25)

```sh
ssh -p 2303 root@127.0.0.1 'sysctl net.inet.tcp.per_cpu_timers=0; cd /data/qnx-x86_64 && REPS=5 ./run_ab.sh'
```

Defaults: 5 repetitions x idle 0/100/1000/3000 x active 1/50/500 x
pipeline 1/16 x both backends, 240 server runs, several hours. The client
(valkey-benchmark) runs on the same guest, which costs both backends
alike. Output on the guest: `evidence/ab/ratios.csv` (QNX / SEL, the only
file that is published), `runs.csv` and `medians.csv` (absolute numbers
of QNX on a virtual guest: kept for our own checks, never published or
committed; `.gitignore` excludes them), and `meta.txt`.

**The ratios in this repo are from the quiet-machine run of 2026-12-01**
(one guest, idle PC, 56 minutes; `evidence/vm/ab/host-load.txt`). The runs
before it were development numbers, taken while other QNX guests and their
builds were running on the same 24-thread PC, and were replaced. To repeat
it, **the one command** (stop every other guest first, `qnx-guest.sh
status`, and close everything else; the bundle must be built):

```sh
scripts/quiet-ab.sh
```

It refuses to start while another guest is running, starts the
`valkey-qnx` guest if needed, copies the bundle, sets the sysctl, runs
`REPS=5 ./run_ab.sh`, watches it (three failed polls in a row means a hang,
exit code 3, guest left as it is), and copies `ratios.csv` and `meta.txt` to
`evidence/vm/ab/` and `media/ab-ratios.csv`. Then:

```sh
CLIPS=5 video/make-clips.sh
```

and change the ratios quoted in the README, `docs/design.md` (section 4),
`docs/upstream-pr.md`, `docs/submission-form.md`, `docs/voiceover-script.md`
and the codelab.

`scripts/quiet-ab.sh --allow-busy` runs it with other guests on; the numbers are then
development numbers. With the sysctl set, one
5-repetition run completed without the guest stopping
([evidence/vm/ab/meta.txt](../evidence/vm/ab/meta.txt)). The first attempt
without it (2026-11-30) stopped in repetition 1 when `io-sock` deadlocked;
the cause is proven and is not in this code
([evidence/vm/hang/README.md](../evidence/vm/hang/README.md)).

## 7. Bring the evidence home (task 27)

```sh
scp -r -P 2303 root@127.0.0.1:/data/qnx-x86_64/evidence /tmp/ev && cp -r /tmp/ev/. evidence/vm/
cp $WORK/t1/t1-qnx.txt $WORK/t1/t1-linux.txt $WORK/t1/t1-qnx-server.txt evidence/vm/
```

Commit `evidence/` (text only; no binaries, no QNX images, no SDP files;
`runs.csv` and `medians.csv` are ignored by git).

## 8. Clips for the video

```sh
video/make-clips.sh        # all five; CLIPS="1 2" for some
```

It records each clip with asciinema on the real guest and writes a
`.cast` and a plain-text transcript to `video/clips/`. What each clip
shows is in [video-script.md](video-script.md). Capture only; the video
is edited elsewhere.

## 9. The qnx-ports recipe and aarch64le (tasks 26, 31)

```sh
scripts/run-ports-recipe.sh                      # x86_64 and aarch64le, into $WORK/ports/stage
make qnx qnx-baseline qnx-tests QNX_ARCH=aarch64le
```

Both were run; logs in `evidence/build/`. The x86_64 server the recipe
installs was started on the guest (`evidence/vm/recipe-smoke.txt`). No
aarch64le binary has been run: there is no hardware.

## 10. Other checks that were run

| What | How | Evidence |
|---|---|---|
| Upstream's whole gtest binary | cross-build `valkey-unit-gtests` as in build-plan.md D6 (the recipe is in `evidence/vm/gtest/`), run on the guest | `evidence/vm/gtest/gtest-qnx-v2.txt` |
| QoS hook | start the server with `--priority-subnets 127.0.0.0/8`, run `valkey-benchmark`, read `eventloop_priority_cycles` | `evidence/vm/qos-check.txt` |
| Patched `unstable` | `BUILD=1 scripts/check-unstable.sh`, then `make -f build/qnx.mk` with `WORK` holding a `patched` symlink to that tree, bundle, `./run_vm_tests.sh` on the guest | `evidence/vm/unstable/` |
| The hang | `probes/iosock_soak.c` and `evidence/vm/hang/scripts/` | `evidence/vm/hang/README.md` |
| Where the time goes in the slow corner | `probes/notify_cost.c` (`./notify_cost 1500 30` on the guest) | `evidence/vm/notify-cost.txt` |
| M5, the MsgSend front door | `modules/qnxmsg/test.sh`, `bench.sh` on the guest (`SETUP="..." sh bench.sh /data/qnx-x86_64`) | `evidence/vm/m5/` |
| Where the time goes in the server | stats builds of the patched tree: copy `$WORK/patched`, delete its `src/*.o`, `make` with `CFLAGS="-DAE_QNX_STATS=1 -DAE_QNX_PROMOTE_FIRES=N"` for N = 1, 2, 3; on the guest `AE_QNX_STATS=/data/statsN.txt A=valkey-server-sel4096 B=valkey-server-statsN IDLE=3000 CLIENTS="1 50 500" PIPE="1 16" REPS=2 OUT=/data/scN ./run_ab.sh` | `evidence/vm/slow-corner-promotion.txt` |

## 11. aarch64le: the one step that needs the owner

The aarch64le server cross-builds (`make qnx qnx-baseline qnx-tests
QNX_ARCH=aarch64le`; log: `evidence/build/`). Running it on an emulated
aarch64le guest needs a boot image, and `mkqnximage --type=qemu
--arch=aarch64le` stops at "Host file 'startup-qemu-virt' not available":
this SDP install does not have the package that holds `startup-qemu-virt` and
`devb-virtio`. Everything is in `evidence/aarch64le/`.

**What the owner does, once** (needs the myQNX sign-in, which nobody else can
do; the sign-in is not stored anywhere in this repo and must not be):

1. In WSL, start QNX Software Center: `~/qnx/qnxsoftwarecenter/qnxsoftwarecenter`
   (it is a GUI; WSLg shows it).
2. Sign in with the myQNX account (the account or log-in button of the window).
3. Select the installation `~/qnx800` (QNX SDP 8.0).
4. In the list of available packages search for `qemuvirt`, tick
   **`com.qnx.qnx800.target.qemuvirt`** (version 0.2.1.00087T202507241124L is
   the newest listed), and apply or install. Accept the dependencies it
   pulls in; the first one that needs the sign-in is
   `com.qnx.qnx800.osr.libyuv`.
5. Check: `find ~/qnx800 -name startup-qemu-virt` prints a path.

(The labels in steps 2 to 4 are from the tool's documentation, not clicked
through here; the command line does the same and shows its progress:
`~/qnx/qnxsoftwarecenter/qnxsoftwarecenter_clt -myqnx.user <email>
-myqnx.password <password> -installPackage
com.qnx.qnx800.target.qemuvirt -destination ~/qnx800`. Do not paste
credentials into a file, and keep `~/.qnx/swupdate/qnxsoftwarecenter-*.log`
out of any repo: they hold session cookies.)

**Then**, in WSL as arvind, from the repo (`tools/a64-guest.sh`; only `image`
has been run so far, and it is the step that fails today):

```sh
QNX_ARCH=aarch64le make qnx qnx-baseline qnx-tests bundle
RAM=4G bash tools/a64-guest.sh image
RAM=4G bash tools/a64-guest.sh start      # QEMU on TCG, ssh on 127.0.0.1:2320
bash tools/a64-guest.sh deploy
bash tools/a64-guest.sh run               # uname, pidin info, run_vm_tests.sh, count_fds.sh
bash tools/a64-guest.sh stop
```

and keep the output in `evidence/aarch64le/`. `start`, `deploy` and `run` have
never been executed, so expect to fix the script on first use; the QEMU line
in `start` is the one the SDP's own `runimage` builds, with user-mode
networking in place of the bridge.

## 12. Before you leave

- [ ] `evidence/vm/summary.txt`: 13 lines, no FAIL
- [ ] `evidence/vm/probe.txt` and the filled day1-probes table
- [ ] `evidence/vm/t1-qnx.txt` and `t1-linux.txt`
- [ ] `evidence/vm/ab/ratios.csv` with 48 rows, and `media/ab-ratios.csv`
- [ ] `video/clips/` has five `.cast` files and five `.txt` files
- [ ] `rm -f /data/var/dumper/*` on the guest, then `qnx-guest.sh stop valkey-qnx`
- [ ] repo pushed
