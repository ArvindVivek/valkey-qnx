# Research

Checked on 2026-11-28 against the Valkey 9.2.1 source and the QNX 8.0
documentation. Each claim says whether it was read in source or docs
(**verified**) or reasoned from them (**inferred**). Items marked
**probe** are settled only on the VM (see [day1-probes.md](day1-probes.md)).

## 1. The pinned upstream

| | |
|---|---|
| Project | Valkey, https://github.com/valkey-io/valkey (BSD 3-Clause) |
| Tag | `9.2.1`, marked Latest, published 2026-11-26 |
| Commit | `d1a551720f5feb1a2ff5b9a7b5e22520ae77eeef` |
| Tarball | https://github.com/valkey-io/valkey/archive/refs/tags/9.2.1.tar.gz |
| sha256 | `fec5d34ac6f5c7f35cddcaae368734d8a789f1af2f7c29853e790f093d848d71` |

9.2.1 also brings forkless saves (`forkless-infrastructure-enabled yes`,
`forkless-policy prefer-forkless`), which matters for QNX `fork()` limits
(section 4).

## 2. Why stock Valkey cannot start on QNX (verified in source)

Line numbers are in the 9.2.1 tree.

1. `src/ae.c` picks a backend at compile time: evport, epoll, kqueue, else
   `ae_select.c`. QNX defines none of `HAVE_EVPORT`, `HAVE_EPOLL`,
   `HAVE_KQUEUE`, so it gets `select()`.
2. `src/server.c:3162` creates the loop with
   `aeCreateEventLoop(server.maxclients + CONFIG_FDSET_INCR)` and
   `src/server.c:3164` logs "Failed creating the event loop" and exits if
   that returns NULL.
3. `src/server.h:241`: `CONFIG_FDSET_INCR` is `CONFIG_MIN_RESERVED_FDS + 96`,
   and `src/server.h:175` sets `CONFIG_MIN_RESERVED_FDS` to 32, so the
   increment is 128.
4. `src/config.c:3633`: `maxclients` defaults to 10000.
   `adjustOpenFilesLimit()` (`src/server.c:2720`) lowers it to fit
   `RLIMIT_NOFILE`. QNX's default open-file limit is 1000 (**probe P8**),
   so `maxclients` becomes 1000 - 32 = 968 and the set size 1096.
   (Measured 2026-11-30: a server started as root raises the limit itself
   and keeps `maxclients 10000`, set size 10128; `evidence/vm/smoke.txt`.)
5. `src/ae_select.c:44`: `aeApiCreate()` returns NULL when
   `setsize >= FD_SETSIZE`; `src/ae_select.c:57` refuses a resize the same
   way. `FD_SETSIZE` on QNX is 256
   (https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/s/select.html).

**Result:** with the default config the event loop is never created and the
server exits at startup. It starts only with `maxclients 127` or less
(127 + 128 = 255), or when rebuilt with a larger `-DFD_SETSIZE`. This is
test T4 on the VM (**probe**: we have not watched it fail yet).

## 3. What QNX offers instead (verified in docs)

- `ionotify()` asks the resource manager behind an fd (io-sock for sockets)
  to deliver a `sigevent` once an input, output or out-of-band condition
  holds. `_NOTIFY_ACTION_POLLARM` returns the conditions already true and
  arms nothing for them. An arm fires once.
  https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/i/ionotify.html
- The sigevent should be a pulse: a small, non-blocking message queued on a
  channel. Identical pending pulses may be merged.
  https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.sys_arch/topic/ipc_Pulses.html
- Since 7.1, events must be registered with `MsgRegisterEvent()` before a
  server may deliver them. `coid` names "the only server permitted to send
  the event"; `_NTO_REGEVENT_ALLOW_ANY_SERVER` lifts that (the docs
  discourage it). Errors: `EAGAIN` when the limit is reached, `EINVAL` for a
  bad coid or an event already registered, `ENOMEM`.
  https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/m/msgregisterevent.html
