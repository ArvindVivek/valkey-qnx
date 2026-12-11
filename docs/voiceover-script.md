# Voiceover script

The words for the video "Past the wall", written in a formal, explanatory register for a single speaker.
409 words in ten paragraphs, one per scene, which is about 2:53 at 142 words a minute; the scene times below
are worked out from the word counts and end under the three-minute limit. The pictures for each scene are in
[video-script.md](video-script.md).

Six of the ten scenes show one continuous screen recording on the QNX 8.0 guest (`video/footage/take.mp4`), and
the numbers spoken over them are the numbers printed in that recording. The other four are drawn from
`evidence/`; their ratios are from the quiet-machine run of 2026-12-01 (one guest, idle PC, QNX 8.0 x86_64
under QEMU 10.2.1 with KVM inside WSL2; `scripts/quiet-ab.sh`, windows-runbook.md section 6). The table at the
end says where every spoken number comes from.

## Recording note

Record the whole script as one file, `video/voiceover.mp3`, and pause about 2 seconds between paragraphs. Each
paragraph under "The script" is one scene of the video, so one paragraph is read straight through without a
long pause inside it. The build finds the gaps, cuts the paragraphs, times the scenes and the subtitles to the
voice, fits the recording to each scene, and checks the length: see `video/README.md`, "Record and rebuild on
the Mac".

## The script

### Scene 1: the stock build (0:00 to 0:14)

> Valkey is an in-memory database that many services depend on. On QNX 8.0 the stock build exits at
> start-up, because it cannot create its event loop.

### Scene 2: the select wall (0:14 to 0:35)

> QNX has no epoll and no kqueue, so Valkey falls back to select, which watches at most 256
> descriptors here. Capped at 127 clients the server starts. Three hundred idle clients then try to
> connect: it holds 127, and the next connection fails. The counter on the right is refused as well.

### Scene 3: what is specific to QNX (0:35 to 0:51)

> The new backend arms each connection with ionotify, and the kernel sends a pulse to a channel when
> data arrives. A process may register 256 such events, so connections share them in buckets, and a
> pulse asks about one bucket only.

### Scene 4: past the wall (0:51 to 1:15)

> The same server, built with the new backend, starts with its default settings and reports the qnx
> event loop and a limit of ten thousand clients. Three thousand idle connections then open one after
> another. The count passes 127 without a pause and settles at 3,001, which includes the counter's own
> connection.

### Scene 5: it still answers (1:15 to 1:33)

> The server still answers at once. Its main thread waits in a QNX message receive and wakes only when
> a pulse arrives, then asks about the bucket that pulsed. The event-loop conformance suite passes all
> forty of its tests on QNX.

### Scene 6: a second way in (1:33 to 1:48)

> A module adds a second way in. A client on the same device sends a command with MsgSend and reads
> the reply, with no socket and no TCP. The key it sets is the key a network client reads.

### Scene 7: the race, this run (1:48 to 2:10)

> Finally the new loop runs back to back against select, rebuilt for four thousand sockets, on the
> same guest. With one active client among three thousand idle ones it serves about eleven times the
> requests in this run. With five hundred busy clients it is slower, and that row is shown too.

### Scene 8: the published numbers (2:10 to 2:25)

> Over repeated runs the medians are 9.5 to 10.6 times with one active client, and 0.65 to 0.77 with
> five hundred. The slow corner has a measured cause: one ionotify call costs about twenty-one select
> checks.

### Scene 9: Valkey's test suite (2:25 to 2:40)

> Valkey's own test suite ran against the server on QNX. The first run had nine failures: five
> from decimal printing in the C library, since fixed, and four from the test set-up. Now 3,276 tests
> pass and none fail.

### Scene 10: close (2:40 to 2:53)

> The entry holds three patches, a recipe for the QNX ports collection and a codelab. Every number was
> measured on QNX 8.0 in a QEMU virtual machine, not on device hardware.

## Where each spoken number comes from

| Spoken | Source |
|---|---|
| "exits at start-up, because it cannot create its event loop" | the take (pane A, mark `fail`); `evidence/vm/t4-default.log` |
| 256 descriptors | `evidence/vm/probe.txt`, P8 (`FD_SETSIZE` 256) |
| capped at 127 clients it starts; holds 127, the next connection fails | the take (`./idlehold 127.0.0.1 6390 300 5`: "connection 128 failed", "held 127"); `evidence/vm/summary.txt` (T4), `t4-127.log`, `t4-128.log` |
| three hundred idle clients | the take (the `idlehold` command line) |
| 256 events a process may register | `evidence/vm/probe.txt`, P8 (`RLIMIT_SIGEVENT_NP` soft 256, hard 256) |
| the qnx event loop; ten thousand clients | the take (`multiplexing_api:qnx`, `config get maxclients` 10000) |
| three thousand idle connections; settles at 3,001 | the take (`idlehold ... 3000 90`, pane C `connected_clients:3001`, "held 3000"); `evidence/vm/m1.txt` |
| waits in a QNX message receive | the take (`pidin`: state `RECEIVE`) |
| all forty of its tests | the take (`ae_conformance`: "40/40 passed"); `evidence/vm/conformance.txt` |
| MsgSend, no socket and no TCP; the same key | the take (`qnxmsg-cli` PING, SET, then `valkey-cli get`); `modules/qnxmsg` |
| four thousand sockets | `bench/run_ab.sh` (`valkey-server-sel4096`, `FD_SETSIZE=4096`) |
| about eleven times, in this run | the take (`ab/ratios.csv`, row 3000,1,16,GET: 10.85; SET 11.30) |
| slower with five hundred busy clients | the take (row 3000,500,16,GET: 0.71; SET 0.63) |
| 9.5 to 10.6 times; 0.65 to 0.77 | `evidence/vm/ab/ratios.csv` (3000 idle, 1 active: 9.52 to 10.60; 500 active: 0.65 to 0.77) |
| about twenty-one times | `evidence/vm/notify-cost.txt`: `ionotify()` 7,075 to 7,283 ns against 338 ns for `select()` per fd |
| nine failures: five from decimal printing, four from the set-up | `git show 82a0d42:evidence/vm/t1-qnx.txt` ("3267 passed, 9 failed"); `evidence/vm/longdouble.txt`, `ld_fixed17.txt`; `clock-offset.txt`, `clock-sync.txt` |
| 3,276 tests pass and none fail | `evidence/vm/t1-qnx.txt` ("3276 passed, 0 failed") |
| three patches; a recipe; a codelab | `patches/` (0000 to 0002), `qnx-ports/`, `docs/codelab/` |

## Notes for the recording

- Read each scene straight through, and pause about 2 seconds between scenes, because the build cuts the recording at
  those gaps.
- Say "3,276" as "three thousand two hundred and seventy-six", "3,001" as "three thousand and one", "9.5" as
  "nine point five", "0.65 to 0.77" as "nought point six five to nought point seven seven", "QEMU" as "kee-mew".
- "In this run" in scene 7 is deliberate: the recorded race is one run of the benchmark, and scene 8 gives the
  medians over repeated runs. A re-recorded take may print a slightly different ratio; scene 7 then says the
  whole number nearest the take's winning row.
- Keep the register formal and in the third person. Not said, on purpose: any absolute speed, any claim to be
  first, and the upstream pull requests (open and linked in the README and on Devpost; a review in progress is not
  a result).
