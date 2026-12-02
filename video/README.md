# Demo video: "three thousand sockets"

The demo video is a program: [Remotion](https://www.remotion.dev) (React) draws every frame from the
real inputs in this repo, and one command renders the MP4. Nothing is edited by hand. The draft in
`out/valkey-qnx-demo-draft.mp4` is the full video without voice (the narration is burned in as
captions); it is 2:50, 1920x1080, 30 fps.

- `clips/*.cast`: terminal recordings made against the QNX 8.0 guest. They are replayed as text.
- `src/data.ts`: the timeline, the narration (copied word for word from
  [`../docs/voiceover-script.md`](../docs/voiceover-script.md)) and every number on screen, each with
  the evidence file it came from.
- `../evidence/`: the files behind every number. Nothing on screen is typed in by hand. No file name, path, commit
  hash or source caption is drawn in the picture (owner rule, 2026-12-01); the mapping lives in comments in `src/data.ts`.

## The identity of this video

Each of the five entry videos shares one code kit and has its own look. This one is the server room:
green-black, a field of three thousand dots, mint for the new loop and magenta for `select`.

| | |
|---|---|
| Palette | bg `#07130f`, surfaces `#0e1f19` / `#143027`, text `#ecf6f1`, muted `#99b3a8`, mint `#5ef0b0` (ionotify, the `qnx` loop), magenta `#ea5fb4` (`select`), bad `#ff7a66`, pulses `#ffffff` |
| Type | Manrope 800 for titles, Inter 400/500/600 for body, Fira Code 400/600/700 for terminals and the product name (bundled from npm: `@fontsource/manrope`, `@fontsource/inter`, `@fontsource/fira-code`) |
| Motif | wake-ups: a dot brightens for 6 frames, a white packet flies to the channel ring on a 300 ms arc, the ring flashes. Cards and bars land with a small overshoot. Scene changes are a 14-frame dissolve through the dot field, which never leaves |
| Signature visual | `DotField` (`src/kit/DotField.tsx`): 3,000 dots, one per client connection. Scene 2 draws the magenta wall at dot 256 (`select`'s limit). Scene 3 regroups the field into 256 groups, wakes one dot and lights only its group. Scene 4 lights the whole field |
| New chart | `RatioChart` (`src/kit/Charts.tsx`): log axis, a marked 1.0 line, lo-hi ranges, mint to the right of 1.0 and magenta to the left |
| Logos | only the QNX logo (`assets/brand/qnx-logo.png`, at 24 px in the badge and 60 px on the end card, never recoloured). "Valkey" is set as plain text |

Scenes (times from the voiceover script):

| Scene | Time | Picture |
|---|---|---|
| 1 The problem | 0:00 to 0:26 | the field fills in during the first two seconds while the title types in; the field dims at "does not start" |
| 2 The failure | 0:26 to 0:56 | clip 1 with the failure boxed; the magenta wall at 256; chips for `no epoll`, `select: 256 descriptors`, `127 clients: starts`, `128 clients: fails` |
| 3 What is specific to QNX | 0:56 to 1:26 | the 256 groups, three wake-ups, the path socket, `ionotify`, kernel, pulse, channel, group |
| 4 The result | 1:26 to 2:03 | clip 2 with the field lit; clip 3 (40/40 and 8/8); clip 4 with the first run (3,267 passed, 9 failed, split 5 and 4) and the passing run (3,276 passed); both counts are the ones the test logs report in their own summary lines |
| 5 The numbers | 2:03 to 2:42 | clip 5 scrolling, then the `RatioChart` (9.52 to 10.60x and 0.65 to 0.77x), then the cost of one `ionotify` call against `select` (7,075 to 7,283 ns, 338 ns, 21x) |
| 6 Close | 2:42 to 2:50 | the end card over the dimmed field |

`media/thumbnail.png` (1280x720) is the same field with one pulse on its way to the ring. The stills in
`media/screenshots/` are frames of the video without captions.

## Render it (macOS, Linux or Windows)

Prerequisites: Node 20 or newer and npm. Nothing else: Remotion downloads its own headless browser on
the first render and ships its own ffmpeg. The fonts come from npm.

```
cd video
npm ci
npm run render        # writes out/valkey-qnx-demo-draft.mp4 (1920x1080, 30 fps, H.264, about 18 MB)
npm run thumbnail     # writes ../media/thumbnail.png (1280x720)
npm run frames        # review frames every 5 s into out/frames/ (or: npm run frames -- 24 50 85)
npm run studio        # preview and scrub in the browser
npm run typecheck
```

`npm run render` uses 4 parallel browser tabs (`--concurrency=4`) so a render does not exhaust memory on
a busy machine; pass `-- --concurrency=8` for more. A full render took about two minutes on the Windows
PC it was built on.

## Add the voiceover

Save the recorded narration as `video/voiceover.mp3` and run `npm run render` again.

- With the file present, it is the soundtrack and the captions are left out.
- Without it, the video is silent and the narration is burned in as captions.
- Scene lengths are the same either way: they come from `src/data.ts`, not from the audio. Record to the
  scene times in `docs/voiceover-script.md` (the script is about 413 words, which is 2:50 at 145 words a
  minute).
- To force captions on or off: `npm run render -- --props='{"captions":"on"}'` (or `"off"`).
- `voiceover.mp3` is in `.gitignore`; commit it only on purpose.

## Re-time a scene

Open `src/data.ts` and change that scene's `start` and `end` (seconds), then shift the scenes after it so
they still follow one another. Inside a scene, every picture change is tied to a phrase of the narration
(`cue(scene, 'with 128 it fails')`), so it moves with the words. Phrase times are estimated from the words
(longer words and punctuation take longer). If a cue lands early or late against the real recording,
nudge it with the third argument, in seconds. A cue whose phrase is no longer in the narration stops the
render with a message naming it.

## Change a number

Every number on screen is in `src/data.ts` under `numbers`, with its evidence file. The ratios are from the
quiet-machine run of 2026-12-01 (`evidence/vm/ab/ratios.csv`). The terminal clips show their own recorded
text; replay them after re-recording with `video/make-clips.sh` (needs the guest) and `npm run render`.

## Rules the kit enforces

The common rules of the five videos are code, not habit. A violation stops the render with a message.

- **No mid-word wraps.** Every text container sets `overflow-wrap: normal; hyphens: none; word-break:
  keep-all; text-wrap: balance`. `LayoutGuard` (in `src/Video.tsx`) checks, on every frame, that each
  element marked `data-fit` holds its text and stays inside the 80 px side margins. The terminal clips are
  re-wrapped by `scripts/prep.mjs` at word boundaries (100 columns; a word longer than that is an error),
  and the wrapped part continues two columns in.
- **Label slots.** Labels sit in the fixed rows of `src/scenes/layout.ts` (`SLOTS`); `checkLabels`
  (`src/kit/rules.ts`) rejects two labels in one slot at the same time.
- **Minimum holds.** A label stays at least 1.8 s, a terminal highlight at least 1.8 s, a terminal camera
  move holds 2.5 s before the next one, and a counter finishes at least 1.0 s before its card leaves.
- **Dense first 3 s.** Frame 0 already shows the header with the target badge, the product name, the dot
  field building and the title typing in.
- **Nothing under 28 px, a 24 px gutter between labels, contrast at least 4.5:1** (muted text on the
  background 8.5:1; the magenta on the lightest surface 4.6:1).

Choices made while building it:

- Terminals are 28 px, 100 columns, in a frame sized to a whole number of lines. The spec's 30 px would
  need 1,800 px for 100 columns; the content width is 1,700 px.
- The recordings arrive in bursts (a command and its output within milliseconds), so `prep.mjs` splits the
  output into lines and spaces them out (at least 0.14 to 0.6 s apart, a long wait cut to 1.5 s). The text
  is exactly what was recorded and nothing is added; the terminal bar says "real recording".
- The landing overshoot is used on cards and bars and never on a printed number, so no figure that is not in
  `evidence/` flashes past.
- "About 12 sockets, not 3,000" in scene 3 is arithmetic (3000 / 256 = 11.7), marked as such in `data.ts`.

## Layout of the project

```
kit.config.json     which clips to load, the output names
scripts/prep.mjs    casts -> screen snapshots (through a terminal emulator), brand art -> public/
scripts/render.mjs  prep, then render (4 tabs)
scripts/frames.mjs  review frames from the MP4
src/kit/            reusable: nothing in here knows about Valkey
  theme.ts          colors, type scale, layout bands, easing, the motif as numbers
  rules.ts          the hold and slot rules
  DotField.tsx      the dot field (canvas): wall, groups, wake-ups, channel ring
  Terminal.tsx      plays a .cast: pacing map, camera, highlight boxes
  Charts.tsx        Counter, StatCard, BarChart, StackedBar, RangeChart, RatioChart
  ArchDiagram.tsx   boxes, arrows that draw themselves, moving packets
  UI.tsx            Header, TargetBadge, QnxLogo, SceneTitle, Chip, Captions, LayoutGuard
src/data.ts         entry-specific: scenes, narration, numbers, sources
src/scenes/         entry-specific: one file per scene, field.ts (what the dot field does when), layout.ts
src/Video.tsx       the field, the scenes in order, header, captions or voiceover
make-clips.sh       records the clips on the guest (needs the guest running)
show-ratios.sh, tcl-counts.sh   print the text of clips 5 and 4 from evidence/
```

`src/generated/`, `public/`, `out/frames/` and `out/sheets/` are written by the scripts and are not committed.
