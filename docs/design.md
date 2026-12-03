# Design: `ae_qnx.c`, a native QNX event backend for Valkey

Valkey's event loop (`src/ae.c`) is a thin layer over one backend file
chosen at compile time: `ae_epoll.c`, `ae_kqueue.c`, `ae_evport.c` or
`ae_select.c`. Each backend implements eight functions. On QNX 8.0 the
only choice today is `select()`, which refuses Valkey's default set size
(see [research.md](research.md), section 2). This port adds a ninth file,
`ae_qnx.c`, built on QNX's own readiness primitive, `ionotify()`.

Source: [`src/ae_qnx.c`](../src/ae_qnx.c) (778 lines). Wiring:
[`patches/0002-ae-qnx-backend.patch`](../patches/0002-ae-qnx-backend.patch).

This is the second version of the backend (v2). The first version asked
about a pulsed bucket with one `poll()` and armed every fd of it again with
a second call; v2 does both in one kernel message per fd and needs no
`poll()`. Section 4 says why that changed and what the measurements show.

## 1. The backend contract

| Function | ae_qnx behavior |
|---|---|
| `aeApiCreate(setsize)` | private channel, side-channel connection, per-fd arrays, two anchors (a socket and a pipe read end), one pipe event, and as many registered pulse events ("buckets") as the budget allows; with 16 buckets or more and more fds than buckets, a quarter of the buckets are "quiet" and the rest "busy" (rule 3) |
| `aeApiResize(state, setsize)` | grows or shrinks per-fd arrays; buckets stay, since the fd-to-bucket mapping is valid for any fd; splits the buckets the first time fds outnumber them |
| `aeApiFree(state)` | unregisters events, closes the anchors, detaches, destroys the channel; unlinks a linked high-priority state (rule 5) |
| `aeApiAddEvent(fd, mask)` | records the mask and queues the fd for arming; the first mask on an fd costs one `fstat()` to route it (socket, pipe, or refused) |
| `aeApiDelEvent(fd, mask)` | clears mask bits; no system call (a stale arm costs one check of its bucket later) |
| `aeApiPoll(tvp)` | arm queued fds, wait for a pulse, check the fds of each pulsed bucket with `ionotify(POLLARM)`, report the ready ones |
| `aeApiGetPollFd()` | hands out a token fd for the high-priority (QoS) loop, which links that loop to the main one (rule 5) |
| `aeApiName()` | `"qnx"`, shown by `INFO server` as `multiplexing_api:qnx` |

## 2. Five rules

These are the comment at the top of `src/ae_qnx.c`.

