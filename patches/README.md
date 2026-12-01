# Patches against Valkey 9.2.1

Upstream is never copied into this repo. These three patches are the whole
change, applied in the order listed in `series` to the release tarball
(tag `9.2.1`, commit `d1a551720f5feb1a2ff5b9a7b5e22520ae77eeef`).

| Patch | Touches | Why | Upstream PR |
|---|---|---|---|
| `0000-ae-file-event-unit-tests.patch` | new `src/unit/test_ae_file_events.cpp` | Backend-neutral GoogleTest checks of the file-event contract (idle, level-triggered read, delete, write, peer close, pipe EOF, 300 fds with one active, resize). Useful on every platform, so it goes first and is sent upstream on its own. | PR 1 |
| `0001-qnx-build-support.patch` | 12 files under `src/`, 179 lines added, 4 removed | Everything Valkey needs to build and run on QNX with its own `select()` backend, and two fixes for QNX's libc (an exact `%.17Lf` and a `rand()` that starts at 0). The table below lists each change and what it fixes. `accept4` stays off on QNX: it has no library reference page, so `anet.c` uses its existing fallback, `accept()` then `fcntl()`. | PR 2 |
| `0002-ae-qnx-backend.patch` | new `src/ae_qnx.c` (712 lines), `src/ae.c`, `src/config.h` | The ionotify backend (version 2: no `poll()`, busy and quiet buckets, the high-priority event loop) and its selection in `ae.c`. `-DAE_QNX_ANY_SERVER=1` builds the fallback that registers events with `_NTO_REGEVENT_ALLOW_ANY_SERVER`. | PR 2 |

`src/ae_qnx.c` at the top of this repo is the readable copy of the file that
0002 adds. `make test` fails if the two differ.

## What patch 0001 changes, and why

Each row was found by building with `qcc` (gcc 12.2, SDP 8.0) or by running
on the QNX 8.0 guest on 2026-11-30. The first four are compile errors, the
rest are run-time failures or wrong results.

| File | Change | What happened without it |
|---|---|---|
| `Makefile` | `uname_S=QNX` branch: `-D_QNX_SOURCE`, `-lsocket`, `-Wl,-E`, `-Wl,-z,stack-size=8388608` | No sockets library; modules cannot see the server's symbols. The main thread gets 512 KB of stack, and `lzf_compress()` alone needs that for its hash table: a `SAVE` of any compressible value killed the server, and a BGSAVE child died with signal 32 (`probes/mainstack.c`) |
| `fmacros.h` | define `_QNX_SOURCE` instead of a bare `_XOPEN_SOURCE` | QNX's headers reject `_XOPEN_SOURCE` without a value |
| `config.h` | `pipe2`, thread names, `IOV_MAX` from `UIO_MAXIOV`, `MIN`/`MAX` | QNX defines no `IOV_MAX` (`writev` takes 1024 entries, `probes/iovmax.c`) and no `MIN`/`MAX` |
| `server.h`, `endianconv.h`, `pqsort.c`, `modules/lua/script_lua.c` | rename `malloc_stats`, undefine QNX's `bswap16/32/64` and `min` macros, `memset` for `bzero` | Name clashes with `<malloc.h>` and `<gulliver.h>`; `bzero` has no declaration |
| `util.c` | `getTimeZone()` uses `timezone` | `gettimeofday(NULL, &tz)` crashes on QNX: the server died at startup |
| `util.c` | `ld2stringFixed17()`: an exact `%.17Lf` for `long double`, in integer arithmetic, used for `LD_STR_HUMAN` on QNX (or with `-DLD2STRING_EXACT_FIXED`) | QNX libc's `printf("%.17Lf")` is only right to about 21 significant digits (it printed 9558322749.49999999999900000 for a value that is exactly ...49.5; 14294 of 20000 test vectors differed from glibc), so `INCRBYFLOAT`, `HINCRBYFLOAT` and `INCREX` returned wrong text: five Tcl tests failed. Checked against glibc on 3,000,000 values (0 differ) and, on the guest, on 20000 vectors made on Linux (0 differ): `tests/ld_fixed17_test.c`, `evidence/vm/longdouble.txt` |
| `listpack.c` | `lpNextRandom()` returns `NULL` when nothing remains | QNX `rand()` returns 0 right after `srand(0)`; the function then picked an element with none left and `ListpackTest.listpackLpNextRandomCC` failed (`evidence/vm/gtest/fix-listpack-proof.txt`) |
| `module.c`, `module.h`, `server.c` | `moduleReinitGILAfterFork()` in `daemonize()` | A mutex locked before `fork()` cannot be unlocked by the child (`EPERM`, `probes/forkmutex.c`), so `--daemonize yes` hung on the module lock |

## Regenerating a patch

Work in a throwaway git checkout of the release, never in this repo:

```sh
WORK=/tmp/valkey-qnx-work scripts/fetch-and-build.sh prepare
git -C /tmp/valkey-qnx-work/patched init -q
git -C /tmp/valkey-qnx-work/patched add -A
git -C /tmp/valkey-qnx-work/patched commit -qm patched
cp src/ae_qnx.c /tmp/valkey-qnx-work/patched/src/ae_qnx.c
git -C /tmp/valkey-qnx-work/patched diff --stat
```

Then rebuild the affected patch from a tree with only the earlier patches
applied (`git diff <base> -- <files> --output=patches/000N-....patch`), and
run `make test`.
