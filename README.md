# Valkey for QNX

Valkey 9.2.1 on QNX 8.0, with a native event loop built on `ionotify()` and
pulses instead of `select()`.

**Status (2026-11-30): it runs on QNX.** Everything below was run on a QNX
8.0 x86_64 guest under QEMU/KVM (inside WSL2 on Windows 11, 4 GB of RAM).
It has not run on hardware. The logs are in `evidence/vm/`.

| What | Result on the QNX guest | Log |
|---|---|---|
| Valkey with its own `select()` loop | exits at startup: "Failed creating the event loop". Starts with `maxclients 127`, fails with 128 | `summary.txt`, `t4-*.log` |
| Valkey with `ae_qnx.c` | starts with default settings, `multiplexing_api:qnx`, keeps `maxclients 10000` | `smoke.txt` |
| Idle clients held while still answering | 3900 (the most tried; stock `select()` holds 126) | `m1.txt` |
| ae conformance suite on the real kernel | 24 of 24 | `conformance.txt` |
| Unit tests for ae file events (patch 0000) | 8 of 8 with upstream's GoogleTest binary, 8 of 8 with this repo's stand-in | `gtest-real.txt`, `gtest.txt` |
| Kernel probe | 30 observations; the design's assumptions hold, three details differ | `probe.txt`, [docs/day1-probes.md](docs/day1-probes.md) |
| `BGSAVE` and `SAVE`, with `fork()` and forkless | all four ok | `summary.txt`, `d4/` |
| Valkey's own Tcl suite, server on QNX | 3260 passed, 9 failed | `t1-qnx.txt` |
| The same tests, server on Linux | 3271 passed, 0 failed | `t1-linux.txt` |
| qnx-ports recipe | builds x86_64 and aarch64le; the x86_64 server runs | `../build/ports-recipe.txt`, `recipe-smoke.txt` |

The host gate still passes on Linux: `make test`, 21 passed, 0 failed.

## The nine Tcl failures

The suite ran in external-server mode: the test client on Linux in WSL,
the server on the guest, with upstream's `--tags -slow`. Four things are
left out on both sides because they need the server on the test client's
own machine ([docs/windows-runbook.md](docs/windows-runbook.md) section 5
lists them). Linux has two more results than QNX because two tests run
only with jemalloc, and the QNX build uses libc's allocator.

| Failures | Tests | Cause |
|---|---|---|
| 5 | `INCRBYFLOAT` (2), `HINCRBYFLOAT` (2), `INCREX` (1) | **QNX's libc.** `printf("%.17Lf")` gives about 22 correct digits and truncates: 17179869185.5 prints as 17179869185.499999999999. The value in memory is exact (`probes/longdouble.c`, `evidence/vm/longdouble.txt`). Not worked around in this port |
| 2 | `GETEX PXAT`, `MSETEX with PXAT` | The test computes an absolute time on the client's clock; the guest's clock was 93 ms behind (`evidence/vm/clock-offset.txt`) |
| 2 | `Dumping an RDB` (2) | `valkey-cli` on the client writes to the server's directory, `/data`, which does not exist on the client |

So five failures are a real difference on QNX, in one libc function, and
four come from having two machines. None is in the event loop.

## Against select(), as ratios

`bench/run_ab.sh` runs the port against upstream's `select()` loop rebuilt
with `FD_SETSIZE=4096`, on the same guest, back to back, order flipped
each repetition. Only ratios between the two are published
(`evidence/vm/ab/ratios.csv`, a copy in `media/ab-ratios.csv`); no
absolute speed of QNX.

**These are development numbers**, measured while other QNX guests and
their builds were running on the same PC. They will be measured again on a quiet
machine ([docs/windows-runbook.md](docs/windows-runbook.md) section 6).

Each cell is ionotify divided by select: above 1 is higher. Higher is
better for throughput and worse for latency and CPU. Each range covers
`SET` and `GET` at pipeline depths 1 and 16; medians of 3 repetitions.