- `RLIMIT_SIGEVENT_NP` caps registered events per process: "The default is
  256; this is also the hard limit." Raising a hard limit needs the
  `PROCMGR_AID_RLIMIT` ability.
  https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/p/prlimit.html
- How resource managers handle notify requests:
  https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.resmgr/topic/messages_HANDLING_ionotify.html
- io-sock architecture (the network stack is a resource manager):
  https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.io_sock/topic/overview_Architecture_iosock.html

**Inferred design pressure:** one registered event per fd, the obvious
design, stops at about 224 connections once a reserve is kept. Valkey
needs 1096 slots by default. So fds must share events. See
[design.md](design.md).

## 4. Other portability blockers

Ranked by how likely each is to cost a day.

| # | Blocker | Status | Plan |
|---|---|---|---|
| 1 | No epoll/kqueue; `select()` capped at 256 | verified | `ae_qnx.c` (patch 0002) |
| 2 | 256 registered events per process | verified (docs) | buckets, `fd % nbuckets` |
| 3 | Hang-ups not reported by ionotify; pipes give no POLLHUP on writer close | from qnx-async-rust, **probe P3/P5**; on QNX 8.0 `ionotify()` itself reports a closed peer as input (`probes/ionotify_semantics.c`) | v1: zero-timeout `poll()` of pulsed fds; v2: `ionotify(POLLARM)` of each armed fd of the pulsed bucket; optional sweep |
| 4 | `fork()` for BGSAVE and AOF rewrite: QNX documents limits on `fork()` in multithreaded processes (https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/f/fork.html); whether Valkey's background threads trip them is **probe D4** | behavior unverified | 9.2.1 forkless saves; AOF rewrite still forks, documented |
| 5 | `accept4()`: no QNX 8.0 doc page found (the `a/accept.html` URL 404s) | **unverified** | patch 0001 enables it; if D1 fails to link, drop `__QNX__` from that test |
| 6 | Build: jemalloc does not support QNX | inferred | `MALLOC=libc` |
| 7 | Build: upstream Makefile breaks on paths with spaces (Lua module link by absolute path) | verified on macOS | work dir `/tmp/valkey-qnx-work` |
| 8 | Sockets in `libsocket`, not libc | verified (qnx-ports libuv `common.mk`) | `-lsocket` in patch 0001 |
| 9 | Thread names: QNX has `pthread_setname_np(pthread_t, const char *)` | verified (docs) | patch 0001 |
| 10 | Tcl test suite needs `tclsh` on the VM | **probe D5** | run the suite from the host in external-server mode |

## 5. Prior work and credit

- **qnx-async-rust** (https://github.com/PsychoPunkSage/qnx-async-rust,
  created 2026-11-24, no LICENSE file): an ionotify selector for mio and
  tokio. Upstream items: mio issue #1902, mio PRs #2053 and #2056, libc PR
  #5783. What this port takes from it, as ideas only (no code is copied,
  since the repo has no license):
  - ionotify was thought unable to report hang-ups or errors, so one zero-timeout `poll()`
    runs over only the fds that just pulsed, before they are armed again (on QNX 8.0
    `ionotify(POLLARM)` itself returns a closed peer as input, so backend v2 uses that one call for both);
  - QNX `poll()` cancels the notifications armed on the fds it checks;
  - `POLLARM` arms nothing if a requested condition already holds;
  - QNX pipes give no `POLLHUP` when the writer closes;
  - `ionotify()` rejects `_NOTIFY_COND_EXTEN` with `EINVAL`.

  Its design uses one registered event per fd and tells users to raise the
  limit past about 250 connections, which needs root. Its benchmark
  (QEMU, 4 vCPUs, medians of 3 runs, one active connection):

  | Open connections | Selector | Req/s | p99 |
  |---|---|---|---|
  | 10 | poll | 18.4k | 74 µs |
  | 1000 | poll | 1.1k | 3693 µs |
  | 10 | ionotify | 21.9k | 68 µs |
  | 1000 | ionotify | 21.7k | 69 µs |

  Its table measures one busy connection among idle ones. We report busy
  numbers (many active clients, M4) next to idle ones (M2), because a
  backend that wins on idle fds can still lose when every fd is hot.

  **What is different here:** a C event loop inside a database server, a
  fixed 256-event budget shared by buckets with no root needed, lazy
  re-arming batched per loop iteration, and upstream tests that run on every
  platform. We make no claim to be the first ionotify event loop.

