# Valkey for QNX

Valkey 9.2.1 on QNX 8.0, with a native event loop built on `ionotify()` and
pulses instead of `select()`.

[Demo video](https://youtu.be/G-bK51CZ4oc) (under 3 minutes) · [Devpost page](https://devpost.com/software/valkey-for-qnx)

**Status (2026-12-01): it runs on QNX, and every check passes.** Everything
below was run on a QNX 8.0 x86_64 guest under QEMU/KVM (inside WSL2 on
Windows 11, 4 GB of RAM). It has not run on hardware. The logs are in
`evidence/vm/`. Every number in this file was produced by running the command
named next to it; the performance figures are from the quiet-machine run of
2026-12-01: one guest, idle PC (see below).

| What | Result on the QNX guest | Log |
|---|---|---|
| Valkey with its own `select()` loop | exits at startup: "Failed creating the event loop". Starts with `maxclients 127`, fails with 128 | `summary.txt`, `t4-*.log` |
| Valkey with `ae_qnx.c` | starts with default settings, `multiplexing_api:qnx`, keeps `maxclients 10000` | `smoke.txt` |
| Idle clients held while still answering | 3900 in the on-target check, and 4700 when pushed (4800 asked: the guest's socket table is full); stock `select()` holds 126 | `m1.txt`, `client-limit.txt` |
| ae conformance suite on the real kernel | 40 of 40 | `conformance.txt` |
| Unit tests for ae file events (patch 0000) | 7 of 7 with upstream's GoogleTest binary, 7 of 7 with this repo's stand-in | `gtest/`, `gtest.txt` |
| Upstream's whole unit-test binary (`valkey-unit-gtests`) | 942 passed, 16 failed, 6 skipped. The 16 are the same 16 that fail on pristine Linux; all twelve QoS tests pass | `gtest/gtest-qnx-v3.txt` |
| Exact `long double` text (patch 0001) | 20000 vectors made on Linux, 0 differ; 3,000,000 values on the host, 0 differ | `summary.txt` (T5), `longdouble.txt` |
| Event prioritization (QoS) hook | the fallback log line is gone; the high-priority loop runs | `qos-check.txt` |
| QoS loop with `io-threads 4` (6 vCPUs) | 2M pipelined plus 400k loopback requests at once, with and without `priority-subnets`: six of six runs finish in 37 to 45 s | `qos-iothreads.txt` |
| Kernel probe | 30 observations; the design's assumptions hold, three details differ | `probe.txt`, [docs/day1-probes.md](docs/day1-probes.md) |
| `BGSAVE` and `SAVE`, with `fork()` and forkless | all four ok | `summary.txt`, `d4/` |
| Valkey's own Tcl suite, server on QNX | 3276 passed, 0 failed | `t1-qnx.txt` |
| The same tests, server on Linux | 3278 passed, 0 failed (two tests run only with jemalloc) | `t1-linux.txt` |
| Patched `valkey-io/valkey` `unstable` (5804dbf) | the three patches apply unchanged; builds for QNX; the on-target checks pass | `unstable/` |
| The MsgSend front door (`modules/qnxmsg`) | 71 of 71 checks; SET and GET over `MsgSend()` serve 10.4 and 11.0 times the requests of `valkey-benchmark` over TCP loopback (ratios, one client, quiet-machine run) | `m5/` |
| qnx-ports recipe | builds x86_64 and aarch64le; the x86_64 server runs | `../build/ports-recipe.txt`, `recipe-smoke.txt` |

`make test` on Linux, the host gate: 22 passed, 0 failed
(`evidence/host/make-test-v2.txt`). `run_vm_tests.sh` on the guest: 13 PASS,
0 FAIL (`evidence/vm/summary.txt`).

## What the Tcl suite found, and what fixed it

The suite ran in external-server mode: the test client on Linux in WSL, the
server on the guest, with upstream's `--tags -slow`. Four things are left out
on both sides because they need the server on the test client's own machine
([docs/windows-runbook.md](docs/windows-runbook.md) section 5 lists them).
Linux has two more results than QNX because two tests run only with jemalloc,
and the QNX build uses libc's allocator.

The first QNX run had nine failures (its log is in git history:
`git show 82a0d42:evidence/vm/t1-qnx.txt`). None was in the event loop, and none is
left:

| Failures | Tests | Cause | Fix |
|---|---|---|---|
| 5 | `INCRBYFLOAT` (2), `HINCRBYFLOAT` (2), `INCREX` (1) | **QNX's libc.** `printf("%.17Lf")` is only right to about 21 digits: it printed 9558322749.49999999999900000 for a value that is exactly ...49.5, and 14294 of 20000 test values differed from glibc. The number in memory was exact (`probes/longdouble.c`, `evidence/vm/longdouble.txt`) | `ld2stringFixed17()` in patch 0001: the same output in exact integer arithmetic. 0 differences from glibc on 3,000,000 values, and on 20000 on the guest |
| 2 | `GETEX PXAT`, `MSETEX with PXAT` | The test computes an absolute time on the client's clock and the server's clock was behind (93 ms at first) | Test setup, not the server: `tools/clocksync.sh` keeps the guest clock 2 ms ahead of the client's during the run. [evidence/vm/clock-sync.txt](evidence/vm/clock-sync.txt) tells why two earlier attempts were not enough |
| 2 | `Dumping an RDB` (2) | The test assumes `valkey-cli` and the server share a filesystem | Test setup: `scripts/tcl-cli-proxy.sh` runs those two cli calls on the guest, which is where the server's directory is |

The last two are adaptations of the test harness to a server on another
machine; the server code is the same in the passing run.

## Against select(), as ratios

`bench/run_ab.sh` runs the port against upstream's `select()` loop rebuilt
with `FD_SETSIZE=4096`, on the same guest, back to back, order flipped
each repetition. Only ratios between the two are published
(`evidence/vm/ab/ratios.csv`, a copy in `media/ab-ratios.csv`); no
absolute speed of QNX.

**Measured on 2026-12-01 on a quiet machine**: one guest, idle PC, QNX 8.0 x86_64 under QEMU 10.2.1 with KVM inside WSL2 (nested under Hyper-V), 2 vCPUs, 4 GB; no other guest and no build
running (host load in [evidence/vm/ab/host-load.txt](evidence/vm/ab/host-load.txt)). One command,
`scripts/quiet-ab.sh`, which refuses to start while another guest is up
([docs/windows-runbook.md](docs/windows-runbook.md) section 6). It is a virtual machine, not device
hardware.

Each cell is ionotify divided by select: above 1 is higher. Higher is
better for throughput and worse for latency and CPU. Each range covers
`SET` and `GET` at pipeline depths 1 and 16; medians of 5 repetitions.

| Idle clients | Active clients | Throughput | p99 latency | Server CPU per request |
|---|---|---|---|---|
| 0 | 1 | 0.88 to 0.98 | 0.95 to 1.11 | 0.85 to 0.93 |
| 0 | 50 | 0.79 to 0.96 | 0.93 to 1.37 | 1.16 to 1.35 |
| 0 | 500 | 0.85 to 1.17 | 1.07 to 1.16 | 1.16 to 1.70 |
| 100 | 1 | 0.93 to 0.97 | 0.91 to 1.00 | 0.88 to 0.94 |
| 100 | 50 | 0.68 to 0.84 | 1.14 to 1.26 | 1.15 to 1.57 |
| 100 | 500 | 0.71 to 0.84 | 1.01 to 1.73 | 1.27 to 1.91 |
| 1000 | 1 | 3.69 to 4.03 | 0.29 to 0.31 | 0.65 to 0.78 |
| 1000 | 50 | 0.71 to 1.14 | 0.68 to 1.75 | 1.20 to 1.82 |
| 1000 | 500 | 0.65 to 0.79 | 1.03 to 1.54 | 1.26 to 1.85 |
| 3000 | 1 | 9.52 to 10.60 | 0.11 to 0.12 | 0.43 to 0.59 |
| 3000 | 50 | 1.18 to 1.61 | 0.59 to 4.38 | 1.28 to 1.90 |
| 3000 | 500 | 0.65 to 0.77 | 1.22 to 2.23 | 1.29 to 1.92 |

Read it this way:

- **One active client among many idle ones** is where the port wins: with
  3000 idle connections it serves 9.52 to 10.60 times the requests at
  0.11 to 0.12 of the p99 latency and 0.43 to 0.59 of the CPU per request;
  with 1000 idle connections, 3.69 to 4.03 times the requests. `select()`
  scans every idle descriptor on every call; the port looks only at the
  bucket that pulsed.
- **With no idle clients** the two are close: 0.88 to 0.98 of select's
  throughput with one active client, 0.79 to 0.96 with 50 and 0.85 to 1.17
  with 500.
- **With hundreds of busy clients on top of thousands of idle ones the port is
  slower**: at 500 active and 3000 idle, 0.65 to 0.77 of the throughput and
  1.29 to 1.92 times the CPU per request (with 1000 idle the throughput is
  0.65 to 0.79).
  This is the price of the mechanism, and it is measured, not guessed: one
  `ionotify()` costs 21 to 22 times what `select()` spends per fd, and in the
  server 43% of the time the loop is awake is spent inside `ionotify()`
  ([docs/design.md](docs/design.md) section 4). One tuning helped (a quiet fd
  must fire twice before it moves to a busy bucket) and is in the code; the
  rest would need a registered event per busy fd, which the 256-event limit
  does not allow.
- **In between**, 50 active clients among 3000 idle ones: 1.18 to 1.61 of
  the throughput.

## Why a new backend

Valkey's event library (`ae`) picks epoll, kqueue, event ports or, as a last
resort, `select()`. QNX has none of the first three, so stock Valkey falls
back to `ae_select.c`, which refuses any set size at or above `FD_SETSIZE`
(256 on QNX). The server asks for `maxclients + 128` slots, so with the
default `maxclients 10000` the event loop is never created and the server
exits at startup. Details with file:line in
[docs/research.md](docs/research.md).

`src/ae_qnx.c` (778 lines, version 2) is a new backend:

- Each fd is armed with `ionotify(_NOTIFY_ACTION_POLLARM, ...)` to send a
  pulse to a private channel; the loop sleeps in `MsgReceivePulse()`.
- QNX caps registered events at 256 per process (`RLIMIT_SIGEVENT_NP`;
  on the guest 255 could be registered), so fds share events in buckets
  (223 buckets by default).
- A pulse is only a hint. Each armed fd of the pulsed bucket is asked again
  with one `ionotify(POLLARM)`, which returns what already holds (a peer's
  close included) or arms the fd again: one kernel message per fd both checks
  and re-arms, and `poll()` is not used.
- Quiet and busy fds live in different buckets, so a busy client's pulse never
  costs a check of the thousands of idle connections.
- No event uses `_NTO_REGEVENT_ALLOW_ANY_SERVER`, which the QNX docs call
  not recommended: bucket events are bound to a socket the loop keeps
  open. Probe P11 showed that this binding works on QNX 8.0.
- Valkey's high-priority (QoS) event loop is linked to the main one through
  one channel, so the event-prioritization feature works as on epoll.

The check-after-pulse rule comes from
[qnx-async-rust](https://github.com/PsychoPunkSage/qnx-async-rust), an
ionotify selector for mio and tokio. This port applies the same lesson to
a C event loop with a 256-event budget. It makes no claim to be the first
ionotify event loop.

## What QNX needed besides the backend

Valkey does not compile for QNX as it is. Patch 0001 (12 files, 179 lines
added, 4 removed) holds everything else, and each line is there because a
build or a run on the guest failed without it. [patches/README.md](patches/README.md)
has the table. The ones that took a probe program to find:

- `gettimeofday(NULL, &tz)` crashes: the server died at startup.
- A mutex locked before `fork()` cannot be unlocked by the child, so
  `--daemonize yes` hung (`probes/forkmutex.c`).
- The main thread's stack is 512 KB, and `lzf_compress()` keeps a 512 KB
  table on it: a `SAVE` of any compressible value killed the server
  (`probes/mainstack.c`). The port links with an 8 MB stack.
- QNX defines no `IOV_MAX`; `writev()` takes 1024 entries
  (`probes/iovmax.c`).
- QNX's `printf("%.17Lf")` is not exact, which broke five commands that return
  a `long double` (above).
- QNX's `rand()` returns 0 right after `srand(0)`, which made
  `lpNextRandom()` pick from an empty listpack in one upstream unit test.

## Measured limits and one thing that is not ours

- **Tested on x86_64 only.** The recipe builds for x86_64 and aarch64le; the
  port is tested on x86_64 (QNX 8.0 under QEMU). The aarch64le build is
  cross-compiled and was not run
  ([docs/handoff-open-items.md](docs/handoff-open-items.md), item 8).
- **Busy clients on top of many idle ones: slower than `select()`.** Measured
  and explained: one
  `ionotify()` costs 21 to 22 times what `select()` spends per fd, because each is a message to `io-sock`, and 43% of the loop's awake
  time at 500 busy clients is spent inside it (`evidence/vm/notify-cost.txt`,
  `evidence/vm/slow-corner-promotion.txt`, [docs/design.md](docs/design.md)
  section 4). One tuning helped and is in the code.
- **A guest hang with two vCPUs is a deadlock inside `io-sock`**, QNX's network
  stack, reproduced four times with the stock `select()` server and with no
  Valkey code at all, and avoided with
  `sysctl net.inet.tcp.per_cpu_timers=0`
  ([evidence/vm/hang/README.md](evidence/vm/hang/README.md)). The benchmark
  and test scripts set it.
- **The client limit on a small target is io-sock's socket table**
  (`kern.ipc.maxsockets`: 9456 with 4 GB of RAM, 7408 with 2 GB, not
  settable at run time), not the event loop.
- **Only sockets and pipes.** The backend refuses other descriptors with
  `ENOTSUP`, as epoll refuses regular files. Valkey registers only those
  two kinds.
- **`accept4()` is not used.** The port uses Valkey's existing `accept()`
  plus `fcntl()` path: two extra calls per new connection.
- **Upstream's `CmdFlagsTest` crashes the whole gtest binary.** It does the
  same on pristine Linux (`evidence/vm/gtest/cmdflags-crash-linux.txt`): upstream's
  `BgIterationTest` fills the command table that `CmdFlagsTest` fills again.
- **Upstream status.** Open pull requests: QNX support in
  [valkey-io/valkey#5724](https://github.com/valkey-io/valkey/pull/5724)
  (proposal [#5722](https://github.com/valkey-io/valkey/issues/5722)), a listpack fix
  in [#5725](https://github.com/valkey-io/valkey/pull/5725), the recipe in
  [qnx-ports/build-files#356](https://github.com/qnx-ports/build-files/pull/356),
  and the codelab in [qnx/codelabs#98](https://github.com/qnx/codelabs/pull/98).
  The unit tests, [#5723](https://github.com/valkey-io/valkey/pull/5723), were
  closed without merging on 2026-12-07 under a project policy ("given the volume
  of PRs, we aren't accepting new test fixes unless they are regressions"), not
  for a problem in the code. The seven tests still ship here as
  `patches/0000-ae-file-event-unit-tests.patch` and run in `make test` and on
  QNX (7 of 7, `evidence/vm/gtest.txt`).
  See [docs/upstream-pr.md](docs/upstream-pr.md).

## Layout

| Path | What |
|---|---|
| `patches/` | The whole change, as three patches against 9.2.1 (see [patches/README.md](patches/README.md)) |
| `src/ae_qnx.c` | Readable copy of the backend that patch 0002 adds |
| `tests/ae_conformance.c` | One ae file-event suite for every backend (TAP output) |
| `tests/ld_fixed17_test.c` | Checks the exact `%.17Lf` of patch 0001 against glibc and against vectors |
| `tests/qnxsim/` | A host model of the QNX calls the backend makes, for `make test` |
| `tests/gtest_lite/` | A tiny GoogleTest stand-in to run patch 0000's tests without gtest |
| `tests/tcl-external-skip.txt` | The tests left out of the Tcl run, on both sides |
| `probes/` | `ionotify_probe.c` (the kernel behavior the design assumes), `notify_cost.c` and `iosock_soak.c` (the two measurements above) and one small program per QNX surprise |
| `tools/` | `idlehold.c` (holds N idle clients), `guest-clock.c` and `clocksync.sh` (the clock for the Tcl run), `a64-guest.sh` (the aarch64le guest) |
| `bench/` | `run_vm_tests.sh` (on-target checks), `count_fds.sh` and `run_ab.sh` (select vs ionotify) |
| `modules/qnxmsg/` | A Valkey module that accepts commands over `MsgSend()` |
| `build/` | QNX toolchain names and `qnx.mk` for the test programs |
| `scripts/` | Fetch, patch, build, the host gate, the Tcl run, `quiet-ab.sh` (the final benchmark), `check-unstable.sh` and the qnx-ports recipe run |
| `qnx-ports/valkey/` | The recipe for qnx-ports/build-files |
| `docs/` | Research, design, plan, runbook, probes, video, PR texts, codelab |
| `evidence/` | `vm/`: logs from the QNX guest. `build/`: cross-build and recipe logs. `host/`: gate and upstream-check logs (no QNX). `aarch64le/`: the cross-build, and the attempt at a guest (not run) |
| `video/` | The demo video as a program (Remotion; `video/README.md` says how to render it and add the voice), the take it plays (`video/footage/`, one continuous screen recording on the QNX guest) and the script that records it (`video/take/`) |
| `media/` | `screenshots/` (five stills of the video, in its order) and the ratio table as CSV |
| `submission/` | The YouTube and Devpost sheet (`SUBMISSION.md`), both thumbnails, the captions and the gallery (the same stills padded to 3:2) |

Upstream source is never committed. It is fetched by URL, checked against a
pinned sha256, and patched in a work dir (`/tmp/valkey-qnx-work` by
default; it must not contain spaces).

## Use

- **QNX version:** QNX SDP 8.0 (QNX OS 8.0).
- **Target:** a QNX 8.0 x86_64 guest under QEMU/KVM, built with the SDP's
  `mkqnximage` (4 GB of RAM, a 600 MB `/data` partition). No hardware.
  aarch64le cross-builds with `QNX_ARCH=aarch64le` and through the
  recipe, but has not been run.
- **Toolchain:** `qcc -Vgcc_ntox86_64` (gcc 12.2) from the Linux-host SDP
  8.0, here in WSL2. The host gate needs only `cc`, `c++`, `make` and
  `curl`; Tcl is needed only to run upstream's test suite against the
  target.

```sh
make test                      # host gate on Linux or macOS
. ~/qnx800/qnxsdp-env.sh       # then, on a machine with QNX SDP 8.0:
make qnx                       # Valkey for QNX x86_64
make qnx-baseline              # stock select() builds, for comparison
make qnx-tests                 # probe, ae tests, idlehold and the clock tools for QNX
make bundle                    # one tarball to copy to the target
```

On the target:

```sh
cd /data && tar -xzf valkey-qnx-vm.tgz && cd qnx-x86_64
sysctl net.inet.tcp.per_cpu_timers=0     # after every boot, see evidence/vm/hang/README.md
./valkey-server --save '' &
./valkey-cli info server | grep multiplexing_api     # multiplexing_api:qnx
./run_vm_tests.sh              # every on-target check, about 3 minutes
./run_ab.sh                    # the benchmark; writes evidence/ab/ratios.csv
```

The full sequence is in [docs/windows-runbook.md](docs/windows-runbook.md).

## Upstream

Valkey: https://github.com/valkey-io/valkey (BSD 3-Clause), tag `9.2.1`,
commit `d1a551720f5feb1a2ff5b9a7b5e22520ae77eeef`. The patches also apply
unchanged to `unstable` (commit 5804dbf, 2026-11-30), which was built for QNX
and run on the guest (`evidence/vm/unstable/`, `scripts/check-unstable.sh`). The
pull requests, their status and their texts are in
[docs/upstream-pr.md](docs/upstream-pr.md).

## License

BSD 3-Clause, the same as Valkey. See [LICENSE](LICENSE).
