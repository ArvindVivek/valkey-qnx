# Valkey for QNX

Valkey 9.2.1 on QNX 8.0, with a native event loop built on `ionotify()` and
pulses instead of `select()`.

**Status (2026-11-28):** the Mac phase is done. The patches apply to the
pinned release, the backend passes the shared ae test suite against a model
of the QNX calls, and the day-1 probe is ready (`make test`: 19 passed,
0 failed, on macOS). Nothing has run on QNX yet;
that happens on the QNX 8.0 x86_64 VMware guest (see
[docs/windows-runbook.md](docs/windows-runbook.md)).

## Why a new backend

Valkey's event library (`ae`) picks epoll, kqueue, event ports or, as a last
resort, `select()`. QNX has none of the first three, so stock Valkey falls
back to `ae_select.c`, which refuses any set size at or above `FD_SETSIZE`
(256 on QNX). The server asks for `maxclients + 128` slots, so with the
default `maxclients 10000` (capped by QNX's default of 1000 open files to
968 clients) the event loop is never created and the server exits at
startup. Details with file:line in [docs/research.md](docs/research.md).

`src/ae_qnx.c` is a new backend:

- Each fd is armed with `ionotify(_NOTIFY_ACTION_POLLARM, ...)` to send a
  pulse to a private channel; the loop sleeps in `MsgReceivePulse()`.
- QNX caps registered events at 256 per process (`RLIMIT_SIGEVENT_NP`), so
  fds share events in buckets (`fd % nbuckets`).
- A pulse is only a hint. One zero-timeout `poll()` over the fds of the
  pulsed bucket gives the real state, including hang-ups, which `ionotify()`
  does not report.

That last rule comes from [qnx-async-rust](https://github.com/PsychoPunkSage/qnx-async-rust),
an ionotify selector for mio and tokio, which found that QNX reports no
hang-up through ionotify and polls only the fds that just pulsed. This port
applies the same lesson to a C event loop with a 256-event budget. It makes
no claim to be the first ionotify event loop.

## Layout

| Path | What |
|---|---|
| `patches/` | The whole change, as three patches against 9.2.1 (see [patches/README.md](patches/README.md)) |
| `src/ae_qnx.c` | Readable copy of the backend that patch 0002 adds |
| `tests/ae_conformance.c` | One ae file-event suite for every backend (TAP output) |
| `tests/qnxsim/` | A host model of the QNX calls the backend makes, for `make test` |
| `tests/gtest_lite/` | A tiny GoogleTest stand-in to run patch 0000's tests without gtest |
| `probes/ionotify_probe.c` | Day-1 checks of the kernel behavior the design assumes |
| `tools/idlehold.c` | Opens N idle clients and holds them, for the idle-client metrics |
| `bench/` | `run_vm_tests.sh` (on-target checks) and `run_ab.sh` (select vs ionotify benchmark) |
| `build/` | QNX toolchain names and `qnx.mk` for the test programs |
| `scripts/` | Fetch, patch, build and the host gate |
| `docs/` | Research, design, plan, runbook, probes, video, form, PR texts, codelab |
| `evidence/` | Logs and captures from the VM (filled in the Windows phase) |

Upstream source is never committed. It is fetched by URL, checked against a
pinned sha256, and patched in a work dir (`/tmp/valkey-qnx-work` by
default; it must not contain spaces).

## Use

- **QNX version:** QNX SDP 8.0 (QNX OS 8.0).
- **Target:** QNX 8.0 x86_64 guest in VMware (no hardware). aarch64le
  cross-builds with `QNX_ARCH=aarch64le` but has not been run.
- **Toolchain:** `qcc -Vgcc_ntox86_64` from SDP 8.0, on a Linux host
  (WSL2 works). The host gate needs only `cc`, `c++`, `make` and `curl`;
  Tcl is needed only to run upstream's test suite against the target.

```sh
make test                      # host gate on macOS or Linux
. ~/qnx800/qnxsdp-env.sh       # then, on a machine with QNX SDP 8.0:
make qnx                       # Valkey for QNX x86_64
make qnx-baseline              # stock select() builds, for comparison
make qnx-tests                 # probe, ae tests and idlehold for QNX
make bundle                    # one tarball to copy to the target
```

On the target, `./run_vm_tests.sh` runs the on-target checks and
`./run_ab.sh` the benchmark. The full sequence, with expected output and
fallbacks, is in [docs/windows-runbook.md](docs/windows-runbook.md).

## Upstream

Valkey: https://github.com/valkey-io/valkey (BSD 3-Clause), tag `9.2.1`,
commit `d1a551720f5feb1a2ff5b9a7b5e22520ae77eeef`. The planned pull
requests are in [docs/upstream-pr.md](docs/upstream-pr.md).

## License

BSD 3-Clause, the same as Valkey. See [LICENSE](LICENSE).
