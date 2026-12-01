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
| Make the repository public | The rules ask for a public repo with a detectable license. It is private today |
| Record and upload the video, paste its URL | `docs/voiceover-script.md` and `video/clips/` are ready; the video is not made |
| Run the benchmark once on a quiet machine | The ratios below are development numbers (windows-runbook.md section 6) |
| Decide about the pull requests | None is open. If one is opened, paste its URL; if not, leave the field as written below |
| Publish the codelab or open its PR, paste the URL | Needed only for the codelab bonus |

## Checklist against the rules

| Rule | Where it is met |
|---|---|
| New repository created during the Submission Period, not a fork; upstream referenced by URL | this repo (created 2026-11-28); README "Upstream"; `patches/` against tag 9.2.1 |
| Contains the patches or porting layer, QNX build files, build and run instructions, documentation | `patches/`, `build/`, `Makefile`, `qnx-ports/valkey/`, README "Use", `docs/` |
| Public, with an open-source license detectable at the top of the repo page | `LICENSE` (BSD 3-Clause). **Not public yet** |
| Shows it genuinely builds for or runs on QNX 8.0 | `evidence/vm/`: `summary.txt`, `probe.txt`, `t1-qnx.txt`, `ab/ratios.csv`; `video/clips/` |
| Build and run instructions state QNX version, target and toolchain | README "Use" |
| One category | Open-Source Contribution & Ports |
| Video under 3 minutes, public on YouTube, footage on the device, no third-party marks or music | `docs/video-script.md`, `docs/voiceover-script.md`. **Not made yet** |
| Ports category: upstream URL, PR URL if opened | below |
| Codelab bonus: codelab URL | below |

## Fields

**Project name:** Valkey for QNX

**Tagline (short):** Valkey 9.2.1 on QNX 8.0, with a native ionotify event
loop that holds thousands of clients where stock Valkey will not start.

**Category:** Open-Source Contribution & Ports

**Repository URL:** https://github.com/ArvindVivek/valkey-qnx (private
until the owner makes it public)

**Video URL (YouTube, public):** not made yet

**Upstream project URL:** https://github.com/valkey-io/valkey

**Pull request URLs:** none opened as of 2026-11-30. The final texts for
valkey-io/valkey (unit tests; QNX support, issue first) and for
qnx-ports/build-files (a `ports/valkey` recipe) are in
`docs/upstream-pr.md`. If the field must not be empty, write: "Not opened
yet; the patches and the proposed PR texts are in the repository."

**Codelab URL (Best Codelab/Tutorial bonus):** not published yet. The
codelab is "From epoll to ionotify: port a Linux event loop to QNX 8.0"
(`docs/codelab/epoll-to-ionotify-qnx/epoll-to-ionotify-qnx.md` in the
repository).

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
  on QNX in external-server mode: 3269 passed and 0 failed. The same
  tests against a Linux server: 3271 passed, 0 failed (two tests run only
  with jemalloc). The first run on QNX had nine failures and none was in
  the event loop: five came from QNX's `printf` of a `long double`, which
  the port now formats exactly, and four from the test client and the
  server being two machines, which the test run now accounts for. The
  README explains each.
- Eight GoogleTest cases for the event-loop contract, written to go
  upstream on their own: 8 of 8 on QNX in Valkey's own unit-test binary,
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
  two are reported, no absolute speeds, and they are development numbers
  from a busy machine: with one active client
  among 3000 idle ones the port serves 9.71 to 10.50 times the requests of
  `select()`, at 0.11 of the p99 latency; with no idle
  clients the two are close (0.90 to 0.99 for one client); with 500 busy clients on top
  of 3000 idle ones the port is slower (0.67 to 0.78 of the throughput),
  and a probe shows why: one `ionotify()` costs about 8 microseconds and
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

Repeat the benchmark on a quiet machine with one command
(`scripts/quiet-ab.sh`). Open the pull requests: the unit tests and the
QNX support to valkey-io/valkey, and the recipe to qnx-ports/build-files
(the recipe already builds x86_64 and aarch64le). Run the guest on
aarch64le once the QNX emulation package is installed, and then on
hardware.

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
