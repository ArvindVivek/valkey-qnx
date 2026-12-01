# Design: `ae_qnx.c`, a native QNX event backend for Valkey

Valkey's event loop (`src/ae.c`) is a thin layer over one backend file
chosen at compile time: `ae_epoll.c`, `ae_kqueue.c`, `ae_evport.c` or
`ae_select.c`. Each backend implements eight functions. On QNX 8.0 the
only choice today is `select()`, which refuses Valkey's default set size
(see [research.md](research.md), section 2). This port adds a ninth file,
`ae_qnx.c`, built on QNX's own readiness primitive, `ionotify()`.

Source: [`src/ae_qnx.c`](../src/ae_qnx.c) (505 lines). Wiring:
[`patches/0002-ae-qnx-backend.patch`](../patches/0002-ae-qnx-backend.patch).

## 1. The backend contract

| Function | ae_qnx behavior |
|---|---|
| `aeApiCreate(setsize)` | private channel, side-channel connection, per-fd arrays, two anchors (a socket and a pipe read end), one pipe event, and as many registered pulse events ("buckets") as the budget allows |
| `aeApiResize(state, setsize)` | grows or shrinks per-fd arrays; buckets stay, since `fd % nbuckets` is valid for any fd |
| `aeApiFree(state)` | unregisters events, closes the anchors, detaches, destroys the channel |
| `aeApiAddEvent(fd, mask)` | records the mask and queues the fd for arming; the first mask on an fd costs one `fstat()` to route it (socket, pipe, or refused) |
| `aeApiDelEvent(fd, mask)` | clears mask bits; no system call (a stale arm costs one `poll()` later) |
| `aeApiPoll(tvp)` | arm queued fds, wait for a pulse, collect candidates, verify with one `poll()` |
| `aeApiGetPollFd()` | returns -1: no pollable fd stands for a QNX channel (same as select and evport) |
| `aeApiName()` | `"qnx"`, shown by `INFO server` as `multiplexing_api:qnx` |

## 2. Four rules

These are the comment at the top of `src/ae_qnx.c`, lines 9-40.

