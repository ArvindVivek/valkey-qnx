# The nine open items: final status (2026-12-01)

The 2026-11-30 handoff listed nine open items. Each is closed below, as fixed
with test evidence, as not ours with proof, or as blocked on one step that only
the owner can do (item 8). Numbers were produced by running the commands named;
anything that was inferred and not run says so. Timing numbers were measured
while other guests ran on the same host: they are **development numbers**. The
one command for the quiet-machine run is `scripts/quiet-ab.sh`.

## Where things are

| Thing | Where |
|---|---|
| Repo (build here) | WSL Ubuntu, user `arvind`: `/home/arvind/qnx/valkey-qnx` |
| Windows clone (pull only) | `C:\Users\arvin\Documents\Hackathons\QNX Global Hackathon 2026\valkey-qnx` |
| Guests of this repo | `valkey-qnx` (ssh port 2303, 4 GB, the work guest), and for side work `vq-hang`, `vq-hang2`, `vq-gtest`, `vq-m5`. All stopped at the end. |
| SDP | `source ~/qnx800/qnxsdp-env.sh` |

How to build, deploy and test is in [windows-runbook.md](windows-runbook.md).
After every guest boot: `sysctl net.inet.tcp.per_cpu_timers=0` (item 1).

## Item 1. The guest hang: not ours, proven; avoidance measured

**Status: closed, not ours.** [evidence/vm/hang/README.md](../evidence/vm/hang/README.md).

- Cause: `io-sock`, QNX's network stack, deadlocks inside itself: "netisr 0"
  spins in `callout_cpu_switch -> __critical_enter` for one of io-sock's two
  virtual CPUs, which are owned by threads blocked on the lock it holds.
- Four reproductions with the same backtrace: the A/B loop with the QNX-backend
  server (iteration 9), the A/B loop with the **select** server (4), and
  `probes/iosock_soak.c`, which has **no Valkey code** and no readiness API
  (43, and again at 12 on a second guest).
- Trigger: `net.inet.tcp.per_cpu_timers=1` (the default) on two vCPUs.
- Avoidance: `sysctl net.inet.tcp.per_cpu_timers=0`. The same soak ran **1000 of
  1000 iterations** on a two-vCPU guest with it set (the default hung at 4 to
  43); one vCPU with the default setting ran 300 of 300. Both REPS=5 A/B runs
  (240 server runs each) finished with it set. `bench/run_vm_tests.sh` and
  `bench/run_ab.sh` set it. That the setting prevents every possible hang is
  not proven; that it matches the mechanism and held for 1000 iterations and two
  full benchmarks is measured.

## Item 2. Upstream gtest binary: classified, QoS confirmed

**Status: closed, fixed.** `evidence/vm/gtest/gtest-qnx-v2.txt`, rebuilt from the
final patches with `scripts/gtest-qnx.sh`.

- 964 tests ran: **942 passed, 16 failed, 6 skipped** (before: 933, 25, 6).
- The 16 failures are the same 16 names that fail on pristine 9.2.1 on Linux
  (diff of the sorted lists is empty): 2 `ObjectTest`, 8 `ThrottleTest`, 6
  `ThrottleReplTest`.
- The one QNX-caused failure (`ListpackTest.listpackLpNextRandomCC`: QNX `rand()`
  returns 0 right after `srand(0)`) is fixed in patch 0001; the **eight**
  `SocketPrioritization` tests that failed on backend v1 pass on v2.
- `CmdFlagsTest` crashes the whole binary on QNX and on pristine Linux alike
  (`cmdflags-crash-*.txt`): upstream's.

## Item 3. The nine Tcl failures: all gone

**Status: closed, fixed.** QNX **3269 ok, 0 err**; Linux 3271 ok, 0 err (two
jemalloc-only tests). `evidence/vm/t1-qnx.txt`, `t1-linux.txt`.

- Five long-double failures: patch 0001, `ld2stringFixed17()` (exact `%.17Lf`).
  `tests/ld_fixed17_test.c` runs in `make test` (300,000 values against glibc)
  and on the guest (`run_vm_tests.sh` T5: 20000 vectors, 0 mismatches).
- Two PXAT failures: the guest clock. The first two fixes were not enough and
  the reasons are measured in `evidence/vm/clock-sync.txt` (an ssh-based
  measurement was off by 9 ms; the idle guest lost 9.8 ms in 10 minutes). Fixed
  by `tools/guest-clock.c` (a time server on the guest) and `tools/clocksync.sh`,
  run before and every 20 seconds during the suite.
- Two RDB-dump failures: `scripts/tcl-cli-proxy.sh` runs those two cli calls on
  the guest, where the server's directory is.

## Item 4. M5 and the REPS=5 A/B: done

**Status: closed.**

- M5, `modules/qnxmsg`, re-run on backend v2: 71 of 71
  (`evidence/vm/m5/qnxmsg-test.txt`); SET and GET over `MsgSend()` are 10.24 and
  11.03 times the throughput of `valkey-benchmark` over TCP loopback (8.21 and
  8.43 against the same client loop over TCP), one client, 5 repetitions
  (`evidence/vm/m5/qnxmsg-ratios.csv`).
