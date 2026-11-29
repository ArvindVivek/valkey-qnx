# Video script

The rules say the video "should be less than three (3) minutes. Judges are
not required to watch beyond three minutes", must show the project
"functioning on the device for which it was built", must be public on
YouTube, and must not include third-party trademarks or copyrighted music.
So: **target 2:45, hard stop 2:55**, no music, no other products' logos,
and every QNX result is real footage from the VM.

Clips 1-4 are recorded on the Windows PC (windows-runbook.md section 8);
the rest can be done on the Mac. Every number on screen comes from a file
in `evidence/`. Where the script says `<...>`, paste the real value from
that file and do not round it up. About 150 spoken words per minute:
each row's words fit its time slot when read at a normal pace.

| Time | Picture | Words |
|---|---|---|
| 0:00-0:10 | Title card: "Valkey on QNX 8.0", the repo URL | "This is Valkey 9.2.1, the open-source in-memory database, running on QNX 8.0 with a new event-loop backend built on ionotify." |
| 0:10-0:35 | **Clip 1.** On the VM: `./valkey-server-select --save ''` and the log line "Failed creating the event loop", then `--maxclients 127` starting | "Stock Valkey built for QNX falls back to select(), because QNX has no epoll. On QNX, select() stops at 256 file descriptors. Valkey asks for about a thousand, so it refuses to start. It only starts if you cap it at 127 clients." |
| 0:35-1:05 | `src/ae_qnx.c` next to the diagram from design.md section 3 | "The fix is a new backend. Each socket is armed with ionotify, and the kernel sends a pulse to our channel when it is ready. A process can only register 256 events, so sockets share them in groups. A pulse says which group; one zero-timeout poll() over that group says which sockets. That idea comes from qnx-async-rust; credit to its author." |
| 1:05-1:25 | **Clip 2.** `INFO server` showing `multiplexing_api:qnx`; `idlehold` holding 3000 clients; `PING` answering | "Patched Valkey on the same VM. The event loop reports 'qnx'. Three thousand idle clients connected, and it still answers at once. Stock select: 127." |
| 1:25-1:55 | **Clip 3.** WSL terminal: `ok/err/skip` counts for the Linux run and the QNX run | "We ran Valkey's own test suite from the host against the server on QNX, the way upstream tests external servers. Linux: `<ok>` passed. QNX: `<ok>` passed, `<err>` failed, each one explained in the README." |
| 1:55-2:30 | **Clip 4.** `evidence/ab/summary.csv` as a table: idle rows on top, busy rows below | "Against select() rebuilt for 4096 sockets, five runs each: with 3000 idle clients, p99 latency is `<...>` for select and `<...>` for ionotify. With 500 busy clients, throughput is `<...>` against `<...>`." Then say the true direction for the busy rows, in one sentence, whatever it is. |
| 2:30-2:45 | Title card: repo URL, the PR links, the codelab title | "Patches against a pinned upstream tag, tested on a Mac model and on QNX, going upstream to Valkey and qnx-ports, with a codelab: From epoll to ionotify." |

Spoken words: about 260 (counted from the table, including the stage
note in the Clip 4 row), which is under 2:00 of speech and leaves room to
let each clip play.

## Rules for the recording

- Terminal font at least 16 pt, so it reads at 720p.
- No claim of "first": qnx-async-rust used ionotify first.
- Do not name other database products; Valkey's own name is fine.
- Say "about" for any median, and keep `evidence/ab/summary.csv` visible
  while the numbers are spoken.
- If a clip fails on the day, cut its row; never narrate a result that is
  not on screen.
- If M5 (`modules/qnxmsg`) was cut, it is not mentioned.
