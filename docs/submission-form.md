# Submission form

Answers for the Devpost "Enter a Submission" page, one section per field.
The requirements quoted below come from the official rules (section
"Submission Requirements"). Nothing here is submitted automatically.
Deadline: **2026-12-15, 2:00 pm ET**; submit by 12-14.

Every number below is in `evidence/` and comes from one QNX 8.0 x86_64
guest under QEMU/KVM (inside WSL2 on Windows 11), not from hardware.

## Still to do by the owner before submitting

| What | Why |
|---|---|
| Record the voice, render, upload the video, paste its URL | The no-voice draft is in `video/out/`; record `video/voiceover.mp3` from `docs/voiceover-script.md` and run `npm run render` in `video/` |

## Checklist against the rules

| Rule | Where it is met |
|---|---|
| New repository created during the Submission Period, not a fork; upstream referenced by URL | this repo (created 2026-11-28); README "Upstream"; `patches/` against tag 9.2.1 |
| Contains the patches or porting layer, QNX build files, build and run instructions, documentation | `patches/`, `build/`, `Makefile`, `qnx-ports/valkey/`, README "Use", `docs/` |
| Public, with an open-source license detectable at the top of the repo page | `LICENSE` (BSD 3-Clause); public since 2026-12-02 |
| Shows it genuinely builds for or runs on QNX 8.0 | `evidence/vm/`: `summary.txt`, `probe.txt`, `t1-qnx.txt`, `ab/ratios.csv`; `video/clips/` |
| Build and run instructions state QNX version, target and toolchain | README "Use" |
| One category | Open-Source Contribution & Ports |
| Video under 3 minutes, public on YouTube, footage on the device, no third-party marks or music | `docs/video-script.md`, `docs/voiceover-script.md`, `video/` (draft 2:50 without voice; final render on the Mac) |
| Ports category: upstream URL, PR URL if opened | below |
| Codelab bonus: codelab URL | below |

## Fields

**Project name:** Valkey for QNX

**Tagline (short):** Valkey 9.2.1 on QNX 8.0, with a native ionotify event
loop that holds thousands of clients where stock Valkey will not start.

**Category:** Open-Source Contribution & Ports

**Repository URL:** https://github.com/ArvindVivek/valkey-qnx

**Video URL (YouTube, public):** not made yet

**Upstream project URL:** https://github.com/valkey-io/valkey

**Pull request URLs:**
- https://github.com/valkey-io/valkey/pull/5724 (QNX 8.0 support with an ionotify event-loop backend)
- https://github.com/valkey-io/valkey/pull/5723 (unit tests for ae file events)
- https://github.com/valkey-io/valkey/pull/5725 (fix in `lpNextRandom()`, found on QNX, reproduced on Linux)
- https://github.com/valkey-io/valkey/issues/5722 (the feature proposal for QNX support)
- https://github.com/qnx-ports/build-files/pull/356 (the `ports/valkey` recipe)

**Codelab URL (Best Codelab/Tutorial bonus):**
https://github.com/qnx/codelabs/pull/98, "From epoll to ionotify: port a
Linux event loop to QNX 8.0" (source in
`docs/codelab/epoll-to-ionotify-qnx/` in the repository).

**Built with:** C, QNX SDP 8.0, qcc, ionotify, QNX pulses, Valkey, Tcl,
GoogleTest, QEMU

## Text description

### What it does

Valkey is an open-source in-memory database. It does not compile for QNX
8.0 as it is, and once it does, it falls back to `select()`, which on QNX
stops at 256 file descriptors: the server exits at startup with "Failed
creating the event loop" unless it is capped at 127 clients. This project
makes Valkey build for QNX and adds a QNX event-loop backend, `ae_qnx.c`,
built on `ionotify()` and pulses. On a QNX 8.0 x86_64 guest the patched
server starts with its default settings and held 4700 idle clients while
still answering, which fills the guest's own socket table. (Every measured number in this form
comes from one QNX 8.0 x86_64 guest under QEMU/KVM, not from hardware.)

### How it works