| Idle clients | Active clients | Throughput | p99 latency | Server CPU per request |
|---|---|---|---|---|
| 0 | 1 | 0.89 to 0.94 | 1.05 to 1.12 | 0.98 to 1.02 |
| 0 | 50 | 0.78 to 0.97 | 0.90 to 1.14 | 1.09 to 1.24 |
| 0 | 500 | 0.89 to 1.07 | 0.88 to 1.17 | 1.13 to 1.49 |
| 100 | 1 | 0.93 to 0.95 | 0.95 to 0.96 | 0.84 to 0.93 |
| 100 | 50 | 0.65 to 1.01 | 0.92 to 1.08 | 1.09 to 1.43 |
| 100 | 500 | 0.86 to 1.03 | 0.88 to 1.25 | 1.10 to 1.51 |
| 1000 | 1 | 3.85 to 4.60 | 0.27 to 0.30 | 0.77 to 0.87 |
| 1000 | 50 | 1.05 to 1.17 | 0.76 to 0.85 | 1.19 to 1.64 |
| 1000 | 500 | 0.75 to 0.96 | 1.02 to 1.26 | 1.19 to 1.79 |
| 3000 | 1 | 9.15 to 9.92 | 0.13 | 0.64 to 0.74 |
| 3000 | 50 | 0.83 to 0.93 | 1.27 to 1.44 | 1.44 to 2.39 |
| 3000 | 500 | 0.57 to 0.65 | 1.43 to 2.71 | 1.38 to 2.20 |

Read it this way:

- **One active client among many idle ones** is where the port wins: with
  3000 idle connections it serves about 9 to 10 times the requests, at
  about an eighth of the p99 latency. `select()` scans every idle
  descriptor on every call; the port looks only at the bucket that
  pulsed.
- **With no idle clients** the two are close, and the port is somewhat
  slower in most rows (0.78 to 1.07 of the throughput).
- **With hundreds of busy clients on top of thousands of idle ones the
  port is slower**: at 500 active and 3000 idle, 0.57 to 0.65 of the
  throughput and 1.4 to 2.2 times the CPU per request. Our reading, not
  yet tested: every pulse costs a `poll()` over the whole bucket and one
  `ionotify()` per descriptor in it to arm it again, and with 3500
  connections in 223 buckets that is about 16 descriptors per pulse.
  Nothing in the port has been tuned for this case yet.

The run used 3 repetitions instead of the planned 5. A first attempt
with 5 stopped in its first repetition when the guest's network stopped
answering; the cause was not found, and it did not happen again in the
full run that followed or in a targeted retry
(`evidence/vm/ab/meta.txt`).

## Why a new backend

Valkey's event library (`ae`) picks epoll, kqueue, event ports or, as a last
resort, `select()`. QNX has none of the first three, so stock Valkey falls
back to `ae_select.c`, which refuses any set size at or above `FD_SETSIZE`
(256 on QNX). The server asks for `maxclients + 128` slots, so with the
default `maxclients 10000` the event loop is never created and the server
exits at startup. Details with file:line in
[docs/research.md](docs/research.md).

`src/ae_qnx.c` is a new backend:

- Each fd is armed with `ionotify(_NOTIFY_ACTION_POLLARM, ...)` to send a
  pulse to a private channel; the loop sleeps in `MsgReceivePulse()`.
- QNX caps registered events at 256 per process (`RLIMIT_SIGEVENT_NP`;
  on the guest 255 could be registered), so fds share events in buckets
  (`fd % nbuckets`, 223 buckets by default).
- A pulse is only a hint. One zero-timeout `poll()` over the fds of the
  pulsed bucket gives the real state, including a peer's close, which
  `ionotify()` does not report as such.
- No event uses `_NTO_REGEVENT_ALLOW_ANY_SERVER`, which the QNX docs call
  not recommended: bucket events are bound to a socket the loop keeps
  open. Probe P11 showed that this binding works on QNX 8.0.

