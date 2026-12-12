# The demo take

The film's take scenes show one real screen recording: three shells on the QNX 8.0 guest in a tmux window on
an X display inside WSL, typed by `demo.sh`, with Valkey running on the guest. The script also writes a log of
what happened when (keystrokes, marks, values read off the screen), so the film can zoom, box and caption exact
lines and fill the dot gauge from the real counter.

Takes are recorded on the Windows PC that runs the QNX guest. The Mac only renders: it needs
`footage/take.mp4`, `footage/take.events.json` and `footage/EDL.json`, all committed in this repo.

## Recording

Needs, in WSL (Ubuntu): `Xvfb xterm tmux xdotool x11-utils ffmpeg node`, the Fira Code font, and the guest
bundle unpacked in `/data/qnx-x86_64` on the guest (see Guest files).

    GUEST_CPUS=2 ~/bin/qnx-guest.sh start valkey-qnx 2303
    REHEARSE=1 bash "/mnt/c/.../valkey-qnx/video/take/demo.sh"   # same steps, nothing recorded
    bash "/mnt/c/.../valkey-qnx/video/take/demo.sh"              # writes video/footage/take.mp4 + take.events.json
    ~/bin/qnx-guest.sh stop valkey-qnx

`demo.sh` is the film's script (doc 15, section 3.2, steps 1 to 15). It sources `lib.sh` (the recorder shared
by the five films: Xvfb `:79` at 2880x1620, a full-screen xterm, tmux with `tmux.conf`, typing at 40 to 90 ms a
key, marks, ffmpeg x11grab at 30 fps, x264 raised in CRF steps until the file is under 60 MB) and `rc.sh` (the
`guest` and `guest_shell` helpers that reach the guest over SSH on the forwarded port). If a step fails the
script stops, keeps a screenshot and the pane texts in its temp folder, and the whole take is recorded again;
the file is never spliced or trimmed.

`sync-check.sh` measures how closely event times match the picture (no guest needed).

## MANIFEST

What the take shows, pane by pane. Everything on screen is typed or printed by a real program on the guest.

- **Pane A, "server"** (top, 123 columns, 10 rows): the two servers, each in the foreground through a pipe
  (`| tail -2` for the failing start, `| awk '{print substr($0,1,120); fflush()}'` otherwise). Any pipe stops
  Valkey printing its start-up logo; `substr` keeps lines inside the pane.
- **Pane B, "client"** (bottom left, 86 columns): every typed command of steps 3 to 15.
- **Pane C, "live · info clients"** (bottom right, 36 columns): started before frame 0, off camera:

      while :; do o=$(./valkey-cli -p 6390 info clients 2>/dev/null | grep -E 'connected_clients|max number'); printf '\033[H\033[J%s\n' "$o"; sleep 0.2; done

  It redraws one line in place: `connected_clients:N`, or the server's refusal at the select wall.

Before frame 0, off camera: `sysctl -w net.inet.tcp.per_cpu_timers=0`, `ulimit -n 4200` in every pane, no
server on port 6390, no `ab` folder. Step 1 opens half typed.

## Guest files

`demo.sh` checks for these in `/data/qnx-x86_64` before it starts: `valkey-server` (the port),
`valkey-server-select` (stock select loop), `valkey-server-sel4096` (select rebuilt with `FD_SETSIZE=4096`, the
race opponent), `valkey-cli`, `valkey-benchmark`, `idlehold`, `run_ab.sh`, `ae_conformance`, `qnxmsg.so`,
`qnxmsg-cli`. They are the release bundle plus the bench and module builds that `video/make-clips.sh` copies.

## Marks

`pane-a`, `pane-b`, `pane-c` (pane boxes, at frame 0); `fail`, `fail-read`; `sel-up`, `api-select`, `climb1`,
`c1-1` ... (each new counter reading, boxed, with its value), `wall`, `held-wall`, `wall-read`, `sel-down`,
`sel-down-read`; `qnx-up`, `api-qnx`, `maxclients`, `api-qnx-read`, `climb2`, `c2-*`, `pass-127`,
`count-3001`, `held-3000`, `count-read`; `answers`, `receive`, `tests`, `tests-read`; `msgsend`,
`msgsend-pong`, `msgsend-ok`, `msgsend-done`, `msgsend-read`; `drain`, `ab-start`, `c3-*` (readings during the
race, 0 included), `ab-done`, `ratio`, `win-row`, `lose-row` (values: the ratio printed in that row), `end`.

## footage/EDL.json

Which stretch of the take each scene shows. `from` and `to` are seconds, mark ids, or `"mark +N"` / `"mark -N"`
offsets in seconds. Paragraph stretches are contiguous, so nothing of the take is skipped between scenes.
`scripts/take.mjs` fits each scene's stretches to the scene's length (action 0.9 to 1.15x, waits up to 12x
with a speed badge, at most 1.5 s held on the last frame) and stops the build if one cannot fit.

## Decisions

- **Two guest vCPUs** (`GUEST_CPUS=2`). With four, the 500-client row of the race came out level with
  select; two reproduces the published losing corner, so the take shows the measured result honestly.
- **Fira Code at 28 px, 123 by 33 cells.** Doc 15 asks for pane A at 110 columns; at a size that reads at
  1080p the window holds 123, so pane B gets 86 columns and pane C 36.
- **Pane C draws in place** rather than scrolling one line per reading, so the pane holds a single line and
  the dot gauge fills the empty rows under it.
- **The tmux status line's right half is empty**; the film lays its "running on QNX 8.0" badge there.
- **`idlehold` holds for 90 s** (doc: 45) so the 3,000 clients stay connected through steps 9 to 12.
- **`awk` with `fflush()`, not `cut -c1-108`** (doc 15). In rehearsal QNX's `cut` and `sed` held their output
  until their input ended, even on a terminal, so pane A stayed empty while the server ran; `awk` with `fflush()`
  and `cat -u` printed each line at once (measured with a two-line input three seconds apart).
- **`run_ab.sh` without `REQUESTS=20000`**: the doc's command is 87 characters and wrapped inside `run_ab.sh` in
  pane B's 86 columns. Without it the script's default of 100,000 requests applies; step 14 took 39 s.
- **`pidin ... | head -2`**: the main thread's line only; the worker threads' lines print raw addresses.
- **`config get maxclients` is matched on `"10000"`**: the reply is `2) "10000"`.
- **The select climb is read from pane B.** The select build accepts the 127 clients in about 0.15 s, less than
  one refresh of pane C, and pane C's own client is then refused ("max number of clients reached"). The gauge
  takes the count it stops at from pane B's `held 127` line (mark `held-wall`).
- **Every counter reading is a mark** (`c1-*`, `c2-*`, `c3-*`), so the gauge shows exactly what pane C showed.
  A reading is logged when the value changes, so the gauge moves smoothly between readings one refresh apart and
  holds a value across a longer gap (the race holds 3,002 for 21 s between servers), as the pane does.
- **The race gauge grows extra rows.** During `run_ab.sh` the count peaks at 3,501 (3,000 idle clients plus 500
  busy ones plus the counter), more than the 3,000 dots of 50 rows; the gauge adds rows (59) so every reading has
  a dot, and pane C has room for them.
- **During the race the camera stays on the whole terminal.** A zoom that keeps the start of the `run_ab.sh` line
  readable cuts the right edge of pane C, where the gauge is; the gauge is the picture there, and the line is read
  again in the rows of `ratios.csv` that the camera zooms on afterwards.
