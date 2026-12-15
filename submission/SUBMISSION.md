# Submission: Valkey for QNX (YouTube and Devpost)

Copy each field into the Devpost form as is. Every number here comes from `evidence/` and was measured on one
QNX 8.0 x86_64 guest under QEMU/KVM (inside WSL2 on Windows 11), not on hardware. Deadline: 2026-12-15,
2:00 PM ET.

Everything to upload is in this folder, `/Users/arvind/Documents/Hackathons/QNX Global Hackathon 2026/valkey-qnx/submission`.

| File | Where it goes |
|---|---|
| `valkey-qnx-demo.mp4` | YouTube video (my voice, no burned captions, 2:44.4). Not in git, only on the MacBook Pro |
| `valkey-qnx-demo.srt` | YouTube captions |
| `youtube-thumbnail.png` | YouTube thumbnail (1280x720) |
| `devpost-thumbnail.png` | Devpost thumbnail (1500x1000) |
| `gallery-01.png` to `gallery-05.png` | Devpost image gallery, in that order |

## Before you submit

- [ ] The video is on YouTube as **Public**, with its captions and thumbnail (Part 1).
- [ ] Its URL is pasted under "Demo video URL" in Part 2 and into the Devpost form.
- [ ] The Devpost thumbnail and the 5 gallery images are uploaded.

# Part 1: YouTube

**Title** (100 characters max)

```
Valkey for QNX: an ionotify event loop that holds thousands of clients on QNX 8.0
```

**Description**

```
Valkey, the open-source in-memory database, doesn't start on QNX 8.0 out of the box, because QNX has no epoll, so Valkey falls back to select(), which on QNX can watch only 256 sockets. I ported it with a new event loop built on QNX's ionotify() and pulses, where sockets share the 256 events a process may register in groups, and a pulse wakes only the group that has work.

Most of the video is one real screen recording made on QNX 8.0 in a QEMU/KVM virtual machine (inside WSL2 on Windows 11), not on device hardware. In it the stock build exits at start-up, the select() build stops at 127 clients, and the patched server starts with its default settings and holds 3000 idle clients (3,001 with the counter's own connection) while it keeps answering. A client then reaches it over MsgSend with no TCP, and the new loop races select() on the same guest. The numbers after the recording are the published ratios over repeated runs, 9.5 to 10.6 times the requests with one active client among 3000 idle ones and 0.65 to 0.77 with 500 busy clients, and Valkey's own test suite, which passes 3276 tests with 0 failures.

0:00 Stock Valkey fails to start
0:12 The select() wall at 127 clients
0:32 What is specific to QNX
0:49 Past the wall: 3000 idle clients
1:10 It still answers
1:25 A second way in with MsgSend
1:37 The race against select()
1:55 The published numbers
2:11 Valkey's test suite on QNX
2:28 What is in the entry

Code, patches, logs behind every number and a codelab: https://github.com/ArvindVivek/valkey-qnx

Built for the QNX Global Hackathon.
```

**Tags**

```
QNX, QNX 8.0, Valkey, Redis, ionotify, event loop, porting, open source, embedded, real-time operating system, C, QEMU
```

**Settings**

- Thumbnail: `youtube-thumbnail.png`
- Made for kids: No
- Category: Science & Technology
- Captions: Subtitles > Add language > English > Upload file > "With timing" > `valkey-qnx-demo.srt`
- Visibility: Public (Devpost rejects unlisted and private videos)

To rebuild the same film, run `npm --prefix video ci` and then `npm --prefix video run render`, and copy
`video/out/valkey-qnx-demo-draft-nosubs.mp4` and `video/out/valkey-qnx-demo-draft.srt` here under the names above.

# Part 2: Devpost

## 1. Project overview

**Project name** (60 characters max)

Valkey for QNX

**Elevator pitch** (200 characters max)

The open-source Valkey database ported to QNX 8.0, with a new event loop built on QNX's ionotify and pulses, so it starts and holds thousands of clients where the select() fallback stops at 256.

**Thumbnail** (3:2, 5 MB max)

`devpost-thumbnail.png` (1500x1000)

## 2. Project details

**About the project**

