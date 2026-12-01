# Build plan

Deadline: **2026-12-15, 2:00 pm ET**. Every task is tagged:

- **[MAC]**: runs on the Mac (or any Linux/macOS host). No QNX needed.
- **[WIN]**: needs the Windows PC: the QNX 8.0 x86_64 guest (QEMU/KVM
  under WSL2; the plan first said VMware) and the QNX SDP 8.0 toolchain. The runbook uses the Linux-host SDP in
  WSL2, the portfolio's shared setup. The Windows-host SDP with Git Bash
  is the fallback; the build is plain POSIX `make` and `sh`, so it should
  work there too (inferred, not tried).

Each task has one acceptance check. A task is done when its check passes
and the output is saved under `evidence/` (for [WIN] tasks) or reproduced
by `make test` (for [MAC] tasks).

IDs used below: tests T1-T4, metrics M1-M5, day-1 checks D1-D6.

| ID | What | Proves |
|---|---|---|
| T1 | upstream Tcl suite, external-server mode, against the VM | Valkey behaves the same on QNX |
| T2 | `src/unit/test_ae_file_events.cpp` (patch 0000) on the VM | backend contract on real QNX |
| T3 | `tests/ae_conformance.c` on the VM | hang-ups, resize, many fds, timers |
| T4 | stock `select()` build fails at default `maxclients`, starts at 127 | the problem is real |
| M1 | most idle clients held while still answering, per backend | the fix is real |
| M2 | p50/p99 with 0, 100, 1000, 3000 idle clients | idle fds cost nothing |
| M3 | server CPU ms per 100k requests | no hidden busy work |
| M4 | throughput at pipeline 1 and 16, 1/50/500 active clients | busy numbers next to idle ones |
| M5 | MsgSend front door (`modules/qnxmsg`) | **cut first** |
| D1 | cross-build links | toolchain and patch 0001 |
| D2 | = T4 | |
| D3 | `ionotify_probe` | the kernel facts in design.md |
| D4 | BGSAVE with fork and forkless | persistence works |
| D5 | Tcl runner reaches the VM | T1 is possible |
| D6 | upstream gtest build with `--wrap` on QNX ld | whether T2 can use real gtest |

Baselines for M2-M4: **SEL** = upstream `ae_select.c` rebuilt with
`-DFD_SETSIZE=4096` (`valkey-server-sel4096`), **QNX** = `ae_qnx.c`
(`valkey-server`). Same flags, same `maxclients 3900`, runs interleaved
A/B with the order flipped each repetition, 5 repetitions, medians
reported (`bench/run_ab.sh`).

**Publishing rule for M1-M4.** Only ratios between our two backends on the
same guest in the same run are published (for example QNX p99 / SEL p99).
No absolute requests per second, latency or CPU numbers of QNX, and no
QNX-versus-Linux comparison. Every number comes from a QEMU/KVM guest, and
each published form says so once, next to its first number. `runs.csv`
keeps the raw rows in `evidence/` for our own checks only.

## Status (QNX phase done, 2026-11-30)

A fresh session resumes from this section. "Verified" means run in this
session; every log is under `evidence/`.

**Machine state.** Windows 11, WSL2 Ubuntu 26.04 (user `arvind`), QNX SDP
8.0 at `~/qnx800`, QEMU 10.2 with KVM inside WSL2. **The target is a
QEMU/KVM guest, not VMware**: VMware does not boot QNX on this PC while
Hyper-V is on. The repo is cloned at `~/qnx/valkey-qnx` in WSL (work
there) and at
`C:\Users\arvin\Documents\Hackathons\QNX Global Hackathon 2026\valkey-qnx`
(kept in step with `git pull`). The guest: `qnx-guest.sh build valkey-qnx
--ram=4G --data-size=600 --data-inodes=20000`, then `qnx-guest.sh start
valkey-qnx 2303 6379:6379,6380:6380`. It is stopped at the end of each
session.

**Tasks 15-27: done and verified on the guest.** Task 28 (M5) is cut.

