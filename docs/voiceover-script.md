# Voiceover script

The words for the video, written in a formal, explanatory register for a
single speaker. 417 words, which is about 2:50 at 145 words a minute, a
natural speaking pace; the scene times below are worked out from the
word counts and end under the three-minute limit. The pictures for each
scene are in [video-script.md](video-script.md).

Every number spoken here is in `evidence/`; the table at the end says
where. The ratios in scene 5 are from the quiet-machine run of 2026-12-01 (one guest, idle PC, QNX 8.0 x86_64 under QEMU 10.2.1 with KVM inside WSL2;
`scripts/quiet-ab.sh`, windows-runbook.md section 6).

## Recording note

Record the whole script as one file, `video/voiceover.mp3`, and pause about 2 seconds between paragraphs. Each
paragraph under "The script" is one scene of the video, so one paragraph is read straight through without a
long pause inside it. The build finds the gaps, cuts the paragraphs, times the scenes and the subtitles to the
voice, and checks the length: see `video/README.md`, "Record and rebuild on the Mac".

## The script

### Scene 1: the problem (0:00 to 0:26)

> A service that keeps thousands of client connections open is moved to a new platform, and
> the first test is simply to start it. This is the situation of Valkey, the open-source
> in-memory database, on QNX, the real-time operating system found in cars and medical
> devices. Valkey does not start there, and the reason lies in how a server waits for
> network activity.


### Scene 2: live on QNX, the failure (0:26 to 0:56)

> The recording that follows is from a QNX 8.0 system. Valkey needed a patch to compile, and once built it
> stops at startup because it cannot create its event loop, the part of a server that
> watches many sockets at once. QNX has no epoll, so Valkey falls back to select, and on QNX
> select can watch only 256 descriptors. The server therefore starts only when limited to
> 127 clients, and with 128 it fails.


### Scene 3: what is specific to QNX (0:56 to 1:26)

> The remedy is a new event loop designed for QNX. Every socket is armed with a QNX call
> named ionotify, and when data arrives, the kernel sends a small message, called a pulse,
> to a channel on which the server is waiting. A process may register only 256 of these, so
> sockets share them in groups, and after each pulse the loop asks only the sockets in that
> group whether they are ready.


### Scene 4: the result (1:26 to 2:03)

> With the new loop, the same server starts normally. It reports its event loop as qnx, and
> it keeps answering while three thousand idle clients hold their connections open. Valkey's
> own test suite was then run against it. The first run failed nine tests, none of them in
> the event loop. Five were caused by the C library's printing of long double values, which
> was corrected, and four arose because the test client and the QNX system were two separate
> machines. All three thousand two hundred and seventy-six tests now pass.


### Scene 5: the numbers (2:03 to 2:42)

> The new loop was then compared with select, rebuilt for about four thousand sockets. The
> results come from a QEMU guest on an otherwise idle PC, not from device hardware. With one
> client active among three thousand idle ones, the new loop serves about ten times the
> requests. With five hundred busy clients on top of the idle ones, it reaches only about
> seven tenths of what select achieves. The cause was measured: every ionotify call is a
> message to the network stack, and it costs about twenty-one times what select spends on
> one socket.


### Scene 6: close (2:42 to 2:50)

> The repository holds the patches, the logs behind every number, and a codelab on porting
> an event loop to QNX.


## Where each spoken number comes from

| Spoken | File |
|---|---|
| "cannot create its event loop" | `evidence/vm/t4-default.log`; clip 1 |
| "needed a patch before it would even compile" | `patches/README.md` (patch 0001: the first `qcc` build failed) |
| 256 descriptors; 256 registrations | `evidence/vm/probe.txt`, P8 |
| 127 clients starts, 128 fails | `evidence/vm/summary.txt`, `t4-127.log`, `t4-128.log`; clip 1 |
| "its event loop is called qnx" | `evidence/vm/smoke.txt`; clip 2 |
| three thousand idle clients | `evidence/vm/m1.txt` (3000 and 3900 both held), `client-limit.txt` (4700); clip 2 |
| nine failed in the first run | `git show 82a0d42:evidence/vm/t1-qnx.txt` (its summary line: 3267 passed, 9 failed), the table of the nine in the README |
| five from the C library's printing of long double values, fixed | `evidence/vm/longdouble.txt`, `tests/ld_fixed17_test.c` (T5 in `summary.txt`) |
| four from two machines | `evidence/vm/clock-offset.txt`, `clock-sync.txt` and `scripts/tcl-cli-proxy.sh` |
| 3,276 pass | `evidence/vm/t1-qnx.txt` (its summary line: 3276 passed, 0 failed); clip 4 |
| select rebuilt for about four thousand sockets | `bench/run_ab.sh` (`FD_SETSIZE=4096`), `evidence/vm/ab/meta.txt` |
| about ten times | `evidence/vm/ab/ratios.csv`: 3000 idle, 1 active: 9.52 to 10.60 |
| about seven tenths | `evidence/vm/ab/ratios.csv`: 3000 idle, 500 active: 0.65 to 0.77 |
| twenty-one times | `evidence/vm/notify-cost.txt`: `ionotify()` 7,075 to 7,283 ns against 338 ns for `select()` per fd (21 to 22 times) |

## Notes for the recording

- Read each scene straight through, and pause about 2 seconds between scenes, because the build cuts the recording at
  those gaps.
- Say "three thousand two hundred and seventy-six" in full.
- Keep the register formal and in the third person. Not said, on purpose: any absolute speed, any claim to be first, the
  upstream pull requests (they are open and linked in the README and on Devpost, but a review in progress is not a
  result), and the MsgSend module, which is a separate story.
