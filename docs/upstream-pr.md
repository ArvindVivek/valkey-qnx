# Upstream pull requests

Four texts: PR 1 (unit tests), the PR 2 issue, the PR 2 pull request that
follows it, and PR 3 (the qnx-ports recipe).

## Status, 2026-12-08

**PR 1 (#5723) was closed without merging on 2026-12-07.** The maintainer
who closed it, madolson, wrote: "Sorry, given the volume of PRs, we aren't
accepting new test fixes unless they are regressions." That is a project
policy on new tests, not a finding about the code: the review bot's last
state on the PR was "Ready for human review", with no open findings. The
seven `AeFileEventsTest` cases still ship in this repo as
`patches/0000-ae-file-event-unit-tests.patch` (it adds
`src/unit/test_ae_file_events.cpp`), and they still run: `make test` builds
them with `tests/gtest_lite/` (step 7 of `scripts/run-tests.sh`), and on QNX
they pass 7 of 7 in upstream's unit-test binary
(`evidence/vm/gtest/gtest-qnx-v3.txt`). The other five links below are
still open.

Opened from the ArvindVivek account with the owner's approval (2026-12-02):

| What | Link | Branch |
|---|---|---|
| PR 1, unit tests (closed unmerged 2026-12-07, see above) | https://github.com/valkey-io/valkey/pull/5723 | `ArvindVivek/valkey:ae-file-event-tests` (one signed-off commit on `unstable` e3a958b) |
| PR 2 issue, QNX support | https://github.com/valkey-io/valkey/issues/5722 | none |
| PR 3, qnx-ports recipe | https://github.com/qnx-ports/build-files/pull/356 | `ArvindVivek/build-files:valkey` (one signed-off commit on `main` 44f0371) |
| PR 2, QNX support | https://github.com/valkey-io/valkey/pull/5724 | `ArvindVivek/valkey:qnx-support` (patches 0001 and 0002 as two signed-off commits on `unstable` e3a958b) |
| Listpack fix | https://github.com/valkey-io/valkey/pull/5725 | `ArvindVivek/valkey:lpnextrandom-empty` (the `listpack.c` hunk of 0001, one signed-off commit) |
| Codelab | https://github.com/qnx/codelabs/pull/98 | `ArvindVivek/codelabs:epoll-to-ionotify-qnx` (one commit on `main` eaddbfb) |

**PR 2 was opened together with the issue, not after a reply.** Valkey's
guide asks for an issue first on large features. The owner chose not to
let the hackathon deadline depend on a maintainer's reply time, so the PR
says it was opened next to the issue and offers to split or rework it.
The listpack guard went out on its own, as the issue offered, because it
is a bug on any platform whose `rand()` returns 0 first. It was reproduced
on Linux with a `rand()` shim. The checks run before opening #5724, #5725
and the codelab PR are in `evidence/host/qnx-support-pr.txt`.

The texts as posted differ from the drafts below. They follow each
project's own format: Valkey's feature-request template for the issue; a
short body for PR 1; and, for qnx-ports, the "<port>: add build files"
title and short body of its recent ports (#309, #311, #319). Changes made
while opening them, each checked:

- **Patch 0000** uses file-level `static` instead of an anonymous
  namespace, as every other file in `src/unit` does. clang-format-18 is
  clean. On Linux at `unstable` e3a958b, `make test-unit` (how CI runs
  it) passes 990 of 990, and `AeFileEventsTest.*` passes 200 repeats.
  In a single process the binary has the same 16 failures with and
  without the new file (`evidence/host/pr1-unstable.txt`). CI's macOS job
  runs `make test-unit`, so kqueue is covered there.
- **PR 3** follows the layout of the other ports. It adds
  `.github/workflows/valkey.yml`, a copy of `tree.yml` that checks out
  `valkey-io/valkey` at 9.2.1 and builds on their SDP 8.0 runner, and a
  row in the top-level README. It ships patches 0001 and 0002 only,
  because 0000 adds a unit-test file the recipe never builds. The port
  README uses the other ports' template.
- **PR 3 was built as the workflow builds it**, with Valkey 9.2.1 next to
  the branch: x86_64 and aarch64le, both patches applied in both
  variants. Its x86_64 `valkey-server` answered on the QNX 8.0 guest with
  `multiplexing_api:qnx` and the default `maxclients` of 10000
  (`evidence/vm/recipe-smoke-pr.txt`).

**Review round, 2026-12-02.** Both review bots on valkey-io/valkey
(valkey-review-bot and CodeRabbit) commented on #5723 and #5724. Every
finding was fixed in the branch, answered on its thread, and carried into
`patches/`, the `ports/valkey` recipe of #356 and the codelab of #98:

- #5723: the loop sizes stay under `FD_SETSIZE` so the select backend
  runs the tests too; the code is plain C-style, as `src/unit/README.md`
  asks; and the pipe test is gone, because it relied on how epoll reports
  a hang-up, which evport does not do. The bot's state is "Ready for human review", with no open findings.
- #5724: the polls of a linked QoS pair take one mutex (a lost-wakeup race
  with `io-threads`, proven and fixed in `evidence/vm/qos-iothreads.txt`);
  `ld2string()` keeps the `-1` from `ld2stringFixed17()`; the size arrays
  shrink after they are filtered; `ld2stringFixed17()` is built everywhere
  with a unit test; the comments no longer point outside the tree; and
  `aeApiCreate()` checks `pthread_mutex_init()`. The last finding was that
  the libc comparison in `TestLd2stringFixed17` would fail in the daily
  Valgrind job, because Valgrind runs x87 long doubles at double precision.
  It was reproduced with Valgrind 3.26 (`LDBL_MAX` gave 19 characters
  against libc's 4951), and the edge values are now skipped under
  `--valgrind`; the test then passes under Valgrind with a clean log.
  CodeRabbit reviewed that final head with no actionable comments.
  valkey-review-bot had marked the five earlier findings resolved; its
  state comment had not yet been rewritten for the final head an hour
  after the push.
- #5725: no findings; "Ready for human review".
- #356, #98 and #5722 have no bot or human comments.

Every claim in the texts below was checked on 2026-12-01 against the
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
> `src/unit/test_ae_file_events.cpp` with seven checks that use only the
> public `ae.h` API and run with whichever backend the build picks:
>
> - an idle socket does not fire;
> - a readable socket fires on every loop pass until it is drained
>   (level-triggered);
> - after `aeDeleteFileEvent`, new data does not fire;
> - a writable socket fires at once for `AE_WRITABLE`;
> - a peer close wakes the reader;
> - 300 socket pairs with one active: only the active one fires;
> - `aeResizeSetSize` keeps registered events working.
>
> Tested on Linux with epoll and with select (`HAVE_EPOLL` taken out of
> `config.h` for that build): `make test-unit` passes, and
> `AeFileEventsTest.*` passed 200 times with `--gtest_repeat=200`. The
> macOS job covers kqueue. Not run on illumos, so the tests use sockets,
> whose hangup every backend reports as readable. clang-format-18 is clean.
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

**Link:** https://github.com/valkey-io/valkey/pull/5724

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
> 1. **Build and run support**: 12 files under `src/`, 179 lines added and
>    4 removed. A `uname_S=QNX` branch in the Makefile
>    (`-D_QNX_SOURCE`, `-lsocket`, `-Wl,-E`, and an 8 MB main-thread
>    stack, because QNX's default of 512 KB is smaller than the table
>    `lzf_compress()` keeps on the stack); `_QNX_SOURCE` in `fmacros.h`;
>    `pipe2`, thread names, `IOV_MAX` and `MIN`/`MAX` in `config.h`; four
>    name clashes with QNX headers; `getTimeZone()` without
>    `gettimeofday(NULL, &tz)`, which crashes on QNX; re-creating the
>    module GIL in the daemonized child, because on QNX a mutex locked
>    before `fork()` cannot be unlocked by the child; an exact
>    `%.17Lf` for `long double` (112 lines, used only on QNX, because
>    QNX's `printf` is exact to about 21 digits and `INCRBYFLOAT` returned
>    17179869185.499999999999 for 17179869185.5); and a one-line guard in
>    `lpNextRandom()` for `remaining == 0`, which an upstream unit test hits
>    when `rand()` returns 0 first (that one is not QNX-specific and could be
>    its own PR). `accept4` stays off, so `anet.c` uses its existing
>    `accept()` plus `fcntl()` path.
> 2. **`src/ae_qnx.c`** (778 lines), a backend built on QNX's
>    `ionotify()`, which arms an fd once and has the kernel send a pulse
>    to a channel when the fd becomes ready. A QNX process can register
>    at most 256 events, so fds share events in buckets; a pulse marks a
>    bucket, and one `ionotify(POLLARM)` per armed fd of that bucket gives
>    the exact readiness and arms the fd again in the same message. Quiet
>    and busy fds use different buckets, so a busy client never costs a
>    check of thousands of idle ones. Each bucket event is registered
>    against a socket the loop keeps open, so it does not need
>    `_NTO_REGEVENT_ALLOW_ANY_SERVER`. It is level-triggered, like the
>    other backends, and it implements the high-priority event loop of
>    9.2 (`aeApiGetPollFd`).
>
> What I measured. Everything below ran on one QNX 8.0 x86_64 guest
> under QEMU/KVM (4 GB of RAM), not on hardware:
>
> - The patched server starts with default settings, reports
>   `multiplexing_api:qnx`, and held 4700 idle clients while answering.
>   Asking for 4800 failed with "No buffer space available": the guest's
>   socket table (`kern.ipc.maxsockets`, 9456, two sockets per connection
>   because the clients run on the guest too) was full. That is the limit
>   there, not the loop.
> - `AeFileEventsTest.*` (the tests in #PR1, or "a separate PR" if it has
>   no number yet) pass 7 of 7 on QNX with GoogleTest, and so does a
>   conformance suite of 40 checks for the backend.
> - Upstream's whole `valkey-unit-gtests` binary, built for QNX with some
>   workarounds outside the patches: 942 passed, 16 failed and 6 were
>   skipped. The 16 are the same 16 tests that fail with unpatched 9.2.1 on
>   Linux, and the twelve `SocketPrioritization` tests pass.
> - The Tcl suite in external-server mode, test client on Linux, with
>   `--tags "-slow -ipv6"`, without `unit/qos` and three tests that need
>   the server on the client's own machine: 3276 passed and 0 failed on
>   QNX; the same selection against a Linux server: 3278 passed and
>   0 failed (two tests run only with jemalloc). Two of the tests compare
>   an absolute expiry time with the test client's clock, and two have
>   `valkey-cli` write a file the server then reloads, so the run keeps
>   the guest's clock within a few milliseconds of the client's and runs
>   those two cli calls on the guest.
> - Against `select()` rebuilt with `FD_SETSIZE=4096` on the same guest,
>   as ratios only, medians of 5 repetitions, measured with one guest on an
>   otherwise idle PC (QNX 8.0 under QEMU/KVM, not hardware): with one active client among 3000
>   idle ones, 9.52 to 10.60 times the throughput at 0.11 to 0.12 of the p99
>   latency, and 3.69 to 4.03 times among 1000 idle ones; with no idle
>   clients, 0.88 to 0.98 of select's throughput with one client and 0.85
>   to 1.17 with 500; with 500 busy clients
>   on top of 3000 idle ones it is slower, 0.65 to 0.77 of the
>   throughput at 1.29 to 1.92 times the server CPU per request. That
>   last gap is the price of the mechanism, not a bug I could tune away:
>   `select()` asks about every fd in one call and costs 0.34
>   microseconds per fd here, while one `ionotify()` is a message to
>   `io-sock` and costs about 7 microseconds (a probe in the repository
>   measures both). The table is `evidence/vm/ab/ratios.csv` in the
>   repository below.
>
> Known gaps: aarch64le cross-builds and was not run; and
> I cannot offer a CI job, because building for QNX needs the licensed QNX
> SDP on the runner. I can run the suites on a guest for each release and
> post the logs. If you repeat this on QEMU with two virtual CPUs, set
> `net.inet.tcp.per_cpu_timers=0` on the guest: QNX's network stack can
> deadlock inside its own timer code under sustained loopback load (I
> reproduced it with no Valkey code at all; details in the repository).
>
> The check-the-pulsed-bucket idea comes from qnx-async-rust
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

### Pull request (draft; the posted text of #5724 is shorter)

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
> **Commit 1, `Add QNX build support`** (12 files, +179/-4). Nothing
> changes in behavior on other platforms. Every change is inside
> `#ifdef __QNX__` or the `uname_S=QNX` branch of the Makefile, except
> four: `memset` in place of `bzero` in `script_lua.c`, an `#undef min`
> ahead of `pqsort.c`'s own `min`, the new function
> `moduleReinitGILAfterFork()`, which only the QNX branch calls, and a
> `remaining == 0` guard in `lpNextRandom()` (an upstream unit test calls
> it with nothing left when `rand()` returns 0 first).
>
> | File | Change | Without it, on QNX |
> |---|---|---|
> | `Makefile` | `-D_QNX_SOURCE`, `-lsocket`, `-Wl,-E`, `-Wl,-z,stack-size=8388608` | no socket library; modules cannot see server symbols; a `SAVE` of a compressible value overflows the 512 KB main stack in `lzf_compress()` |
> | `fmacros.h` | `_QNX_SOURCE` instead of a bare `_XOPEN_SOURCE` | QNX headers reject `_XOPEN_SOURCE` without a value |
> | `config.h` | `pipe2`, thread names, `IOV_MAX`, `MIN`/`MAX` | QNX defines no `IOV_MAX` (`writev` takes 1024) and no `MIN`/`MAX` |
> | `server.h`, `endianconv.h`, `pqsort.c`, `script_lua.c` | rename or undefine four clashing names, `memset` for `bzero` | compile errors |
> | `util.c` | `getTimeZone()` reads `timezone` | `gettimeofday(NULL, &tz)` crashes at startup |
> | `util.c` | `ld2stringFixed17()`, an exact `%.17Lf` in integer arithmetic, for `LD_STR_HUMAN` on QNX | QNX libc's `printf("%.17Lf")` is exact to about 21 digits: `INCRBYFLOAT` and `HINCRBYFLOAT` return wrong text (five Tcl tests) |
> | `listpack.c` | `lpNextRandom()` returns `NULL` when nothing remains | with `rand()` returning 0 first (QNX does after `srand(0)`) `ListpackTest.listpackLpNextRandomCC` fails |
> | `module.c`, `module.h`, `server.c` | re-create the GIL after `fork()` in `daemonize()` | `--daemonize yes` hangs: the child cannot unlock the parent's mutex |
>
> **Commit 2, `Add ionotify event-loop backend for QNX`**
> (`src/ae_qnx.c`, plus its selection in `ae.c` and `config.h`). Each fd
> is armed with `ionotify(_NOTIFY_ACTION_POLLARM)` to send a pulse to a
> private channel; the loop sleeps in `MsgReceivePulse()` with
> `TimerTimeout()`. A process may register 256 events, so fds share 223
> of them in buckets, a quarter of them for fds that have been quiet and
> the rest for fds that fired recently. A pulse is a hint: each armed fd
> of the pulsed bucket is asked again with one `ionotify(POLLARM)`, which
> returns what already holds (a closed peer included) or arms the fd
> again, so there is no `poll()`. Events are bound to a socket and a pipe
> that the loop keeps open, so none needs `_NTO_REGEVENT_ALLOW_ANY_SERVER`.
> Only sockets and pipes are accepted; other descriptors get `ENOTSUP`.
> `aeApiGetPollFd()` links the high-priority loop of 9.2 to the main one,
> so event prioritization works.
>
> **Tested** on a QNX 8.0 x86_64 guest under QEMU/KVM, not on hardware:
>
> - `AeFileEventsTest.*` with GoogleTest: 7 of 7; a conformance suite
>   for the backend: 40 of 40.
> - Upstream's whole unit-test binary: 942 passed, 16 failed, 6 skipped;
>   the 16 fail identically with unpatched 9.2.1 on Linux; the twelve
>   `SocketPrioritization` tests pass.
> - Tcl suite, external-server mode, client on Linux,
>   `--tags "-slow -ipv6"`, without `unit/qos` and three tests that need
>   the server on the client's machine: 3276 passed, 0 failed; Linux
>   with the same selection: 3278 passed, 0 failed (two jemalloc-only
>   tests). The run keeps the guest's clock within a few milliseconds of
>   the client's, and runs two `valkey-cli --rdb` calls on the guest,
>   because both tests assume that client and server share a filesystem.
> - 4700 idle clients held while answering; `BGSAVE` and `SAVE` with and
>   without `fork()`.
> - Linux: the patched tree builds with plain `make`, the server answers
>   with `multiplexing_api:epoll`. macOS: not run with these patches.
> - The same three patches apply unchanged to `unstable` at 5804dbf
>   (2026-11-30); that tree builds for QNX and passes the on-target checks
>   (13 of 13).
>
> **Not done:** aarch64le is cross-built only; no CI job, because the QNX
> SDP needs a license on the runner.
>
> The check-the-pulsed-bucket idea is from qnx-async-rust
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
| The three patches apply to `unstable` at `5804dbf`; the patched `unstable` builds for QNX and passes the 13 on-target checks | `evidence/vm/unstable/`, `scripts/check-unstable.sh`; on Linux (epoll) `evidence/host/unstable-check.txt` |
| PR 1's tests on Linux with GoogleTest: 7 of 7 on epoll and on select, 200 repeats | the testing notes of valkey-io/valkey#5723; `evidence/host/linux-patched.txt` is the earlier eight-test run |
| Stock select build: fails at default `maxclients`, starts at 127, fails at 128 | `evidence/vm/summary.txt`, `t4-default.log`, `t4-127.log`, `t4-128.log` |
| `FD_SETSIZE` 256; 256 registered events (255 could be registered, then `EAGAIN`) | `evidence/vm/probe.txt`, P8 |
| Patch 0001 is 14 files, +225/-4 (the PR's first commit is 12 files, +179/-4; `ld2stringFixed17()` and its test are the second); `src/ae_qnx.c` is 778 lines | `git apply --stat patches/0001-qnx-build-support.patch`, `wc -l src/ae_qnx.c` |
| 512 KB main stack, and the 8 MB link flag fixes it | `evidence/vm/port-probes-fork-stack.txt` |
| A child cannot unlock the parent's mutex; no `IOV_MAX`, `writev` takes 1024 | `evidence/vm/port-probes.txt` |
| `multiplexing_api:qnx`, default `maxclients` kept | `evidence/vm/smoke.txt` |
| 3900 idle clients in the on-target check, 4700 when pushed, the socket table (`kern.ipc.maxsockets` 9456) full at 4800 | `evidence/vm/m1.txt`, `client-limit.txt`, `env.txt` |
| `AeFileEventsTest.*` 7 of 7 on the guest with GoogleTest; conformance 40 of 40 | `evidence/vm/gtest/gtest-qnx-v3.txt`, `conformance.txt` |
| Upstream's whole unit-test binary: 942 passed, 16 failed (the same 16 as pristine Linux), 6 skipped; the QoS tests pass | `evidence/vm/gtest/gtest-qnx-v3.txt`, `gtest-linux-pristine.txt` |
| The QoS loop under `io-threads`: the race the review bot found, the mutex, six of six runs on 6 vCPUs | `evidence/vm/qos-iothreads.txt`, `bench/qos_iothreads.sh` |
| Tcl counts, QNX and Linux | `evidence/vm/t1-qnx.txt` (3276 ok, 0 err), `t1-linux.txt` (3278 ok, 0 err; `video/tcl-counts.sh` counts them). Linux has two more results than QNX: two tests in `unit/type/string.tcl` run only with jemalloc, and the QNX build uses libc's allocator |
| The `%.17Lf` output, and that `ld2stringFixed17()` matches glibc | `evidence/vm/longdouble.txt`; `tests/ld_fixed17_test.c` (T5 in `evidence/vm/summary.txt`) |
| The guest's clock was 93 ms behind, and how it was kept within a few ms | `evidence/vm/clock-offset.txt`, `clock-sync.txt` |
| `BGSAVE` and `SAVE`, fork and forkless | `evidence/vm/summary.txt`, `d4/` |
| The ratios | `evidence/vm/ab/ratios.csv` |
| The "QoS event prioritization not supported" line is gone and the priority loop runs | `evidence/vm/qos-check.txt` (the old line: `evidence/vm/server.log`) |
| `select()` costs 0.34 us per fd, `ionotify()` about 7 us | `evidence/vm/notify-cost.txt` |
| The QNX network stack deadlocks with two vCPUs, reproduced without Valkey; the sysctl avoids it | `evidence/vm/hang/README.md` |
| The recipe builds both architectures; its x86_64 server runs | `evidence/build/ports-recipe.txt`, `evidence/vm/recipe-smoke.txt` |
| aarch64le cross-builds | `evidence/build/aarch64le-cross-build.txt` |

Not verified, and worded that way in the texts:

- **macOS, kqueue, evport.** Nothing in the texts claims them. The Mac
  phase ran patch 0000's tests only on this repo's GoogleTest stand-in.
- **Upstream's whole unit-test binary on QNX.** It links, with
  workarounds outside the patches (stub `libdl.a` and `librt.a`, a
  `bzero` shim, `-lregex`; `scripts/gtest-qnx.sh`). 942 pass and 16 fail
  with `CmdFlagsTest.*` left out, the same 16 that fail on pristine
  Linux; with it the run crashes on both
  (`evidence/vm/gtest/cmdflags-crash-*.txt`). The texts claim exactly
  these counts.
- **The spell check and REUSE check** that upstream runs on PRs were not
  run here. The new files carry the SPDX header.
- **The ratios are from the quiet-machine run of 2026-12-01** (one guest,
  idle PC; `scripts/quiet-ab.sh`, windows-runbook.md section 6), and the
  issue text quotes that run. Repeat them with the same command if the
  code changes.

What changed on 2026-12-01 (backend v2, the Tcl fixes, the measurements): the
issue and PR bodies now describe `ionotify(POLLARM)` checks, busy and quiet
buckets and the QoS hook instead of `poll()`; the counts are 3276 passed and
0 failed on QNX, 942 and 16 for the whole unit-test binary, and 12 files
+179/-4 for patch 0001; the "Not done" list lost the QoS hook and the long
double failures; the claim that `unstable` was not built for QNX is gone.

What changed from the 2026-11-29 drafts, point by point: PR 1 now names
`test_ae.cpp` and says why this is a new file; it claims Linux only; it
no longer refers to the issue or says the tests "caught real mistakes".
The issue no longer says Valkey "builds with a small Makefile change"
(it needs patch 0001) or "about 50 lines" (65 added, in 11 files); every
placeholder is a measured value; the CI-job offer is gone. PR 3 has a
recipe that ran.