1. **A pulse is a hint, never the truth.** Every pulse names a bucket. Each
   fd of that bucket that has an arm in flight is asked again with
   `ionotify(fd, _NOTIFY_ACTION_POLLARM, ...)`. That one message returns
   the conditions that already hold and, only if none does, arms the fd
   again. So one kernel message per fd both verifies the pulse and renews
   the arm; `poll()` is not used. The conditions also cover what `poll()`
   would report as hang-up and error, because io-sock reports a closed peer
   as input, a reset as input and output, and a refused connect as output
   (`probes/ionotify_semantics.c`, `evidence/vm/ionotify-semantics.txt`). The lesson that a pulse must be
   checked comes from qnx-async-rust
   (https://github.com/PsychoPunkSage/qnx-async-rust). We credit it and
   copy no code.
2. **Registered events are scarce.** `MsgRegisterEvent()` is capped per
   process by `RLIMIT_SIGEVENT_NP` (default and hard limit 256; raising
   the hard limit needs the `PROCMGR_AID_RLIMIT` ability, so the backend
   takes the limit as it finds it). Valkey wants `maxclients + 128`
   descriptors. So fds share events: an fd belongs to one bucket. When the
   budget covers every fd, each pulse names exactly one fd.
3. **Busy fds and quiet fds do not share buckets.** When fds must share
   buckets, a quarter of the buckets hold the quiet fds and the rest hold
   the busy ones. An fd starts quiet, becomes busy the second time it fires
   (`AE_QNX_PROMOTE_FIRES`; a client that sends one request after it connects
   and then idles stays quiet), and turns quiet again after
   `AE_QNX_DEMOTE_SCANS` (32) checks in a row found nothing. A pulse for a busy client then costs a check of the few
   busy fds in its bucket and never touches the idle connections, however
   many there are. Arming an fd replaces its previous arm, so an fd can
   change bucket at any time.
4. **Each registered event is bound to one server.** The docs call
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
   flag, and rule 1 makes a forged pulse cost one check and nothing else.
5. **The high-priority (QoS) loop is a second state whose pulses arrive on
   the main state's channel.** Valkey 9.2's `ae.c` creates a second event
   loop for prioritized clients and asks the backend for a pollable fd to
   register in the main loop. No fd stands for a QNX channel, so
   `aeApiGetPollFd()` hands out the second state's anchor socket as a
   token. When the main state is given that token in `aeApiAddEvent()`, it
   links the two: the second state's events are registered again to send
   their pulses, under their own code, to the main channel. The main state
   then wakes for high-priority traffic and reports the token readable.
   Linked states share one mutex around `aeApiPoll()`: with `io-threads`
   the main poll can run on an IO thread while the main thread polls the
   high-priority state, and a pulse taken by the wrong poll would leave a
   client unwoken. Valkey creates the second state at startup even without
   `priority-subnets`, so this covers every `io-threads` setup
   (`evidence/vm/qos-iothreads.txt`).
   With this, Valkey no longer logs the "QoS event prioritization not
   supported" line, and the upstream tests for the feature pass
   (`evidence/vm/qos-check.txt`, `evidence/vm/gtest/gtest-qnx-v3.txt`).

Arming is lazy: `aeApiAddEvent()` only records the mask and queues the fd.
Mask changes made by handlers during one loop iteration collapse into one
`ionotify()` call. An fd that fired is queued the same way, so the call
that arms it again is also the check that finds more data waiting.

## 3. Data flow of one `aeApiPoll()`

```
 aeApiAddEvent / reported fds            io-sock (resource manager)
        |                                         |
        v                                         | pulse(code, value = bucket)
   rearm list --(1) ionotify(POLLARM)--> arm -----+
        |              |                          v
        |         met already? ------------> ready list   private channel
        |                                       ^              |
        |                                       |     (2) MsgReceivePulse
        |                                       |        + drain queued pulses
        |                  (3) each armed fd of each pulsed bucket:
        |                      ionotify(POLLARM) again = check + re-arm
        |                                       |
        +<------------ every reported fd -------+--> fired[] -> ae.c handlers
```

1. **Arm** (`aeQnxArmQueued`). For each queued fd with a mask,
   `ionotify(fd, _NOTIFY_ACTION_POLLARM, conds, event)` where the event is
   the fd's bucket event (busy or quiet), or the pipe event for a pipe. If
   a condition already holds, the fd goes to the ready list; otherwise
   `armed[fd] = mask`. If the call fails, the fd counts as ready for
   everything asked, so its handler runs and the `read()` or `write()`
   reports the error, as with `POLLERR`.
2. **Wait** (`aeQnxReceive`). If anything is ready or unchecked the wait is
   zero; else it is `tvp` (NULL means forever). `TimerTimeout(
   CLOCK_MONOTONIC, _NTO_TIMEOUT_RECEIVE, ...)` bounds the next
   `MsgReceivePulse()`; a zero wait passes a NULL time, which times out at
   once if nothing is queued. After the first pulse, queued pulses are
   drained without blocking, capped at the number of buckets plus 16
   (identical pending pulses are merged by the kernel, so ours number at
   most one per bucket).
3. **Check** (`aeQnxScanBucket`). For each pulsed bucket, every armed fd of
   that bucket (a stride through the fd space, of the right kind, busy or
   quiet) is asked again with `ionotify(POLLARM)`. A pipe pulse checks every
   armed pipe; Valkey holds only a few.
4. **Report.** Ready fds become `fired[]` entries and are queued, so the
   start of the next round arms them again or finds them still ready. An
   fd that fires twice becomes busy; a busy fd that is checked 32 times in a
   row without being ready goes back to a quiet bucket.

## 4. Sizing the bucket budget

`aeQnxEventBudget()` reads the soft limit of `RLIMIT_SIGEVENT_NP`
and returns it. It never tries to raise it: the default of 256 is also the
hard limit, and raising the hard limit needs `PROCMGR_AID_RLIMIT`
([prlimit page](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/p/prlimit.html)). The backend
keeps `AE_QNX_SIGEVENT_RESERVE` = 32 events free for timers, modules and
other libraries, matching Valkey's `CONFIG_MIN_RESERVED_FDS`. A
process-wide counter (`aeQnxEventsInUse`) lets a second event loop (for
example one per `valkey-benchmark` thread, or the QoS loop) take what is
left, and never fewer than 8 buckets, instead of failing. Registration stops
at the first `EAGAIN`; zero buckets means `aeApiCreate()` fails.

With defaults: budget 256 - 32 = 224 events, one of which is the pipe
event, so 223 buckets (224 in the `AE_QNX_ANY_SERVER` build, which has no
pipe event). With the buckets split, 55 are quiet and 168 are busy.
**Measured on the guest:** started as root, Valkey raises its own open-file
limit and keeps `maxclients 10000` (`evidence/vm/smoke.txt`), a set size of
10128; 3900 idle clients are held in the on-target check (`evidence/vm/m1.txt`) and 4700 when pushed (`evidence/vm/client-limit.txt`). Those
idle clients share the 55 quiet buckets, and the few that are active share
the 168 busy ones.

**Why v2 splits the buckets.** v1 asked about every armed fd of a pulsed
bucket, so with 3000 idle clients in the same buckets as a few hundred
active ones, every pulse cost a check of idle connections too. The counters
(`evidence/vm/slow-corner-v1-v2-stats.txt`, the 500 active and 3000 idle
cell) show v1 making 1,104,648 arm calls, each after a `poll()` of the same fd
(1,104,645 fds polled), for 210,122 events: 5.3 arm calls and 5.3 polled fds
per event. v2 in the same cell made 210,131 arm calls and 322,649 check
calls, all `ionotify()`, for 210,128 fired events: 2.5 calls per event and
no `poll()`.

**What is left, measured.** Two measurements say where the time goes in the corner
of 3000 idle and 500 active clients (quiet-machine run of 2026-12-01).

1. *The price of one readiness question per fd*, from `probes/notify_cost.c`
   (`evidence/vm/notify-cost.txt`, medians of three runs, 1500 sockets):
   `select()` over all fds in one call costs 338 ns per fd, `poll()` 354 ns, `ionotify()` one call per fd 7,075 ns (ask only) and 7,283 ns (ask and
   arm): 21 to 22 times more per fd, because every `ionotify()` is a message
   to io-sock while `select()` and `poll()` are one message for any number of
   fds.
2. *Where the server's own time goes*, from a stats build with clock reads
   around every `ionotify()` and every wait (`evidence/vm/slow-corner-promotion.txt`).
   At pipeline 1 the loop makes 2.85 `ionotify()` calls per event (one to
   arm the fd again, 1.85 to check its neighbors in the bucket) at 5.9
   microseconds each, and **43% of the time the loop is not asleep, and 33% of
   its whole run, is spent inside `ionotify()`**. That is the
   size of the gap to `select()` (0.6 to 0.7 of its throughput at this
   corner): the loss is the mechanism, not a bug.

One tuning did help, and it is in the code. v2 first promoted a quiet fd to a
busy bucket the first time it fired. The idle clients of the benchmark each
send one request when they connect, so all 3000 became busy at once and stayed
in busy buckets until 32 checks of their bucket had found nothing: 96,000
wasted kernel messages. A quiet fd now has to fire twice (`AE_QNX_PROMOTE_FIRES`,
compared at 1, 2 and 3 on the same guest). At pipeline 16 the loop dropped from
5.7 to 2.6 calls per event and the throughput ratio against `select()` rose
from 0.41 to 0.79 for `GET` and 0.70 for `SET`; at pipeline 1 nothing changed
(0.65 against 0.67 for `GET`); 3 was no better than 2.

What cannot be tuned away: `select()` asks about all 3500 fds in one call of
about 1.1 milliseconds and gets every ready fd back at once, while this loop
needs at least one message per ready fd to arm it again, and the 256-event cap
means a bucket holds about three busy fds, so a pulse also costs checks of the
others. A bucket per busy fd would remove that, and it is not available.
Where few fds are ready among many idle ones the same mechanism wins by a
factor of ten, as the README shows.


**Fallback if sharing fails.** If probe P11d (or P6 for the flag build)
showed that one event cannot serve two fds, every fd would need its own
bucket, which happens when every fd number is below the bucket count, and the
server would be run with `maxclients 200`. **Outcome (2026-11-30): the
fallback is not needed.** On QNX 8.0 one event armed on two sockets gives
two pulses (P11d, P6), so buckets work. An idle server holds 9 descriptors
of its own (`evidence/vm/fds.txt`).

## 5. Why each choice

| Choice | Reason | Alternative rejected |
|---|---|---|
| Pulses on a private channel | non-blocking delivery, no signal handlers, works with `MsgReceivePulse()` timeouts | signals (`SIGEV_SIGNAL`): handler context, `EINTR` everywhere |
| `_NTO_CHF_FIXED_PRIORITY` | a pulse must not change the event loop thread's priority | default priority inheritance from pulses |
| Events bound to an anchor socket and an anchor pipe | a bucket serves many sockets, all served by io-sock; no flag the docs call not recommended (rule 4) | `_NTO_REGEVENT_ALLOW_ANY_SERVER` by default (kept as the `-DAE_QNX_ANY_SERVER=1` fallback, where a forged pulse costs one check); one event per fd (256 cap) |
| `ionotify(POLLARM)` for the check, no `poll()` (v2) | one message per fd both checks and re-arms; v1's `poll()` followed by a second call to arm again made about two messages per check, and QNX's `poll()` cancels arms, so every polled fd had to be armed again | v1: `poll()` over the bucket, then arm every polled fd again |
| Quiet and busy buckets (v2) | a pulse for a busy client must not check thousands of idle connections that share its bucket | one flat set of buckets (v1) |
| Refuse fds that are neither sockets nor FIFOs | their server is neither io-sock nor the pipe manager, so no bound event would be delivered; Valkey registers only sockets and pipes | one more anchor per file type |
| `SIGEV_PULSE_PRIO_INHERIT` | pulse runs at the sender's priority; no priority games | fixed pulse priority |
| Lazy arming | handlers flip `AE_WRITABLE` on and off often; collapse to one call | arm in `aeApiAddEvent()` |
| No disarm on delete | there is no cheap disarm; a stale pulse costs one check of its bucket and reports nothing | `ionotify(_NOTIFY_ACTION_POLL)` to cancel |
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
  `connSetReadHandler` use), so an input arm is normally in flight. Probes P3 and P5 (and `probes/ionotify_semantics.c`, `evidence/vm/ionotify-semantics.txt`) show that a closed peer
  is reported as the input condition for sockets and pipes alike, which is what rule 1 relies on.
  The optional sweep (`AE_QNX_SWEEP_MS`) stays off.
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
- `patches/0000` adds `src/unit/test_ae_file_events.cpp`: seven backend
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
| `poll()` | probes only (P3, P10, `notify_cost`) | observe hang-ups; cost comparison. v2 of the backend does not call it | [p/poll.html](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/p/poll.html) (200) |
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

