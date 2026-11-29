# Day-1 probes

`probes/ionotify_probe.c` asks the QNX 8.0 kernel eleven questions (P0-P10)
that `src/ae_qnx.c` depends on. On the Mac it runs over `tests/qnxsim/`, so
the "Mac (qnxsim)" column below shows what the **model** does, which is
what the backend was written against. It says nothing about QNX. The "VM"
column is filled in from `evidence/probe.txt` on the first Windows evening
(build-plan task 21), before any benchmark runs.

Rule: if a VM result differs from the model, fix the model in
`tests/qnxsim/` first so `make test` reproduces the real behavior, then fix
`src/ae_qnx.c`, then regenerate patch 0002. The model must never disagree
with the kernel we ship on.

## Results and decisions

| Probe | Question | Mac (qnxsim) | VM | If the VM differs |
|---|---|---|---|---|
| P0 | Private channel, side-channel connection, `MsgRegisterEvent(..., _NTO_REGEVENT_ALLOW_ANY_SERVER)` | all three ok | | Without registered events the design does not work. Try `MsgRegisterEvent` with `coid` as the server; if that fails, fall back to one thread blocked in `poll()` that sends a pulse (record it as a cut: the backend loses its point) |
| P1 | `ionotify(fd, _NOTIFY_ACTION_POLLARM, _NOTIFY_COND_INPUT, &ev)` on an idle TCP socket, then the peer writes: is there a pulse? | armed (0); pulse, code 5, value 0x7 | | No pulse: stop. Re-read the ionotify page for io-sock, and try `_NOTIFY_ACTION_TRANARM` |
| P2 | `POLLARM` when the fd is already ready: does it return the ready bits instead of arming? | returned 0x30000000 (INPUT and OUTPUT bits); 0 pulses after | | If it arms and pulses instead, the "ready now" branch in `aeQnxArmQueued` (`src/ae_qnx.c:247`) still works; only the extra pulse costs one wasted wake. No change |
| P3 | TCP peer close and half-close while armed for input: pulse? what does `poll()` say? | close: pulse, `IN HUP`, `read()` returns 0; `SHUT_WR`: pulse, `IN HUP` | | No pulse on close: set the default of `AE_QNX_SWEEP_MS` to 1000 so a periodic `poll()` over armed fds finds dead peers. Hang-ups still surface as readable (design.md section 6) |
| P4 | Is the pulse value exactly what was registered? (the value is our bucket index) | unchanged | | If the kernel rewrites it, store the bucket in `sigev_code` instead and check that P1 still pulses |
| P5 | Pipes: arm, data, writer close | arm ok; data: pulse; writer close: pulse, `IN HUP` | | qnx-async-rust reports no `POLLHUP` on QNX pipes when the writer closes. If the VM agrees, nothing in Valkey depends on it (pipes carry module and child notifications, which also carry data), but note it in the README |
| P6 | One `ALLOW_ANY_SERVER` event armed on two sockets: one pulse or two? Event registered against fd a, armed on fd b? | merged into 1 pulse; event bound to a delivered for b | | This is the bucket design. If one event cannot cover two fds, buckets collapse to one fd each and the cap returns: maxclients is limited to 224 and the README says so |
| P7 | Same fd armed twice, one write: how many pulses? | 1 | | 2 pulses: harmless (an extra empty wake), no change |
| P8 | `RLIMIT_SIGEVENT_NP`: soft and hard limit, can we raise it, where does `MsgRegisterEvent` stop? Also `RLIMIT_NOFILE`, `FD_SETSIZE` | `getrlimit` fails with `EINVAL` (macOS has no such limit); registration stops at 256 with `EAGAIN` (the model's cap); `RLIMIT_NOFILE` is whatever the calling shell set, `FD_SETSIZE` 1024 (macOS values) | | Sets the bucket budget in `aeQnxEventBudget` (`src/ae_qnx.c:104`): budget = limit - 32. If it can be raised without root, raise it to cover `setsize` and buckets become one fd each. If registration stops below the limit, use the measured number |
| P9 | `TimerTimeout(CLOCK_MONOTONIC, _NTO_TIMEOUT_RECEIVE, NULL, NULL, NULL)` and a zero time, then `MsgReceivePulse` on an empty channel: does it return at once? | both time out at once | | If a NULL time blocks, always pass a zero `uint64_t` for the "don't wait" case in `aeQnxReceive` (`src/ae_qnx.c:276`) |
| P10 | Arm, then `poll()` the same fd, then the peer writes: does `poll()` cancel the arm? | cancelled (0 pulses) | | If the arm survives, re-queuing after `poll()` is unneeded but harmless. Keep it: correct either way |

## What the probe does not check

- Many-fd behavior and the drain cap: covered by T3 (`ae_conformance 1000`).
- Thread safety: Valkey's I/O threads never touch the event loop (verified
  by grep, design.md section 6).
- Accept: `accept4` is not on the QNX 8.0 lib_ref site (the page is a 404).
  D1 decides: if the cross-build links, it exists.
- `fork()` after `ChannelCreate`: the child never runs the parent's loop.
  D4 runs BGSAVE through fork and through forkless saves.

## Early-wake note

On the Mac, one run of `ae_conformance` over qnxsim failed one test
("an idle wait lasts until the timer") and did not fail again in about
130 runs. The suspected cause is a stale pulse waking the loop before the
timer is due, but that is not proven. The loop treats any wake as a hint
and checks the time again, so a stale pulse should only cost one extra
pass. If T3 shows it on the VM, instrument `aeQnxReceive` to log the pulse
value and the time left, and fix it from that log rather than by guessing.