```markdown
## Inspiration
I wanted to port something people actually run in production, and Valkey (the open-source in-memory database that grew out of Redis) looked like a good test because its whole design rests on one event loop watching thousands of sockets at once. When I first built it for QNX 8.0 it didn't even start, since QNX has no epoll or kqueue, so Valkey falls back to `select()`, and on QNX `select()` can watch only 256 file descriptors. With the default `maxclients 10000` the server asks for far more slots than that and exits at startup with "Failed creating the event loop", and the only way to get it running was to cap it at 127 clients.

That felt like the kind of gap a port should close properly, with a loop built on what QNX itself offers, which is why the heart of this entry is a new event loop rather than a bigger `FD_SETSIZE`.

## What it does
Valkey for QNX is three patches against Valkey 9.2.1 that make it build for QNX 8.0 and add a new event-loop backend, `src/ae_qnx.c`. It's built on `ionotify()`, the QNX call that asks the server behind a file descriptor (for sockets that's `io-sock`, QNX's network stack) to tell you when it becomes ready, and on pulses, which are tiny fixed-size kernel messages delivered to a channel your process sleeps on. With the patches the server starts with its default settings, reports `multiplexing_api:qnx`, and on my QNX 8.0 guest it held 4700 idle clients while still answering, which is where the guest's own socket table runs out (stock `select()` stops at 127).

Everything else QNX needed is in patch 0001, which covers a QNX branch in Valkey's Makefile, an 8 MB main-thread stack, an exact formatter for `long double` text, and a handful of libc differences I only found by running on the target. The repo also has a qnx-ports recipe that builds x86_64 and aarch64le, a small Valkey module that answers commands over `MsgSend()` (QNX's native message passing) instead of TCP, and a codelab that teaches the epoll to ionotify port step by step.

I took the work upstream too. QNX support is open as valkey-io/valkey#5724 with the proposal in issue #5722, a listpack bug I found on QNX is a separate fix in #5725, the recipe is open as qnx-ports/build-files#356 and the codelab as qnx/codelabs#98. My seven unit tests for Valkey's file events went up as #5723, which a maintainer closed unmerged on 2026-12-07 as a matter of project policy ("given the volume of PRs, we aren't accepting new test fixes unless they are regressions"), not because of a problem in the code, so those tests still ship in this repo as `patches/0000-ae-file-event-unit-tests.patch` and pass 7 of 7 on QNX.

## How I built it
There was no QNX hardware, so everything ran on a QNX 8.0 x86_64 guest I built with the SDP's `mkqnximage` and ran under QEMU with KVM inside WSL2 on Windows 11 (nested under Hyper-V, 2 vCPUs, 4 GB of RAM). I wrote the backend first against a small host model of the QNX calls it makes (`tests/qnxsim/`), so the host gate could exercise the logic before I had a target, then cross-built it with `qcc -Vgcc_ntox86_64` from SDP 8.0 and ran it on the guest, where it passed on the real kernel without a change. Before settling the design I wrote a probe program, `probes/ionotify_probe.c`, that checks every kernel behavior the loop relies on, and it recorded 30 observations, three of which differed from what the docs had led me to expect.

The design comes from one hard limit: a QNX process can register only 256 events (`RLIMIT_SIGEVENT_NP`), so one event per socket was never an option. Sockets share 223 bucket events instead, with quiet sockets in a quarter of the buckets and busy ones in the rest, and when a pulse says which bucket woke, the loop asks only that bucket's armed sockets again with one `ionotify(_NOTIFY_ACTION_POLLARM)` each, which both reports what's ready and re-arms the rest in the same kernel message. Each bucket event is registered with `MsgRegisterEvent()` against a socket the loop keeps open, so nothing needs `_NTO_REGEVENT_ALLOW_ANY_SERVER`, which the QNX docs advise against. The check-after-pulse idea came from qnx-async-rust, an ionotify selector for mio and tokio, and I credit it in the README. The repo only holds patches against the pinned 9.2.1 tag (checked by sha256), never upstream source.

## Challenges I ran into
My first version checked each pulsed bucket with `poll()`, and it turned out that `poll()` cancels `ionotify()` arms, so every polled socket had to be armed again. With busy and idle clients sharing buckets that came to 5.3 arm calls and 5.3 polled sockets per event, and rewriting the loop around one message per socket with separate busy and quiet buckets brought it down to 2.5 calls per event.

The guest hanging under load with two virtual CPUs scared me most, because I first assumed it was my loop. I captured it in the debugger and reproduced it four times with the stock `select()` server and then with no Valkey code at all, and it turned out to be a deadlock inside `io-sock` that goes away with `sysctl net.inet.tcp.per_cpu_timers=0`, which the test and benchmark scripts now set.

Valkey's own test suite then found two things my tests never did. QNX's main thread has a 512 KB stack while Valkey's LZF compressor keeps a 512 KB table on it, so saving any compressible value killed the server, and QNX's `printf("%.17Lf")` is only right to about 21 digits, which broke five commands that return a `long double`. I fixed the second one with `ld2stringFixed17()`, which prints the same text in exact integer arithmetic and matches glibc on 3,000,000 values.

## Accomplishments that I'm proud of
Valkey's own Tcl test suite, run from a Linux host against the server on QNX, passes 3276 tests with 0 failures, against 3278 on Linux (the two extra tests only run with jemalloc, and the QNX build uses libc's allocator). The first QNX run had nine failures and none was in the event loop: five were the `long double` printing, and four came from the test client and the server being on two machines, which the run now handles with a clock sync and a small proxy for two `valkey-cli` calls. On top of that the backend passes 40 of 40 in a conformance suite I wrote for every ae backend, upstream's whole unit-test binary on QNX shows the same 16 failures as unpatched Valkey on Linux, and the same patches apply unchanged to Valkey's `unstable` branch and pass the on-target checks there too.

I'm also proud that the benchmark is honest about where the port loses. Against `select()` rebuilt for 4096 sockets on the same guest (five repetitions, order flipped each time, only ratios published), the port serves 9.52 to 10.60 times the requests with one active client among 3000 idle ones, at 0.11 to 0.12 of the p99 latency. With 500 busy clients on top of those 3000 idle ones it reaches only 0.65 to 0.77 of the throughput, and I measured why instead of hiding it: one `ionotify()` costs about 7 microseconds because it's a message to `io-sock`, which is 21 to 22 times what `select()` spends per socket.

## What I learned
On QNX a pulse is only a hint, because it tells you which bucket woke but never which socket or whether that socket is still ready, so the only safe move is to ask the socket again, and that's also what made the single-message check and re-arm possible. I also learned how much a microkernel changes the cost model, since every `ionotify()` is real message passing to `io-sock`, so the design that wins by a factor of ten with thousands of idle clients pays for it when hundreds are busy, and the only way to find that line was to measure it on the target.

Writing a tiny probe for each assumption before building on it saved me more than once. `probes/` has one program per QNX surprise (the fork mutex, the main-thread stack, `IOV_MAX`, `long double`), and each one turned a mysterious crash into a one-line fix in patch 0001.

## What's next for Valkey for QNX
The first thing is getting QNX support merged upstream, because a port only helps people once it ships in the project they already use. #5724 offers to split or rework the change however the maintainers prefer, and the qnx-ports recipe in #356 already adds a workflow that builds Valkey 9.2.1 on their SDP 8.0 runner, so once both land, QNX users could install Valkey from qnx-ports and every upstream change would get a QNX build check for free. The seven file-event tests stay in this repo as patch 0000, and I'd offer them again if they ever catch a regression on one of the backends.

Once that is done I want to run the aarch64le build on real hardware such as a Raspberry Pi 4, since today it is cross-compiled through the recipe but has never run, and the cars and devices QNX targets are mostly Arm. I also plan to go back to the one corner where the port is slower than `select()`. The design notes already name the fix (a registered event per busy socket), which the 256-event cap rules out today, so I want to measure whether a larger budget on newer QNX releases, or fewer re-arm messages per ready socket, closes that gap. Later on I could grow the `MsgSend()` module into a small client library, since local QNX processes could then talk to Valkey with no TCP stack in the way, and with one client it already serves 10.4 and 11.0 times the SET and GET requests of TCP loopback.
```