- The A/B at **REPS=5**, 48 ratio rows, development numbers, final backend:
  `evidence/vm/ab/ratios.csv`, `meta.txt`; the table is in the README. It was
  run with `scripts/quiet-ab.sh --allow-busy`, so that script is tested.

## Item 5. The slow corner: one tuning that helped, the rest measured

**Status: closed. One clear win, adopted; the remaining loss is the price of one
`ionotify()` message per fd.**

- `probes/notify_cost.c` now runs (`evidence/vm/notify-cost.txt`): per fd,
  `select()` 322 ns, `poll()` 337 ns, `ionotify(POLL)` 7,659 ns,
  `ionotify(POLLARM)` 8,338 ns (medians of three runs, 1500 sockets): 23 to 26
  times more per fd, because each `ionotify()` is a message to io-sock.
- In the server (a stats build with timers, `evidence/vm/slow-corner-promotion.txt`):
  at pipeline 1, 2.85 `ionotify()` calls per event at 5.9 microseconds each;
  43% of the time the loop is not asleep is inside `ionotify()`. That is the size
  of the gap to `select()`: the mechanism, not a bug.
- **The win**: a quiet fd now has to fire twice before it moves to a busy bucket
  (`AE_QNX_PROMOTE_FIRES` 2). The idle clients of the benchmark send one request
  each when they connect; they had all become busy and cost 96,000 wasted checks.
  At pipeline 16, 3000 idle and 500 active: 5.7 down to 2.6 calls per event,
  throughput ratio against select 0.41 to 0.79 (GET) and 0.70 (SET); pipeline 1
  unchanged; 1, 2 and 3 compared on the same guest (REPS=2, development numbers);
  3 was no better than 2. The final A/B: 3000 idle with 500 active is 0.67 to
  0.78 of select's throughput (it was 0.43 to 0.65 before), and 9.71 to 10.50
  times with one active client.
- v1 against v2 and the counters: `evidence/vm/slow-corner-v1-v2-stats.txt`
  (v1 made 5.3 arm calls and polled 5.3 fds per event; v2 2.5 `ionotify()` calls
  and no `poll()`).
- Everything that involves the backend was re-run on the final code: the on-target
  checks (13 PASS), the Tcl suite, the upstream gtest binary, QoS, `unstable`, M5
  and the A/B. (The hang soak of item 1 has no Valkey code in it.)

## Item 6. QoS hook: confirmed on the guest

**Status: closed, fixed.** The "QoS event prioritization not supported" line is
gone from the server log; with `--priority-subnets 127.0.0.0/8` and
`valkey-benchmark`, `eventloop_priority_cycles` was 17195 for 40000 requests
(`evidence/vm/qos-check.txt`); the eight upstream tests pass (item 2); the
conformance suite has two checks for it (39 and 40).

## Item 7. Patched `unstable` for QNX: built and run

**Status: closed, fixed.** valkey-io/valkey `unstable` at 5804dbf (2026-11-30):
the three patches apply **unchanged** (`scripts/check-unstable.sh`), the files
they touch are clang-format-18 clean, the tree builds on Linux and answers with
epoll (`evidence/host/unstable-check.txt`), builds for QNX, and
`run_vm_tests.sh` gives 13 PASS (`evidence/vm/unstable/`). No `patches/unstable/`
was needed.

## Item 8. aarch64le: blocked on one step for the owner

**Status: blocked, exact reason recorded.** The aarch64le cross-build works
(`evidence/build/aarch64le-cross-build.txt`, rebuilt on the final patches). A
guest needs the SDP package `com.qnx.qnx800.target.qemuvirt`
(0.2.1.00087T202507241124L), which holds `startup-qemu-virt` and `devb-virtio`;
downloading it needs the owner's myQNX sign-in (`HttpUnauthorizedException`,
`evidence/aarch64le/sdp-qemuvirt-install.txt`). What to click, and the commands
after it, are in [windows-runbook.md](windows-runbook.md) section 11. Not
attempted: the sign-in. `tools/a64-guest.sh` has only run its `image` step.

## Item 9. Docs, clips, final push

README, `docs/design.md`, `patches/README.md`, the runbook, the build plan,
`docs/upstream-pr.md`, `docs/submission-form.md`, the voiceover script (415
spoken words) and the codelab are in line with backend v2 and these results; the
five clips in `video/clips/` were recorded again on the final build. The
host gate, `make test`: 22 passed, 0 failed (`evidence/host/make-test-v2.txt`).
Pushed; the Windows clone is pulled; the guests of this repo are stopped.

## Decisions taken (and why)

- Clock sync through a TCP time server on the guest, not through ssh: the ssh
  measurement was biased by 9 ms (item 3).
- The RDB-dump tests run the cli on the guest and copy the file back, instead of
  skipping them or mounting the guest's disk (no FUSE or NFS in this setup).
- `AE_QNX_PROMOTE_FIRES` 2, not 1 or 3 (item 5).
- The sysctl in the scripts, not a backend workaround: the deadlock is in
  io-sock (item 1).
- Patched `unstable` needed no changes, so no `patches/unstable/` was added.

## Still for the owner

1. The quiet-machine A/B: `scripts/quiet-ab.sh`, then update the ratios
   (`grep -rn 'development numbers' .`).
2. aarch64le: the package install above, then `tools/a64-guest.sh`.
3. Pull requests and issues (none opened), making the repo public, the video,
   the Devpost form.