| # | Result | Log |
|---|---|---|
| 15 | QNX 8.0.0 x86_64 guest under QEMU/KVM, ssh on port 2303 | `evidence/vm/env.txt` |
| 16 | `qcc -V` lists `gcc_ntox86_64`; `make test`: 21 passed, 0 failed | `evidence/host/` |
| 17 D1 | `make qnx` builds, after patch 0001 grew from 2 files to 11 (65 lines): the first `qcc` build failed on feature macros, `IOV_MAX`, `MIN`/`MAX` and four name clashes | `patches/README.md` |
| 18 | both baselines build; the `FD_SETSIZE=4096` override works | `evidence/vm/m1.txt` |
| 19 | all five test outputs; `ae_qnx_tu.o` builds with `-Werror` on real QNX headers. The two things flagged in the last status (one `make` in `src/`, `fmacros.h` first) both work with `qcc` | |
| 20 | bundle unpacked in `/data/qnx-x86_64` | |
| 21 D3 | probe: 30 observations, table filled, decisions taken: buckets stay, the default build ships, no sweep. `count_fds.sh`: 9 own descriptors, margin 14 | `evidence/vm/probe.txt`, `fds.txt`, `docs/day1-probes.md` |
| 22 | `summary.txt`: 12 PASS, 0 FAIL. T3 24/24, T2 8/8, T4 (default fails, 127 starts, 128 fails), S, M1 3900, D4 fork and forkless, BGSAVE and SAVE | `evidence/vm/summary.txt` |
| 23 T1 | QNX: 3260 ok, 9 err. Linux, same selection: 3271 ok, 0 err. The 9 are explained in the README (5 libc `long double` formatting, 2 clock offset, 2 client-side path) | `evidence/vm/t1-qnx.txt`, `t1-linux.txt` |
| 24 D6 | **partly.** Upstream's `valkey-unit-gtests` links for QNX with `--wrap` and `AeFileEventsTest.*` passes 8 of 8 on the guest. It needed workarounds outside the patches (below). The whole binary does not run clean | `evidence/vm/gtest-real.txt`, `gtest-upstream-all.txt` |
| 25 | `ratios.csv`, 48 rows. **Development numbers**: other guests were running on the PC. 3 repetitions, not 5: the first attempt with 5 stopped in repetition 1 when the guest's network stopped answering (cause not found, not seen again) | `evidence/vm/ab/` |
| 26 | aarch64le cross-builds (`make qnx qnx-baseline qnx-tests QNX_ARCH=aarch64le` and the recipe). Not run: no hardware | `evidence/build/` |
| 27 | five clips, each a `.cast` and a `.txt` | `video/clips/` |
| 28 M5 | **cut**, as planned. Not built | |
| 31 | the qnx-ports recipe runs for both architectures; the x86_64 server it installs was started on the guest | `evidence/build/ports-recipe.txt`, `evidence/vm/recipe-smoke.txt` |

**What running on QNX changed** (all in patch 0001; `src/ae_qnx.c` did
not change):

- the build fixes of task 17;
- `gettimeofday(NULL, &tz)` crashes on QNX: the server died at startup;
- a mutex locked before `fork()` cannot be unlocked by the child:
  `--daemonize yes` hung;
- the main thread's stack is 512 KB: `SAVE` of a compressible value
  killed the server and BGSAVE children died with signal 32. Found by
  the Tcl suite; fixed by linking with `-Wl,-z,stack-size=8388608`;
- the guest needs 4 GB: io-sock sizes its socket table from the RAM.

**D6 workarounds** (none of this is in the patches, so D6 is not a
`make` target here): GoogleTest and GoogleMock cross-built from
`/usr/src/googletest` with `q++`; `CFLAGS="-D_QNX_SOURCE -include
qnx_bzero.h"` because upstream's `test_bgiteration.cpp` calls `bzero`;
empty `libdl.a` and `librt.a` because `src/unit/Makefile` links `-lrt
-ldl`; `-lsocket -lregex` added to `GTEST_LIBS`; the 8 MB stack flag.
The whole binary on QNX: with `CmdFlagsTest.*` left out, 933 of 964
pass, 25 fail, 6 are skipped; with it, the run crashes in that test. On
Linux the same binary has 16 failures and the same crash without our
patches (`evidence/host/linux-patched.txt`). The QNX-only failures were
not investigated; six are the event-prioritization tests, which
`ae_qnx.c` does not implement.

**Open:**

- **Quiet-machine A/B.** The exact command is in windows-runbook.md
  section 6. Then update the ratios wherever
  `grep -rn 'development numbers' .` finds them.
- **The slow corner of the A/B.** With 500 active clients on top of
  3000 idle ones the port has 0.57 to 0.65 of select's throughput. The
  likely cost (one `poll()` and one re-arm per fd of a bucket on every
  pulse) is a reading, not a measurement.
- **The guest hang in the first A/B attempt.** Repetition 1, just after
  the QNX-backend server for idle 3000, clients 50, pipeline 1 had
  started: no ssh, no answer on 6379, QEMU at 200% CPU for 14 minutes,
  then the guest was restarted. Not reproduced by a retry of that cell
  or by the 3-repetition run. Cause unknown; it could be the backend.
- **14 and 31 (owner).** No PR or issue has been opened.
  `docs/upstream-pr.md` has the four final texts and the order.
