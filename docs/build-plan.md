# Build plan

Deadline: **2026-12-15, 2:00 pm ET**. Every task is tagged:

- **[MAC]**: runs on the Mac (or any Linux/macOS host). No QNX needed.
- **[WIN]**: needs the Windows PC: the QNX 8.0 x86_64 guest (QEMU/KVM
  under WSL2; the plan first said VMware) and the QNX SDP 8.0 toolchain. The runbook uses the Linux-host SDP in
  WSL2, the portfolio's shared setup, and every build and result in this
  repo comes from it. (The Windows-host SDP with Git Bash was the plan's
  fallback and was not needed.)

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
| M5 | MsgSend front door (`modules/qnxmsg`) | built last; 71 of 71 on-target checks |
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

**Status 2026-12-02: the Windows phase is finished; resume on the Mac.** The QNX work and the demo
video are done. The no-voice draft `video/out/valkey-qnx-demo-draft.mp4` (2:50) includes the fixes from the
final review (`qnx-hackathon/docs/14-final-review.md`); the screenshots are regenerated from it and
`video/src/voice-timing.json` is `{}`. What remains is on the Mac: record `video/voiceover.mp3` as one
file with a pause of about 2 s between paragraphs, run `npm run render` in `video/` (see "Record and
rebuild on the Mac" in `video/README.md`), upload the video (`docs/YOUTUBE.md`), and submit from `docs/SUBMISSION.md`.

**2026-12-11: the video is now "Past the wall"**, built on one real take recorded on the guest (`video/footage/`, committed; 2:54.0 on the placeholder voice, take scenes 105.6 s or 61 %, narration 405 words); the earlier cut's draft MP4 is removed, and the Mac steps are unchanged: record the voice, `npm run voice`, `npm run render` (`video/README.md`). The thumbnails, `media/screenshots/` and the Devpost gallery are stills of this cut. After the final review gate the ratio callouts are 40 px over 47 px terminal rows, mark rings stay inside their row, a pane zoom dims the neighbouring panes, counters show their final values from the first frame, and the published-numbers frame carries the two ranges and one 21× card (about a dozen words); `npm test` 10 of 10 and `node scripts/audit.mjs 0-5189` clean. After the readability and sync pass of 2026-12-11 every narrated take line is read at 2.2x (about 40 px) and each spoken value was checked with a still at its word; `npm test` 15 of 15 and `node scripts/audit.mjs 0-5219` clean.

Review fixes, 2026-12-02 (from the review bots on valkey-io/valkey#5723 and #5724): patch 0000 has seven
tests (the pipe test is gone); `ld2stringFixed17()` is built everywhere with a unit test; the two polls of
a linked QoS pair take one mutex, which fixes a lost-wakeup race with `io-threads`
(`evidence/vm/qos-iothreads.txt`). Re-run on the guest: 13 PASS, 0 FAIL (`evidence/vm/summary.txt`, T2 7/7);
upstream's unit-test binary 942/16/6 as before (`evidence/vm/gtest/gtest-qnx-v3.txt`). `aeApiCreate()` now checks `pthread_mutex_init()` (CodeRabbit); with that build `bench/qos_iothreads.sh` passed
again on the 6-vCPU guest (46 s, limit 120 s). Clip 3 is re-recorded
for the seven tests; the draft render is not redone, since the final render follows the voice file.

## Status (QNX phase done, 2026-12-01)

A fresh session resumes from this section. "Verified" means run in this
session; every log is under `evidence/`. The nine open items of the
2026-11-30 handoff are closed; [handoff-open-items.md](handoff-open-items.md)
has the status of each, with the commits.

**Machine state.** Windows 11, WSL2 Ubuntu 26.04 (user `arvind`), QNX SDP
8.0 at `~/qnx800`, QEMU 10.2 with KVM inside WSL2. **The target is a
QEMU/KVM guest, not VMware**: VMware does not boot QNX on this PC while
Hyper-V is on. The repo is cloned at `~/qnx/valkey-qnx` in WSL (work
there) and at
`C:\Users\arvin\Documents\Hackathons\QNX Global Hackathon 2026\valkey-qnx`
(kept in step with `git pull`). The guest: `qnx-guest.sh build valkey-qnx
--ram=4G --data-size=600 --data-inodes=20000`, then `qnx-guest.sh start
valkey-qnx 2303 6379:6379,6380:6380`, then
`sysctl net.inet.tcp.per_cpu_timers=0`. It is stopped at the end of each
session.

**Tasks 15-28: done and verified on the guest, on backend v2.**

| # | Result | Log |
|---|---|---|
| 15 | QNX 8.0.0 x86_64 guest under QEMU/KVM, ssh on port 2303 | `evidence/vm/env.txt` |
| 16 | `qcc -V` lists `gcc_ntox86_64`; `make test`: 22 passed, 0 failed | `evidence/host/make-test-v2.txt` |
| 17 D1 | `make qnx` builds; patch 0001 grew from 2 files to 12 (179 lines added, 4 removed) as the guest showed what QNX needed | `patches/README.md` |
| 18 | both baselines build; the `FD_SETSIZE=4096` override works | `evidence/vm/m1.txt` |
| 19 | all test programs; `ae_qnx_tu.o` builds with `-Werror` on real QNX headers | |
| 20 | bundle unpacked in `/data/qnx-x86_64` | |
| 21 D3 | probe: 30 observations, table filled, decisions taken: buckets stay, the default build ships, no sweep. `count_fds.sh`: 9 own descriptors, margin 14 | `evidence/vm/probe.txt`, `fds.txt`, `docs/day1-probes.md` |
| 22 | `summary.txt`: 13 PASS, 0 FAIL. T3 40/40, T2 7/7, T5 (20000 `%.17Lf` vectors) 0 mismatches, T4 (default fails, 127 starts, 128 fails), S, M1 3900, D4 fork and forkless, BGSAVE and SAVE | `evidence/vm/summary.txt` |
| 23 T1 | QNX: 3276 ok, 0 err. Linux, same selection: 3278 ok, 0 err (two jemalloc-only tests). The first QNX run had 9 errors, all explained and fixed: 5 `long double` (patch 0001), 2 PXAT (clock sync), 2 RDB dump (cli proxy) | `evidence/vm/t1-qnx.txt`, `t1-linux.txt`, `clock-sync.txt` |
| 24 D6 | upstream's `valkey-unit-gtests` links for QNX with `--wrap`: 942 passed, 16 failed (the same 16 that fail on pristine Linux), 6 skipped; all twelve QoS tests pass; `CmdFlagsTest` crashes the binary on QNX and on Linux alike. Re-run 2026-12-02 on the final tree (7 ae tests, `TestLd2stringFixed17`): same counts | `evidence/vm/gtest/gtest-qnx-v3.txt` |
| 25 | `ratios.csv`, 48 rows, **5 repetitions**, quiet machine (one guest, idle PC, 2026-12-01) | `evidence/vm/ab/` |
| 26 | aarch64le cross-builds (`make qnx qnx-baseline qnx-tests QNX_ARCH=aarch64le` and the recipe). Cross-built, not run (handoff item 8) | `evidence/build/`, `evidence/aarch64le/` |
| 27 | five clips, each a `.cast` and a `.txt` | `video/clips/` |
| 28 M5 | `modules/qnxmsg`: 71 of 71 checks on the guest against v2 | `evidence/vm/m5/` |
| 31 | the qnx-ports recipe runs for both architectures; the x86_64 server it installs was started on the guest | `evidence/build/ports-recipe.txt`, `evidence/vm/recipe-smoke.txt` |
| extra | patched `valkey-io/valkey` `unstable` (5804dbf) builds for QNX and passes the on-target checks | `evidence/vm/unstable/` |

**What running on QNX changed** (patch 0001 and the backend):

- the build fixes of task 17;
- `gettimeofday(NULL, &tz)` crashes on QNX: the server died at startup;
- a mutex locked before `fork()` cannot be unlocked by the child:
  `--daemonize yes` hung;
- the main thread's stack is 512 KB: `SAVE` of a compressible value
  killed the server and BGSAVE children died with signal 32. Found by
  the Tcl suite; fixed by linking with `-Wl,-z,stack-size=8388608`;
- QNX's `printf("%.17Lf")` is inexact: `ld2stringFixed17()` (found by the Tcl suite);
- QNX's `rand()` starts at 0: `lpNextRandom()` guard (found by upstream's gtest binary);
- the guest needs 4 GB: io-sock sizes its socket table from the RAM;
- backend v2 (found by measuring v1): `ionotify(POLLARM)` instead of `poll()`,
  busy and quiet buckets, the high-priority event loop.

**D6 workarounds** (none of this is in the patches, so D6 is not a
`make` target here): GoogleTest and GoogleMock cross-built from
`/usr/src/googletest` with `q++`; `CFLAGS="-D_QNX_SOURCE -include
qnx_bzero.h"` because upstream's `test_bgiteration.cpp` calls `bzero`;
empty `libdl.a` and `librt.a` because `src/unit/Makefile` links `-lrt
-ldl`; `-lsocket -lregex` added to `GTEST_LIBS`; the 8 MB stack flag.

**For the owner and the coordinator** (everything else is closed):


- **aarch64le.** The recipe builds for x86_64 and aarch64le; the port is
  tested on x86_64 (QNX 8.0 under QEMU). The aarch64le build is
  cross-compiled and was not run.
- **14 and 31 (owner).** No PR or issue has been opened.
  `docs/upstream-pr.md` has the four final texts and the order.
- **32 (owner).** The video is cut from `video/clips/` with
  `docs/voiceover-script.md`; the repo must be public before
  submission.
- **33.** Tag the repo (the quiet-machine run is done).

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
| 28 | [WIN] | **M5** `modules/qnxmsg` MsgSend front door | built after 15-27; 71 of 71 checks on the guest | |

## Phase 3: anywhere (2026-12-11 to 12-15)

| # | Tag | Task | Acceptance check |
|---|---|---|---|
| 29 | [MAC] | Put real ratios into README, design.md section 4, the codelab and the video script | no placeholder left: `grep -rnE '<(\.\.\.\|ok\|err\|skip\|M1\|ratio)>' docs README.md` is empty |
| 30 | [MAC] | Full codelab draft (`docs/codelab/epoll-to-ionotify-qnx/`), written now from the patches; VM output pasted in task 29 | every step has a Duration; `claat export` renders it (optional). **Draft done 2026-11-28** |
| 31 | [MAC] | Recipe for qnx-ports/build-files, filled in from the build that worked | owner opens the PR; link pasted |
| 32 | [MAC] | Edit the video from the task 27 clips (under 3 minutes, public on YouTube), fill and submit the form (browser only) | `docs/SUBMISSION.md` fields all filled; video under 3:00 and plays logged out |
| 33 | [MAC] | Final `make test` and a tag in this repo | summary 0 failed; real counts in the README |

## Counts

- **[MAC]: 19 tasks** (1-14, 29-33). 14 are done (30 as a draft), 1 is the owner's.
- **[WIN]: 14 tasks** (15-28). All 14 are done; 28 (M5) was built last, after the rest.

## Cut order if time runs short

1. **M5, the MsgSend front door (`modules/qnxmsg`)**: cut first.
2. aarch64 cross-build (26).
3. D6 real gtest on QNX (24): T2 already runs on gtest_lite.
4. A/B repetitions from 5 down to 3 (25).
5. Never cut: T4, M1, T1 counts, and the busy-beside-idle rows of M4.

## Handoff, 2026-12-01

The nine open items of 2026-11-30 are closed or recorded with proof in
[handoff-open-items.md](handoff-open-items.md).
