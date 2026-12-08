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
| 4 The result | 1:26 to 2:03 | clip 2 with the field lit; clip 3 (40/40 and 7/7); clip 4 with the first run (3,267 passed, 9 failed, split 5 and 4) and the passing run (3,276 passed); both counts are the ones the test logs report in their own summary lines |
| 5 The numbers | 2:03 to 2:42 | the first table of clip 5 (about 6 s, tagged "measured results"), then the `RatioChart` (9.52 to 10.60x and 0.65 to 0.77x), then the cost of one `ionotify` call against `select` (7,075 to 7,283 ns, 338 ns, 21x) |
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

## Record and rebuild on the Mac

Everything the build needs is committed. On the Mac: clone the repo, record one file, run one command.

### 1. Prerequisites

- Node 20 or newer and npm. Nothing else: the audio steps use the ffmpeg that ships inside Remotion
  (`node_modules/@remotion/compositor-*`), so there is no Homebrew step and no Xcode command-line tools.
- `cd video && npm ci`. The first render also downloads Remotion's headless browser (about 100 MB).

### 2. Record one file

Read `../docs/voiceover-script.md` (the section "The script") from the first paragraph to the last, in one
take. One paragraph is one scene.

- Pause about 2 seconds between paragraphs (count "one-thousand-one, one-thousand-two"). Keep the pauses
  inside a paragraph under a second; the step treats the longest gaps as the paragraph breaks.
- Leave about a second of silence at the start and at the end. Both are trimmed.
- If a sentence goes wrong, do not restart the file: pause 2 seconds and read the whole paragraph again, then
  cut the bad take out of the recording (or list the spans, see "Fix a mis-split"). A retake left in the file is
  one paragraph too many and the step stops with a message saying so.
- Quiet room, mouth about a hand-width from the microphone, normal speaking level, no clipping. The level does
  not need to be exact: every paragraph is normalized to one loudness (about -18 LUFS) and the finished
  soundtrack to -16 LUFS.
- Mono or stereo; mp3, wav or m4a (anything ffmpeg reads). Save it as `video/voiceover.mp3`, or pass another
  file with `npm run voice -- --input path/to/file.m4a`. On macOS the Voice Memos folder cannot be read by other
  programs ("Operation not permitted"): drag the recording to Downloads first.
- Commit `voiceover.mp3`. It is a few MB, and it is the source of truth: with it the repo rebuilds the same
  video on any machine.

### 3. Build

```
cd video
npm run render
```

`npm run render` runs the voice step (`scripts/voice.mjs`) and then renders. To run only the voice step and look
at what it found, without rendering: `npm run voice`. To review the whole cut before recording, with a
placeholder voice (macOS `say`, or the Windows synthesizer): `npm run render -- --say`; do not commit the
`src/voice-timing.json` that run writes (run `npm run voice` with no placeholder to restore it).

The voice step:

1. reads the scenes and their words from `src/data.ts` and checks them against the paragraphs of
   `../docs/voiceover-script.md`; it stops, naming the first differing word, if they disagree;
2. finds the paragraph gaps with ffmpeg's silence detector (-38 dB). The N-1 longest gaps (N = the number of
   spoken scenes) are the paragraph breaks, provided they clearly stand out from every other pause;
3. cuts the N takes, trims the silence at both ends of each (-42 dB) and levels them;
4. finds where each sentence, clause and word starts, from the pauses inside the take;
5. sets every scene to its real length (lead + voice + tail; the silent end card keeps its own length) with a
   tidy gap of about 0.9 s between paragraphs, so the video has no dead air; every picture cue follows the
   words it is tied to;
6. writes the outputs below, prints a table (script time, new start, voice length, scene length) and the film
   length. It fails if the film would run over 2:58, saying by how much; if it is only a little long, it first
   speeds the voice up by at most 10 percent (pitch kept) and says so.

| Output | Where | Committed |
|---|---|---|
| `src/voice-timing.json`: scene times, word times, subtitle cues | `src/` | yes, so a render is reproducible |
| `out/voice-clean.wav`: the soundtrack | `out/` | no, rebuilt from the mp3 on every run |
| `out/valkey-qnx-demo-draft.srt`: subtitles for YouTube | `out/` | no, rebuilt |

The renders are `out/valkey-qnx-demo-draft-nosubs.mp4` (upload this one to YouTube together with the `.srt`) and
`out/valkey-qnx-demo-draft.mp4` (subtitles burned in; skip it with `--no-burned`). Subtitle cues are at most two
lines of 42 characters, split between words only. Timing is by pauses, not by speech recognition, so it is
accurate to a fraction of a second, not to the frame.

### 4. Fix a mis-split

If the number of paragraphs found is not the number in the script, the step stops and prints every gap of 0.6 s
or more with its time, and a suggested command. Then either run it with a threshold, so that every gap at least
that long splits: run `npm run voice -- --min-silence 1.4` until it passes, then add
`"voice": { "minSilence": 1.4 }` to `kit.config.json`, because `npm run render` runs the voice step again without
the flag and would fail the same way. Or give the cut times yourself in
`video/voice-splits.json`, which is committed and used automatically:

