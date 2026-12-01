# Upstream pull requests

Four texts: PR 1 (unit tests), the PR 2 issue, the PR 2 pull request that
follows it, and PR 3 (the qnx-ports recipe). **None has been opened.** The
owner opens each one from his own GitHub account; nothing here is posted
automatically. Paste each link into its "Link" line once it exists.

Every claim in the texts below was checked on 2026-11-30 against the
patches as they are now and against the logs in `evidence/`. The section
after the texts says which claim rests on which file.

Rules (research.md section 8):

- **valkey-io/valkey**: PRs target `unstable`. Every commit needs a
  `Signed-off-by:` line (`git commit -s`), with a real or preferred name,
  not a pseudonym. C code is checked with clang-format-18. A large
  feature needs an issue and a maintainer's acknowledgment before the PR.
  AI-assisted code is allowed; say so in the PR.
- **qnx-ports/build-files**: every commit needs a DCO sign-off. Recipes
  follow the `ports/<name>/` layout.

## Order

1. **PR 1 can go at any time.** It stands on its own: it adds tests, no
   QNX code, and its text does not mention the issue.
2. **The PR 2 issue** can go at the same time or later. It asks a
   question and must be answered by a maintainer before the PR 2 pull
   request is opened.
3. **The PR 2 pull request** goes only after a maintainer has replied on
   the issue. If PR 1 is merged by then, drop patch 0000 from the branch;
   if not, say that the tests are in PR 1.
4. **PR 3** goes after the PR 2 pull request exists, because its text
   links to it. Until the PR 2 pull request exists, do not post PR 3.

Before opening any of them, on a fresh clone of `unstable`:

```sh
git clone https://github.com/valkey-io/valkey && cd valkey
git apply --check /path/to/valkey-qnx/patches/0000-ae-file-event-unit-tests.patch
git apply --check /path/to/valkey-qnx/patches/0001-qnx-build-support.patch
git apply --check /path/to/valkey-qnx/patches/0002-ae-qnx-backend.patch
clang-format-18 --dry-run --Werror src/ae_qnx.c src/unit/test_ae_file_events.cpp
```

Commit with `git commit -s` so each commit carries
`Signed-off-by: Arvind Vivekanandan <18371231+ArvindVivek@users.noreply.github.com>`.
The DCO asks for a real name; the name is real, the address is GitHub's
noreply address, which valkey-io's DCO check accepts as long as it
matches the commit author (inferred from how the check works, not tried).

Each text says that AI tools helped and that the author reviewed and ran
the code. That sentence has to be true of the owner on the day he posts
it: read the patch, run the commands in the "Checks" line, then post.

---

## PR 1: valkey-io/valkey, unit tests for ae file events

**Branch:** `ae-file-event-tests` from `unstable`. **Contents:** patch 0000
only (`src/unit/test_ae_file_events.cpp`, one new file, 187 lines).

**Title:** `Add unit tests for ae file events`

**Body:**

> `src/unit/test_ae.cpp` covers the timer side of the ae event loop.
> Nothing in `src/unit` covers file events, although four backends
> (`ae_epoll.c`, `ae_kqueue.c`, `ae_evport.c`, `ae_select.c`) have to
> agree on how they behave. This adds
> `src/unit/test_ae_file_events.cpp` with eight checks that use only the
> public `ae.h` API and run with whichever backend the build picks:
>
> - an idle socket does not fire;
> - a readable socket fires on every loop pass until it is drained
>   (level-triggered);
> - after `aeDeleteFileEvent`, new data does not fire;
> - a writable socket fires at once for `AE_WRITABLE`;
> - a peer close wakes the reader;
> - closing a pipe's write end wakes the reader;
> - 300 socket pairs with one active: only the active one fires;
> - `aeResizeSetSize` keeps registered events working.
>
> Tested on Linux (epoll) with GoogleTest 1.17:
> `make -C src valkey-unit-gtests` and
> `./src/unit/valkey-unit-gtests --gtest_filter='AeFileEventsTest.*'`
> give 8 of 8, and 200 repeats in a row pass. I have not run it on macOS
> or Solaris with GoogleTest, so kqueue and evport are untested here.
> clang-format-18 is clean.
>
> I put the cases in a new file because `test_ae.cpp` is built around
> the timer cache. If you would rather have them in `test_ae.cpp`, I will
> move them.
>
> I wrote these while writing an ae backend for a platform that has
> neither epoll nor kqueue, where I needed the contract written down.
> AI tools helped write the tests; I reviewed and ran every one.

