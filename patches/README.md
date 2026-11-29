# Patches against Valkey 9.2.1

Upstream is never copied into this repo. These three patches are the whole
change, applied in the order listed in `series` to the release tarball
(tag `9.2.1`, commit `d1a551720f5feb1a2ff5b9a7b5e22520ae77eeef`).

| Patch | Touches | Why | Upstream PR |
|---|---|---|---|
| `0000-ae-file-event-unit-tests.patch` | new `src/unit/test_ae_file_events.cpp` | Backend-neutral GoogleTest checks of the file-event contract (idle, level-triggered read, delete, write, peer close, pipe EOF, 300 fds with one active, resize). Useful on every platform, so it goes first and is sent upstream on its own. | PR 1 |
| `0001-qnx-build-support.patch` | `src/Makefile`, `src/config.h` | A `uname_S=QNX` branch (`-D_QNX_SOURCE`, `-lsocket`, `-Wl,-E`), `pipe2` detection, thread names via `pthread_setname_np`. `accept4` stays off on QNX: it has no library reference page, so `anet.c` uses its existing fallback, `accept()` then `fcntl()`. | PR 2 |
| `0002-ae-qnx-backend.patch` | new `src/ae_qnx.c`, `src/ae.c`, `src/config.h` | The ionotify backend and its selection in `ae.c`. `-DAE_QNX_ANY_SERVER=1` builds the fallback that registers events with `_NTO_REGEVENT_ALLOW_ANY_SERVER`. | PR 2 |

`src/ae_qnx.c` at the top of this repo is the readable copy of the file that
0002 adds. `make test` fails if the two differ.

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