**Built with** (25 tags max)

c, c++, qnx, qnx-sdp-8.0, qnx-os-8.0, qcc, ionotify, qnx-pulses, msgsend, io-sock, valkey, tcl, googletest, qemu, kvm, wsl2, mkqnximage, make, bash, remotion, typescript

**"Try it out" links**

- Source (public): https://github.com/ArvindVivek/valkey-qnx
- Upstream pull request, QNX 8.0 support: https://github.com/valkey-io/valkey/pull/5724
- Upstream proposal issue: https://github.com/valkey-io/valkey/issues/5722
- Upstream listpack fix found on QNX: https://github.com/valkey-io/valkey/pull/5725
- qnx-ports recipe: https://github.com/qnx-ports/build-files/pull/356
- Codelab, "From epoll to ionotify: port a Linux event loop to QNX 8.0": https://github.com/qnx/codelabs/pull/98

**Image gallery** (upload in this order)

1. `gallery-01.png`: Valkey's `select()` build on the QNX guest, capped at 127 clients, holds 127 and answers the next connection with "ERR max number of clients reached"; one dot per connected client.
2. `gallery-02.png`: the same server built with the new loop holds 3,000 idle clients, and the live count settles at `connected_clients:3001` with the counter's own connection.
3. `gallery-03.png`: on the QNX guest's terminal, with 3,000 clients held, the server still answers `ping`, `set` and `get`, and `pidin` shows its main thread in the RECEIVE state, asleep until a pulse arrives.
4. `gallery-04.png`: the published ratios against `select()` (9.52 to 10.60 times with one active client among 3000 idle ones, 0.65 to 0.77 with 500 active) and the 21 times cost of one `ionotify()` call against one `select()` check.
5. `gallery-05.png`: Valkey's own test suite against the server on QNX, 3,276 passed and 0 failed, up from a first run with 3,267 passed and 9 failed, with the event-loop tests at 40/40 and file events at 7/7.