The poll-after-pulse rule comes from
[qnx-async-rust](https://github.com/PsychoPunkSage/qnx-async-rust), an
ionotify selector for mio and tokio. This port applies the same lesson to
a C event loop with a 256-event budget. It makes no claim to be the first
ionotify event loop.

## What QNX needed besides the backend

Valkey does not compile for QNX as it is. Patch 0001 (11 files, 65 lines
added) holds everything else, and each line is there because a build or a
run on the guest failed without it. [patches/README.md](patches/README.md)
has the table. The four that took a probe program to find:

- `gettimeofday(NULL, &tz)` crashes: the server died at startup.
- A mutex locked before `fork()` cannot be unlocked by the child, so
  `--daemonize yes` hung (`probes/forkmutex.c`).
- The main thread's stack is 512 KB, and `lzf_compress()` keeps a 512 KB
  table on it: a `SAVE` of any compressible value killed the server
  (`probes/mainstack.c`). The port links with an 8 MB stack.
- QNX defines no `IOV_MAX`; `writev()` takes 1024 entries
  (`probes/iovmax.c`).

## Known issues

- **Not run on hardware**, and aarch64le is cross-built only.
- **The five `long double` failures** above.
- **Event prioritization is not implemented.** Valkey 9.2.1 logs "QoS
  event prioritization not supported on qnx multiplexer, falling back to
  standard event processing". Upstream's unit tests for that feature fail
  on QNX for this reason.
- **Upstream's whole unit-test binary does not run clean on QNX.** The
  eight ae tests pass. Of the rest, 933 of 964 pass and 25 fail, and one
  more test crashes the run (`evidence/vm/gtest-upstream-all.txt`). On
  Linux the same binary has 16 failures and the same crash without these
  patches. The QNX-only failures were not investigated. Building that
  binary for QNX also needs workarounds outside the patches
  ([docs/build-plan.md](docs/build-plan.md), D6).
- **The port is slower than `select()` when hundreds of clients are
  busy on top of thousands of idle ones** (table above). Not tuned yet.
- **One benchmark attempt stopped with the guest's network dead.** In
  the first A/B attempt the guest stopped answering on ssh and on the
  server port just after the QNX-backend server for the 3000 idle, 50
  active, pipeline 1 cell had started, with QEMU busy on two cores. The
  guest was restarted. The full run that followed and a retry of that
  cell did not show it again. We do not know whether the cause is the
  backend, the harness, io-sock or the nested virtualization.
- **The client limit on a small target is io-sock's socket table**
  (`kern.ipc.maxsockets`: 9456 with 4 GB of RAM, 7408 with 2 GB, not
  settable at run time), not the event loop.
- **Only sockets and pipes.** The backend refuses other descriptors with
  `ENOTSUP`, as epoll refuses regular files. Valkey registers only those
  two kinds.
- **`accept4()` is not used.** The port uses Valkey's existing `accept()`
  plus `fcntl()` path: two extra calls per new connection.
- **Nothing is upstream yet.** No pull request or issue has been opened.
  The texts are in [docs/upstream-pr.md](docs/upstream-pr.md).

## Layout

| Path | What |
|---|---|
| `patches/` | The whole change, as three patches against 9.2.1 (see [patches/README.md](patches/README.md)) |
| `src/ae_qnx.c` | Readable copy of the backend that patch 0002 adds |
| `tests/ae_conformance.c` | One ae file-event suite for every backend (TAP output) |
| `tests/qnxsim/` | A host model of the QNX calls the backend makes, for `make test` |
| `tests/gtest_lite/` | A tiny GoogleTest stand-in to run patch 0000's tests without gtest |
| `tests/tcl-external-skip.txt` | The tests left out of the Tcl run, on both sides |
| `probes/` | `ionotify_probe.c` (the kernel behavior the design assumes) and one small program per QNX surprise |
| `tools/idlehold.c` | Opens N idle clients and holds them |
| `bench/` | `run_vm_tests.sh` (on-target checks), `count_fds.sh` and `run_ab.sh` (select vs ionotify) |
| `build/` | QNX toolchain names and `qnx.mk` for the test programs |
| `scripts/` | Fetch, patch, build, the host gate, the Tcl run and the qnx-ports recipe run |
| `qnx-ports/valkey/` | The recipe for qnx-ports/build-files |
| `docs/` | Research, design, plan, runbook, probes, video, form, PR texts, codelab |
| `evidence/` | `vm/`: logs from the QNX guest. `build/`: cross-build and recipe logs. `host/`: gate and upstream-check logs (no QNX) |
| `video/` | `make-clips.sh` and the recorded terminal clips |
| `media/` | The ratio table as CSV, for charts |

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
make qnx-tests                 # probe, ae tests and idlehold for QNX
make bundle                    # one tarball to copy to the target
```

On the target:

```sh
cd /data && tar -xzf valkey-qnx-vm.tgz && cd qnx-x86_64
./valkey-server --save '' &
./valkey-cli info server | grep multiplexing_api     # multiplexing_api:qnx
./run_vm_tests.sh              # every on-target check, about 3 minutes
./run_ab.sh                    # the benchmark; writes evidence/ab/ratios.csv
```

The full sequence is in [docs/windows-runbook.md](docs/windows-runbook.md).

## Upstream

Valkey: https://github.com/valkey-io/valkey (BSD 3-Clause), tag `9.2.1`,
commit `d1a551720f5feb1a2ff5b9a7b5e22520ae77eeef`. The patches also apply
to `unstable` as of 2026-11-30 (`evidence/host/unstable-check.txt`). The
pull-request texts are in [docs/upstream-pr.md](docs/upstream-pr.md); none
has been opened.

## License

BSD 3-Clause, the same as Valkey. See [LICENSE](LICENSE).
