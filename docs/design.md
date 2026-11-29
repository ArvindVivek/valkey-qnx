# Design: `ae_qnx.c`, a native QNX event backend for Valkey

Valkey's event loop (`src/ae.c`) is a thin layer over one backend file
chosen at compile time: `ae_epoll.c`, `ae_kqueue.c`, `ae_evport.c` or
`ae_select.c`. Each backend implements eight functions. On QNX 8.0 the
only choice today is `select()`, which refuses Valkey's default set size
(see [research.md](research.md), section 2). This port adds a ninth file,
`ae_qnx.c`, built on QNX's own readiness primitive, `ionotify()`.

Source: [`src/ae_qnx.c`](../src/ae_qnx.c) (412 lines). Wiring:
[`patches/0002-ae-qnx-backend.patch`](../patches/0002-ae-qnx-backend.patch).

## 1. The backend contract

| Function | ae_qnx behavior |
|---|---|
| `aeApiCreate(setsize)` | private channel, side-channel connection, per-fd arrays, and as many registered pulse events ("buckets") as the budget allows |
| `aeApiResize(state, setsize)` | grows or shrinks per-fd arrays; buckets stay, since `fd % nbuckets` is valid for any fd |
| `aeApiFree(state)` | unregisters events, detaches, destroys the channel |
| `aeApiAddEvent(fd, mask)` | records the mask and queues the fd for arming; no system call |
| `aeApiDelEvent(fd, mask)` | clears mask bits; no system call (a stale arm costs one `poll()` later) |
| `aeApiPoll(tvp)` | arm queued fds, wait for a pulse, collect candidates, verify with one `poll()` |
| `aeApiGetPollFd()` | returns -1: no pollable fd stands for a QNX channel (same as select and evport) |
| `aeApiName()` | `"qnx"`, shown by `INFO server` as `multiplexing_api:qnx` |

## 2. Three rules

These are the comment at the top of `src/ae_qnx.c`, lines 9-33.

1. **A pulse is a hint, never the truth.** Every pulse names a bucket. The
   armed fds of that bucket get one zero-timeout `poll()`, and only its
   `revents` decide what fires. That `poll()` is also the only way to see
   hang-ups and errors, because `ionotify()` reports neither. This lesson
   comes from qnx-async-rust (https://github.com/PsychoPunkSage/qnx-async-rust),
   which polls only the fds that just pulsed. We credit it and copy no code.
2. **Registered events are scarce.** `MsgRegisterEvent()` is capped per
   process by `RLIMIT_SIGEVENT_NP` (default and hard limit 256). Valkey
   wants `maxclients + 128` descriptors. So fds share events: fd `n` uses
   bucket `n % nbuckets`. When the budget covers every fd, each pulse names
   exactly one fd.
3. **QNX `poll()` cancels the arms on the fds it checks.** Every fd that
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

1. **Arm** (`aeQnxArmQueued`, line 247). For each queued fd with a mask,
   `ionotify(fd, _NOTIFY_ACTION_POLLARM, conds, &bucket_ev[fd % nbuckets])`.
   If it fails, or a condition already holds, the fd goes straight to the
   check list. Otherwise `armed[fd] = mask`. Mask changes made by handlers
   during one loop iteration collapse into one `ionotify()` call.
2. **Wait** (`aeQnxReceive`, line 276). If the check list is non-empty the
   wait is zero; else it is `tvp` (NULL means forever). `TimerTimeout(
   CLOCK_MONOTONIC, _NTO_TIMEOUT_RECEIVE, ...)` bounds the next
   `MsgReceivePulse()`; a zero wait passes a NULL time, which times out at
   once if nothing is queued. After the first pulse, queued pulses are
   drained without blocking, capped at `nbuckets + 16` (identical pending
   pulses are merged by the kernel, so ours number at most `nbuckets`).
3. **Collect** (line 344). For each pulsed bucket `b`, every fd
   `b, b + nbuckets, ...` up to `maxfd` that has a mask and an arm in
   flight joins the check list.
4. **Verify** (line 364). One `poll()` with timeout 0 over the check list.
   `POLLIN|POLLPRI` maps to readable, `POLLOUT` to writable, and
   `POLLERR|POLLHUP|POLLNVAL` to both (the same mapping as `ae_epoll.c`),
   masked by what the caller asked for. Every checked fd is marked unarmed
   and re-queued (rule 3).

## 4. Sizing the bucket budget

`aeQnxEventBudget()` (line 104) reads `RLIMIT_SIGEVENT_NP`, raises the soft
limit to the hard limit (no privilege needed), and returns it. The backend
keeps `AE_QNX_SIGEVENT_RESERVE` = 32 events free for timers, modules and
other libraries, matching Valkey's `CONFIG_MIN_RESERVED_FDS`. A
process-wide counter (`aeQnxEventsInUse`) lets a second event loop (for
example one per `valkey-benchmark` thread) take what is left instead of
failing. Registration stops at the first `EAGAIN`; zero buckets means
`aeApiCreate()` fails.

With defaults: budget 256 - 32 = 224 buckets. Valkey's set size on QNX is
1096, so each bucket covers about 5 fd slots. Only fds with a mask and an
arm in flight are polled, so the extra `poll()` cost per pulse is at most
a handful of fds.

| Connections | fds per bucket | `poll()` size per pulse |
|---|---|---|
| up to 224 | 1 | 1 |
| 968 (QNX default `maxclients`) | about 5 | up to 5 |
| 4000 (`RLIMIT_NOFILE` raised) | about 19 | up to 19 |

**Inferred:** cost grows linearly with fds per bucket, not with total
connections, so it stays far below `select()` and `poll()` over all fds.
M2 and M4 measure it ([build-plan.md](build-plan.md)).

## 5. Why each choice

| Choice | Reason | Alternative rejected |
|---|---|---|
| Pulses on a private channel | non-blocking delivery, no signal handlers, works with `MsgReceivePulse()` timeouts | signals (`SIGEV_SIGNAL`): handler context, `EINTR` everywhere |
| `_NTO_CHF_FIXED_PRIORITY` | a pulse must not change the event loop thread's priority | default priority inheritance from pulses |
| `_NTO_REGEVENT_ALLOW_ANY_SERVER` | a bucket serves many fds, each a different connection to io-sock; a forged pulse costs one `poll()` (rule 1) | binding to one coid would need one event per fd |
| `SIGEV_PULSE_PRIO_INHERIT` | pulse runs at the sender's priority; no priority games | fixed pulse priority |
| Lazy arming | handlers flip `AE_WRITABLE` on and off often; collapse to one call | arm in `aeApiAddEvent()` |
| No disarm on delete | there is no cheap disarm; a stale pulse reports nothing after `poll()` | `ionotify(_NOTIFY_ACTION_POLL)` to cancel |
| Optional sweep (`AE_QNX_SWEEP_MS`, default 0) | safety net if probe P3 shows a peer close can leave an armed fd silent | always-on periodic sweep (wasted work) |

## 6. Known behaviors and risks

- **Early wake.** Any pulse ends the wait, even a stale one for a deleted
  fd, so `aeApiPoll()` may return 0 events before `tvp` expires. `ae.c`
  handles this: it runs due timers and loops. This is the suspected cause
  of one unreproduced conformance failure on the simulator (one run in
  about 130; the test checks that an idle wait lasts until the timer). Not
  proven.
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
  `-Wl,-E`, `-lsocket`), adds `__QNX__` to the `accept4` and `pipe2`
  feature tests in `config.h`, and maps `valkey_set_thread_title` to
  `pthread_setname_np(pthread_self(), name)`.
