# Submission form

Draft answers for the Devpost "Enter a Submission" page. The requirements
quoted below come from the official rules (section "Submission
Requirements"). Fill every `<...>` from `evidence/` before submitting;
nothing here is submitted automatically. Deadline: **2026-12-15, 2:00 pm ET**.

## Checklist against the rules

| Rule | Where it is met |
|---|---|
| New repository created during the Submission Period, not a fork; upstream referenced by URL | this repo; README "Upstream"; `patches/` against tag 9.2.1 |
| Contains the patches or porting layer, QNX build files, build and run instructions, documentation | `patches/`, `build/`, `Makefile`, README "Use", `docs/` |
| Public, with an open-source license detectable at the top of the repo page | `LICENSE` (BSD 3-Clause); check GitHub's About box shows it |
| Shows it genuinely builds for or runs on QNX 8.0 | `evidence/vm/` (build log, `summary.txt`, `probe.txt`, Tcl counts, A/B CSVs) |
| Build and run instructions state QNX version, target and toolchain | README "Use" |
| One category | Open-Source Contribution & Ports |
| Video under 3 minutes, public on YouTube, footage on the device, no third-party marks or music | `docs/video-script.md` |
| Ports category: upstream URL, PR URL if opened | below |
| Codelab bonus: codelab URL | below |

## Fields

**Project name:** Valkey for QNX

**Tagline (short):** Valkey 9.2.1 on QNX 8.0, with a native ionotify event
loop that holds thousands of clients where stock Valkey will not start.

**Category:** Open-Source Contribution & Ports

**Repository URL:** `<public repo URL>`

**Video URL (YouTube, public):** `<...>`

**Upstream project URL:** https://github.com/valkey-io/valkey

**Pull request URLs:** `<PR 1 valkey-io/valkey>`, `<PR 2 issue or PR>`,
`<PR 3 qnx-ports/build-files>` (from `docs/upstream-pr.md`)

**Codelab URL (Best Codelab/Tutorial bonus):** `<codelab PR or published
page>`. The codelab is "From epoll to ionotify: port a Linux event loop to
QNX 8.0" (`docs/codelab/epoll-to-ionotify-qnx/epoll-to-ionotify-qnx.md`).

**Built with:** C, QNX SDP 8.0, qcc, ionotify, QNX pulses, Valkey, Tcl,
VMware

## Text description

### What it does

Valkey is an open-source in-memory database. Built for QNX 8.0 as it is,
it falls back to `select()`, which on QNX stops at 256 file descriptors,
and it exits at startup with "Failed creating the event loop" unless it is
capped at 127 clients. This project adds a QNX event-loop backend,
`ae_qnx.c`, built on `ionotify()` and pulses. On a QNX 8.0 x86_64 VM the
patched server starts with its default settings and holds `<M1>` idle
clients while still answering. (Every measured number in this form comes
from a QNX 8.0 x86_64 guest in VMware, not from hardware.)

### How it works

Each socket is armed with `ionotify()`; when it becomes ready, the kernel
sends a pulse to a private channel and the loop wakes in
`MsgReceivePulse()`. A QNX process can register only 256 events
(`RLIMIT_SIGEVENT_NP`, a hard limit), so sockets share events in buckets.
Each bucket event is registered against one socket the loop keeps open, so
no event needs the flag the QNX docs advise against. A pulse says which
bucket woke; one zero-timeout `poll()` over just that bucket's sockets
says exactly which are ready. That lesson comes from qnx-async-rust
(https://github.com/PsychoPunkSage/qnx-async-rust), credited in the
README.

### How we know it works

- Valkey's own Tcl test suite, run from the host against the server on QNX
  in external-server mode: `<ok>` passed, `<err>` failed, `<skip>`
  skipped; the same run on Linux: `<ok>` passed. Each failure is explained
  in the README.
- A GoogleTest file for the event-loop contract (sent upstream as its own
  PR) and a 29-case conformance suite, both run on the VM.
- A probe program that checks each kernel behavior the design relies on.
- Benchmarks against `select()` rebuilt for 4096 sockets on the same guest,
  five runs, order flipped each run, with busy-client results next to
  idle-client ones. Only ratios between the two backends are reported, no
  absolute speeds: `<one-line summary from evidence/ab/ratios.csv>`.

### How we built it

There was no QNX hardware. The backend was written and tested on a Mac
against a small model of the QNX calls it uses, then cross-built with
`qcc` and run on a QNX 8.0 VMware guest. The repo holds only patches
against a pinned upstream tag (9.2.1, checked by sha256), never upstream
source.

### Challenges

- The 256-event limit per process, which rules out one event per socket.
- `poll()` cancels pending `ionotify()` arms, so every checked socket must
  be armed again.
- Hang-ups are not reported through `ionotify()`; the `poll()` check
  catches them.
- `<anything the VM taught us, from docs/day1-probes.md>`

### What's next

Getting the backend merged in Valkey, a qnx-ports recipe so anyone can
build it, and testing on aarch64 hardware.

### Evidence of QNX use

QNX-specific source (`src/ae_qnx.c`: `ChannelCreate`, `ConnectAttach`,
`MsgRegisterEvent`, `ionotify`, `MsgReceivePulse`, `TimerTimeout`), a QNX
build branch in Valkey's Makefile (patch 0001), the SDP 8.0 `qcc`
toolchain (`build/`), and logs from QNX 8.0 in `evidence/vm/`.

### Is this new or updated?

New. The repository was created on 2026-11-28, inside the Submission
Period.
