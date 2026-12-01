# The guest hang is a deadlock inside QNX's network stack, not in this port

**What happened.** On the two-vCPU QNX 8.0 guest, under sustained loopback
TCP load (3000 idle connections and 50 busy ones, repeated), the guest
sometimes stops answering on the network. ssh, the Valkey port and `sysctl`
all stop; the kernel, the serial console and QEMU stay alive (QEMU spins at
200% CPU). It first showed up in the first A/B benchmark attempt, with the
QNX-backend server running.

**Finding.** `io-sock`, the QNX 8.0 network stack (a FreeBSD derivative,
build `networking_io-sock_br-qnx-806-rel_be-800`), deadlocks inside itself.
The thread "netisr 0" is in `tcp_do_segment -> tcp_timer_activate ->
callout_reset_sbt_on -> callout_cpu_switch (kern_timeout.c) -> spinlock_enter
-> __critical_enter (sys/qnx/stubs.c:572)`. It holds a per-CPU callout lock and
spins, calling `sched_yield`, for one of io-sock's two "virtual CPUs". Both
virtual CPUs are owned by "resmgr chan" threads that are blocked
(`STATE_MUTEX`) on that same callout lock. Other io-sock threads spin in
`__critical_enter` too. Every call that goes through a socket then stops.

## Proof that it is not Valkey and not the ionotify backend

Each file here is a full capture of a hung guest through its QEMU gdb stub
(`scripts/cap2.sh`: every io-sock thread with state, priority, blocked-on
address, virtual CPU owner and backtrace). All show the same stack.

| File | Guest | Load | Hung at |
|---|---|---|---|
| `4g-valkey-qnx-backend.iosock.txt` | 4 GB, 2 vCPU | A/B loop, QNX-backend server | iteration 9 |
| `2g-valkey-select-server.iosock.txt` | 2 GB, 2 vCPU | A/B loop, the **select** server | iteration 4 |
| `4g-no-valkey-soak.iosock.txt` | 4 GB, 2 vCPU | **no Valkey code at all**: `probes/iosock_soak.c`, blocking `read` and `write` only | iteration 43 of 300 |
| `2g-no-valkey-soak-default-2vcpu.iosock.txt` | 2 GB, 2 vCPU | the same soak, a second time | iteration 12 of 300 |

So the hang occurs with the stock `select()` server and with no Valkey at all
(four reproductions, three load generators, same backtrace). The reproducer is
`probes/iosock_soak.c`:

```sh
qcc -Vgcc_ntox86_64 -D_QNX_SOURCE -O2 -Wall -o iosock_soak probes/iosock_soak.c -lsocket
./iosock_soak 300 3000 50 2000    # on the guest; one line per iteration, the lines stop at the hang
```

## Trigger and avoidance

**Trigger.** `net.inet.tcp.per_cpu_timers` defaults to 1, so TCP timer
callouts migrate between CPUs (`callout_cpu_switch`) under load. A callout can
only migrate when there is another CPU (inferred from the code path in the
backtrace); a one-vCPU guest ran the same load for 300 iterations without a
hang (table below).

**Avoidance.** `sysctl net.inet.tcp.per_cpu_timers=0` (not persistent; run it
after every boot, before network load). `bench/run_vm_tests.sh` and
`bench/run_ab.sh` do it themselves.

| Run | Guest | `per_cpu_timers` | Result |
|---|---|---|---|
| `soak-per_cpu_timers-0.txt` | 4 GB, 2 vCPU | 0 | **1000 of 1000 iterations, no hang** (about 35 minutes; the same soak hung the default setting at iteration 43 and 12) |
| `soak-1vcpu-per_cpu_timers-1.txt` | 2 GB, **1 vCPU** | 1 (default) | 300 of 300 iterations, no hang (the same load hung a two-vCPU guest by iteration 43, 12, 9 and 4) |
| `soak-2vcpu-per_cpu_timers-1-run2.txt` | 2 GB, 2 vCPU | 1 (default) | hung at iteration 12 (control for the rows above) |
| `evidence/vm/ab/meta.txt` | 4 GB, 2 vCPU | 0 | the REPS=5 A/B benchmark (240 server runs, about 50 minutes of 3000-connection load) ran to the end twice with the sysctl set (and with other guests running), no hang |

A control run with the default setting and two CPUs hangs within 4 to 43
iterations every time it was tried; with the sysctl set (or one CPU) the same
load ran 300 to 1000 iterations without a hang. This is a measurement of
fault behavior, not a proof that no hang can ever happen with the sysctl set:
the evidence is the match between the proven mechanism (a callout migrating
between CPUs) and what the setting turns off.

## Not ours

Nothing in the port can fix it: the deadlock is in `io-sock`'s callout and
virtual-CPU locking, under blocking `read()` and `write()` alone. It is worth
reporting to QNX with `probes/iosock_soak.c` and the captures here.

## The tools (copies in `scripts/`)

- `loop.sh N [ab|qnx|sel]` on the guest repeats the 3000-idle/50-active
  benchmark cell; progress goes to `/data/hang/progress`.
- `wd.sh` on the guest, priority 30, writes a status block to the serial
  console every 10 s, so there is a record after the network dies.
- `hmon2.sh <guest> <remote-log>` on the host polls over ssh every 20 s; three
  failed polls in a row is a hang (exit code 3, guest left untouched).
- `cap2.sh <guest>` attaches gdb to the QEMU gdb stub with
  `procnto-smp-instr.sym` and `$QNX_TARGET/x86_64/sbin/io-sock.sym`, finds
  io-sock's load base, and dumps every thread; `gdb5.sh <guest> <base>` prints
  the owners of the virtual-CPU mutexes and of the callout lock (owner tid is
  `word & 0xffff`). They need a guest started with a gdb stub
  (`-gdb unix:output/gdb.sock,server,nowait`).