**Checks before opening:** the two commands in the body, on Linux, on the
day of posting; clang-format-18 on the file.

**Link:** (not opened)

---

## PR 2: valkey-io/valkey, QNX 8.0 support

QNX support is a new platform plus a new backend, which counts as a large
feature, so it starts as an **issue**. The pull request follows only
after a maintainer replies.

### Issue

**Title:** `Proposal: build and run on QNX 8.0 (ionotify event-loop backend)`

**Body:**

> QNX is a real-time OS used in cars, medical devices and industrial
> systems. Valkey 9.2.1 does not compile for QNX 8.0 as it is, and once
> it does, it does not start. QNX has no epoll, kqueue or event ports, so
> `ae.c` falls back to `ae_select.c`, and QNX's `FD_SETSIZE` is 256. The
> server sizes the event loop at `maxclients + 128`, `aeApiCreate` in
> `ae_select.c` returns NULL, and the server exits with "Failed creating
> the event loop". It starts with `maxclients 127` and fails with 128.
>
> I have a port that runs, and I would like to know if you want it
> upstream, and in what shape. It has two parts:
>
> 1. **Build and run support**: 65 lines added and 4 removed in 11 files
>    under `src/`. A `uname_S=QNX` branch in the Makefile
>    (`-D_QNX_SOURCE`, `-lsocket`, `-Wl,-E`, and an 8 MB main-thread
>    stack, because QNX's default of 512 KB is smaller than the table
>    `lzf_compress()` keeps on the stack); `_QNX_SOURCE` in `fmacros.h`;
>    `pipe2`, thread names, `IOV_MAX` and `MIN`/`MAX` in `config.h`; four
>    name clashes with QNX headers; `getTimeZone()` without
>    `gettimeofday(NULL, &tz)`, which crashes on QNX; and re-creating the
>    module GIL in the daemonized child, because on QNX a mutex locked
>    before `fork()` cannot be unlocked by the child. `accept4` stays
>    off, so `anet.c` uses its existing `accept()` plus `fcntl()` path.
> 2. **`src/ae_qnx.c`** (505 lines), a backend built on QNX's
>    `ionotify()`, which arms an fd once and has the kernel send a pulse
>    to a channel when the fd becomes ready. A QNX process can register
>    at most 256 events, so fds share events in buckets; a pulse marks a
>    bucket, and one zero-timeout `poll()` over that bucket's fds gives
>    the exact readiness. Each bucket event is registered against a
>    socket the loop keeps open, so it does not need
>    `_NTO_REGEVENT_ALLOW_ANY_SERVER`. It is level-triggered, like the
>    other backends.
>
> What I measured. Everything below ran on one QNX 8.0 x86_64 guest
> under QEMU/KVM (4 GB of RAM), not on hardware:
>
> - The patched server starts with default settings, reports
>   `multiplexing_api:qnx`, and held 3900 idle clients while answering.
>   I did not try more: the guest's socket table
>   (`kern.ipc.maxsockets`, 9456) is the limit there, not the loop.
> - `AeFileEventsTest.*` (the tests in #PR1, or "a separate PR" if it has
>   no number yet) pass 8 of 8 on QNX with GoogleTest.
> - The Tcl suite in external-server mode, test client on Linux, with
>   `--tags "-slow -ipv6"`, without `unit/qos` and three tests that need
>   the server on the client's own machine: 3260 passed and 9 failed on
>   QNX; the same selection against a Linux server: 3271 passed and
>   0 failed. Of the 9, five are `INCRBYFLOAT`, `HINCRBYFLOAT`
>   and `INCREX` cases where QNX's `printf("%.17Lf")` prints
>   17179869185.5 as 17179869185.499999999999 (a libc limit I have not
>   worked around), two compare `PXAT` against the test client's clock
>   (the guest's clock was 93 ms behind), and two have `valkey-cli`
>   write an RDB file to the server's directory on the client's disk.
> - Against `select()` rebuilt with `FD_SETSIZE=4096` on the same guest,
>   as ratios only, measured on a busy host (I will repeat them on a
>   quiet one): with one active client among 3000 idle
>   ones, 9 to 10 times the throughput at about an eighth of the p99
>   latency, and about 4 times among 1000 idle ones; with no idle
>   clients, 0.78 to 1.07 of select's throughput; with 500 busy clients
>   on top of 3000 idle ones it is slower, 0.57 to 0.65 of the
>   throughput at 1.4 to 2.2 times the server CPU per request. I think
>   the last case is the cost of one `poll()` and one re-arm per
>   descriptor of a bucket on every pulse, and I have not tuned it.
>   Medians of 3 repetitions; the table is `evidence/vm/ab/ratios.csv`
>   in the repository below.
>
> Known gaps: the backend does not implement the event-prioritization
> hook, so 9.2.1 logs "QoS event prioritization not supported on qnx
> multiplexer" and falls back; aarch64le cross-builds but I have no
> hardware to run it; and I cannot offer a CI job, because building for
> QNX needs the licensed QNX SDP on the runner. I can run the suites on
> a guest for each release and post the logs.
>
> The bucket-plus-poll idea comes from qnx-async-rust
> (https://github.com/PsychoPunkSage/qnx-async-rust), which did this for
> Rust's mio; credit to its author.
>
> Questions: is a platform without a CI runner acceptable? Would you
> take the build support first and the backend second, or prefer the
> backend behind a build flag at first?
>
> The patches, tests and logs are at
> https://github.com/ArvindVivek/valkey-qnx. AI tools helped write the
> code; I reviewed it and ran everything quoted above.

**Before posting:** the repository must be public, or the last paragraph
must go. Replace `#PR1` with PR 1's number, or with "a separate PR" if it
is not open yet.

**Link:** (not opened)

### Pull request (only after a maintainer replies on the issue)

**Branch:** `qnx-support` from `unstable`. **Commits:** two, each signed
off: patch 0001 (`Add QNX build support`) and patch 0002
(`Add ionotify event-loop backend for QNX`).

**Title:** `Add QNX 8.0 support with an ionotify event-loop backend`

**Body:**

> Closes #ISSUE.
>
> Valkey does not compile for QNX 8.0, and with `ae_select.c` it cannot
> start above `maxclients 127`, because QNX's `FD_SETSIZE` is 256. This
> adds QNX build support and a native event-loop backend.
>
> **Commit 1, `Add QNX build support`** (11 files, +65/-4). Nothing
> changes in behavior on other platforms. Every change is inside
> `#ifdef __QNX__` or the `uname_S=QNX` branch of the Makefile, except
> three: `memset` in place of `bzero` in `script_lua.c`, an `#undef min`
> ahead of `pqsort.c`'s own `min`, and the new function
> `moduleReinitGILAfterFork()`, which only the QNX branch calls.
>
> | File | Change | Without it, on QNX |
> |---|---|---|
> | `Makefile` | `-D_QNX_SOURCE`, `-lsocket`, `-Wl,-E`, `-Wl,-z,stack-size=8388608` | no socket library; modules cannot see server symbols; a `SAVE` of a compressible value overflows the 512 KB main stack in `lzf_compress()` |
> | `fmacros.h` | `_QNX_SOURCE` instead of a bare `_XOPEN_SOURCE` | QNX headers reject `_XOPEN_SOURCE` without a value |
> | `config.h` | `pipe2`, thread names, `IOV_MAX`, `MIN`/`MAX` | QNX defines no `IOV_MAX` (`writev` takes 1024) and no `MIN`/`MAX` |
> | `server.h`, `endianconv.h`, `pqsort.c`, `script_lua.c` | rename or undefine four clashing names, `memset` for `bzero` | compile errors |
> | `util.c` | `getTimeZone()` reads `timezone` | `gettimeofday(NULL, &tz)` crashes at startup |
> | `module.c`, `module.h`, `server.c` | re-create the GIL after `fork()` in `daemonize()` | `--daemonize yes` hangs: the child cannot unlock the parent's mutex |
>
> **Commit 2, `Add ionotify event-loop backend for QNX`**
> (`src/ae_qnx.c`, plus its selection in `ae.c` and `config.h`). Each fd
> is armed with `ionotify(_NOTIFY_ACTION_POLLARM)` to send a pulse to a
> private channel; the loop sleeps in `MsgReceivePulse()` with
> `TimerTimeout()`. A process may register 256 events, so fds share 223
> of them in buckets (`fd % 223`). A pulse is a hint: one zero-timeout
> `poll()` over the pulsed bucket's fds gives the real state, including
> hang-ups, and every polled fd is armed again, because `poll()` cancels
> pending arms. Events are bound to a socket and a pipe that the loop
> keeps open, so none needs `_NTO_REGEVENT_ALLOW_ANY_SERVER`. Only
> sockets and pipes are accepted; other descriptors get `ENOTSUP`.
>
> **Tested** on a QNX 8.0 x86_64 guest under QEMU/KVM, not on hardware:
>
> - `AeFileEventsTest.*` with GoogleTest: 8 of 8.
> - Tcl suite, external-server mode, client on Linux,
>   `--tags "-slow -ipv6"`, without `unit/qos` and three tests that need
>   the server on the client's machine: 3260 passed, 9 failed; Linux
>   with the same selection: 3271 passed, 0 failed. The 9:
>   five from QNX's `printf("%.17Lf")` (`INCRBYFLOAT` family), two from
>   the 93 ms between the two machines' clocks (`PXAT`), two from
>   `valkey-cli` writing to a path that exists only on the server.
> - 3900 idle clients held while answering; `BGSAVE` and `SAVE` with and
>   without `fork()`.
> - Linux: the patched tree builds with plain `make`, the server answers
>   with `multiplexing_api:epoll`. macOS: not run with these patches.
>
> **Not done:** the event-prioritization hook (9.2.1 logs that it falls
> back on this backend); the five `long double` formatting failures;
> aarch64le is cross-built only; no CI job, because the QNX SDP needs a
> license on the runner.
>
> The poll-after-pulse idea is from qnx-async-rust
> (https://github.com/PsychoPunkSage/qnx-async-rust). AI tools helped
> write the code; I reviewed and tested every line quoted here.

**Checks before opening:** rebase on `unstable` and run the
`git apply --check` lines above; Linux `make` and `make test`;
clang-format-18; a fresh `make qnx` and `./run_vm_tests.sh` on the
guest. Replace `#ISSUE`.

**Link:** (not opened)

---

## PR 3: qnx-ports/build-files, a `ports/valkey` recipe

**Branch:** `valkey` from `main` of a fork of qnx-ports/build-files. One
signed-off commit: `ports/valkey: add Valkey 9.2.1`.

**Files:** copy `qnx-ports/valkey/` from this repo to `ports/valkey/`, and
the three patches to `ports/valkey/patches/`:

```
ports/valkey/README.md
ports/valkey/Makefile
ports/valkey/common.mk
ports/valkey/nto-x86_64-o/Makefile
ports/valkey/nto-aarch64-le/Makefile
ports/valkey/patches/0000-ae-file-event-unit-tests.patch
ports/valkey/patches/0001-qnx-build-support.patch
ports/valkey/patches/0002-ae-qnx-backend.patch
```

`scripts/run-ports-recipe.sh` does exactly that in a scratch copy of
build-files and runs the recipe; its log is
`evidence/build/ports-recipe.txt`. No GitHub workflow file is included:
the other ports have one, and the maintainers can say whether they want
it.

**Title:** `ports/valkey: add Valkey 9.2.1`

**Body:**

> Adds a recipe for Valkey 9.2.1, the open-source in-memory key-value
> database.
>
> Valkey does not build for QNX as it is, and with its `select()` event
> loop it starts only when capped at 127 clients (`FD_SETSIZE` is 256 on
> QNX). The recipe therefore applies three patches: QNX build support,
> an event-loop backend built on `ionotify()` and pulses, and the unit
> tests for it. They are proposed upstream in valkey-io/valkey#PR2; when
> they are merged, the `patches/` directory can go.
>
> The recipe expects the Valkey source at `../valkey` next to
> `build-files`, like the other ports, and never changes it: each
> variant copies the source into its build directory and patches the
> copy. jemalloc and TLS are off (`MALLOC=libc`, `BUILD_TLS=no`).
>
> Tested with SDP 8.0 on a Linux host:
> `make -C build-files/ports/valkey install` builds and installs
> `valkey-server`, `valkey-cli` and `valkey-benchmark` for x86_64 and
> aarch64le. The x86_64 server from the recipe was started on a QNX 8.0
> guest under QEMU/KVM and answered (`multiplexing_api:qnx`). The
> aarch64le binaries were not run: I have no hardware.
>
> If you would rather have this as an APKBUILD in qnx-ports/aports, I
> can move it.

**Before posting:** replace `#PR2` with the number of the PR 2 pull
request (or of the issue, and then write "discussed in").

**Link:** (not opened)

---

## Where each claim comes from

Verified by running, 2026-11-30. "Guest" is the QNX 8.0 x86_64 guest
under QEMU/KVM in WSL2 on Windows 11.

| Claim | File |
|---|---|
| The three patches apply to `unstable` at `5804dbf`; touched files are clang-format-18 clean; the patched `unstable` builds on Linux and answers with epoll | `evidence/host/unstable-check.txt` |
| PR 1's tests on Linux with GoogleTest: 8 of 8, 200 repeats | `evidence/host/linux-patched.txt` (run in the earlier session; patch 0000 has not changed since) |
| Stock select build: fails at default `maxclients`, starts at 127, fails at 128 | `evidence/vm/summary.txt`, `t4-default.log`, `t4-127.log`, `t4-128.log` |
| `FD_SETSIZE` 256; 256 registered events (255 could be registered, then `EAGAIN`) | `evidence/vm/probe.txt`, P8 |
| Patch 0001 is 11 files, +65/-4 | `git apply --stat patches/0001-qnx-build-support.patch` |
| 512 KB main stack, and the 8 MB link flag fixes it | `evidence/vm/port-probes-fork-stack.txt` |
| A child cannot unlock the parent's mutex; no `IOV_MAX`, `writev` takes 1024 | `evidence/vm/port-probes.txt` |
| `multiplexing_api:qnx`, default `maxclients` kept | `evidence/vm/smoke.txt` |
| 3900 idle clients; `kern.ipc.maxsockets` 9456 | `evidence/vm/m1.txt`, `env.txt` |
| `AeFileEventsTest.*` 8 of 8 on the guest with GoogleTest | `evidence/vm/gtest-real.txt` |
| Tcl counts, QNX and Linux | `evidence/vm/t1-qnx.txt`, `t1-linux.txt` (`video/tcl-counts.sh` counts them). Linux has two more results than QNX's 3269: two tests in `unit/type/string.tcl` run only with jemalloc, and the QNX build uses libc's allocator |
| The `%.17Lf` output | `evidence/vm/longdouble.txt` |
| The guest's clock was 93 ms behind | `evidence/vm/clock-offset.txt` |
| `BGSAVE` and `SAVE`, fork and forkless | `evidence/vm/summary.txt`, `d4/` |
| The ratios | `evidence/vm/ab/ratios.csv` |
| The "QoS event prioritization not supported" line | `evidence/vm/server.log` |
| The recipe builds both architectures; its x86_64 server runs | `evidence/build/ports-recipe.txt`, `evidence/vm/recipe-smoke.txt` |
| aarch64le cross-builds | `evidence/build/aarch64le-cross-build.txt` |

Not verified, and worded that way in the texts:

- **macOS, kqueue, evport.** Nothing in the texts claims them. The Mac
  phase ran patch 0000's tests only on this repo's GoogleTest stand-in.
- **The patched `unstable` on QNX.** Everything on the guest was built
  from 9.2.1. The patches apply to `unstable` and build on Linux; a QNX
  build of `unstable` was not made. The PR 2 checks line asks for it.
- **Upstream's whole unit-test binary on QNX.** It links, with
  workarounds outside the patches (stub `libdl.a` and `librt.a`, a
  `bzero` shim, `-lregex`). `AeFileEventsTest.*` passes. The whole
  binary does not run clean: 933 of 964 pass and 25 fail with
  `CmdFlagsTest.*` left out, and with it the run crashes
  (`evidence/vm/gtest-upstream-all.txt`). On Linux the same binary has
  16 failures and the same crash without our patches
  (`evidence/host/linux-patched.txt`). The other QNX failures were not
  investigated; six of them are the prioritization tests. The texts
  claim only the eight ae tests.
- **The spell check and REUSE check** that upstream runs on PRs were not
  run here. The new files carry the SPDX header.
- **The ratios are development numbers**, measured while other guests
  were running on the same PC. The issue says so. Repeat them
  (windows-runbook.md section 6) before quoting them anywhere else.

What changed from the 2026-11-29 drafts, point by point: PR 1 now names
`test_ae.cpp` and says why this is a new file; it claims Linux only; it
no longer refers to the issue or says the tests "caught real mistakes".
The issue no longer says Valkey "builds with a small Makefile change"
(it needs patch 0001) or "about 50 lines" (65 added, in 11 files); every
placeholder is a measured value; the CI-job offer is gone. PR 3 has a
recipe that ran.
