# Handoff: the nine open items (2026-11-30, evening)

This file is the whole brief for whoever continues. The work was stopped part-way
on the owner's instruction; nothing below is finished unless it says "done".
Every number here was measured while other QEMU guests were running on the same
host, so all performance figures are **development numbers**.

## 0. Where things are

| Thing | Where |
|---|---|
| Repo (build here) | WSL Ubuntu, user `arvind`: `/home/arvind/qnx/valkey-qnx` |
| Windows clone (pull only) | `C:\Users\arvin\Documents\Hackathons\QNX Global Hackathon 2026\valkey-qnx` |
| Private scratch | `/home/arvind/scratch/valkey-qnx` (called `$D` below). Not in git. |
| Build trees | `$D/work/{pristine,patched,base-select,base-sel4096,out/qnx-x86_64}`; always pass `WORK=$D/work` |
| SDP | `source ~/qnx800/qnxsdp-env.sh` |
| Guest launcher | `bash $D/qd.sh start <name> <ssh-port> [ram] [extra]`, also `stop|hmp|ser|ssh|scp|get|run`. `SMP=1 bash $D/qd.sh start ...` gives one vCPU (default 2). Each guest has a gdb stub at `~/qnx-vm/<name>/output/gdb.sock`. |
| Guests of this repo | `valkey-qnx` (ssh port 2303, 4G, the work guest), `vq-hang` (4G), `vq-hang2` (2G), `vq-gtest`, `vq-m5`. **All five are stopped.** Their disks are kept in `~/qnx-vm/<name>/`. |
| Other agents' guests | ports 2301, 2302, 2304, 2305 (and 2222). Never touch them. |

How to run anything from Windows: write a script file under `$D` (PowerShell
mangles `$` and quotes), then

    wsl -d Ubuntu -u root -- bash /home/arvind/scratch/valkey-qnx/fixperm.sh
    wsl -d Ubuntu -u root -- su - arvind -c "bash /home/arvind/scratch/valkey-qnx/<script>.sh 2>&1"

Commands longer than about three minutes get moved to the background by the
harness; start those in the background on purpose.

