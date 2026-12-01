# Day-0 probes

`probes/ionotify_probe.c` asks the QNX 8.0 kernel twelve questions
(P0-P11) that `src/ae_qnx.c` depends on. It ran on the QNX 8.0 guest (a
QEMU/KVM guest under WSL2 on Windows 11) on 2026-11-30, before any
benchmark, and its output is in `evidence/vm/probe.txt`.

Two tables follow, and they must not be mixed:

- **Decisions on the VM** lists what each probe asks, what QNX 8.0
  answered (the "VM" column, copied from `evidence/vm/probe.txt`), and
  what we would have changed had it answered differently.
- **Model output (not QNX)** lists what the same probe prints on the Mac
  over `tests/qnxsim/`, a model of the QNX calls written by the same author
  as the backend. It shows what the backend was written against. It is not
  evidence about QNX and is never shown as a result.

Rule: if a VM result differs from the model, fix the model in
`tests/qnxsim/` first so `make test` reproduces the real behavior, then fix
`src/ae_qnx.c`, then regenerate patch 0002. The model must never disagree
with the kernel we ship on.

## Decisions on the VM

| Probe | Question | VM | If QNX answers differently |
|---|---|---|---|
| P0 | Private channel, side-channel connection, `MsgRegisterEvent()` | All three work: channel 1, side connection, event registered | Without registered events the design does not work. Fall back to one thread blocked in `poll()` that sends a pulse, and record it as a cut: the backend loses its point |
| P1 | `ionotify(fd, _NOTIFY_ACTION_POLLARM, _NOTIFY_COND_INPUT, &ev)` on an idle TCP socket, then the peer writes: is there a pulse? | Armed (returned 0); pulse 57 us after the write, code 5, value 0x7 | No pulse: stop. Re-read the ionotify page for io-sock, and try `_NOTIFY_ACTION_TRANARM` |
| P2 | `POLLARM` when the fd is already ready: does it return the ready bits instead of arming? | Returned `0x30000000` (INPUT and OUTPUT bits), 0 pulses after. As designed | If it arms and pulses instead, the "ready now" branch in `aeQnxArmQueued` (`src/ae_qnx.c:327`) still works; only the extra pulse costs one wasted wake. No change |
| P3 | TCP peer close and half-close while armed for input: pulse? what does `poll()` say? | Pulse for the close and for `SHUT_WR`; `poll()` says `IN` only, no `HUP`; `read()` returns 0. As on Linux: a hang-up arrives as readable | No pulse on close: set the default of `AE_QNX_SWEEP_MS` to 1000 so a periodic `poll()` over armed fds finds dead peers. Hang-ups still surface as readable (design.md section 6) |
| P4 | Is the pulse value exactly what was registered? (the value is our bucket index) | Unchanged (sent 0x7, got 0x7) | If the kernel rewrites it, store the bucket in `sigev_code` instead and check that P1 still pulses |
| P5 | Pipes: arm, data, writer close | Arm ok; data: pulse; writer close: pulse, `poll()` says `IN` only. So no `POLLHUP` on a QNX pipe, as qnx-async-rust reported | qnx-async-rust reports no `POLLHUP` on QNX pipes when the writer closes. If the VM agrees, nothing in Valkey depends on it (pipes carry module and child notifications, which also carry data), but note it in the README |
| P6 | One `ALLOW_ANY_SERVER` event armed on two sockets: one pulse or two? Event registered against fd a, armed on fd b? | Both arms accepted; **2 separate pulses**; an event bound to a is delivered for b (1 pulse) | Matters only for the `-DAE_QNX_ANY_SERVER=1` build. If one event cannot cover two fds there, that build runs with `maxclients 200` (design.md section 4) |
| P7 | Same fd armed twice, one write: how many pulses? | 1 pulse | 2 pulses: harmless (an extra empty wake), no change |
| P8 | `RLIMIT_SIGEVENT_NP` soft and hard limit; where does `MsgRegisterEvent()` stop? Also `RLIMIT_NOFILE`, `FD_SETSIZE`. Reports only; it does not try to raise anything | Soft 256, hard 256; 255 registered, then `EAGAIN` (the probe itself holds one). `RLIMIT_NOFILE` 1000 by default (4200 after `ulimit -n 4200`), `FD_SETSIZE` 256 | Sets the bucket budget in `aeQnxEventBudget` (`src/ae_qnx.c:134`): buckets = limit - 32 - 1. If registration stops below the limit, no change: `aeApiCreate` stops at the first failed registration and keeps the buckets it has. The limit is not raised: 256 is the hard limit, and raising it needs `PROCMGR_AID_RLIMIT` |
| P9 | `TimerTimeout(CLOCK_MONOTONIC, _NTO_TIMEOUT_RECEIVE, NULL, NULL, NULL)` and a zero time, then `MsgReceivePulse` on an empty channel: does it return at once? | Both return `ETIMEDOUT` at once (3 us and 1 us) | If a NULL time blocks, always pass a zero `uint64_t` for the "don't wait" case in `aeQnxReceive` (`src/ae_qnx.c:360`) |
| P10 | Arm, then `poll()` the same fd, then the peer writes: does `poll()` cancel the arm? | 0 pulses: `poll()` cancels the arm. As designed | If the arm survives, re-queuing after `poll()` is unneeded but harmless. Keep it: correct either way |
| P11 | Events registered **without** `ALLOW_ANY_SERVER`, against an anchor socket and an anchor pipe read end. a: armed on a TCP socket; b: on an AF_UNIX socket; c: pipe event on another pipe; d: one event on two sockets; e: socket event on a pipe (the wrong server); f: anchor closed, then armed. Also: does `fstat()` say `S_IFSOCK` and `S_IFIFO`? | `fstat` yes / yes. a, b, c: 1 pulse each. d: **2 separate pulses**. e: accepted, 0 pulses (binding enforced). f: 1 pulse (bound to the server, not the anchor) | This decides the default build. a, b and c each need 1 pulse. If any of them fails, ship with `-DAE_QNX_ANY_SERVER=1` and the README's one-line cost note. If d gives 2 separate pulses, buckets still work (each fd still pulses); if d gives 0, run `maxclients 200`. e and f are information: e = 0 means the binding is enforced, f = 0 means the anchor must stay open (it does) |

