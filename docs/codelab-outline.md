# Codelab outline

The full draft is now
[codelab/epoll-to-ionotify-qnx/epoll-to-ionotify-qnx.md](codelab/epoll-to-ionotify-qnx/epoll-to-ionotify-qnx.md)
(build-plan task 30). Where the two differ, the draft wins.

For the Codelab bonus. The finished file goes to qnx/codelabs as
`markdown/epoll-to-ionotify-qnx/epoll-to-ionotify-qnx.md`; the `id` must
equal the file name. The header below follows `markdown/markdown-template.md`
in that repo exactly: no blank lines inside it, and `tags` is one of
beginner, intermediate or advanced.

Build-plan task 30 turns this outline into the full draft, with real VM
output pasted in every "You should see" block. Until then, the outline
below **is** the file: the header and step headings are final, and the
bullets under each step are what that step teaches.

---

```
id: epoll-to-ionotify-qnx
title: From epoll to ionotify: port a Linux event loop to QNX 8.0
summary: Learn how QNX reports socket readiness with ionotify and pulses, then use it to port a real event loop (Valkey's) that fails on QNX's 256-descriptor select().
categories: Porting
tags: intermediate
platforms: QNX 8.0 x86_64 (VMware or QEMU)
published: 2026-12-15
featured: false
status: draft
authors: Arvind Vivekanandan
feedback_link: https://github.com/qnx/codelabs/issues
```

## Overview
Duration: 2:00

- What you build: a QNX event-loop backend for Valkey that holds thousands
  of idle clients, where stock Valkey refuses to start.
- What you learn: why `select()` is not enough on QNX, how `ionotify()`
  arms a file descriptor, what a pulse is, and how to stay inside the
  per-process event limit.

### What you'll need

- A QNX SDP 8.0 install on a Linux host (or WSL2), and a QNX 8.0 x86_64
  VM you can ssh into.
- Basic C, and some idea of what `poll()` or `epoll` does.
- The `valkey-qnx` repo (patches, probe, tests).

## How Linux event loops work, in one page
Duration: 4:00

- Readiness APIs: `select()`, `poll()`, `epoll`, `kqueue`. Level-triggered
  versus edge-triggered, in plain words.
- Valkey's `ae` loop: one small backend file per OS
  (`ae_epoll.c`, `ae_kqueue.c`, `ae_evport.c`, `ae_select.c`), each with
  the same eight `aeApi*` functions (create, resize, free, add, delete,
  poll, name, get-poll-fd).
- On QNX the build picks `ae_select.c`.

## See the problem on QNX
Duration: 5:00

- Build stock Valkey 9.2.1 for QNX (patch 0001 only) and run it.
- You should see: "Failed creating the event loop". Why: `FD_SETSIZE` is
  256 on QNX, and Valkey asks for `maxclients + 128` descriptors.
- `--maxclients 127` starts. That is the ceiling.

## ionotify and pulses, by experiment
Duration: 10:00

- Make a channel (`ChannelCreate`), connect to it (`ConnectAttach`), and
  build a pulse event (`SIGEV_PULSE_INIT`).
- Register the event (`MsgRegisterEvent`), so a server such as io-sock
  is allowed to deliver it.
- Arm a socket: `ionotify(fd, _NOTIFY_ACTION_POLLARM, _NOTIFY_COND_INPUT, &ev)`.
  If the socket is already ready, you get the bits back instead of a pulse.
- Wait with `MsgReceivePulse`, and add a timeout with `TimerTimeout`.
- Run `ionotify_probe` and read each line: one arm gives one pulse; the
  arm is used up; `poll()` on the same fd cancels it; one event can cover
  many fds.

## The 256-event limit and buckets
Duration: 6:00

- `RLIMIT_SIGEVENT_NP` and what the probe printed for it.
- Share events: fd n uses bucket `n % 223` (one event goes to pipes); the
  pulse value is the bucket. Bucket events are registered against an
  anchor socket, without `_NTO_REGEVENT_ALLOW_ANY_SERVER`.
- A pulse is a hint, not an answer. One `poll()` with a zero timeout over
  just that bucket's fds gives the exact answer.
- Credit: the same idea in qnx-async-rust
  (https://github.com/PsychoPunkSage/qnx-async-rust).

## Write the backend
Duration: 15:00

- Walk through `src/ae_qnx.c` function by function: `aeApiCreate`,
  `aeApiAddEvent` and `aeApiDelEvent` (queue an arm, do not arm yet),
  `aeApiPoll` (arm what is queued, wait, drain pulses, check buckets with
  `poll()`, re-queue what was checked), `aeApiName` returns `"qnx"`.
- Why level-triggered behavior needs re-arming after every check.
- Hook it into `ae.c` (patch 0002) and build.

## Test it without a QNX target, then on one
Duration: 8:00

- The `tests/qnxsim/` model: the same calls on macOS or Linux, so the
  backend can be tested on any laptop. Its limits: it models what the probe
  confirmed, nothing more.
- Run the conformance suite and the gtest file on the VM.
- Run Valkey's own Tcl suite from the host against the VM in
  external-server mode, and compare the pass count with a Linux server.

## Measure it fairly
Duration: 6:00

- Compare against `select()` rebuilt with `FD_SETSIZE=4096`, at the same
  `maxclients`.
- Idle-client latency (where ionotify should win) and busy throughput
  (where it may not), side by side; five runs, order flipped each time.
- Read `evidence/ab/ratios.csv`: only ratios between the two backends on
  the same guest, never absolute speeds or a QNX-versus-Linux row. Say
  once, at the first number, that it comes from a VMware guest.

## Wrap-up
Duration: 2:00

- What you did, the numbers you got, and where the patches are going
  upstream (valkey-io/valkey, qnx-ports/build-files).
- Next steps: try the same port on another Linux server that uses its own
  event loop.

---

Total: about 58 minutes.

## Notes for the full draft

- The QNX doc pages linked from each step are the ones listed in
  design.md section 8; every link there returned HTTP 200 on 2026-11-28.
- `SIGEV_PULSE_INIT` has no lib_ref page of its own (404); link the
  `sigevent` page instead.
- Optional preview: `claat export -f html -o docs markdown/epoll-to-ionotify-qnx/epoll-to-ionotify-qnx.md`
  with the QNX fork of claat (https://github.com/qnx/tools).
