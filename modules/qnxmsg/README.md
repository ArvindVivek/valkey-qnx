# qnxmsg: a MsgSend front door for Valkey on QNX

A Valkey module, for QNX only. It gives the server a second way in: a
client sends one command with `MsgSend()` to a named channel and gets the
answer in the `MsgSend()` reply buffer. No socket and no TCP stack are
involved. The keyspace is the same one TCP clients see.

It is not part of the upstream patches. It uses only the public module
API (`valkeymodule.h` from Valkey 9.2.1) and the QNX C library.

**Status (2026-12-01):** built for x86_64 and aarch64le; run on a QNX 8.0
x86_64 guest under QEMU/KVM against the final backend. `test.sh`: 71 passed, 0 failed
(`evidence/vm/m5/qnxmsg-test.txt`). Not run on hardware; the aarch64le build was
compiled only.

## Files

| File | What |
|---|---|
| `qnxmsg.c` | the module |
| `qnxmsg.h` | the wire format; all a client needs |
| `qnxmsg-cli.c` | a client: one command, or a timing loop (`-b N`) |
| `test.sh` | on-target checks, PASS or FAIL per check |
| `bench.sh` | metric M5: the door against TCP loopback, as ratios |
| `Makefile` | cross-build with `qcc` |

## Build, load, test

On a machine with QNX SDP 8.0 (the patched Valkey tree is needed only for
`valkeymodule.h`):

```sh
. ~/qnx800/qnxsdp-env.sh
make VALKEY_SRC=/tmp/valkey-qnx-work/patched/src          # x86_64
make VALKEY_SRC=... QNX_ARCH=aarch64le                    # aarch64le
```

Copy `build/qnx-x86_64/qnxmsg.so`, `qnxmsg-cli`, `test.sh` and `bench.sh`
to one directory on the target. Then, on the target:

```sh
valkey-server --loadmodule /data/m5/qnxmsg.so            # name "valkey", requests up to 1 MiB
valkey-server --loadmodule /data/m5/qnxmsg.so cache 65536    # another name, another limit

qnxmsg-cli PING                       # PONG
qnxmsg-cli SET greeting "hello world" # OK
qnxmsg-cli -n cache GET greeting
qnxmsg-cli -x SET blob < some-file    # last argument from stdin: any bytes
qnxmsg-cli -b 50000 GET greeting      # rps, p50 and p99 in microseconds

sh test.sh /data/qnx-x86_64           # the directory with valkey-server and valkey-cli
sh bench.sh /data/qnx-x86_64
```

`qnxmsg-cli` exits with 0 when the command was answered, 1 when the answer
is an error reply, 2 when the request could not be sent or the door
refused it. `QNXMSG.INFO` (over TCP) shows the name, the limit and the
counters.

The server needs nothing new: `--loadmodule` works on QNX with the server
that patch 0001 already builds (it links with `-Wl,-E`).

## Wire format

The client finds the server with `name_open("valkey", 0)` and sends one
request per `MsgSend()`: a 24-byte header, then `argc` arguments, each a
`uint32_t` length followed by that many bytes. Arguments are binary safe.
Integers are in host byte order; the channel is local to one machine.

| Field | Type | Value |
|---|---|---|
| `type` | u16 | `0x5651`, above `_IO_MAX`, so never a system message |
| `version` | u16 | 1 |
| `magic` | u32 | `0x514D4B56` |
| `total` | u32 | bytes in the whole request, header included |
| `argc` | u32 | number of arguments, at least 1 |
| `reply_max` | u32 | size of the client's reply buffer |
| `reserved` | u32 | 0 |

The reply is the command's answer in RESP2, byte for byte what a TCP
client would read. `MsgSend()` returns its length. When there is no
answer to deliver, `MsgSend()` returns -1:

| errno | Meaning | Did the command run? |
|---|---|---|
| `EBADMSG` | malformed frame: magic, version, a length that runs past the end, `argc` 0 or too large, `total` not what was sent | no |
| `EMSGSIZE` | request larger than the server's limit | no |
| `ERANGE` | the answer is larger than `reply_max`; nothing is cut | **yes** |
| `ENOSYS` | a message type the door does not speak | no |
| `ESHUTDOWN` | the module is stopping | no |

## How a request runs

One receiver thread sleeps in `MsgReceive()`. For each request it checks
the frame, takes the server's global lock with
`ValkeyModule_ThreadSafeContextLock()`, runs the command with
`ValkeyModule_Call()`, replies with `MsgReply()` and unlocks.

Why this and not a hand-off to the main thread: the main thread gives up
the global lock whenever it sleeps in its event loop and takes it back
when it wakes, so a command from the door runs between two iterations of
the event loop and never beside one. Unlocking a thread-safe context is
also where Valkey propagates the writes to the AOF and to replicas. It is
the path Valkey's own `tests/modules/blockedclient.c` uses. A hand-off
would add a pipe write and a wake-up of the main thread to every request,
which is most of what the door is meant to avoid.

Calls use the flags `!ESM`: replicate; errors come back as replies;
script mode; respect `maxmemory`. Script mode means the door refuses what
Valkey refuses to scripts: `SHUTDOWN`, `MULTI`, `SUBSCRIBE`, `DEBUG`,
`CONFIG`, `SAVE`, `BGSAVE`, `EVAL` and the like. Those would exit, fork,
or keep per-connection state from a thread that has no connection.

Other details:

- The receiver's stack is 8 MB, like the main thread's in this port; a
  thread's default stack is far smaller than what some commands need.
