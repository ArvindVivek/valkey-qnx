# Upstream pull requests

Three submissions, planned for **about 2026-12-02**. The owner opens all of
them from their own GitHub account; nothing here is posted automatically.
Paste each link into the "Link" line once it exists.

Rules checked in research.md section 8:

- **valkey-io/valkey**: PRs target `unstable`. Every commit needs a
  `Signed-off-by:` line (`git commit -s`). C code is
  checked with clang-format-18 (`.clang-format` in the repo). A "large
  feature" needs an issue and a maintainer's acknowledgment before the PR.
  The DCO asks for a real or preferred name, not a pseudonym.
  AI-assisted code is allowed; say so in the PR.
- **qnx-ports/build-files**: every commit needs a DCO sign-off. Recipes
  follow the `ports/<name>/` layout (modeled on `ports/libuv`). QNX now
  also takes self-hosted packages as APKBUILD files in qnx-ports/aports.

Before opening any of them:

```sh
git clone https://github.com/valkey-io/valkey && git -C valkey checkout unstable
git -C valkey apply --check /path/to/valkey-qnx/patches/0000-ae-file-event-unit-tests.patch
clang-format-18 --dry-run --Werror valkey/src/ae_qnx.c     # PR 2 only
```

The patches are made against 9.2.1. If they do not apply to `unstable`,
rebase them there (the files they touch rarely change).

---

## PR 1: valkey-io/valkey, unit tests for the file-event API

**Branch:** `ae-file-event-tests` from `unstable`. **Contents:** patch 0000
only (`src/unit/test_ae_file_events.cpp`). Small, useful on every platform,
no QNX code. It goes first so it can be reviewed on its own.

**Title:** `Add unit tests for ae file events`

**Body:**

> The ae event loop has four backends (`ae_epoll.c`, `ae_kqueue.c`,
> `ae_evport.c`, `ae_select.c`), but no unit tests pin the file-event
> contract all of them must keep. This adds
> `src/unit/test_ae_file_events.cpp` with eight backend-neutral checks:
>
> - an idle socket does not fire;
> - a readable socket fires on every loop pass until it is drained
>   (level-triggered);
> - after `aeDeleteFileEvent`, new data does not fire;
> - a writable socket fires at once for `AE_WRITABLE`;
> - a peer close wakes the reader;
> - closing a pipe's write end wakes the reader;
> - 300 socket pairs with one active: only the active one fires;
> - `aeResizeSetSize` keeps registered events working.
>
> The tests use only the public `ae.h` API and run with whichever backend
> the build picks. Tested on macOS (kqueue) and Linux (epoll).
>
> I wrote these while adding a backend for another platform (issue
> `#<PR 2 issue>`), and they caught real mistakes there. AI tools helped
> write the tests; I reviewed and ran every one.

**Checks before opening:** `make -C src valkey-unit-gtests` (target at
`src/Makefile:866` in 9.2.1) and
`./src/unit/valkey-unit-gtests --gtest_filter='AeFileEventsTest.*'` on
Linux and macOS; clang-format on the file. The Mac gate so far ran the
file only on the gtest_lite stand-in (8/8 kqueue); the real-gtest run and
the Linux (epoll) run still have to happen. Do both on the Mac before
2026-12-02 (upstream finds GoogleTest through `pkg-config gtest gmock`,
`src/unit/Makefile:109`, so `brew install googletest` first; Linux in any
container), or open PR 1 as a draft until WSL runs it in task 16.

**Link:** (pending)

---

## PR 2: valkey-io/valkey, QNX 8.0 support (issue first)

QNX support is a new platform plus a new backend, which counts as a large
feature, so this starts as an **issue**. The PR follows only after a
maintainer replies.

### Issue

**Title:** `Proposal: build and run on QNX 8.0 (ionotify event-loop backend)`

**Body:**

