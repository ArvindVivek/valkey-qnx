# Video plan: "Past the wall"

The rules say the video "should be less than three (3) minutes. Judges are
not required to watch beyond three minutes", must show the project
"functioning on the device for which it was built", must be public on
YouTube, and must not include third-party trademarks or copyrighted music.
So: **target 2:53, hard stop 2:58**, no music, no other products' logos.

The words are in [voiceover-script.md](voiceover-script.md): ten paragraphs,
one per scene. This file says which picture goes with each scene. The video
is a program in [`../video/`](../video/README.md) (Remotion). Six scenes play
stretches of one continuous screen recording on the QNX 8.0 guest, with
camera moves, callouts and the dot gauge; four scenes are drawn from
`evidence/`.

## The capture

`video/take/demo.sh` records one take, `video/footage/take.mp4` (2880x1620,
30 fps, 171 s), on the Windows PC that runs the guest: three guest shells in
tmux on an X display inside WSL, typed by the script, captured with ffmpeg.
Nothing is typed in afterwards and the file is never cut; the film shows
stretches of it at the speeds `footage/EDL.json` allows. Next to it,
`take.events.json` logs every keystroke, every named mark (with the box of
the line on screen and the value printed in it) and every reading of the
live client counter. `video/take/README.md` lists the panes, the marks and
the decisions behind them.

| Step | Typed on the guest | What it prints |
|---|---|---|
| 1 | `./valkey-server-select --port 6390 --save '' \| tail -2` | `Failed creating the event loop` |
| 2 to 4 | the select build with `--maxclients 127`; `info server`; `./idlehold 127.0.0.1 6390 300 5` | `multiplexing_api:select`; `connection 128 failed`, `held 127`; pane C refused at the wall |
| 5 | `./valkey-cli -p 6390 shutdown nosave` | the select server exits |
| 6 to 8 | the port with `--loadmodule ./qnxmsg.so`; `info server`; `config get maxclients`; `./idlehold 127.0.0.1 6390 3000 90 &` | `os:QNX 8.0.0`, `multiplexing_api:qnx`, `10000`; pane C climbs to `connected_clients:3001`, `held 3000` |
| 9 to 11 | `ping`, `set hello qnx`, `get hello`; `pidin ... \| head -2`; `./ae_conformance 1000 \| tail -2` | `PONG`, `OK`, `"qnx"`; the main thread in `RECEIVE`; `# 40/40 passed` |
| 12 | `./qnxmsg-cli PING`, `./qnxmsg-cli SET greeting "hello qnx"`, `./valkey-cli -p 6390 get greeting` | `PONG`, `OK`, `"hello qnx"` |
| 13 to 15 | `slay idlehold; ... shutdown nosave`; `PORT=6390 OUT=ab REPS=1 IDLE=3000 CLIENTS="1 500" PIPE=16 ./run_ab.sh`; `cat ab/ratios.csv` | two `done` lines after 39 s; four ratio rows (this run: 10.85 and 11.30 with one active client, 0.71 and 0.63 with 500) |

## Scene by scene

| Scene | Picture |
|---|---|
| 1. The stock build (take) | The whole terminal for under 2 s with the virtual-machine chip; push in at reading size on the typed command at column 0, then pan along the error line to its message as the cause is named; magenta sweep, callout "stock build" |
| 2. The select wall (take) | At reading size: the typed `--maxclients 127`, the server's start, `multiplexing_api:select`, the `idlehold` command and `held 127`; then pane C, where the counter itself is refused, while the dot gauge fills to 127 (read from `held 127` in pane B) and turns magenta against the wall; callout "select stops at 127" under the filled rows |
| 3. What is specific to QNX (graphic) | The 3,000-dot field regroups into 223 buckets; one dot wakes, a pulse flies to the channel ring and only its bucket lights; chips "256 events, shared" and "223 buckets" |
| 4. Past the wall (take) | The select server's shutdown sped up under the badge; then at reading size the typed command, `multiplexing_api:qnx` with callout "native QNX event loop", `maxclients` 10000, pane C's own connection and the `idlehold` command; then pane C while the gauge passes the wall (white flash) and fills to 3,001, the counter itself read at full size |
| 5. It still answers (take) | At reading size on the lower part of pane B, column 0: `PONG`, `OK`, `"qnx"`; the `RECEIVE` row, callout "asleep until a pulse" with a three-step pip (waits, pulse arrives, asks one bucket); `40/40 passed`, callout "event-loop suite on QNX" |
| 6. A second way in (take) | `./qnxmsg-cli PING`, callout "no socket, no TCP"; the TCP `get` returning the value set over MsgSend, callout "same keys" |
| 7. The race, this run (take) | The `run_ab.sh` line; the gauge rises and falls as the two servers take turns, with a real-time clock and a speed badge; the camera stays on the whole terminal while the run plays sped up so the hero line and the gauge are both in view; then reading size on the winning row, callout "10.85× this run" beside it; the losing row, callout "0.71×: slower here"; virtual-machine chip |
| 8. The published numbers (graphic) | Ratio chart on a log axis, 1.0 marked: 9.52 to 10.60 with one active client, 0.65 to 0.77 with 500; then one card, 21×, the cost of one ionotify call against one select check (the ns figures stay in the README); about a dozen words on the frame |
| 9. Valkey's test suite (graphic) | Two bars: first run 3,267 passed and 9 failed, now 3,276 and 0; the nine split into 5 (decimal printing in libc, fixed) and 4 (test set-up) |
| 10. Close (graphic) | The end card: name, repository address, license, category, "patches · recipe · codelab", "built for and measured on" the QNX logo, 8.0 |

## Rules for the edit

- Terminal text reads at 1080p: Fira Code 28 px on a 2880x1620 capture, shown at 2.2x so the line being narrated
  is about 40 px tall when it is spoken. The whole terminal appears only as a short establishing shot (2 s or less)
  or while a wait plays sped up under the badge.
- Every sentence that names an on-screen value has a sync point in `footage/EDL.json`, so the value is on screen
  when the word is spoken; each is checked with a still at that frame.
- No Valkey ASCII logo and no other third-party mark: the servers run through a pipe, which stops the start-up
  logo.
- No claim of "first": qnx-async-rust used ionotify first.
- Do not name other database products; Valkey's own name is fine.
- Ratios only, never absolute speeds: `runs.csv` and `medians.csv` are never shown. A ratio from the take is
  labelled "this run"; the published medians are in scene 8.
- Every number spoken or shown is printed in the take or is in `evidence/`; the table in
  [voiceover-script.md](voiceover-script.md) names the source of each.
- The virtual-machine disclosure ("QNX 8.0 in a QEMU/KVM virtual machine, not device hardware") is on screen in
  scenes 1, 7 and 8 and spoken in scene 10.
