# Voiceover script

The words for the video, written to be spoken by the owner in his own
voice. 415 words, which is about 2:46 at 150 words a minute, a
natural speaking pace; the scene times below are worked out from the
word counts and end under the three-minute limit. The pictures for each
scene are in [video-script.md](video-script.md).

Every number spoken here is in `evidence/`; the table at the end says
where. The ratios in scene 5 are from the quiet-machine run of 2026-12-01 (one guest, idle PC, QNX 8.0 x86_64 under QEMU 10.2.1 with KVM inside WSL2;
`scripts/quiet-ab.sh`, windows-runbook.md section 6).

## Scene 1: the problem (0:00 to 0:21)

You know that sinking feeling when you carry a favorite tool to a new platform and the very first program you try refuses to start? That is what happened when I tried to run Valkey, the open-source in-memory database, on QNX, the real-time operating system inside so many cars and medical devices.

## Scene 2: live on QNX, the failure (0:21 to 0:49)

This is a real QNX 8.0 system. Valkey needed a patch before it would even compile here, and when I start it, it gives up because it cannot create its event loop. QNX has no epoll, so Valkey falls back to select, and on QNX select can only watch 256 descriptors. The server only comes up if I cap it at 127 clients, and with 128 it fails.

## Scene 3: what is specific to QNX (0:49 to 1:19)

So I wrote Valkey a new event loop that works the way QNX likes to work. Every socket is armed with a QNX call named ionotify, and when data arrives, the kernel sends a message called a pulse to a channel where the server is sleeping. A process may only register 256 of those, so sockets share them in groups, and after each pulse the loop asks just the sockets in that group whether they are ready.

## Scene 4: the result (1:19 to 1:53)

Here is the same server with that loop. It reports that its event loop is called qnx, and it keeps answering while three thousand idle clients hold their connections open. Then I ran Valkey's own test suite against it. The first run failed nine tests, and none of them was in the event loop: five were QNX printing long decimal numbers wrong, which I fixed, and four came from my test client and the QNX system being two separate machines. Now all three thousand two hundred and sixty-nine tests pass.

## Scene 5: the numbers (1:53 to 2:34)

I measured it against select, rebuilt for about four thousand sockets, and I want to be straight about the result, which comes from a QEMU guest on an otherwise idle PC, not from device hardware. When one client is active among three thousand idle ones, the new loop serves about ten times the requests. When five hundred clients are busy on top of those idle ones, it manages only about seven tenths of what select does. I measured why: every ionotify call is a message to the network stack, and it costs about twenty-one times what select spends on one socket.

## Scene 6: close (2:34 to 2:45)

Everything is in the repository, including the patches, the logs behind every number, and a codelab on porting an event loop to QNX yourself. Thanks for watching.

## Where each spoken number comes from

| Spoken | File |
|---|---|
| "cannot create its event loop" | `evidence/vm/t4-default.log`; clip 1 |
| "needed a patch before it would even compile" | `patches/README.md` (patch 0001: the first `qcc` build failed) |
| 256 descriptors; 256 registrations | `evidence/vm/probe.txt`, P8 |
| 127 clients starts, 128 fails | `evidence/vm/summary.txt`, `t4-127.log`, `t4-128.log`; clip 1 |
| "its event loop is called qnx" | `evidence/vm/smoke.txt`; clip 2 |
| three thousand idle clients | `evidence/vm/m1.txt` (3000 and 3900 both held), `client-limit.txt` (4700); clip 2 |
| nine failed in the first run | `git show 82a0d42:evidence/vm/t1-qnx.txt` (3260 ok, 9 err), the table of the nine in the README |
| five from printing long decimals, fixed | `evidence/vm/longdouble.txt`, `tests/ld_fixed17_test.c` (T5 in `summary.txt`) |
| four from two machines | `evidence/vm/clock-offset.txt`, `clock-sync.txt` and `scripts/tcl-cli-proxy.sh` |
| 3,269 pass | `evidence/vm/t1-qnx.txt` (3269 ok, 0 err); clip 4 |
| select rebuilt for about four thousand sockets | `bench/run_ab.sh` (`FD_SETSIZE=4096`), `evidence/vm/ab/meta.txt` |
| about ten times | `evidence/vm/ab/ratios.csv`: 3000 idle, 1 active: 9.52 to 10.60 |
| about seven tenths | `evidence/vm/ab/ratios.csv`: 3000 idle, 500 active: 0.65 to 0.77 |
| twenty-one times | `evidence/vm/notify-cost.txt`: `ionotify()` 7,075 to 7,283 ns against 338 ns for `select()` per fd (21 to 22 times) |

## Notes for the recording

- Speak the scenes as one piece; each one starts by picking up the last
  sentence of the one before, so there is no need to pause between them.
- Say "three thousand two hundred and sixty-nine" in full.
- Not said, on purpose: any absolute speed, any claim to be first, any
  pull request (none is open), and the MsgSend module, which is a
  separate story.