## 9. `modules/qnxmsg`: a MsgSend front door

A Valkey module (not part of the upstream patches) that lets a client send one
command with `MsgSend()` to a named channel and read the answer in the reply
buffer, with no socket and no TCP stack. It was the stretch goal, built after
everything else: 71 of 71 on-target checks against the v2 backend
(`evidence/vm/m5/qnxmsg-test.txt`). Its design, wire format and limits are in
[modules/qnxmsg/README.md](../modules/qnxmsg/README.md).

## What running on QNX showed (2026-11-30 and 12-01)

Everything above was written before the backend had run on QNX, and v2 after
measuring v1 there. This is what the QNX 8.0 guest (QEMU/KVM under WSL2 on
Windows 11) confirmed or changed. Logs: `evidence/vm/`.

- **Version 1 ran unchanged on the guest** and passed the 24 conformance
  checks of the time and the unit-test file, but measured slow when many
  busy clients shared the loop with thousands of idle ones (section 4).
  Version 2 changed the check from `poll()` plus arming to one
  `ionotify(POLLARM)` per fd, split busy from quiet buckets, and implemented
  the high-priority loop. It passes 40 of 40 conformance checks on the guest,
  the unit-test file 7 of 7, and upstream's whole unit-test binary except the
  16 tests that also fail on pristine Linux.