- **The five `long double` Tcl failures.** A QNX libc limit in
  `printf("%.17Lf")`; not worked around.
- **Event prioritization** on the qnx backend: not implemented.
- **32 (owner).** The video is cut from `video/clips/` with
  `docs/voiceover-script.md`; the repo must be public before
  submission.
- **33.** Tag the repo after the quiet-machine run.

### Status at the end of the Mac phase (2026-11-29), kept for reference

- **Done:** tasks 1-13 (the Mac gate: 21 passed, 0 failed), plus 30 as a
  draft. The conformance flake is fixed and its cause proven (see
  design.md, "A flaky test that was the model's clock").
- **Open:** 14 (owner), 15-28 (Windows), 29 and 31-33 (after the VM runs).
  `docs/upstream-pr.md` is final except for the result placeholders, which
  only the VM runs can fill.

## Phase 1: Mac (2026-11-28 to 12-02)

| # | Tag | Task | Acceptance check | Status |
|---|---|---|---|---|
| 1 | [MAC] | Pin Valkey 9.2.1 by tag, commit and sha256 | `make test` step 1: "PASS tarball sha256" | done |
| 2 | [MAC] | Patches 0000, 0001, 0002 against the tarball | step 2: "3 patches apply cleanly"; 0002 equals `src/ae_qnx.c` | done |
| 3 | [MAC] | `src/ae_qnx.c` backend | step 3: strict compile (`-std=c11 -Wall -Wextra -Werror`) against qnxsim headers | done |
| 4 | [MAC] | `tests/qnxsim/` model of channels, events, arms, pulses, `poll()` cancel | step 6: ae_qnx over qnxsim passes the full suite, incl. 40 shared events | done |
| 5 | [MAC] | `tests/ae_conformance.c` on the native backend | step 6: kqueue (Mac) or epoll (Linux) passes all | done |
| 6 | [MAC] | Patch 0000 gtest file on a gtest stand-in | step 7: 8/8 native and 8/8 over qnxsim | done |
| 7 | [MAC] | `probes/ionotify_probe.c` (P0-P11; P11 checks events bound without `ALLOW_ANY_SERVER`) | step 8: builds strict, runs over qnxsim, prints "# done" | done |
| 8 | [MAC] | `tools/idlehold.c` | step 5: server reports 201 clients while 200 are held | done |
| 9 | [MAC] | `bench/run_ab.sh`, `bench/run_vm_tests.sh` | step 9: A/B dry run gives 8 median rows; VM script parses | done |
| 10 | [MAC] | QNX build wiring: `build/qnx.mk`, `build/qnx-toolchain.env`, `make qnx`, `make qnx-baseline`, `make bundle` | `make -n qnx-tests` prints the qcc commands | done |
| 11 | [MAC] | Docs: research, design (every QNX API with URL), this plan, runbook, probes, video, form | files exist; each claim marked verified or inferred | done |
| 12 | [MAC] | PR texts: valkey-io/valkey (PR 1 tests, PR 2 issue then port), qnx-ports/build-files recipe | `docs/upstream-pr.md` complete; owner reviews | done |
| 13 | [MAC] | Codelab outline in qnx/codelabs format | `docs/codelab-outline.md` header matches `markdown-template.md` | done |
| 14 | [MAC] | Owner opens PR 1 and the PR 2 design issue (about 2026-12-02) | links pasted into `docs/upstream-pr.md` | owner |

## Phase 2: Windows PC (planned 2026-12-03 to 12-10; done 2026-11-30, results in the Status section)

**Day 0, once** (the portfolio's shared probe day: one install and one base
image for every entry). Tasks 15 and 16, then the build and the probe
(17-21) with P0-P11. That evening, from P6 and P11: buckets or
`maxclients 200`, and the default build or the `AE_QNX_ANY_SERVER` build
(see `docs/day1-probes.md`).

Day 0 is about learning facts, not about speed. If a D-check fails, the
fallback column says what to do before moving on.

