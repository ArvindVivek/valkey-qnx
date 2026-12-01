# Windows runbook

How the QNX phase was run on the Windows PC on 2026-11-30, written so the
same steps can be repeated. Every command below was run as shown unless a
line says otherwise. Task numbers refer to [build-plan.md](build-plan.md).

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
- **Ports.** ssh is forwarded from 127.0.0.1:2303, and 6379 for the Tcl
  suite. QEMU's user network forwards IPv4 only, and the guest sees every
  host client as 10.0.2.2. Both matter in section 5.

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

`run_vm_tests.sh` runs D3 (probe), T3, T2, T4, the patched server smoke
test, M1 and D4, and writes `evidence/summary.txt` on the guest; about 3
minutes. The probe's answers and the decisions taken from them are in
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

Both write to `$WORK/t1/`. The script starts the server the way
upstream's external-server CI job does and runs the same selection on
both sides, so the two counts can be compared. Four things are left out,
each because of how the test client reaches the guest and not because of
the server:

| Left out | Why |
|---|---|
| `--tags -ipv6` (3 tests) | They connect to `::1`. QEMU's user network forwards IPv4 only, so the connection is refused and the whole run aborts |
| `CONFIG SET rollback on apply error` | The test occupies a port on its own machine and expects the server to fail to bind it. The server is on another machine, binds it, moves there, and every later test loses the server |
| `XADD/XTRIM strip redundant LIMIT when rewriting for propagation` and `... strip every repeated LIMIT ...` | They open the server's AOF file by its path, on the test client's own disk. The file is on the guest |
| `unit/qos` | Its admission tests tell clients apart by source address (127.0.0.1 and 127.0.0.2). Through QEMU's NAT all of them arrive from 10.0.2.2 |

`--tags -slow` is upstream's own choice for external servers. Each of the
four was found by a run that stopped there: they end the whole run with
an exception instead of failing one test.

Count the results (the `sed` strips the color codes that `runtest` writes
even into a file):

```sh
video/tcl-counts.sh
```

## 6. Benchmarks (task 25)

```sh
ssh -p 2303 root@127.0.0.1 'cd /data/qnx-x86_64 && ./run_ab.sh'
```

Defaults: 5 repetitions x idle 0/100/1000/3000 x active 1/50/500 x
pipeline 1/16 x both backends, 240 server runs. The client
(valkey-benchmark) runs on the same guest, which costs both backends
alike. Output on the guest: `evidence/ab/ratios.csv` (QNX / SEL, the only
file that is published), `runs.csv` and `medians.csv` (absolute numbers
of QNX on a virtual guest: kept for our own checks, never published or
committed; `.gitignore` excludes them), and `meta.txt`.

**The ratios in this repo are development numbers.** They were measured
while other QNX guests and their builds were running on the same
24-thread PC. Before they are quoted anywhere final, run the benchmark
once more on a quiet machine: stop every other guest (`qnx-guest.sh
status`), close everything else, and run exactly this from WSL:

```sh
qnx-guest.sh start valkey-qnx 2303 6379:6379,6380:6380   # if it is not running
ssh -p 2303 root@127.0.0.1 'cd /data/qnx-x86_64 && rm -rf evidence/ab && REPS=5 ./run_ab.sh'
scp -P 2303 'root@127.0.0.1:/data/qnx-x86_64/evidence/ab/{ratios.csv,meta.txt}' evidence/vm/ab/
cp evidence/vm/ab/ratios.csv media/ab-ratios.csv
CLIPS=5 video/make-clips.sh
```

The numbers in the repo come from `REPS=3`. A first attempt with
`REPS=5` stopped in repetition 1 when the guest stopped answering on the
network; the cause was not found. If that happens again, note which cell
was running (`tail /data/run_ab.out` before it dies, or keep an ssh
session printing it), restart the guest, and report it: it has not been
ruled out that the backend is involved.

Then update the ratios quoted in the README, `docs/upstream-pr.md`,
`docs/submission-form.md`, `docs/voiceover-script.md` and the codelab
(`grep -rn 'development numbers' .` finds every place).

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

## 10. Before you leave

- [ ] `evidence/vm/summary.txt` has no FAIL
- [ ] `evidence/vm/probe.txt` and the filled day1-probes table
- [ ] `evidence/vm/t1-qnx.txt` and `t1-linux.txt`
- [ ] `evidence/vm/ab/ratios.csv` with 48 rows, and `media/ab-ratios.csv`
- [ ] `video/clips/` has five `.cast` files and five `.txt` files
- [ ] `qnx-guest.sh stop valkey-qnx`
- [ ] repo pushed