- **One event on two sockets gives two pulses**, not one merged pulse as
  in the model (P6, P11d). The design already treats a pulse as a hint,
  so this costs at most one empty wake.
- **Hang-ups are reported as the input condition** for sockets and pipes: a
  peer close and a writer close both arrive as a pulse and the input
  condition (P3, P5, `probes/ionotify_semantics.c`, `evidence/vm/ionotify-semantics.txt`); a reset is input and
  output, a refused connect is output. `poll()` shows no `POLLHUP`. Hang-ups
  reach Valkey as a readable fd and a `read()` of 0.
- **Arms and registered events survive a `fork()`** in the parent
  (`probes/forkarm.c`), whether the child exits at once or closes its
  copies of the descriptors first. BGSAVE and a replica's full sync fork
  while client sockets are armed, and both work.
- **Event prioritization works.** v2 links the high-priority loop to the main
  channel (rule 5); the "not supported" log line is gone, the high-priority
  loop runs (17588 cycles for 40000 requests from clients in
  `priority-subnets`, `evidence/vm/qos-check.txt`), and the eight upstream
  tests for it pass.
- **The practical client limit on the guest is io-sock's socket table**,
  `kern.ipc.maxsockets`: 7408 with 2 GB of RAM and 9456 with 4 GB, not
  settable at run time. With clients on the same guest each connection
  takes two sockets. 4700 idle clients were held with 9409 of the 9456 sockets in use; asking for 4800 held 4686 and then failed with "No buffer space available" (`evidence/vm/client-limit.txt`), so the limit is the table, not the event loop.
- **What broke was outside the event loop**, and is fixed in patch 0001:
  the first `qcc` build (feature macros, `IOV_MAX`, name clashes), a crash
  in `gettimeofday(NULL, &tz)`, a hang in `--daemonize yes` (a mutex
  locked before `fork()` cannot be unlocked by the child), saves that
  died because the main thread's stack is 512 KB, an inexact
  `printf("%.17Lf")`, and a `rand()` that starts at 0.
- **A guest hang that is not ours.** With two vCPUs the guest's network
  stack, `io-sock`, deadlocks in its own callout and virtual-CPU locking
  under sustained loopback load. It was reproduced with no Valkey code at all,
  and `sysctl net.inet.tcp.per_cpu_timers=0` avoids it
  ([evidence/vm/hang/README.md](../evidence/vm/hang/README.md)).