| # | Tag | Task | Acceptance check | Fallback |
|---|---|---|---|---|
| 15 | [WIN] Day 0 | Boot the QNX 8.0 x86_64 image; networking and ssh from WSL. Done with the fallback: the QEMU image from the SDP | `ssh -p 2303 root@127.0.0.1 uname -a` prints `QNX ... 8.0.0 ... x86_64` | QEMU image from the SDP |
| 16 | [WIN] Day 0 | SDP 8.0 in WSL2; repo cloned to a path without spaces | `qcc -V` lists `gcc_ntox86_64`; `make test` in WSL: 0 failed (epoll native; this half done 2026-11-30, 21 passed) | Windows-host SDP plus Git Bash |
| 17 | [WIN] | **D1** `make qnx` | `out/qnx-x86_64/valkey-server`, `valkey-cli`, `valkey-benchmark` exist; `file` says QNX x86-64 | AR not found: set `QNX_AR` |
| 18 | [WIN] | `make qnx-baseline` | `valkey-server-select` and `valkey-server-sel4096` exist | if `FD_SETSIZE` override is ignored, SEL is dropped and M2-M4 compare against stock select at `maxclients 127` |
| 19 | [WIN] | `make qnx-tests` (probe, conformance, gtest file, idlehold, strict `ae_qnx_tu.o`) | all five outputs; `ae_qnx_tu.o` builds with `-Werror` on real QNX headers | fix warnings in `src/ae_qnx.c`, regenerate 0002, rerun `make test` |
| 20 | [WIN] | `make bundle`, copy to the VM, unpack | `ls` on the VM shows the binaries and both scripts | |
| 21 | [WIN] | **D3** run `./ionotify_probe`, then `./count_fds.sh` | `evidence/probe.txt`; every row in `docs/day1-probes.md` filled in; `evidence/fds.txt` says PASS or gives the lower `maxclients` | see the decision column in day1-probes.md |
| 22 | [WIN] | `./run_vm_tests.sh` (**T2, T3, T4/D2, S, M1, D4**) | `evidence/summary.txt` has no FAIL | each FAIL has a row in day1-probes.md or the risk list in design.md |
| 23 | [WIN] | **D5/T1** Tcl suite from WSL against the VM, and the same run against a Linux server in WSL | both counts of `[ok]`, `[err]`, `[skip]` saved; QNX `[err]` explained one by one | `--tags -slow` first; then the full external set |
| 24 | [WIN] | **D6** upstream gtest build for QNX | `make valkey-unit-gtests` links with `--wrap`, or the failure is recorded | keep T2 on gtest_lite (already built) |
| 25 | [WIN] | **M2, M3, M4** `./run_ab.sh` with defaults (5 reps) | `evidence/ab/ratios.csv` with 48 rows (QNX / SEL per metric and load, same guest, same run); `runs.csv` kept unpublished | fewer reps (3) if time is short; say so in the video |
| 26 | [WIN] | aarch64 cross-build `make qnx QNX_ARCH=aarch64le` | binaries exist; `file` says AArch64 (not run, no hardware) | skip; say x86_64 only |
| 27 | [WIN] | Screen captures for the video (T4 failure, `multiplexing_api:qnx`, T1 counts, ratio table). Capture only; editing is task 32 on the Mac | four clips saved | |
| 28 | [WIN] | **M5** `modules/qnxmsg` MsgSend front door | **cut first**; only if 15-27 are done by 2026-12-10 | not built |

## Phase 3: anywhere (2026-12-11 to 12-15)

| # | Tag | Task | Acceptance check |
|---|---|---|---|
| 29 | [MAC] | Put real ratios into README, design.md section 4, the codelab and the video script | no placeholder left: `grep -rnE '<(\.\.\.\|ok\|err\|skip\|M1\|ratio)>' docs README.md` is empty |
| 30 | [MAC] | Full codelab draft (`docs/codelab/epoll-to-ionotify-qnx/`), written now from the patches; VM output pasted in task 29 | every step has a Duration; `claat export` renders it (optional). **Draft done 2026-11-28** |
| 31 | [MAC] | Recipe for qnx-ports/build-files, filled in from the build that worked | owner opens the PR; link pasted |
| 32 | [MAC] | Edit the video from the task 27 clips (under 3 minutes, public on YouTube), fill and submit the form (browser only) | `docs/submission-form.md` fields all filled; video under 3:00 and plays logged out |
| 33 | [MAC] | Final `make test` and a tag in this repo | summary 0 failed; real counts in the README |

## Counts

- **[MAC]: 19 tasks** (1-14, 29-33). 14 are done (30 as a draft), 1 is the owner's.
- **[WIN]: 14 tasks** (15-28). 13 are done; 28 (M5) was cut.

## Cut order if time runs short

1. **M5, the MsgSend front door (`modules/qnxmsg`)**: cut first.
2. aarch64 cross-build (26).
3. D6 real gtest on QNX (24): T2 already runs on gtest_lite.
4. A/B repetitions from 5 down to 3 (25).
5. Never cut: T4, M1, T1 counts, and the busy-beside-idle rows of M4.

## Handoff, 2026-11-30

Work on the nine open items was handed off part-way. The current state of each, what was learned and the next step are in [handoff-open-items.md](handoff-open-items.md). Read that first; the status above predates backend v2.