Commit with `bash $D/ci.sh <message-file> <paths...>` (it sets the identity and
appends the trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`).
`git pull --rebase` before `git push origin main`. Never commit SDK files,
images, keys. Never open a PR or issue. Publish only ratios, never absolute
throughput (`runs.csv` and `medians.csv` are gitignored).

Build and deploy cycle:

    cd ~/qnx/valkey-qnx && source ~/qnx800/qnxsdp-env.sh
    make WORK=$D/work qnx qnx-baseline qnx-tests bundle   # qnx-tests re-extracts work/patched
    bash $D/deploy.sh                                     # scp the bundle to guest port 2303, untar in /data/qnx-x86_64

The patches are hand-maintained diffs. After editing `src/ae_qnx.c`, or
`src/util.c` / `src/listpack.c` inside `$D/work/patched`, run `bash $D/regen.sh`:
it rewrites those sections of `patches/0001` and `patches/0002` and re-runs
`scripts/fetch-and-build.sh prepare` to prove all three patches apply.

**After every guest boot, before any network load:**

    sysctl net.inet.tcp.per_cpu_timers=0

Item 1 says why. It is not persistent.

## State of the tree at handoff

Committed and pushed in this session (newest last):

- `c2cbd86` modules/qnxmsg (M5) and its evidence
- `0eb5828` gtest evidence
- `e6101cb` aarch64le record and `tools/a64-guest.sh`
- then, in the wrap-up: probes, hang evidence, the long-double fix (patch 0001),
  backend v2 (patch 0002, `src/ae_qnx.c`, simulator, conformance test), this file.
  `git log --oneline -12` shows them.

**Docs are behind the code.** `README.md`, `docs/design.md`, `patches/README.md`
(file and line counts, rows for `listpack.c` and `util.c`), `docs/build-plan.md`,
`docs/windows-runbook.md`, `docs/upstream-pr.md`, `docs/submission-form.md`,
`docs/voiceover-script.md` and the codelab still describe backend v1 (which
called `poll()`), the old counts and the old open lists. That is item 9.

What has been verified on backend v2, and what has not:

| Check | v2 result |
|---|---|
| Host conformance, epoll | 40/40 (run) |
| Host conformance, QNX simulator | 50/50 (run); `AE_QNX_ANY_SERVER` build 42/42 (run) |
| Guest `./ae_conformance 1000` | 40/40 (run) |
| Guest `./ae_file_events` (gtest_lite) | 8/8 (run) |
| Guest `run_vm_tests.sh` (was 12 PASS on v1) | **not rerun** |
| Tcl suite against the guest (was 3260 ok / 9 err on v1) | **not rerun** |
| Upstream gtest binary on the guest | **not rerun** |
| Full host `make test` | **not rerun** since v2 and the util.c change |

Run those four first. If v2 breaks something that cannot be fixed quickly, v1 is
`$D/v2/ae_qnx_v1.c` and git history (`c568c31`).

## Item 1. Guest hang: root-caused, not ours. Avoidance found; docs not written.

**Status: cause proven; avoidance supported by a partial run; documentation outstanding.**

Finding. `io-sock` (the QNX 8.0 network stack, FreeBSD-derived, build
`networking_io-sock_br-qnx-806-rel_be-800`) deadlocks inside itself. The thread
"netisr 0" is in `tcp_do_segment -> tcp_timer_activate -> callout_reset_sbt_on ->
callout_cpu_switch (kern_timeout.c) -> spinlock_enter -> __critical_enter
(sys/qnx/stubs.c:572)`. It holds the per-CPU callout lock and spins with
`sched_yield` waiting for one of io-sock's "virtual CPUs". Both virtual CPUs are
owned by "resmgr chan" threads that are blocked (STATE_MUTEX) on that same
callout lock. Other io-sock threads spin in `__critical_enter` too. Everything
that goes through a socket stops (ssh, sysctl); the kernel, the serial console
and QEMU stay alive.

Proof it is not Valkey and not the ionotify backend, in `evidence/vm/hang/`:

- `4g-valkey-qnx-backend.iosock.txt`: 4 GB guest, A/B loop, hung at iteration 9 with the QNX-backend server running.
- `2g-valkey-select-server.iosock.txt`: 2 GB guest, hung at iteration 4 with the **select** server running.
- `4g-no-valkey-soak.iosock.txt`: **no Valkey code at all**. `probes/iosock_soak.c` (blocking `read`/`write` only; 3000 idle + 50 active loopback TCP connections, 2000 round trips per iteration) hung after iteration 43 of 300, about two minutes in, with the same backtrace.

Trigger. `net.inet.tcp.per_cpu_timers` defaults to 1, so TCP timer callouts
migrate between CPUs (`callout_cpu_switch`) under load on a 2-vCPU guest.

Avoidance, and how strong the evidence is:

- `sysctl net.inet.tcp.per_cpu_timers=0`: the same soak reached **iteration 538 of 1000 with no hang** when it was stopped for the handoff (`soak-per_cpu_timers-0.txt`, `soak-monitor.txt`). With the default it hung at 43. Strong, but the planned 1000 was not completed.
- One vCPU (`SMP=1`): the Valkey A/B loop reached iteration 10 of 300 with no hang when stopped (`loop-1vcpu.txt`); with two vCPUs the same guest hung at iteration 4. Weak; it is slow and was cut short.

How the diagnostics work (copies in `evidence/vm/hang/scripts/`, originals in `$D/hang/`):

- `loop.sh N [ab|qnx|sel]` runs on the guest: repeats the 3000-idle/50-active cell; progress in `/data/hang/progress`.
- `wd.sh` runs on the guest at priority 30 and writes a status block to the serial console every 10 s (QEMU logs it on the host), so there is a record after the network dies.
- `hmon2.sh <guest> <remote-log>` runs on the host: polls over ssh every 20 s; three failed polls in a row means a hang, exit code 3, guest left untouched.
- `cap2.sh <guest>` attaches gdb to the QEMU gdb stub with `procnto-smp-instr.sym` and `$QNX_TARGET/x86_64/sbin/io-sock.sym`, finds io-sock's load base, and dumps every io-sock thread with state, priority and backtrace into `$D/hang/<guest>.iosock.txt`. `gdb5.sh <guest> <base>` prints the owners of the virtual-CPU mutexes and of the callout lock (owner tid is `word & 0xffff`).
- Soak: `qcc -Vgcc_ntox86_64 -D_QNX_SOURCE -O2 -Wall -o iosock_soak probes/iosock_soak.c -lsocket`, then on the guest `./iosock_soak 300 3000 50 2000`.

Next steps:

1. Optional but cheap: let the `per_cpu_timers=0` soak run all 1000 iterations once (about 35 minutes) and replace `soak-per_cpu_timers-0.txt`.
2. Write `evidence/vm/hang/README.md` (cause, the three reproductions, trigger, avoidance) from the text above.
3. Add the sysctl to the guest setup in `docs/windows-runbook.md`, to `bench/run_ab.sh` and `bench/run_vm_tests.sh` (set it at the top), and replace every "unexplained guest hang" sentence in README, build plan and submission form.
4. No regression test in our code is needed, since the fault is not in it; `probes/iosock_soak.c` is the reproducer.

## Item 2. Upstream gtest binary on QNX: classified; QoS rerun outstanding.

**Status: done except one confirming run.** Evidence in `evidence/vm/gtest/`.

- Before: 964 ran, 933 passed, 25 failed, 6 skipped. Pristine 9.2.1 on Linux: 957 ran, 937 passed, 16 failed, 4 skipped.
- 16 failures are upstream's and fail identically on pristine Linux (2 `ObjectTest`, 8 `ThrottleTest`, 6 `ThrottleReplTest`; they pass alone, so they are order-dependent). Names are in the evidence files.
- 1 was QNX-caused and is fixed: `ListpackTest.listpackLpNextRandomCC`. QNX `rand()` returns 0 right after `srand(0)`, and `lpNextRandom()` then picks an element with nothing remaining. Fix `if (remaining == 0) return NULL;` in `src/listpack.c`, in patch 0001. After: 934 passed, 24 failed.
- 8 need the high-priority (QoS) event loop: six `SocketPrioritizationTest.*` and two `ConnTypes/SocketPrioritizationConnTest.*/0`. Backend v2 implements the hook (item 6). **They have not been run against v2.** Expected result: 16 failures left, all upstream's.
- 2 extra skips are jemalloc-only tests; `EpollFairnessTest` is Linux-only.
- The `CmdFlagsTest` crash is upstream's: `BgIterationTest` fills the static command table, `CmdFlagsTest::SetUp` fills it again and trips the assert at `server.c:3536`; `ClusterIOOffloadTest` teardown has set `server.logfile = NULL`, so the assert report itself segfaults at `server.c:199`. Reproduced on pristine Linux with a three-suite filter (`cmdflags-crash-linux`).

Next step: rebuild the upstream gtest binary for QNX against the current patched
tree (the subagent's build recipe and scripts are in `$D/agent-gtest/`), run it on
a guest, save as `evidence/vm/gtest/gtest-qnx-v2.txt`, and correct "six QoS tests"
to eight in `docs/build-plan.md`.

## Item 3. The nine Tcl failures: 5 fixed in code (suite not rerun), 4 not started.

Baseline: QNX 3260 ok / 9 err, Linux 3271 ok / 0 err (`evidence/vm/t1-qnx.txt`).

**Five long-double failures (INCRBYFLOAT x2, HINCRBYFLOAT x2, INCREX): fix written and verified at function level.**
QNX libc's `printf("%.17Lf")` is not exact (it printed 9558322749.49999999999900000
for a value that is exactly ...49.5; 14294 of 20000 test vectors differed from
glibc). Patched `src/util.c` now has `ld2stringFixed17()` (exact integer
arithmetic, round-half-even) under `#if defined(__QNX__) || defined(LD2STRING_EXACT_FIXED)`,
used for `LD_STR_HUMAN`. Verified: 3,000,000 values against glibc on the host, 0
mismatches; 20000 Linux-generated vectors checked on the QNX guest, 0 mismatches.
Test source: `tests/ld_fixed17_test.c` (modes: default, `gen N`, `check FILE`). It
includes a generated header `ld_fixed17_gen.h`, cut out of the patched `util.c`
with awk between that `#if` line and its `#endif`; see `$D/ld/t1.sh` for the exact
commands.

Next steps: (a) wire `ld_fixed17_test` into `scripts/run-tests.sh`, `build/qnx.mk`
and `bench/run_vm_tests.sh`; (b) rerun the suite, `WORK=$D/work OUT=$D/work/t1
scripts/tcl-external.sh qnx` and `... linux` (about 25 minutes each, run in the
background), and confirm the five pass.

**Two PXAT failures (GETEX PXAT, MSETEX PXAT): not started.** The test computes an
absolute expiry on the test client (WSL) and asserts the server's PTTL is at most
10000; it read 10093. `evidence/vm/clock-offset.txt` shows the guest clock 93 ms
behind the host. So it is clock skew between two machines, not Valkey. Plan: set
the guest's `CLOCK_REALTIME` a few milliseconds *ahead* of the host just before
the run (a tiny guest tool calling `clock_settime` with a time sent from the
host, corrected by half the ssh round trip), rerun those two tests with
`--single unit/type/string`, and keep the before/after as evidence.

**Two RDB-dump failures (valkey-cli "Dumping an RDB", functions only yes/no): not
started.** The test runs `valkey-cli --rdb` on the client machine but writes to
the *server's* `dir` (`/data/cli.rdb`), which does not exist in WSL. Plan: make
the same path exist on both sides (mount the guest's `/data` at `/data` in WSL
with sshfs, or create `/data` in WSL writable by `arvind` if the test only needs
the client to write there and then read it back; read
`tests/integration/valkey-cli.tcl`, proc `test_valkey_cli_rdb_dump`, first). If
neither works, the proof that external mode cannot run it is that the test calls
`debug reload`-style checks on a file the server must also see.

## Item 4. M5 and the REPS=5 A/B: M5 done; A/B not rerun.

**M5: done**, commit `c2cbd86`. `modules/qnxmsg/` (module, client, `test.sh`,
`bench.sh`, README). On the guest: `test.sh` 71 passed, 0 failed
(`evidence/vm/m5/qnxmsg-test.txt`). Ratios in `evidence/vm/m5/qnxmsg-ratios.csv`
(one client, 5 repetitions, development numbers): SET over MsgSend is 11.12x the
throughput of valkey-benchmark over TCP loopback, GET 13.13x. Limits are in its
README (no ACL or auth, one request at a time, aarch64le compiled only). Raw
numbers in `$D/agent-m5/raw/` are not for publication.

**REPS=5 A/B: not started.** On the work guest, after the sysctl:

    cd /data/qnx-x86_64 && REPS=5 OUT=/data/ab ./run_ab.sh

(read the head of `bench/run_ab.sh` for `A`, `B`, `IDLE`, `CLIENTS`, `PIPE`).
It takes hours; run it with `nohup` on the guest and watch it with `hmon2.sh`.
Then regenerate `evidence/vm/ab/ratios.csv`, labelled as development numbers
until the coordinator's quiet run.

## Item 5. Slow corner (500 active on 3000 idle): rewritten, improved, still slower than select.

**Status: in progress.** Backend v2 is in `src/ae_qnx.c` and patch 0002.

What v1 did wrong, from counters (`evidence/vm/slow-corner-v1-v2-stats.txt`): in
that cell v1 made 1,104,648 arm calls and polled 1,104,645 fds for 210,122 events
that fired: about five kernel messages per event.

What v2 does: a pulse is a hint; each armed fd of the pulsed bucket is asked with
one `ionotify(fd, _NOTIFY_ACTION_POLLARM, ...)`, which answers "ready" or re-arms
in the same message, so `poll()` is gone. Fds are split into quiet and busy
buckets so idle connections are not rescanned. v2 in the same cell: 210,131 arm
calls and 322,649 scan calls for 210,128 fired, about 2.5 messages per event.

Before/after, same guest, same session, **one repetition, instrumented builds**,
ratio of QNX backend to select-4096:

| | throughput | p99 | CPU |
|---|---|---|---|
| v1, GET / SET | 0.45 / 0.44 | 2.73 / 2.95 | 2.41 |
| v2, GET / SET | 0.66 / 0.63 | 0.94 / 2.49 | 1.74 |

So v2 is better than v1 here but still at about two thirds of select. (The
earlier published 0.57 to 0.65 for v1 came from a different session; do not mix
the two.)

Why it is still slower, as far as known: select asks about all 3500 fds in one
message to io-sock, while ionotify costs one message per fd per event.
`probes/notify_cost.c` was written to measure exactly that (ns per fd for
`poll`, `select`, `ionotify POLL`, `ionotify POLLARM`, and a pulse round trip).
**It has never produced output**: the first run sat in a one-byte write/read loop
(delayed ACK; `TCP_NODELAY` and a smaller loop count were added afterwards) and
the second run was stopped for the handoff before printing. Treat the probe as
unverified code.

Instrumentation: build with `-DAE_QNX_STATS` and start the server with the
environment variable `AE_QNX_STATS=/path/file`; counters are written at exit.
`$D/s61.sh` builds the instrumented v1 and v2 servers; `$D/v2/g1.sh` is the guest
script that produced the table (`bash $D/v2/h1.sh 500` deploys and runs it).

Next steps: (1) get `notify_cost` to run (`bash $D/v2/nc.sh`; if scp says "dest
open Failure" the old binary is still running, `slay -f notify_cost` first);
(2) if one `ionotify` is several times a `poll()` per fd, the remaining gap is
the price of the mechanism: say so in `docs/design.md` with the numbers and stop;
otherwise look at `busy_bucket_scans` (75,995 scans for 204,102 pulses) and try
more busy buckets or a per-fd event for the busiest fds; (3) re-measure with
REPS=3 at least; (4) report v1 and v2 side by side, honestly.

## Item 6. QoS event-prioritization hook: implemented, not confirmed on target.

**Status: code done, host-tested, target check outstanding.** In v2,
`aeApiGetPollFd()` returns a token fd for a loop; when the main loop adds that
token as a file event, the QoS loop's events are re-registered onto the main
loop's channel with their own pulse codes, and the main loop reports the token
readable when the QoS loop has something pending. Host conformance `testQoS`
passes on the simulator.

Next step: start the v2 server on the guest and confirm the fallback log line
(emitted near `server.c:3169` when the backend has no poll fd) is gone:
`grep -i -e qos -e priorit /data/t1-server.log`. Then the 8 gtest QoS tests of
item 2.

## Item 7. Patched `unstable` for QNX: not started.

Plan: clone `valkey-io/valkey` `unstable` into `$D/unstable/`, apply the three
patches (expect rejects; fix by hand and keep the adjusted diffs as
`patches/unstable/`), cross-build with the same flags as `build/qnx.mk`, deploy
next to the 9.2.1 binaries, and run `ae_conformance`, `ae_file_events` and
`run_vm_tests.sh` against it. Record the commit hash built.

## Item 8. aarch64le under qemu-system-aarch64: blocked on a sign-in.

**Status: blocked; recorded in commit `e6101cb`.** The cross-build for aarch64le
succeeds. `mkqnximage --type=qemu --arch=aarch64le` stops at "Host file
'startup-qemu-virt' not available": the SDP install lacks the package
`com.qnx.qnx800.target.qemuvirt`, and `qnxsoftwarecenter_clt -installPackage`
fails with `HttpUnauthorizedException` because it needs Arvind's myQNX sign-in.
Evidence: `evidence/aarch64le/RESULT.txt`.

Next step (needs Arvind once): install that package in QNX Software Center.
Then `tools/a64-guest.sh image`, `start`, `deploy`, `run`, `stop`. Only `image`
has ever been executed; the rest of the script is untested.

Do not print or commit `~/.qnx/swupdate/qnxsoftwarecenter-*.log`; those logs hold
session cookies.

## Item 9. Docs, clips, final push: not started.

After items 1 to 7 have final results: update README, `patches/README.md`,
`docs/design.md` (the five v2 rules; section 9), `docs/build-plan.md` status,
`docs/windows-runbook.md`, `docs/upstream-pr.md` (PR texts must match the new
patch contents and claims), `docs/submission-form.md`, `docs/voiceover-script.md`
(numbers only from `evidence/`; conversational, full sentences, under three
minutes), the codelab. Re-record any clip that shows an old count or the old
backend. Run the full `make test`. Push, `git pull` in the Windows clone, stop
the guests. The final report must give, per item, fixed (commit and test
evidence) or not ours (proof), the updated counts, and the PR texts verbatim.
Docs must say QEMU/KVM under WSL2 on Windows 11, not VMware.