- All signals are blocked in the receiver; they stay with the main thread.
- A client that goes away sends a disconnect pulse; the receiver releases
  the server side of the connection (`ConnectDetach(scoid)`). Unblock
  pulses need no action, because each request is answered before the next
  is received.
- `MODULE UNLOAD` wakes the receiver with a pulse and joins it. If the
  receiver holds a request at that moment, the unload is refused and can
  be tried again.
- At shutdown the module stops on the `Shutdown` server event. A receiver
  that is waiting for the global lock at that moment is destroyed with
  `ThreadDestroy()` and its client gets `ESHUTDOWN`. The reason is below.

## What running on QNX showed

- **`--loadmodule` works on QNX** with the server as patched. A trivial
  module was tried first.
- **`name_attach()` needs no `gns`** for a local name.
- **`name_open()` sent no `_IO_CONNECT` message** to the channel on QNX
  8.0 (the `connects` counter stays 0), though the QNX documentation says
  to expect one. The module still answers it if it comes. Disconnect
  pulses do arrive.
- **A client killed while it waits for its reply** stays until the reply
  is sent (the channel has `_NTO_CHF_UNBLOCK`); the command runs and
  `MsgReply()` reports no error. A client killed while still queued is
  removed by the kernel and its command never runs. `test.sh` checks both.
- **Valkey 9.2.1 releases the global lock in the middle of a shutdown.**
  `scriptingEngineManagerUnregister()` (`src/scripting_engine.c`) does it
  while the built-in Lua engine is unloaded, so that lazy-free jobs can
  finish. A module thread that is blocked in
  `ValkeyModule_ThreadSafeContextLock()` then gets the lock, and when the
  shutdown came from a `SHUTDOWN` command the server dies on
  `module.c:9543 'server.execution_nesting == 0'`. The first version of
  this module hit that on the guest: a crash report instead of a clean
  exit. This is in upstream code and has nothing to do with QNX; we have
  not tried it on Linux. The module now never leaves its thread waiting
  for the lock at shutdown.

## M5: the door against TCP loopback

`bench.sh` times one client doing `SET` and `GET` of a 3-byte value, 50000
requests per run, 5 repetitions, order rotated, medians. Persistence is
off. Three clients:

- **msg**: `qnxmsg-cli -b`, `MsgSend()` to the module;
- **tcp**: `valkey-benchmark -c 1 -P 1`, upstream's tool;
- **tcploop**: `qnxmsg-cli -T`, the same loop as msg but with `write()`
  and `read()` on a TCP socket to 127.0.0.1.

**Quiet-machine numbers** (2026-12-01): measured on the QEMU/KVM guest, the
only guest running, on an otherwise idle PC. Only ratios are published; absolute
numbers from a virtual guest say nothing about QNX on hardware. Each cell
is msg divided by the TCP client (`evidence/vm/m5/qnxmsg-ratios.csv`).

| Command | Against | Throughput | p50 latency | p99 latency |
|---|---|---|---|---|
| SET | valkey-benchmark | 10.43 | 0.046 | 0.189 |
| SET | same loop over TCP | 8.65 | 0.042 | 0.197 |
| GET | valkey-benchmark | 11.02 | 0.037 | 0.172 |
| GET | same loop over TCP | 9.16 | 0.034 | 0.178 |

How to read it:

- With one client and one request at a time, the door served about 9 times
  the requests of a TCP loopback connection driven by the same
  loop, at about a twenty-fifth of the median latency and a fifth of the
  p99.
- The rows against `valkey-benchmark` are larger because that tool does
  more per request than a bare loop. The "same loop" rows are the fair
  comparison of the two transports.
- **The size of the gap is partly the virtual machine.** A TCP round trip
  crosses io-sock and wakes the server's event loop from its sleep; a
  `MsgSend()` hands the CPU straight to the receiver. Waking an idle
  virtual CPU is expensive under nested virtualization, so the TCP side
  probably loses more here than it would on hardware. This has not been
  measured on hardware.
- One client only. The door has one receiver thread and answers one
  request at a time; nothing here says how it behaves with many clients
  or with pipelining, which TCP has and the door does not.
- `valkey-benchmark` reports latency from a histogram with coarse steps
  (its p50 was the same value in almost every run), so its latency ratios
  are rougher than the others.

## Limits

- **No access control.** Any local process that may open the name can run
  any command that a script may run. There is no `AUTH`, and ACL users do
  not apply: calls run as the unrestricted user. Do not load the module
  where that matters.
- **No state between requests**: always database 0, no transactions, no
  subscriptions, no blocking commands (they answer at once, as in a
  script), no pipelining.
- **One receiver thread.** Requests are served one at a time, in the
  order the kernel queues them (by sender priority). The receiver runs at
  the priority of the client it serves, as any QNX server does.
- **A client waits as long as the main thread is busy.** If the main
  thread is in a slow command, the door's client is blocked until that
  ends; a signal or a timeout on the client does not get it out earlier.
- **`ERANGE` comes after the command ran.** The answer's size is not
  known before. A write whose answer does not fit is still done.
- **Requests up to 1 MiB by default** (second module argument, 4096 bytes
  to 64 MiB). Replies are limited only by the client's buffer.
- **The frame is in host byte order** and the name is local: one machine.
- **Shutdown destroys a waiting receiver thread** (see above). It holds
  no lock and has changed nothing at that point, and the process exits
  right after; it is still a blunt tool, forced by the upstream behavior
  described above.
- **Not checked:** replication to a replica (the AOF was checked), cluster
  mode, `MONITOR` output, behavior under memory pressure, aarch64le at
  run time, hardware.