- `patches/0000` adds `src/unit/test_ae_file_events.cpp`: eight backend
  tests that run on every platform (useful upstream on their own).
- Host tests on macOS build `ae_qnx.c` against a simulator,
  `tests/qnxsim/`, that models channels, registered events, one-shot arms,
  pulse merging and `poll()` cancelling arms. Flags:
  `-DQNXSIM -DHAVE_QNX_IONOTIFY -include tests/qnxsim/qnxsim_prelude.h -I tests/qnxsim`.
  The simulator shows the logic is consistent with our reading of the
  docs; it proves nothing about QNX itself. The probe does that.

## 8. Every QNX API used, with its documentation

All pages are QNX SDP 8.0. "200" means the page loaded on 2026-11-28.
Base: `https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/`.

| API | Used in | Purpose | Doc |
|---|---|---|---|
| `ionotify()`, `_NOTIFY_ACTION_POLLARM`, `_NOTIFY_COND_INPUT`, `_NOTIFY_COND_OUTPUT` | ae_qnx.c, probe | arm one-shot readiness notification | [i/ionotify.html](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/i/ionotify.html) (200) |
| `MsgRegisterEvent()`, `_NTO_REGEVENT_ALLOW_ANY_SERVER` | ae_qnx.c, probe | register a bucket's pulse event | [m/msgregisterevent.html](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/m/msgregisterevent.html) (200) |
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
| `getrlimit()`, `RLIMIT_SIGEVENT_NP`, `RLIMIT_NOFILE` | ae_qnx.c, probe (P8) | read the event budget | [g/getrlimit.html](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/g/getrlimit.html) (200) |
| `setrlimit()` | ae_qnx.c, probe (P8) | raise soft limit to hard limit | [s/setrlimit.html](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/s/setrlimit.html) (200) |
| `RLIMIT_SIGEVENT_NP` limits table | reference | default 256, hard limit | [p/prlimit.html](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/p/prlimit.html) (200) |
| `procmgr_ability()`, `PROCMGR_AID_RLIMIT` | reference only | needed to raise the hard limit; not called | [p/procmgr_ability.html](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/p/procmgr_ability.html) (200) |
| `clock_gettime(CLOCK_MONOTONIC)` | ae_qnx.c (sweep only, off by default) | sweep timing | [c/clock_gettime.html](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/c/clock_gettime.html) (200) |
| `pthread_setname_np(pthread_t, const char *)` | patch 0001 | thread titles | [p/pthread_setname_np.html](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/p/pthread_setname_np.html) (200) |
| `pipe2()` | patch 0001, probe (P5) | close-on-exec pipes | [p/pipe2.html](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/p/pipe2.html) (200) |
| `accept4()` | patch 0001 | close-on-exec accept | **no page found**: `a/accept4.html`, `a/accept4_np.html`, `a/accept.html` all 404. Unverified; D1 decides |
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