**Decisions taken from these answers (2026-11-30):**

- **Buckets stay.** P11d and P6 give two separate pulses when one event
  is armed on two sockets, so every fd of a bucket still wakes the loop.
  The `maxclients 200` fallback is not needed. (`count_fds.sh` was run
  anyway: 9 own descriptors, highest fd 208 with 200 clients, so the
  fallback would have fitted with a margin of 14; `evidence/vm/fds.txt`.)
- **The default build ships.** P11a, b and c each give one pulse, so no
  event needs `_NTO_REGEVENT_ALLOW_ANY_SERVER`.
- **One difference from the model.** The model merged two arms of one
  event into one pulse; QNX sends two. The backend already treats a pulse
  as a hint and checks the bucket with `ionotify(POLLARM)` (backend v1 used
  `poll()`), so a second pulse costs one empty wake. The conformance suite passes on the guest with the real
  kernel (40 of 40 on backend v2, `evidence/vm/conformance.txt`; it was 24 of 24 on v1); the model's merged
  pulse is the stricter case and stays in `make test`.
- **No sweep.** P3 pulses on a peer close, so `AE_QNX_SWEEP_MS` stays off.

Three facts the probe did not ask about came out of running the server
and are recorded in `evidence/vm/port-probes.txt`: a mutex locked before
`fork()` cannot be unlocked in the child, the main thread has 512 KB of
stack, and arms and registered events of the parent survive a `fork()`
(`probes/forkmutex.c`, `mainstack.c`, `forkarm.c`).

## Model output (not QNX)

What `make test` prints for the same probe over `tests/qnxsim/` on macOS.
These lines describe the model only. They have never run on QNX.

| Probe | Model output |
|---|---|
| P0 | all three ok |
| P1 | armed (0); pulse, code 5, value 0x7 |
| P2 | returned 0x30000000 (INPUT and OUTPUT bits); 0 pulses after |
| P3 | close: pulse, `IN HUP`, `read()` returns 0; `SHUT_WR`: pulse, `IN HUP` |
| P4 | unchanged |
| P5 | arm ok; data: pulse; writer close: pulse, `IN HUP` |
| P6 | merged into 1 pulse; event bound to a delivered for b |
| P7 | 1 |
| P8 | `getrlimit` fails with `EINVAL` (macOS has no such limit); registration stops at 256 with `EAGAIN` (the model's cap); `RLIMIT_NOFILE` and `FD_SETSIZE` are macOS values |
| P9 | both time out at once |
| P10 | cancelled (0 pulses) |
| P11 | `fstat` yes / yes; a, b, c: 1 pulse each; d: 1 (merged); e: 0 (binding enforced); f: 1 (bound to the server) |

**The same run on Linux** (WSL2, Ubuntu 26.04, 2026-11-30; 30 observations,
as on macOS) differs in three rows, all of them `poll()` bits that the
model passes through from the host kernel: P3 reports `IN` without `HUP`
for both the close and the `SHUT_WR`, P5 reports `HUP` without `IN` for
the writer close, and P8 prints Linux's `RLIMIT_NOFILE` and `FD_SETSIZE`.
Every pulse count is the same. So two host kernels already disagree on
the hang-up bits, which is why the backend reports `POLLHUP` and
`POLLERR` as readable (and writable) just like `POLLIN` (backend v1,
`poll()` bits; v2 uses the conditions `ionotify()` returns, which report a
closed peer as input: `probes/ionotify_semantics.c`), and why P3 and P5 are day-0 questions. The
conformance suite passes on both hosts (29/29 over the model).

## What the probe does not check

- Many-fd behavior and the drain cap: covered by T3 (`ae_conformance 1000`).
- Thread safety: Valkey's I/O threads never touch the event loop (verified
  by grep, design.md section 6).
- Accept: the port does not use `accept4()` (no lib_ref page). `anet.c`
  uses `accept()` then `fcntl()`, both documented.
- `fork()` after `ChannelCreate`: the child never runs the parent's loop.
  D4 runs BGSAVE through fork and through forkless saves.

## Early-wake note (fixed in the model)

The conformance check "an idle wait lasts until the timer" used to fail
about 1 run in 8,000 over qnxsim (2 in 16,000). The cause was found and
proven on the Mac: the model's `TimerTimeout()` used macOS
`CLOCK_MONOTONIC`, which counts whole microseconds, while `ae.c` keeps its
timers in nanoseconds, so a wait could end up to 999 ns before the timer
was due. The model now uses a nanosecond clock; the check passed 20,000
runs in a row, and a standalone reproducer saw 0 early wakes in 120,000
waits under heavy parallel load (876 in 20,000 before the fix). Details in
design.md section 6. This was a bug in the model, not the backend. T3 runs
the same check on the VM; if it fails there, instrument `aeQnxReceive` to
log the pulse value and the time left, and fix it from that log.
