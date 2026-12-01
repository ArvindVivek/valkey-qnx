# Windows runbook

The Windows session should be "build, run, capture evidence" and nothing
else. Everything below was dry-run on the Mac except the steps marked
**(first time on QNX)**. Task numbers refer to [build-plan.md](build-plan.md).

Times are estimates. Budget two evenings: day 1 for tasks 15-22, day 2 for
23-27.

## 0. What you need

- Windows 11 with WSL2 (Ubuntu 22.04 or 24.04) and VMware Workstation.
- A myQNX account with a QNX SDP 8.0 license (the free non-commercial one
  is enough), installed through QNX Software Center **inside WSL**. The
  qnx-ports recipes say "QNX ports are only supported from a Linux host
  operating system", and all of our scripts are bash. Either WSL2 with
  the Linux-host SDP or the Windows-host SDP with Git Bash should work:
  the build needs only POSIX `sh`, `make`, `curl` and the SDP's `qcc`.
  This runbook uses WSL2, the portfolio's shared setup; Git Bash is the
  fallback. Tried on 2026-11-30 without an SDP: Git for Windows has no
  `make` and no C compiler, so only the fetch, the patch check and the
  script parse run there (3 passed, 19 failed, every failure "cc: command
  not found"; `evidence/host/`). The Git Bash route therefore needs
  `make` from somewhere else, and the host gate needs WSL either way.
- A QNX 8.0 x86_64 VMware guest. The SDP ships `mkqnximage` to build one;
  check `mkqnximage --help` for the exact options (we have not run it).
  Make sure the image has ssh, a writable `/tmp` or `/data` with about
  200 MB free, and networking that WSL can reach.
- In WSL: `sudo apt install build-essential git tcl curl`. For the
  upstream checks of PR 1 and PR 2 also `pkg-config libgtest-dev
  libgmock-dev clang-format-18` (upstream's unit Makefile finds GoogleTest
  through `pkg-config`). Tried on 2026-11-30 on Ubuntu 26.04 with gcc 15.2.
- Windows checkouts: `.gitattributes` keeps every file LF. Without it, Git
  for Windows checks the scripts and patches out with CRLF and the gate
  stops at step 2.

## 1. Host side, in WSL (task 16)

All paths must be free of spaces (upstream's Lua link breaks on them).

```sh
git clone <this repo> ~/valkey-qnx          # or copy it in from the Mac
source ~/qnx800/qnxsdp-env.sh               # path from Software Center
qcc -V 2>&1 | grep gcc_ntox86_64            # toolchain is there
make -C ~/valkey-qnx test                   # host gate, epoll this time
```

Expect `== summary: 21 passed, 0 failed` (seen in WSL on 2026-11-30,
before the SDP was installed; `evidence/host/summary.txt`). On Linux the
native backend line reads `backend: epoll`.

## 2. Cross-build (tasks 17-19) **(first time on QNX)**

```sh
make -C ~/valkey-qnx qnx                    # D1: Valkey with ae_qnx.c
make -C ~/valkey-qnx qnx-baseline           # T4 and SEL baselines
make -C ~/valkey-qnx qnx-tests              # probe, tests, idlehold
make -C ~/valkey-qnx bundle                 # one tarball for the VM
file /tmp/valkey-qnx-work/out/qnx-x86_64/valkey-server
```

If something fails, the log is in `/tmp/valkey-qnx-work/qnx-build.log`
(or `qnx-base-select.log`, `qnx-base-sel4096.log`). Known fallbacks:

| Symptom | Fix |
|---|---|
| `...-ar: not found` | `build/qnx-toolchain.env` tries the triple names, then the `nto*` names; if neither exists, `ls $QNX_HOST/usr/bin/*ar` and `export QNX_AR=... QNX_RANLIB=...` (set values win) |
| warnings as errors in `ae_qnx_tu.o` | fix in `src/ae_qnx.c`, regenerate patch 0002, rerun `make test` |
| jemalloc errors | check `MALLOC=libc` reached the sub-make (it is set in `fetch-and-build.sh`) |

## 3. Onto the VM (task 20)

```sh
VM=192.168.x.y                              # from ifconfig on the VM
scp /tmp/valkey-qnx-work/valkey-qnx-vm.tgz root@$VM:/tmp/
ssh root@$VM 'cd /tmp && tar -xzf valkey-qnx-vm.tgz && ls qnx-x86_64'
```

## 4. Day-0 checks and the on-target suite (tasks 21-22) **(first time on QNX)**

```sh
ssh root@$VM 'cd /tmp/qnx-x86_64 && ./run_vm_tests.sh'
```

This runs D3 (probe), T3, T2, T4, the patched server smoke test, M1 and
D4, and writes `evidence/summary.txt`. It takes about 3 minutes. Then fill
in the "VM" column of the decisions table in
[day1-probes.md](day1-probes.md) from `evidence/probe.txt` (P0-P11) and
act on it **before** running the benchmarks: a wrong kernel assumption
changes the code, and the code must be final before the numbers are. The
two choices to make that evening: buckets or `maxclients 200` (P6, P11d),
and the default build or `-DAE_QNX_ANY_SERVER=1` (P11a-c).

If the probe changes `src/ae_qnx.c`: edit on the host, regenerate patch
0002, `make test`, `make qnx qnx-tests bundle`, copy again, rerun.

**The `maxclients 200` fallback, counted.** Run this the same evening,
whatever P6 and P11d say, so the number is on file if the fallback is
needed:

```sh
ssh root@$VM 'cd /tmp/qnx-x86_64 && ./count_fds.sh'
```

It starts the patched server with `maxclients 200`, reads the fd of the
first client from `CLIENT LIST` (descriptors are handed out lowest-first,
so that number is how many descriptors the idle server holds itself),
then holds 199 idle clients and reads the highest client fd. It prints
`PASS fds: ...` if that fd is below the 223 buckets, and otherwise how far
to lower `maxclients`. Output: `evidence/fds.txt`. If `aeApiCreate` kept
fewer than 223 buckets (P8), pass the real count: `NBUCKETS=n
./count_fds.sh`. The script was dry-run on Linux against the host build
(13 own descriptors there, highest fd 212); the QNX numbers will differ,
because `ae_qnx.c` adds two anchors. It also appends `pidin -p PID fds`
when `pidin` exists; that option has not been run by us, and the result
does not depend on it.

## 5. Upstream Tcl suite (task 23) **(first time on QNX)**

On the VM, start the patched server the way upstream's external-mode CI
does (`.github/workflows/external.yml` in the 9.2.1 tree):

```sh
ssh root@$VM 'cd /tmp/qnx-x86_64 && ./valkey-server --port 6379 --save "" \
  --protected-mode no --daemonize yes --logfile /tmp/t1-server.log \
  --enable-protected-configs yes --enable-debug-command yes --enable-module-command yes'
```

From WSL, in the unpatched host tree the gate already built:

```sh
cd /tmp/valkey-qnx-work/pristine
./runtest --host $VM --port 6379 --verbose --tags -slow | tee ~/t1-qnx.txt
```

Then the same run against a Linux server in WSL, for the baseline count:

```sh
./src/valkey-server --port 6380 --save "" --daemonize yes --logfile /tmp/t1-linux.log \
  --enable-protected-configs yes --enable-debug-command yes --enable-module-command yes
./runtest --host 127.0.0.1 --port 6380 --verbose --tags -slow | tee ~/t1-linux.txt
```

Count both, and keep this terminal for the video:

```sh
count() { sed 's/\x1b\[[0-9;]*m//g' "$2" | grep -c "^\[$1\]"; }
for f in ~/t1-linux.txt ~/t1-qnx.txt; do
  printf '%s  ok=%s err=%s skip=%s\n' "$f" "$(count ok "$f")" \
    "$(count err "$f")" "$(count skip "$f")"
done
```

The `sed` strips the color codes: `runtest` writes `[ok]` with colors even
into a file, so a plain `grep -c '^\[ok\]'` counts 0 (seen in WSL on
2026-11-30).

Every `[err]` on QNX gets one line in the README: test name, cause, and
whether it is ours, QNX's or the test's. Shut the VM server down with
`./valkey-cli -p 6379 shutdown nosave` before the benchmarks.

## 6. Benchmarks (task 25)

```sh
ssh root@$VM 'cd /tmp/qnx-x86_64 && ./run_ab.sh'
```

Defaults: 5 repetitions x idle 0/100/1000/3000 x active 1/50/500 x
pipeline 1/16 x both backends. Expect about 30-40 minutes. Close
everything else on the PC; do not touch the VM while it runs. The client
(valkey-benchmark) runs on the same VM, which costs both backends alike;
say so when showing the ratios.

Output: `evidence/ab/ratios.csv` (QNX / SEL, the only file that is
published), plus `evidence/ab/runs.csv` and `evidence/ab/medians.csv`
(absolute numbers of QNX on a VMware guest: kept for our own checks,
never published or committed; `.gitignore` excludes them), and
`evidence/ab/meta.txt`.

## 7. Bring the evidence home (task 27)

```sh
mkdir -p ~/valkey-qnx/evidence              # evidence/vm must not exist yet
scp -r root@$VM:/tmp/qnx-x86_64/evidence ~/valkey-qnx/evidence/vm
cp ~/t1-qnx.txt ~/t1-linux.txt ~/valkey-qnx/evidence/vm/
```

Commit `evidence/` (text only; no binaries, no QNX images, no SDP files).

## 8. Video clips to record while you are here

Record each as its own clip; [video-script.md](video-script.md) says what
each must show.

1. T4: stock server exits with "Failed creating the event loop".
2. The patched server: `INFO server | grep multiplexing_api` shows `qnx`,
   then `idlehold` with 3000 clients and a `PING` that still answers.
3. T1 counts: the `ok/err/skip` loop output for Linux and QNX side by side.
4. The A/B ratios (`ratios.csv`): idle rows and busy rows in one table.

Capture only. Editing happens on the Mac (build-plan task 32).

## 9. Before you leave the Windows PC

- [ ] `evidence/vm/summary.txt` has no FAIL, or each FAIL is explained
- [ ] `evidence/vm/probe.txt` and the filled day1-probes table
- [ ] `evidence/vm/fds.txt` from `count_fds.sh`
- [ ] `t1-qnx.txt` and `t1-linux.txt`
- [ ] `evidence/vm/ab/ratios.csv` with 48 rows
- [ ] four video clips
- [ ] repo pushed or copied back (the owner decides where it is hosted)