```
{ "splits": [20.0, 50.7, 81.4, 112.1, 142.8] }
```

That is N-1 times in seconds into the recording, one inside each paragraph gap (read them in any audio player).
To leave a retake out, give `"spans": [[from, to], ...]` instead, one `[from, to]` per paragraph.

Other options: `--limit <seconds>` (default 178) and `--script-check off` (skip the comparison with the
script). They can also be set in `kit.config.json` under `"voice"`: `minSilence`, `limit`, `scriptCheck`,
`splits` and `script`.

### 5. Re-time or adjust

Do not edit scene times in `src/data.ts` while a recording exists; the voice step writes them. To move one
picture change, nudge its cue in the scene file: `cue(s, 'this flame graph', -0.3)` (seconds). To change a
scene's length, record it again. If the words in `src/data.ts` change, run `npm run voice` again; the render
stops with "voice-timing.json is stale" otherwise. To go back to estimated times, delete `voiceover.mp3` and run
`npm run voice`.

### 6. What was tested where

Tested on Windows 11 with a synthetic voice (next section), not with a human recording. The pipeline uses only Node and
Remotion's own ffmpeg, so it is meant to behave the same on macOS; the macOS-specific parts (the `say` placeholder, the
arm64 ffmpeg package) have not been run on a Mac. Measured with the test voice (about 2 s between 6 paragraphs, room
noise): the step found 5 gaps for 6 paragraphs, the film came out at 2:54.0 (limit 2:58), 44 subtitle cues were written,
every scene showed the right picture at its cue times in the rendered frames, the soundtrack file measured -16.1 LUFS
integrated at a true peak of -1.5 dB, and the rendered no-subtitles MP4 measured -16.14 LUFS integrated, true peak -4.66 dB
(the AAC mix is mono duplicated to stereo, which lowers each channel by 3 dB). The level is set by gain plus a short look-ahead
limiter inside the voice step, checked with loudnorm's measurement, because loudnorm's own linear mode stops near -18 LUFS on
speech whose peaks leave no headroom and Remotion's ffmpeg has no limiter filter.

### Tests

`scripts/dev/` (Windows only) builds a test recording from the narration in `src/data.ts` with System.Speech,
placing every word itself, so the exact word times are known:

```
node scripts/dev/make-test-voice.mjs                 # out/test-voice/test.mp3 and truth.json
node scripts/voice.mjs --input out/test-voice/test.mp3 --script-check off
node scripts/dev/check-voice.mjs                     # split accuracy, word and subtitle error, silences
node scripts/dev/show-cues.mjs                       # every cue(...) in frames, flags out-of-order ones
```

## Re-time a scene

With a recording the scene times are measured from the voice (see "Record and rebuild on the Mac"); the steps below apply to the
draft without one.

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
  field already built to half at frame 0 with a pulse flying to the channel, and the title typing in from frame 6.
- **Counters** count from 0 and land on the true value by the cue of the word that says it; the ratio chart lands with a
  plain ease-out, no overshoot.
- **Nothing under 28 px, a 24 px gutter between labels, contrast at least 4.5:1** (muted text on the
  background 8.5:1; the magenta on the lightest surface 4.6:1).

Choices made while building it:

- Terminals are 28 px, 100 columns, in a frame sized to a whole number of lines. The spec's 30 px would
  need 1,800 px for 100 columns; the content width is 1,700 px.
- The recordings arrive in bursts (a command and its output within milliseconds), so `prep.mjs` splits the
  output into lines and spaces them out (at least 0.14 to 0.6 s apart, a long wait cut to 1.5 s). The text
  is exactly what was recorded and nothing is added. Clips 1 to 3 are sessions on the QNX guest and the bar says "real
  recording"; clips 4 and 5 are host scripts that print the result files in `evidence/`, so their bar says "test results"
  and "measured results".
- The landing overshoot is used on cards and bars and never on a printed number, so no figure that is not in
  `evidence/` flashes past.
- "About 12 sockets, not 3,000" in scene 3 is arithmetic (3000 / 256 = 11.7), marked as such in `data.ts`.

## Layout of the project

```
kit.config.json     which clips to load, the output names
scripts/prep.mjs    casts -> screen snapshots (through a terminal emulator), brand art -> public/
scripts/voice.mjs   the voice step: split, cut, level, time the words, subtitles
scripts/dev/        Windows-only test harness for the voice step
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
src/voice-timing.json  written by the voice step; committed
src/Video.tsx       the field, the scenes in order, header, captions or voiceover
make-clips.sh       records the clips on the guest (needs the guest running)
show-ratios.sh, tcl-counts.sh   print the text of clips 5 and 4 from evidence/
```

`src/generated/`, `public/`, `out/frames/` and `out/sheets/` are written by the scripts and are not committed.