Each socket is armed with `ionotify()`; when it becomes ready, the kernel
sends a pulse to a private channel and the loop wakes in
`MsgReceivePulse()`. A QNX process can register only 256 events
(`RLIMIT_SIGEVENT_NP`, a hard limit), so sockets share 223 events in
buckets, with the quiet sockets in a quarter of them and the busy ones
in the rest. Each bucket event is registered against one socket the loop
keeps open, so no event needs the flag the QNX docs advise against. A
pulse says which bucket woke; asking each armed socket of that bucket
again with `ionotify()` says exactly which are ready and arms the rest
again in the same kernel message. The loop also serves Valkey's
high-priority event loop. The check-after-pulse lesson comes from
qnx-async-rust (https://github.com/PsychoPunkSage/qnx-async-rust),
credited in the README.

### How we know it works

- Valkey's own Tcl test suite, run from a Linux host against the server
  on QNX in external-server mode: 3276 passed and 0 failed. The same
  tests against a Linux server: 3278 passed, 0 failed (two tests run only
  with jemalloc). The first run on QNX had nine failures and none was in
  the event loop: five came from QNX's `printf` of a `long double`, which
  the port now formats exactly, and four from the test client and the
  server being two machines, which the test run now accounts for. The
  README explains each.
- Seven GoogleTest cases for the event-loop contract, written to go
  upstream on their own: 7 of 7 on QNX in Valkey's own unit-test binary,
  and that whole binary: 942 passed, with the same 16 failures as
  unpatched Valkey on Linux.
- A conformance suite for the backend: 40 of 40 on QNX.
- The same patches applied to the current development branch of Valkey
  (`unstable`) build for QNX and pass the on-target checks.
- A probe program that checks each kernel behavior the design relies on:
  30 observations on QNX, recorded next to what the QNX docs led us to
  expect.
- A benchmark against `select()` rebuilt for 4096 sockets on the same
  guest, five repetitions, order flipped each time. Only ratios between the
  two are reported, no absolute speeds, measured on a quiet machine (one guest, idle PC, QNX 8.0 under QEMU/KVM inside WSL2, not hardware): with one active client
  among 3000 idle ones the port serves 9.52 to 10.60 times the requests of
  `select()`, at 0.11 to 0.12 of the p99 latency; with no idle
  clients the two are close (0.88 to 0.98 for one client); with 500 busy clients on top
  of 3000 idle ones the port is slower (0.65 to 0.77 of the throughput),
  and a probe shows why: one `ionotify()` costs about 7 microseconds and
  `select()` about 0.3 per socket. The full table is
  `evidence/vm/ab/ratios.csv`.

### How we built it

There was no QNX hardware. The backend was written and tested on a Mac
against a small model of the QNX calls it uses, then cross-built with
`qcc` from QNX SDP 8.0 and run on a QNX 8.0 guest under QEMU/KVM. The
backend passed on the real kernel without a change. The repo holds only
patches against a pinned upstream tag (9.2.1, checked by sha256), never
upstream source.

### Challenges

- The 256-event limit per process, which rules out one event per socket.
- A first version checked each pulsed bucket with `poll()`, which cancels
  `ionotify()` arms, so every polled socket had to be armed again: 5.3
  arm calls and 5.3 polled sockets for each event when busy and idle clients
  shared buckets. Measuring that, and rewriting the loop around one message
  per socket and busy and quiet buckets, brought it to 2.5 calls per event.
- QNX reports no hang-up for a closed peer; `ionotify()` reports it as
  readable and the read returns 0.
- Running on a guest with two virtual CPUs, the network stack itself
  (`io-sock`) deadlocked under load. We captured it through the debugger,
  reproduced it with no Valkey code at all, and found the one setting that
  avoids it; it is documented in the repo.
- What only the real target showed, none of it in the event loop: QNX's
  main thread has a 512 KB stack, and Valkey's compressor keeps a 512 KB
  table on it, so saving any compressible value killed the server;
  `gettimeofday()` with a timezone argument crashes; a mutex locked
  before `fork()` cannot be unlocked by the child, so daemonizing hung;
  `printf("%.17Lf")` is not exact, so five commands returned wrong text.
  Valkey's own test suite found the stack and `printf` problems, not our
  tests.

### What's next

QNX support (valkey-io/valkey#5724), the unit tests (#5723), a listpack
fix (#5725) and the qnx-ports recipe (qnx-ports/build-files#356) are open
as pull requests, with the proposal in valkey-io/valkey#5722, and the
codelab is open in qnx/codelabs#98. The aarch64le build is
cross-compiled and was not run; the port is tested on x86_64 (QNX 8.0 under
QEMU).

### Evidence of QNX use

QNX-specific source (`src/ae_qnx.c`: `ChannelCreate`, `ConnectAttach`,
`MsgRegisterEvent`, `ionotify`, `MsgReceivePulse`, `TimerTimeout`), a QNX
build branch in Valkey's Makefile (patch 0001), the SDP 8.0 `qcc`
toolchain (`build/`), a qnx-ports recipe (`qnx-ports/valkey/`), logs from
QNX 8.0 in `evidence/vm/`, and terminal recordings made on the guest in
`video/clips/`.

### Is this new or updated?

New. The repository was created on 2026-11-28, inside the Submission
Period.
