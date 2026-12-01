# Voiceover script

The words for the video, written to be spoken by the owner in his own
voice. About 420 words, which is about 2:48 at 150 words a minute, a
natural speaking pace; the scene times below are worked out from the
word counts and end under the three-minute limit. The pictures for each
scene are in [video-script.md](video-script.md).

Every number spoken here is in `evidence/`; the table at the end says
where. The ratios in scene 5 are development numbers. If the
quiet-machine run (windows-runbook.md section 6) changes them, change
the two spoken ratios to match before recording.

## Scene 1: the problem (0:00 to 0:24)

You probably know the feeling of being handed a new platform and asked
to get your usual tools running on it, only to watch the first program
you try refuse to start. That is what happened when I tried to run
Valkey, the open-source in-memory database, on QNX, the real-time
operating system inside a lot of cars and medical devices.

## Scene 2: live on QNX, the failure (0:24 to 0:52)

This is a real QNX 8.0 system. Valkey needed a patch before it would
even compile here, and when I start it, it gives up because it
cannot create its event loop. QNX has no epoll, so Valkey
falls back to select, and on QNX select can only watch 256 descriptors.
The server only comes up if I cap it at 127 clients, and with 128 it
fails again.

## Scene 3: what is specific to QNX (0:52 to 1:22)

So I wrote Valkey a new event loop that works the way QNX itself likes
to work. Every socket is armed with a QNX call named ionotify, and when
data arrives the kernel sends a small message called a pulse to a
channel where the server is sleeping. A process is only allowed 256 of
those registrations, so sockets share them in groups, and after each
pulse one quick poll tells the loop which socket is ready.

## Scene 4: the result (1:22 to 2:02)

Here is the same server with that loop. It reports that its event loop
is called qnx, and it keeps answering while three thousand idle clients
hold their connections open. I then ran Valkey's own test suite against
it, and 3,260 tests pass while nine fail. Five of those come from the
way QNX prints very long decimal numbers, and the other four only fail
because my test client and the QNX system are separate machines. The
real system also surprised me with a main stack of only 512 kilobytes,
which crashed the server the first time it saved.

## Scene 5: the numbers (2:02 to 2:37)

I also measured it against select rebuilt for about four thousand
sockets, and I want to be straight about the result, which comes from a
QEMU guest on a busy machine and will be measured again. When one client
is active among three thousand idle ones, the new loop serves about nine
times as many requests. When five hundred clients are busy on top of
those idle ones, it manages only about six tenths of what select does,
and that is the next thing I want to fix.

## Scene 6: close (2:37 to 2:48)

Everything is in the repository, including the patches, the logs behind
every number, and a codelab on porting an event loop to QNX yourself.
Thanks for watching.

## Where each spoken number comes from

| Spoken | File |
|---|---|
| "cannot create its event loop" | `evidence/vm/t4-default.log`; clip 1 |
| "needed a patch before it would even compile" | `patches/README.md` (patch 0001: the first `qcc` build failed) |
| 256 descriptors; 256 registrations | `evidence/vm/probe.txt`, P8 |
| 127 clients starts, 128 fails | `evidence/vm/summary.txt`, `t4-127.log`, `t4-128.log`; clip 1 |
| "its event loop is called qnx" | `evidence/vm/smoke.txt`; clip 2 |
| three thousand idle clients | `evidence/vm/m1.txt` (3000 and 3900 both held); clip 2 |
| 3,260 pass, nine fail | `evidence/vm/t1-qnx.txt`; clip 4 |
| five from printing long decimals | `evidence/vm/longdouble.txt` |
| four from two machines | `evidence/vm/clock-offset.txt`, and the two `Dumping an RDB` errors in `t1-qnx.txt` |
| 512 kilobytes | `evidence/vm/port-probes-fork-stack.txt` (504 KB fits, 512 KB does not) |
| select rebuilt for about four thousand sockets | `bench/run_ab.sh` (`FD_SETSIZE=4096`), `evidence/vm/ab/meta.txt` |
| about nine times | `evidence/vm/ab/ratios.csv`: 3000 idle, 1 active: 9.15 to 9.92 |
| about six tenths | `evidence/vm/ab/ratios.csv`: 3000 idle, 500 active: 0.57 to 0.65 |

## Notes for the recording

- Speak the scenes as one piece; each one starts by picking up the last
  sentence of the one before, so there is no need to pause between them.
- Say "three thousand two hundred and sixty" in full.
- Not said, on purpose: any absolute speed, any claim to be first, any
  pull request (none is open), and the MsgSend module, which was cut.
