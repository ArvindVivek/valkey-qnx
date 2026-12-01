# Build plan

Deadline: **2026-12-15, 2:00 pm ET**. Every task is tagged:

- **[MAC]**: runs on the Mac (or any Linux/macOS host). No QNX needed.
- **[WIN]**: needs the Windows PC: VMware with the QNX 8.0 x86_64 guest,
  and the QNX SDP 8.0 toolchain. The runbook uses the Linux-host SDP in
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
QNX-versus-Linux comparison. Every number comes from a VMware guest, and
each published form says so once, next to its first number. `runs.csv`
keeps the raw rows in `evidence/` for our own checks only.

## Status (Windows session, first pass, 2026-11-30)

A fresh session resumes from this section. "Verified" means run in this
session; logs are in `evidence/host/`.

**Machine state.** Windows 11 with WSL2 Ubuntu 26.04 (gcc 15.2, no Linux
user yet, so everything ran as root). **No QNX SDP and no VMware yet**, so
nothing below touched `qcc` or a QNX guest. This repo lives at
`C:\Users\arvin\Documents\Hackathons\QNX Global Hackathon 2026\valkey-qnx`
(a path with spaces: clone it into WSL before building, for example to
`/srv/qnx/valkey-qnx`; never build on `/mnt/c`). WSL packages added for
this repo: `pkg-config libgtest-dev libgmock-dev tcl clang-format
clang-format-18`.

**Done and verified in WSL (no QNX needed):**

- The host half of task 16: `make test` on Linux gives **21 passed, 0
  failed** (epoll native), from a fresh clone, 4 runs in a row. It did not
  pass as it came from the Mac (9 passed, 13 failed): the gate had never
  run on Linux. Fixed in the test harness and the build script, not in the
  backend (commits `6a59ab4`, `d515cbb`). The `qcc -V` half of task 16
  still needs the SDP.
- Windows native (Git Bash, no `make`, no compiler): 3 passed, 19 failed,
  every failure "cc: command not found". As first cloned it was 1 passed,
  1 failed, because of CRLF checkouts; `.gitattributes` fixes that.
- Upstream checks for task 14: the three patches apply to 9.2.1 and to
  `unstable` (`5804dbf`); the patched tree builds on Linux with no new
  warnings; patch 0000's tests pass 8/8 on real GoogleTest (epoll);
  upstream's other unit tests give the same result with and without the
  patches; clang-format-18 is clean after patches 0001 and 0002 were
  reformatted (whitespace only) and regenerated.
- The codelab author is set. `bench/count_fds.sh` is ready for the Day 0
  item "count Valkey's own fds" (runbook section 4); it has run only on
  Linux.

**Open:**

- **14 (owner).** The PR texts are checked; `docs/upstream-pr.md` has an
  "Accuracy check" section with 11 points. The main one: the PR 2 issue
  says "I have a working port", which is not true until Day 0 passes. PR 1
  can go first; the issue should wait for tasks 17-22 or be reworded.
  Nobody but the owner opens anything.
- **15-28 (Windows).** All blocked on the SDP and the VMware guest. First
  commands once they exist: `source ~/qnx800/qnxsdp-env.sh`, `qcc -V`,
  then `make qnx qnx-baseline qnx-tests bundle` (runbook section 2).
- **Not yet tried, to watch on Day 0:** `scripts/fetch-and-build.sh qnx`
  now builds in `src/` with one `make` (the fix for a parallel-build race
  seen on Linux); the same change is untested with `qcc`.
  `tests/ae_conformance.c` and gtest_lite now include `fmacros.h` first,
  which is how Valkey's own files compile, but is new for the `qnx-tests`
  build. If `make qnx-tests` fails there, look at these two first.
- 29 and 31-33 wait for the VM runs.

**Next step:** the owner reads the accuracy check and decides about PR 1
(task 14); in parallel he installs VMware and the SDP (handoff Part 1),
and then Day 0 starts at task 15.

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

## Phase 2: Windows PC (2026-12-03 to 12-10)

**Day 0, once** (the portfolio's shared probe day: one install and one base
image for every entry). Tasks 15 and 16, then the build and the probe
(17-21) with P0-P11. That evening, from P6 and P11: buckets or
`maxclients 200`, and the default build or the `AE_QNX_ANY_SERVER` build
(see `docs/day1-probes.md`).

Day 0 is about learning facts, not about speed. If a D-check fails, the
fallback column says what to do before moving on.

| # | Tag | Task | Acceptance check | Fallback |
|---|---|---|---|---|
| 15 | [WIN] Day 0 | Boot the QNX 8.0 x86_64 VMware image; networking and ssh from WSL | `ssh root@$VM uname -a` prints `QNX ... 8.0.0 ... x86_64` | QEMU image from the SDP |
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
- **[WIN]: 14 tasks** (15-28), 2 of them on Day 0. One (28, M5) is the first cut.

## Cut order if time runs short

1. **M5, the MsgSend front door (`modules/qnxmsg`)**: cut first.
2. aarch64 cross-build (26).
3. D6 real gtest on QNX (24): T2 already runs on gtest_lite.
4. A/B repetitions from 5 down to 3 (25).
5. Never cut: T4, M1, T1 counts, and the busy-beside-idle rows of M4.
