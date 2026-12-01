# valkey

[Valkey](https://github.com/valkey-io/valkey) 9.2.1, the open-source
in-memory key-value database, for QNX 8.0.

Valkey does not build for QNX as it is, and with its `select()` event
loop it only starts when capped at 127 clients (QNX's `FD_SETSIZE` is
256). The three patches in `patches/` add QNX build support and an event
loop built on `ionotify()` and pulses. They come from
https://github.com/ArvindVivek/valkey-qnx, which also holds the tests and
the measurements, and they are meant to go upstream; once they are merged
there, this directory needs no patches.

## Build

Like the other ports, the recipe expects the upstream source next to
`build-files`. It never changes that checkout: each variant copies it
into its own `build/` directory and applies the patches to the copy.

```bash
# on a Linux host, or in the qnx-ports Docker container
mkdir -p ~/qnx_workspace && cd ~/qnx_workspace
git clone https://github.com/qnx-ports/build-files.git
git clone --depth 1 --branch 9.2.1 https://github.com/valkey-io/valkey.git

source ~/qnx800/qnxsdp-env.sh
make -C build-files/ports/valkey install -j4
```

This installs `valkey-server`, `valkey-cli` and `valkey-benchmark` to
`$QNX_TARGET/<cpu>/usr/local/bin` for x86_64 and aarch64le. To install
somewhere else:

```bash
make -C build-files/ports/valkey install -j4 \
    INSTALL_ROOT_nto=/path/to/staging USE_INSTALL_ROOT=true
```

jemalloc and TLS are left out (`MALLOC=libc`, `BUILD_TLS=no`).

## Run

Copy the three binaries to the target and start the server:

```bash
./valkey-server --save '' &
./valkey-cli info server | grep multiplexing_api      # multiplexing_api:qnx
```

Notes for QNX:

- io-sock sizes `kern.ipc.maxsockets` from the RAM (9456 on a 4 GB guest)
  and it cannot be raised at run time. That is the practical client limit
  on a small target, not the event loop.
- `accept4()` is not used; Valkey falls back to `accept()` and `fcntl()`.

## Status

- x86_64: built with this recipe and run on a QNX 8.0 guest under
  QEMU/KVM. The upstream Tcl test suite was run against the same sources
  built by the valkey-qnx repo; see its README for the counts.
- aarch64le: builds with this recipe. The aarch64le build is cross-compiled and
  was not run.