**Demo video URL**

[paste the YouTube URL after upload; it must be Public]

## 3. Additional info (judges only)

**Submitter Type:** Individual

**Submitter Country of Residence:** United States

**Organization name:** (leave blank)

**Is your project new, or did it exist before November 2, 2026?**

New

**If it existed before November 2, 2026, explain what you changed during the hackathon**

New. Valkey itself is the upstream open-source project (https://github.com/valkey-io/valkey, BSD 3-Clause), and this repo holds the port I wrote during the submission period: the first commit is on 2026-11-28 ("Add README, BSD-3 license and ignore rules"), and the repo is a new repository, not a fork. It contains only my patches against the pinned Valkey 9.2.1 tag, the new backend, tests, probes, build files and evidence; upstream source is fetched by URL and checked by sha256, never committed.

**Category**

Open-Source Contribution & Ports

**Public repo URL**

https://github.com/ArvindVivek/valkey-qnx

**Build and run instructions (QNX version, target, toolchain)**

```
QNX version: QNX SDP 8.0 (QNX OS 8.0).
Target:      QNX 8.0 x86_64 guest under QEMU with KVM, inside WSL2 on Windows 11, built with
             the SDP's mkqnximage (4 GB of RAM, a 600 MB /data partition). No hardware.
             aarch64le cross-builds (QNX_ARCH=aarch64le and the qnx-ports recipe) but was not run.
Toolchain:   qcc -Vgcc_ntox86_64 (gcc 12.2) and q++ -Vgcc_ntox86_64_cxx from the Linux-host
             QNX SDP 8.0 (in WSL2). The host gate needs only cc, c++, make and curl.

# host gate (Linux or macOS)
make test

# QNX build, on a machine with QNX SDP 8.0
. ~/qnx800/qnxsdp-env.sh
make qnx              # Valkey 9.2.1 for QNX x86_64, patched
make qnx-baseline     # stock select() builds, for comparison
make qnx-tests        # probe, ae tests, idlehold and the clock tools for QNX
make bundle           # one tarball to copy to the target

# on the target
cd /data && tar -xzf valkey-qnx-vm.tgz && cd qnx-x86_64
sysctl net.inet.tcp.per_cpu_timers=0              # after every boot (io-sock deadlock workaround)
./valkey-server --save '' &
./valkey-cli info server | grep multiplexing_api  # multiplexing_api:qnx
./run_vm_tests.sh                                 # every on-target check, about 3 minutes
./run_ab.sh                                       # the benchmark against select()
```

Full section: https://github.com/ArvindVivek/valkey-qnx#use (and the complete sequence in `docs/windows-runbook.md`).

**Explain how your project meets the main technology requirement**

The whole project runs on QNX OS 8.0 and is built with QNX SDP 8.0's `qcc`, and its core is a new Valkey event-loop backend written against QNX's own kernel and resource-manager APIs.

- `ionotify()` with `_NOTIFY_ACTION_POLLARM` asks `io-sock` to report when a socket is ready, and the same call both checks and re-arms each socket of a pulsed bucket (`src/ae_qnx.c`, `aeQnxCheck()`).
- `ChannelCreate()` and `ConnectAttach()` make the private channel the loop sleeps on, and `MsgRegisterEvent()` registers the 223 bucket events against sockets the loop keeps open, within the 256-event `RLIMIT_SIGEVENT_NP` cap (`src/ae_qnx.c`, `aeApiCreate()` and `aeQnxLink()` for Valkey's high-priority loop).
- `MsgReceivePulse()` with `TimerTimeout()` is the wait itself, a pulse per woken bucket with a monotonic timeout (`src/ae_qnx.c`, `aeQnxReceive()`).
- `MsgSend()` is a second way into the server, a Valkey module that answers SET and GET with no TCP stack, at 10.4 and 11.0 times the requests of `valkey-benchmark` over TCP loopback (`modules/qnxmsg/qnxmsg.c`, `evidence/vm/m5/`).
- The build is QNX-specific: a QNX branch in Valkey's Makefile and the QNX libc fixes are in `patches/0001-qnx-build-support.patch`, the backend is `patches/0002-ae-qnx-backend.patch`, the toolchain names are in `build/qnx-toolchain.env`, and `qnx-ports/valkey/` is the qnx-ports recipe for x86_64 and aarch64le.
- The kernel behavior the design relies on was checked on QNX 8.0 by `probes/ionotify_probe.c` (30 observations, `evidence/vm/probe.txt`), and the per-call cost by `probes/notify_cost.c` (`evidence/vm/notify-cost.txt`).

Evidence from the QNX guest: `evidence/vm/smoke.txt` (`multiplexing_api:qnx`, `maxclients:10000`), `evidence/vm/client-limit.txt` (4700 idle clients held), `evidence/vm/t4-default.log` (stock Valkey failing), `evidence/vm/conformance.txt` (40 of 40), `evidence/vm/gtest.txt` (7 of 7), `evidence/vm/t1-qnx.txt` (3276 passed, 0 failed), `evidence/vm/summary.txt` (13 on-target checks) and `evidence/vm/ab/ratios.csv`. The demo video is one recording made on the QNX guest, with overlays (the times are scene starts in the final video; the scenes are the paragraphs of `docs/voiceover-script.md`): at 0:00 stock Valkey fails to start, at 0:12 the `select()` build stops at 127 clients, at 0:49 the patched server passes that wall and holds 3,000 idle clients, at 1:10 it still answers while its main thread waits in a message receive, at 1:25 a client reaches it over `MsgSend`, at 1:37 it races `select()` in that recording, at 1:55 come the published ratios and the cost of one `ionotify()` call, at 2:11 Valkey's test suite results, and at 2:28 a closing summary of what the entry holds.

**Upstream project URL**

https://github.com/valkey-io/valkey

**Pull request URL**

https://github.com/valkey-io/valkey/pull/5724

**Codelab link**

https://github.com/qnx/codelabs/pull/98

**How likely are you to use QNX again?**

Very likely

**How much did this hackathon help you develop new skills?**

A lot

**Which AI tools did you use?** (the form's AI-tools question)

I used Claude Code throughout, for planning the port, writing and reviewing the C code and tests, drafting the docs, the codelab and the upstream PR texts, and building the demo video, which is a Remotion program. Nothing it wrote went in on trust, because every claim in the repo is backed by a run on the QNX guest whose log is in `evidence/`, and the upstream PRs also went through Valkey's review bots, whose findings I fixed. The project itself has no AI feature.

**Eligibility**

- [x] I am at or above the age of majority in my country of residence.
- [x] I reside in an eligible jurisdiction.
- [x] I am not an employee or agent of BlackBerry/QNX, Devpost or their affiliates.

## 4. Submit

- [x] I have read and agree to the Official Rules and Devpost Terms.