> QNX is a real-time OS used in cars, medical devices and industrial
> systems. Valkey 9.2.1 builds for QNX 8.0 with a small Makefile change,
> but it does not start: QNX has no epoll or kqueue, so `ae.c` falls back to
> `ae_select.c`, and QNX's `FD_SETSIZE` is 256. With the default
> `maxclients` the event loop is sized past that, and `aeApiCreate` in
> `ae_select.c` returns NULL ("Failed creating the event loop"). The
> server only starts with `maxclients 127` or lower.
>
> I have a working port and would like to know if you want it upstream,
> and in what shape. It has two parts:
>
> 1. **Build support** (about 50 lines): a `uname_S=QNX` branch in
>    `src/Makefile` (`-D_QNX_SOURCE`, `-lsocket`), and `pipe2` and
>    thread-name detection in `config.h`. `accept4` stays off, so `anet.c`
>    uses its existing `accept()` plus `fcntl()` path.
> 2. **`src/ae_qnx.c`**, a backend built on QNX's `ionotify()`, which arms
>    an fd once and has the kernel send a pulse to a channel when it
>    becomes ready. QNX caps registered events at 256 per process, so fds
>    share events in buckets; a pulse marks a bucket, and one zero-timeout
>    `poll()` over that bucket's fds gives the exact readiness. Each
>    bucket event is registered against a socket the loop keeps open, so
>    it does not need `_NTO_REGEVENT_ALLOW_ANY_SERVER`. It keeps the
>    level-triggered contract the other backends keep.
>
> Results on a QNX 8.0 x86_64 VMware guest (every number below comes from
> that guest): `<M1: idle clients held>`; the Tcl suite in external-server
> mode passes `<ok>` of `<total>` (Linux: `<ok>`); against select()
> rebuilt for 4096 fds on the same guest, as ratios only:
> `<ratio summary>` (`<link to evidence/ab/ratios.csv>`).
>
> The bucket-plus-poll idea comes from qnx-async-rust
> (https://github.com/PsychoPunkSage/qnx-async-rust), which did this for
> Rust's mio; credit to its author.
>
> Questions for maintainers: is a platform with no CI runner acceptable
> (I can provide a cross-build job, but tests need a QNX target)? Would
> you prefer the backend under a build flag at first?

**Link:** (pending)

### PR (after the maintainer replies)

**Branch:** `qnx-support` from `unstable`. **Commits:** two, each signed
off: patch 0001 (`Add QNX build support`) and patch 0002
(`Add ionotify event-loop backend for QNX`). Body: the issue text,
shortened, plus "Closes #<issue>" and the full test numbers. Note in the
body that AI tools helped write the code and that every line was reviewed
and tested by the author.

**Checks before opening:** Linux and macOS builds unchanged
(`make` and `make test` on both), clang-format-18 on `src/ae_qnx.c`, the
cross-build log for QNX, and PR 1 merged or linked.

**Link:** (pending)

---

## PR 3: qnx-ports/build-files, a `ports/valkey` recipe

**Branch:** `valkey` from `main` of a fork of qnx-ports/build-files.
Every commit signed off (DCO). One commit: `ports/valkey: add Valkey 9.2.1`.

Files, following `ports/libuv`:

```
ports/valkey/README.md
ports/valkey/Makefile            # copy of ports/libuv/Makefile (not yet read)
ports/valkey/common.mk
ports/valkey/nto-x86_64-o/Makefile     # include ../common.mk
ports/valkey/nto-aarch64-le/Makefile   # include ../common.mk
.github/workflows/valkey.yml     # copy of the libuv workflow, renamed
```

`common.mk` (a sketch, not run: the structure follows libuv's, which sets
`QCONFIG`, includes `qmacros.mk` and `qtargets.mk`, and overrides `all`
with `ALL_DEPENDENCIES = libuv_all`; but the variable that holds the QNX compiler and the
install prefix must be copied from `ports/libuv/common.mk` and checked
against the build that worked, in task 31; libuv installs to
`PREFIX=/usr/local`):

```make
ifndef QCONFIG
QCONFIG=qconfig.mk
endif
include $(QCONFIG)

NAME = valkey
QNX_PROJECT_ROOT ?= $(PRODUCT_ROOT)/../../valkey
ALL_DEPENDENCIES = valkey_all
.PHONY: valkey_all install check clean

include $(MKFILES_ROOT)/qmacros.mk
include $(MKFILES_ROOT)/qtargets.mk

valkey_all:
	$(MAKE) -C $(QNX_PROJECT_ROOT) uname_S=QNX CC="$(QNX_CC)" \
		MALLOC=libc BUILD_TLS=no \
		CFLAGS="-D_QNX_SOURCE" LDFLAGS="-lsocket"

install: valkey_all
	$(MAKE) -C $(QNX_PROJECT_ROOT) install PREFIX=$(INSTALL_ROOT_$(OS))/$(CPUVARDIR)/usr
```

**README.md** says: clone the source next to build-files (the qnx-ports
convention), apply the patches from this repo until PR 2 is merged
upstream, then `make -C build-files/ports/valkey install -j4` from a Linux
host with `qnxsdp-env.sh` sourced. It also tells users to run Valkey with
the default `maxclients` and lists the Tcl results.

**Body:**

> Adds a recipe for Valkey 9.2.1, the open-source in-memory database. Stock
> Valkey does not start on QNX 8.0 (select() is limited to 256 fds), so the
> recipe applies patches that add an ionotify event-loop backend; they are
> proposed upstream at valkey-io/valkey#<PR 2>. Built and tested on a QNX
> 8.0 x86_64 VM: `<results>`. aarch64le cross-builds but is untested
> (no hardware).
>
> There is no qnx-ports/valkey fork yet; the recipe expects the source at
> `../valkey`, like the other ports. Happy to move it to an APKBUILD in
> qnx-ports/aports instead if you prefer.

**Link:** (pending)