1. **A pulse is a hint, never the truth.** Every pulse names a bucket. The
   armed fds of that bucket get one zero-timeout `poll()`, and only its
   `revents` decide what fires. That `poll()` is also the only way to see
   hang-ups and errors, because `ionotify()` reports neither. This lesson
   comes from qnx-async-rust (https://github.com/PsychoPunkSage/qnx-async-rust),
   which polls only the fds that just pulsed. We credit it and copy no code.
2. **Registered events are scarce.** `MsgRegisterEvent()` is capped per
   process by `RLIMIT_SIGEVENT_NP` (default and hard limit 256; raising
   the hard limit needs the `PROCMGR_AID_RLIMIT` ability, so the backend
   takes the limit as it finds it). Valkey wants `maxclients + 128`
   descriptors. So fds share events: fd `n` uses bucket `n % nbuckets`.
   When the budget covers every fd, each pulse names exactly one fd.
3. **Each registered event is bound to one server.** The docs call
   `_NTO_REGEVENT_ALLOW_ANY_SERVER` not recommended, and the ionotify page
   says to register the event with the fd passed to `ionotify()`. A bucket
   holds many sockets, so each bucket event is registered against an
   *anchor*: an unconnected `AF_INET` socket that stays open for the life
   of the loop. io-sock serves every socket, so it may deliver the event
   for any socket in the bucket. Pipes are served by a different process,
   so all pipes share one more event, registered against the read end of a
   pipe of our own (pulse code `AE_QNX_PIPE_CODE`). The first mask on an fd
   routes it with `fstat()`: `S_ISSOCK` to its bucket, `S_ISFIFO` to the
   pipe event, anything else is refused with `ENOTSUP`, as epoll refuses
   regular files. Probe P11 checks this on the target. If P11 fails, build
   with `-DAE_QNX_ANY_SERVER=1`: every event is then registered with the
   flag, and rule 1 makes a forged pulse cost one `poll()` and nothing
   else.
4. **QNX `poll()` cancels the arms on the fds it checks.** Every fd that
   went through `poll()` is queued and armed again at the start of the next
   `aeApiPoll()`. `_NOTIFY_ACTION_POLLARM` returns conditions that already
   hold instead of arming, so nothing that became ready in between is lost.

## 3. Data flow of one `aeApiPoll()`

```
 aeApiAddEvent / poll() results          io-sock (resource manager)
        |                                         |
        v                                         | pulse(code, value = bucket)
   rearm list --(1) ionotify(POLLARM)--> arm -----+
        |              |                          v
        |         met already? -----------> check list    private channel
        |                                       ^              |
        |                                       |     (2) MsgReceivePulse
        |                                       |        + drain queued pulses
        |                    (3) collect: armed fds of each pulsed bucket
        |                                       |
        |                    (4) one poll(fds, n, 0) over the check list
        |                                       |
        +<---------- every checked fd ----------+--> fired[] -> ae.c handlers
```

1. **Arm** (`aeQnxArmQueued`, line 327). For each queued fd with a mask,
   `ionotify(fd, _NOTIFY_ACTION_POLLARM, conds, aeQnxEventOf(state, fd))`,
   which is the fd's bucket event, or the pipe event for a pipe.
   If it fails, or a condition already holds, the fd goes straight to the
   check list. Otherwise `armed[fd] = mask`. Mask changes made by handlers
   during one loop iteration collapse into one `ionotify()` call.
2. **Wait** (`aeQnxReceive`, line 360). If the check list is non-empty the
   wait is zero; else it is `tvp` (NULL means forever). `TimerTimeout(
   CLOCK_MONOTONIC, _NTO_TIMEOUT_RECEIVE, ...)` bounds the next
   `MsgReceivePulse()`; a zero wait passes a NULL time, which times out at
   once if nothing is queued. After the first pulse, queued pulses are
   drained without blocking, capped at `nbuckets + 16` (identical pending
   pulses are merged by the kernel, so ours number at most `nbuckets`).
3. **Collect** (line 428). For each pulsed bucket `b`, every fd
   `b, b + nbuckets, ...` up to `maxfd` that has a mask and an arm in
   flight joins the check list.
4. **Verify** (line 456). One `poll()` with timeout 0 over the check list.
   `POLLIN|POLLPRI` maps to readable, `POLLOUT` to writable, and
   `POLLERR|POLLHUP|POLLNVAL` to both (the same mapping as `ae_epoll.c`),
   masked by what the caller asked for. Every checked fd is marked unarmed
   and re-queued (rule 4). A pipe pulse (`AE_QNX_PIPE_CODE`) instead
  collects every pipe fd with an arm in flight; Valkey holds only a few.

## 4. Sizing the bucket budget

`aeQnxEventBudget()` (line 134) reads the soft limit of `RLIMIT_SIGEVENT_NP`
and returns it. It never tries to raise it: the default of 256 is also the
hard limit, and raising the hard limit needs `PROCMGR_AID_RLIMIT`
([prlimit page](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/p/prlimit.html)). The backend
keeps `AE_QNX_SIGEVENT_RESERVE` = 32 events free for timers, modules and
other libraries, matching Valkey's `CONFIG_MIN_RESERVED_FDS`. A
process-wide counter (`aeQnxEventsInUse`) lets a second event loop (for
example one per `valkey-benchmark` thread) take what is left instead of
failing. Registration stops at the first `EAGAIN`; zero buckets means
`aeApiCreate()` fails.

With defaults: budget 256 - 32 = 224 events, one of which is the pipe
event, so 223 buckets (224 in the `AE_QNX_ANY_SERVER` build, which has no
pipe event). With QNX's default of 1000 open files Valkey's set size is
1096, so each bucket covers about 5 fd slots. **Measured on the guest
(2026-11-30):** started as root, Valkey raises its own open-file limit and
keeps `maxclients 10000` (`evidence/vm/smoke.txt`), a set size of 10128,
so a bucket covers up to 46 fd slots; the most clients held at once was
3900 (`evidence/vm/m1.txt`), about 18 fds per bucket. Only fds with a mask and an arm in flight are polled, so the
extra `poll()` cost per pulse is at most a handful of fds.

| Connections | fds per bucket | `poll()` size per pulse |
|---|---|---|
| up to about 200 | 1 | 1 |
| 968 (QNX default `maxclients`) | about 5 | up to 5 |
| 4000 (`RLIMIT_NOFILE` raised) | about 19 | up to 19 |

**Inferred:** cost grows linearly with fds per bucket, not with total
connections, so it stays far below `select()` and `poll()` over all fds.
M2 and M4 measure it ([build-plan.md](build-plan.md)).

**Fallback if sharing fails.** If probe P11d (or P6 for the flag build)
shows that one event cannot serve two fds, every fd needs its own bucket,
which happens when every fd number is below `nbuckets`. The backend needs
no change for that; the server is run with `maxclients 200`. That leaves
the 223 buckets about two dozen fds for Valkey's own descriptors
(standard streams, listeners, anchors, internal pipes). The two dozen is
inferred, not counted; day 0 counts the fds of an idle server on the
target and adjusts the number.

**Outcome (2026-11-30): the fallback is not needed.** On QNX 8.0 one event
armed on two sockets gives two pulses (P11d, P6), so buckets work. The
count was taken anyway: an idle server holds 9 descriptors of its own,
and with 200 clients the highest fd was 208, 14 below the last bucket
(`evidence/vm/fds.txt`).

## 5. Why each choice

| Choice | Reason | Alternative rejected |
|---|---|---|
| Pulses on a private channel | non-blocking delivery, no signal handlers, works with `MsgReceivePulse()` timeouts | signals (`SIGEV_SIGNAL`): handler context, `EINTR` everywhere |
| `_NTO_CHF_FIXED_PRIORITY` | a pulse must not change the event loop thread's priority | default priority inheritance from pulses |
| Events bound to an anchor socket and an anchor pipe | a bucket serves many sockets, all served by io-sock; no flag the docs call not recommended (rule 3) | `_NTO_REGEVENT_ALLOW_ANY_SERVER` by default (kept as the `-DAE_QNX_ANY_SERVER=1` fallback, where a forged pulse costs one `poll()`); one event per fd (256 cap) |
| Refuse fds that are neither sockets nor FIFOs | their server is neither io-sock nor the pipe manager, so no bound event would be delivered; Valkey registers only sockets and pipes | one more anchor per file type |
| `SIGEV_PULSE_PRIO_INHERIT` | pulse runs at the sender's priority; no priority games | fixed pulse priority |
| Lazy arming | handlers flip `AE_WRITABLE` on and off often; collapse to one call | arm in `aeApiAddEvent()` |
| No disarm on delete | there is no cheap disarm; a stale pulse reports nothing after `poll()` | `ionotify(_NOTIFY_ACTION_POLL)` to cancel |
| Optional sweep (`AE_QNX_SWEEP_MS`, default 0) | safety net if probe P3 shows a peer close can leave an armed fd silent | always-on periodic sweep (wasted work) |

## 6. Known behaviors and risks

- **Early wake.** Any pulse ends the wait, even a stale one for a deleted
  fd, so `aeApiPoll()` may return 0 events before `tvp` expires. `ae.c`
  handles this: it runs due timers and loops.
- **A flaky test that was the model's clock (fixed).** The conformance
  check "an idle wait lasts until the timer" failed 2 times in 16,000
  runs over qnxsim. Cause, reproduced and proven: qnxsim timed
  `TimerTimeout()` with macOS `CLOCK_MONOTONIC`, which counts whole
  microseconds, while `ae.c` reads its timer clock in nanoseconds
  (`monotonic.c:150-182`). A wait could end up to 999 ns before
  `te->when`, so `processTimeEvents()` (`ae.c:403`, `when <= now`) found
  nothing due and `aeProcessEvents()` returned with no work done. A
  standalone reproducer showed 876 early wakes in 20,000 waits. qnxsim now
  uses `CLOCK_UPTIME_RAW` (nanoseconds) on macOS; after the fix: 0 in
  20,000 suite runs and 0 in 120,000 reproducer waits under heavy parallel
  load. It was a bug in the model, not in `ae_qnx.c`. On QNX,
  `CLOCK_MONOTONIC` has nanosecond resolution, so the backend should not
  see it (inferred; T3 runs the same check on the target).
- **Hang-up with no data.** If a peer closes while our fd has no arm
  requesting input, no pulse comes. Valkey keeps `AE_READABLE` on client
  fds except while a client is paused or blocked on output (inferred from
  `connSetReadHandler` use), so an input arm is normally in flight. Probe P3 checks whether io-sock
  delivers the input condition on FIN; P5 checks pipes, which give no
  `POLLHUP` on writer close per qnx-async-rust. Fallback: the sweep.
- **`fork()`.** A child of `fork()` inherits no channel or registered
  events (inferred from the channel model; probe D4). Valkey's child does
  not run the event loop, so this matters only for modules that do.
- **Threads.** In the server, only `server.c` calls `aeCreateEventLoop()`
  (verified by grep of the 9.2.1 tree; `valkey-benchmark.c` and unit tests
  also create loops). If a second loop exists, the shared counter splits
  the budget.

## 7. Selection and build wiring

- `patches/0002` adds to `src/config.h`, under `#ifdef __QNX__`,
  `#define HAVE_QNX_IONOTIFY 1`, and puts `#ifdef HAVE_QNX_IONOTIFY
  #include "ae_qnx.c"` first in the backend chain in `src/ae.c`.
- `patches/0001` adds a QNX branch to `src/Makefile` (`-D_QNX_SOURCE`,
  `-Wl,-E`, `-lsocket`), adds `__QNX__` to the `pipe2` feature test in
  `config.h`, and maps `valkey_set_thread_title` to
  `pthread_setname_np(pthread_self(), name)`. It leaves `HAVE_ACCEPT4` off:
  `accept4()` has no lib_ref page, so `anet.c` (lines 699-718) takes its
  existing path, `accept()` then `fcntl()` for close-on-exec and
  non-blocking. That is two extra calls per new connection, and only
  documented calls.
- `patches/0000` adds `src/unit/test_ae_file_events.cpp`: eight backend
  tests that run on every platform (useful upstream on their own).
- Host tests on macOS build `ae_qnx.c` against a simulator,
  `tests/qnxsim/`, that models channels, registered events, one-shot arms,
  pulse merging, `poll()` cancelling arms, and events bound to the server
  behind the `coid` they were registered against (modeled by file type; a
  delivery by another server is dropped and counted). Flags:
  `-DQNXSIM -DHAVE_QNX_IONOTIFY -include tests/qnxsim/qnxsim_prelude.h -I tests/qnxsim`.
  The simulator shows the logic is consistent with our reading of the
  docs; it proves nothing about QNX itself. The probe does that.

## 8. Every QNX API used, with its documentation

All pages are QNX SDP 8.0. "200" means the page loaded on 2026-11-28.
Base: `https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/`.

| API | Used in | Purpose | Doc |
|---|---|---|---|
| `ionotify()`, `_NOTIFY_ACTION_POLLARM`, `_NOTIFY_COND_INPUT`, `_NOTIFY_COND_OUTPUT` | ae_qnx.c, probe | arm one-shot readiness notification | [i/ionotify.html](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/i/ionotify.html) (200) |
| `MsgRegisterEvent()`, `_NTO_REGEVENT_ALLOW_ANY_SERVER` | ae_qnx.c (flag only with `-DAE_QNX_ANY_SERVER=1`), probe (P0, P6, P11) | register a bucket's pulse event against an anchor fd | [m/msgregisterevent.html](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/m/msgregisterevent.html) (200) |
| `MsgUnregisterEvent()` | ae_qnx.c, probe | release events in `aeApiFree()` | [m/msgunregisterevent.html](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/m/msgunregisterevent.html) (200) |
| `ChannelCreate()`, `_NTO_CHF_PRIVATE`, `_NTO_CHF_FIXED_PRIORITY` | ae_qnx.c, probe | pulse channel | [c/channelcreate.html](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/c/channelcreate.html) (200) |
| `ChannelDestroy()` | ae_qnx.c, probe | teardown | [c/channeldestroy.html](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/c/channeldestroy.html) (200) |
| `ConnectAttach()`, `_NTO_SIDE_CHANNEL`, `_NTO_COF_CLOEXEC` | ae_qnx.c, probe | connection the pulses travel on | [c/connectattach.html](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/c/connectattach.html) (200) |
| `ConnectDetach()` | ae_qnx.c, probe | teardown | [c/connectdetach.html](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/c/connectdetach.html) (200) |
| `MsgReceivePulse()` | ae_qnx.c, probe | wait for a pulse | [m/msgreceivepulse.html](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/m/msgreceivepulse.html) (200) |
| `MsgSendPulse()` | probe (P6) | forge a pulse to test rule 1 | [m/msgsendpulse.html](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/m/msgsendpulse.html) (200) |
| `TimerTimeout()`, `_NTO_TIMEOUT_RECEIVE` | ae_qnx.c, probe (P9) | bound the receive | [t/timertimeout.html](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/t/timertimeout.html) (200) |
| `SIGEV_PULSE_INT_INIT()`, `SIGEV_PULSE_PRIO_INHERIT`, `_PULSE_CODE_MINAVAIL` | ae_qnx.c, probe | build the pulse sigevent | documented on [s/sigevent.html](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/s/sigevent.html) (200); the separate `s/sigev_pulse_init.html` page is 404 |
| `poll()` | ae_qnx.c, probe (P3, P10) | verify candidates; observe hang-ups | [p/poll.html](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/p/poll.html) (200) |
| `getrlimit()`, `RLIMIT_SIGEVENT_NP`, `RLIMIT_NOFILE` | ae_qnx.c, probe (P8) | read the event budget (never raised) | [g/getrlimit.html](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/g/getrlimit.html) (200) |
| `RLIMIT_SIGEVENT_NP` limits table | reference | "The default is 256; this is also the hard limit" | [p/prlimit.html](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/p/prlimit.html) (200) |
| `procmgr_ability()`, `PROCMGR_AID_RLIMIT` | reference only | needed to raise the hard limit; not called | [p/procmgr_ability.html](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/p/procmgr_ability.html) (200) |
| `clock_gettime(CLOCK_MONOTONIC)` | ae_qnx.c (sweep only, off by default) | sweep timing | [c/clock_gettime.html](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/c/clock_gettime.html) (200) |
| `pthread_setname_np(pthread_t, const char *)` | patch 0001 | thread titles | [p/pthread_setname_np.html](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/p/pthread_setname_np.html) (200) |
| `pipe2()` | patch 0001, probe (P5) | close-on-exec pipes | [p/pipe2.html](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/p/pipe2.html) (200) |
| `accept4()` | not used | close-on-exec accept | no lib_ref page (`a/accept4.html` is 404). The io-sock socket API list names it, but the port does not rely on it: `HAVE_ACCEPT4` stays off |
| `socket()`, `accept()`, `socketpair()` | ae_qnx.c (socket anchor), Valkey `anet.c`, probe (P11) | anchor socket; accepting clients; AF_UNIX test pair | io-sock socket API list, which points to the FreeBSD man pages: [io_sock/topic/socket_api.html](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.io_sock/topic/socket_api.html) (200) |
| `fcntl()`, `F_SETFD`, `FD_CLOEXEC`, `O_NONBLOCK` | ae_qnx.c (anchors), Valkey `anet.c` (after `accept()`) | close-on-exec and non-blocking | [f/fcntl.html](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/f/fcntl.html) (200) |
| `fstat()`, `S_ISSOCK`, `S_ISFIFO` | ae_qnx.c (routing), probe (P11) | tell a socket from a pipe | [f/fstat.html](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/f/fstat.html) (200) |
| `pipe()` | ae_qnx.c (pipe anchor), probe (P11) | the pipe anchor | [p/pipe.html](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/p/pipe.html) (200) |
| `close()` | ae_qnx.c, probe | close the anchors | [c/close.html](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/c/close.html) (200) |
| `select()`, `FD_SETSIZE` | reference (stock backend), probe (P8) | why stock Valkey fails | [s/select.html](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/s/select.html) (200) |
| `fork()` | Valkey BGSAVE, AOF rewrite (D4) | limits in multithreaded processes | [f/fork.html](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/f/fork.html) (200) |
| `MsgDeliverEvent()` | reference | how io-sock sends our event | [m/msgdeliverevent.html](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/m/msgdeliverevent.html) (200) |

Background pages:

- Resource managers and `_IO_NOTIFY`: https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.resmgr/topic/messages_HANDLING_ionotify.html
- Pulses: https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.sys_arch/topic/ipc_Pulses.html
- io-sock architecture: https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.io_sock/topic/overview_Architecture_iosock.html
- `qcc`: https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.utilities/topic/q/qcc.html
- `procnto` (kernel limits): https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.utilities/topic/p/procnto.html

## 9. Stretch, cut first: `modules/qnxmsg`

A Valkey module that would expose a QNX message-passing front door
(clients `MsgSend()` commands to a named channel instead of using TCP).
It is the first thing to cut. It needs its own resource manager thread,
it does not help upstream acceptance, and no metric except M5 depends on
it. It is built only if every [WIN] task through T1-T4 and M1-M4 is done
by 2026-12-10.

## What running on QNX showed (2026-11-30)

Everything above was written before the backend had run on QNX. This is
what the QNX 8.0 guest (QEMU/KVM under WSL2 on Windows 11) confirmed or
changed. Logs: `evidence/vm/`.

- **The backend itself needed no change.** `src/ae_qnx.c` is the file the
  Mac phase produced. On the guest it passes the conformance suite (24 of
  24 with the real kernel; the model run has 29 checks because five more
  run only there, with the model's event limit lowered to 40) and the
  unit-test file (8 of 8).
- **One event on two sockets gives two pulses**, not one merged pulse as
  in the model (P6, P11d). The design already treats a pulse as a hint,
  so this costs at most one empty wake.
- **No `POLLHUP` on QNX**, for sockets or pipes: a peer close and a writer
  close both arrive as a pulse and `POLLIN` (P3, P5). Hang-ups reach
  Valkey as a readable fd and a `read()` of 0.
- **Arms and registered events survive a `fork()`** in the parent
  (`probes/forkarm.c`), whether the child exits at once or closes its
  copies of the descriptors first. BGSAVE and a replica's full sync fork
  while client sockets are armed, and both work.
- **Event prioritization is not implemented.** Valkey 9.2.1 logs "QoS
  event prioritization not supported on qnx multiplexer, falling back to
  standard event processing" at startup, as it does for any backend
  without that hook.
- **The practical client limit on the guest is io-sock's socket table**,
  `kern.ipc.maxsockets`: 7408 with 2 GB of RAM and 9456 with 4 GB, not
  settable at run time. With clients on the same guest each connection
  takes two sockets. 3900 idle clients were held; more was not tried.
- **What broke was outside the event loop**, and is fixed in patch 0001:
  the first `qcc` build (feature macros, `IOV_MAX`, name clashes), a crash
  in `gettimeofday(NULL, &tz)`, a hang in `--daemonize yes` (a mutex
  locked before `fork()` cannot be unlocked by the child), and saves that
  died because the main thread's stack is 512 KB. `patches/README.md` has
  the table.
