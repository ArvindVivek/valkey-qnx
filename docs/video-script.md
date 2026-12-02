# Video plan

The rules say the video "should be less than three (3) minutes. Judges are
not required to watch beyond three minutes", must show the project
"functioning on the device for which it was built", must be public on
YouTube, and must not include third-party trademarks or copyrighted music.
So: **target 2:50, hard stop 2:58**, no music, no other products' logos.

The words are in [voiceover-script.md](voiceover-script.md). This file
says which picture goes with each scene. The video is a program in
[`../video/`](../video/README.md) (Remotion): it replays the real captures
below and draws the rest from `evidence/`. The scene table at the end is the
original plan; the video follows it, with the picture design in
`video/README.md`.

## The captures

`video/make-clips.sh` records each clip with asciinema on the QNX 8.0
guest (a QEMU/KVM guest under WSL2 on Windows 11) and writes two files per
clip to `video/clips/`: a `.cast` recording (`asciinema play <file>`) and
a plain-text transcript. Nothing in a clip is typed in afterwards; the
commands run as the recording shows them.

| Clip | File in `video/clips/` | Shows | Evidence behind it |
|---|---|---|---|
| 1 | `1-stock-valkey-does-not-start` | `uname -a` on QNX; Valkey with its `select()` loop exits with "Failed creating the event loop"; it starts with `--maxclients 127` | `evidence/vm/t4-default.log`, `t4-127.log` |
| 2 | `2-the-port-starts-and-holds-clients` | The port starts with default settings; `multiplexing_api:qnx`; 3000 idle clients connect; `PING`, `SET`, `GET` answer | `evidence/vm/smoke.txt`, `m1.txt` |
| 3 | `3-event-loop-tests-on-qnx` | The conformance suite (40 checks) and the unit-test file run on QNX against the real `ae_qnx.c`, and upstream's own GoogleTest binary runs the eight ae tests | `evidence/vm/conformance.txt`, `gtest.txt` |
| 4 | `4-valkey-test-suite-counts` | Counts of Valkey's own Tcl suite, Linux and QNX (3278 and 3276, no failures) | `evidence/vm/t1-linux.txt`, `t1-qnx.txt` |
| 5 | `5-ionotify-to-select-ratios` | The ionotify-to-select ratio table | `media/ab-ratios.csv` (a copy of `evidence/vm/ab/ratios.csv`) |

Chart data for a drawn version of clip 5 is `media/ab-ratios.csv`.

## Scene by scene

| Scene (see the voiceover) | Picture |
|---|---|
| 1. The problem (0:00-0:26) | A plain title card, then the first seconds of clip 1 with the failure line held on screen |
| 2. The demo of the failure (0:26-0:56) | Clip 1 to the end: the 127-client start |
| 3. What is QNX-specific (0:56-1:26) | The data-flow diagram from design.md section 3, then `src/ae_qnx.c` at `aeApiPoll` |
| 4. The result (1:26-2:03) | Clip 2, then clip 3 and clip 4 briefly |
| 5. The numbers (2:03-2:42) | Clip 5, or a chart drawn from `media/ab-ratios.csv`, with the words "QEMU guest, one guest on an idle PC" on screen |
| 6. Close (2:42-2:50) | Title card: the repo URL and the codelab title |

## Rules for the edit

- Terminal font at least 16 pt, so it reads at 720p.
- No claim of "first": qnx-async-rust used ionotify first.
- Do not name other database products; Valkey's own name is fine.
- Say "about" for any ratio, and keep the ratio table visible while the
  ratios are spoken. Never show `runs.csv` or `medians.csv`: they hold
  absolute numbers.
- Every number spoken or shown is in `evidence/`. The ratios are from the quiet-machine
  run of 2026-12-01 (windows-runbook.md section 6); clip 5 was recorded from them.
- Pull requests are mentioned only if they exist by then. As of
  2026-12-01 none has been opened.
- M5 (`modules/qnxmsg`, the MsgSend front door) was built last and is left out of the video to stay under three minutes.