- Redis history: Redis accepted a 16-line Haiku port (#7435) and a full
  `ae_evport.c` backend for illumos. A new `ae_*.c` file is a known shape
  for this codebase.

## 6. Whitespace re-check (2026-11-28, all zero)

| Query | Results |
|---|---|
| `gh search repos "valkey qnx"` | 0 |
| `gh search repos "redis qnx"` | 0 |
| `gh search repos "hiredis qnx"` | 0 |
| `gh search repos "keydb qnx"` | 0 |
| `gh search issues "qnx" --repo valkey-io/valkey` | 0 |
| `gh search issues "qnx" --repo redis/redis` | 0 |
| `gh search code "__QNX__" --repo valkey-io/valkey` | 0 |
| `gh search repos --owner qnx-ports valkey` / `redis` | 0 / 0 |
| `gh search prs "qnx"` / `"ionotify"` in valkey-io/valkey | 0 / 1 false positive (#906, log fd) |

qnx-ports/build-files has about 190 ports and none is valkey, redis or keydb
(it has `epoll`, `libev`, `libevent`, `libuv`, `lua`, `libzmq`,
`mosquitto`). thegoodengineers/qnx-porter has no valkey or redis path.
Devpost searches found no Valkey or Redis on QNX project; the QNX gallery
page returned HTTP 403, so the gallery itself is unverified.

## 7. Why it matters (analyst estimates, not facts)

Teams already use the Redis pattern (a shared in-memory store with pub/sub)
on vehicles, robots and gateways running Linux. Nobody has publicly asked
for Valkey on QNX; the case is that QNX systems lack this building block.

| Source | Market | Estimate |
|---|---|---|
| Mordor Intelligence | In-memory data grid | USD 4.53B (2025) to 10.92B (2030) |
| Global Industry Analysts | In-memory data grid | USD 3.6B (2024) to 6.9B (2030) |
| Fortune Business Insights | In-memory database | USD 8.14B (2025) to 28.72B (2034) |
| MarketsandMarkets | Automotive software | USD 19.0B (2023) to 32.3B (2030) |
| Mordor Intelligence | Edge computing | USD 227.8B (2025) to 424.15B (2030) |

QNX runs in "more than 275 million vehicles", confirmed by Counterpoint
Research (QNX press release, 2025-12-16,
https://www.newswire.com/news/qnx-embedded-technology-now-powering-more-than-275-million-vehicles-on-the-road).

## 8. Upstream contribution rules (verified)

- Valkey: PRs target `unstable`; every commit needs `Signed-off-by`
  (DCO, real or preferred name, no pseudonyms); clang-format-18 in CI; a
  "large feature" needs an issue and maintainer acknowledgment first. A new
  platform backend probably counts, so PR 2 starts as an issue
  ([upstream-pr.md](upstream-pr.md)). AI tooling is allowed; "you own the
  quality of the code that you submit."
- qnx-ports/build-files: no CONTRIBUTING.md; DCO sign-off is required per
  the QNX OSS contribution codelab. Recipes live in `ports/<name>/` with
  `Makefile`, `common.mk`, one `nto-<arch>/Makefile` per target that
  includes `../common.mk`, and a `.github/workflows/<name>.yml` CI file
  (modeled on `ports/libuv`). Sources are cloned next to build-files, not
  vendored.
- qnx/codelabs: Markdown in `markdown/<id>/<id>.md` with the metadata
  header from `markdown/markdown-template.md`; each step is `## Heading`
  with `Duration: M:SS` under it.
