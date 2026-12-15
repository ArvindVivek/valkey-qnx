# Demo video: "Past the wall"

The demo video is a program: [Remotion](https://www.remotion.dev) (React) draws every frame from the real
inputs in this repo, and one command renders the MP4. Six of its ten scenes play stretches of one continuous
screen recording of Valkey on the QNX 8.0 guest (the take), with camera moves, short callouts and a live dot
gauge on top; four are drawn from `evidence/`. Nothing is typed into the recording afterwards and the file is
never cut. The film runs 2:44.4 with my recorded voice (limit 2:58).

- `footage/take.mp4` (2880x1620, 30 fps, 171 s, 33 MB): the take, recorded by `take/demo.sh` on the Windows PC
  that runs the guest. `footage/take.events.json` logs every keystroke, every named mark (with the box of the
  line on screen and the value printed in it) and every reading of the live client counter.
  `footage/EDL.json` says which stretch each scene shows. [`take/README.md`](take/README.md) has the panes,
  the marks, the guest files and the decisions behind them.
- `src/data.ts`: the timeline, the narration (word for word from
  [`../docs/voiceover-script.md`](../docs/voiceover-script.md)) and every number the graphic scenes draw, each
  with the evidence file it came from. The take scenes' numbers are read off the screen at their marks
  (`src/scenes/marks.ts`).
- `../evidence/`: the files behind every other number. No file name, path, commit hash or source caption is drawn
  in the picture; the mapping lives in comments in `src/data.ts`.

## The identity of this video

Each of the five entry videos shares one code kit and has its own look. This one is the server room:
green-black, a field of three thousand dots, mint for the new loop and magenta for `select`.

| | |
|---|---|
| Palette | bg `#07130f`, surfaces `#0e1f19` / `#143027`, text `#ecf6f1`, muted `#99b3a8`, mint `#5ef0b0` (ionotify, the `qnx` loop), magenta `#ea5fb4` (`select`), bad `#ff7a66`, pulses `#ffffff`. The take's terminal uses the same colours (`take/tmux.conf`) |
| Type | Manrope 800 for titles, Inter 400/500/600 for body, Fira Code for the take's terminal (28 px on the 2880x1620 capture) and the product name (bundled from npm) |
| Signature visual | `DotGauge` (`src/scenes/DotGauge.tsx`): pane C of the take, under its `connected_clients` line, becomes a field of dots, one per connected client, filled from the counter readings logged in the take. With the select build a magenta wall stands at 127 and the dots under it turn magenta; with the new loop the count passes it (the wall flashes white) and fills to 3,001; in the race it rises and falls as the two servers take turns |
| Motif | wake-ups: a dot brightens, a white packet flies to the channel ring, the ring flashes (`DotField`, scene 3). Scene changes are a 14-frame dissolve through the dot field, which never leaves |
| Logos | only the QNX logo (`assets/brand/qnx-logo.png`, in the badge and on the end card, never recoloured). "Valkey" is set as plain text; the servers run through a pipe, so Valkey's start-up logo never prints |

Scenes (the picture for each is in [`../docs/video-script.md`](../docs/video-script.md)):

| Scene | Kind | What it shows |
|---|---|---|
| 1 The stock build | take | the stock build exits: "Failed creating the event loop" |
| 2 The select wall | take | `multiplexing_api:select`; the gauge fills to 127 and stops at the magenta wall |
| 3 What is specific to QNX | graphic | 3,000 dots regroup into 223 buckets; one pulse lights one bucket |
| 4 Past the wall | take | `multiplexing_api:qnx`, `10000`; the gauge passes 127 and settles at 3,001 |
| 5 It still answers | take | `PONG`, `OK`, `"qnx"`; the main thread in `RECEIVE`; `# 40/40 passed` |
| 6 A second way in | take | `qnxmsg-cli PING` and `SET` over MsgSend; the TCP client reads the same key |
| 7 The race, this run | take | `run_ab.sh` against select on the same guest; this run's 10.85x and 0.71x rows |
| 8 The published numbers | graphic | the ratio chart (9.52 to 10.60x, 0.65 to 0.77x) and one 21× card for the cost of a check; about a dozen words |
| 9 Valkey's test suite | graphic | first run 3,267 passed and 9 failed, now 3,276 and 0 |
| 10 Close | graphic | the end card |

`submission/youtube-thumbnail.png` (1280x720) is the `Thumbnail` still: the dot field in its buckets, the title and the
hero number from `numbers` in `src/data.ts`.
`submission/devpost-thumbnail.png` (1500x1000) is the same still at 3:2 (`npx remotion still src/index.ts Thumbnail
../submission/devpost-thumbnail.png --width=1080 --height=720 --scale=1.3888889`). `media/screenshots/` holds `Demo` stills
at frames 890, 2190, 2550, 4320 and 4760 with `src/voice-timing.json` at `{}` (`npx remotion still src/index.ts Demo
<file> --frame=N`), and `submission/gallery-0N.png` are the same five padded to 1920x1280 with `#07130f`.

## Render it (macOS, Linux or Windows)

Prerequisites: Node 20 or newer and npm. Nothing else: Remotion downloads its own headless browser on
the first render and ships its own ffmpeg. The fonts come from npm.

```
cd video
npm ci
npm run render        # writes out/valkey-qnx-demo-draft.mp4 and -nosubs.mp4 (1920x1080, 30 fps, H.264)
npm run thumbnail     # writes ../submission/youtube-thumbnail.png (1280x720)
npm run frames        # review frames every 5 s into out/frames/ (or: npm run frames -- 24 50 85)
npm run studio        # preview and scrub in the browser
npm run take          # fit the take to the scenes and print each scene's speeds
npm run audit         # layout audit over every frame (quarter size): small, clipped or overlapping text
npm test              # the take fitter's tests
npm run typecheck
```

`npm run render` uses 4 parallel browser tabs (`--concurrency=4`) so a render does not exhaust memory on
a busy machine; pass `-- --concurrency=8` for more.

## Record and rebuild on the Mac

Everything the build needs is committed, the take included (`footage/take.mp4`, `footage/take.events.json`,
`footage/EDL.json`). On the Mac: clone the repo and run `npm run render` (the recorded voice, `voiceover.mp3`, is committed).
Re-recording the take is a job for the Windows PC that runs the QNX guest: see [`take/README.md`](take/README.md).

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
npm run voice         # split, level and time the recording; prints the scene table and the film length
npm run render        # runs the voice step again, fits the take to the scenes, renders
```

`npm run render` runs the voice step (`scripts/voice.mjs`), then the take step (`scripts/take.mjs`, which fits
each take scene's stretch of the recording to the scene's voiced length), and then renders. To run only the voice step and look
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
picture change, nudge its cue in the scene file: `cue(s, 'share them in buckets', -0.3)` (seconds). To change a
scene's length, record it again. If the words in `src/data.ts` change, run `npm run voice` again; the render
stops with "voice-timing.json is stale" otherwise. To go back to estimated times, delete `voiceover.mp3` and run
`npm run voice`.

### 6. What was tested where

The final film was built on macOS on 2026-12-14 with my recorded voice, with caption timing from speech
recognition (whisper-cpp large-v3-turbo). It runs 2:44.4 (limit 2:58); 98.9 s of it (60.2 %) is the real take; 43
caption cues were written; the voice measures -16.0 LUFS integrated at a true peak of -1.9 dB; the 15 video tests
pass; and typecheck and `npm run audit` are clean.

The Windows synthetic-voice pipeline (`scripts/dev/`, the Tests subsection below) is still how the splitter's accuracy
was measured. Measured on 2026-12-11 with the test voice of an earlier cut (10 paragraphs,
409 words, about 2 s between paragraphs, room noise): the step found the 9 gaps itself, and every paragraph it cut lies
inside the true paragraph with 0.04 to 0.06 s to spare at the head and 0.10 to 0.12 s at the tail. The voice ran 3:05.1
and was sped up 6.9 % (pitch kept), so the film came out at 2:54.0 (limit 2:58); word starts were placed within 0.07 s
(median) and 0.27 s (90th percentile) of the truth; 43 subtitle cues were written, each starting within 0.11 s of its
first spoken word at the 90th percentile; every `cue(...)` came out in narration order (`show-cues.mjs`); every take
scene fitted (`npm run take`); and the soundtrack file measured -16.1 LUFS integrated at a true peak of -1.5 dB. On the
earlier cut the rendered no-subtitles MP4 measured -16.14 LUFS integrated, true peak -4.66 dB (the AAC mix is mono
duplicated to stereo, which lowers each channel by 3 dB); this cut uses the same mix step. The level is set by gain plus
a short look-ahead limiter inside the voice step, checked with loudnorm's measurement, because loudnorm's own linear
mode stops near -18 LUFS on speech whose peaks leave no headroom and Remotion's ffmpeg has no limiter filter.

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

With a recording the scene times are measured from the voice (see "Record and rebuild on the Mac"); the steps
below apply to the draft without one.

Open `src/data.ts` and change that scene's `start` and `end` (seconds), then shift the scenes after it so
they still follow one another. A take scene's stretch is fitted to whatever length the scene gets; `npm run
take` stops, naming the scene, if a stretch cannot fit (it would need more than 12x on waits or more than a 1.5 s
hold). Inside a graphic scene every picture change is tied to a phrase of the narration
(`cue(scene, 'share them in buckets')`), so it moves with the words. Inside a take scene every overlay is tied to
a mark of the take (`"win-row +0.2"`), so it moves with the recording. A cue whose phrase is no longer in the
narration, or a mark that is not in the events log, stops the render with a message naming it.

## Change a number

The graphic scenes' numbers are in `src/data.ts` under `numbers`, with their evidence files; the ratios are from
the quiet-machine run of 2026-12-01 (`evidence/vm/ab/ratios.csv`). The take scenes' numbers are whatever the take
printed: to change them, record the take again (`take/README.md`).

## Rules the kit enforces

The common rules of the five videos are code, not habit. A violation stops the render with a message.

- **No mid-word wraps.** Every text container sets `overflow-wrap: normal; hyphens: none; word-break:
  keep-all; text-wrap: balance`. `LayoutGuard` (in `src/Video.tsx`) checks, on every frame, that each
  element marked `data-fit` holds its text and stays inside the 80 px side margins.
- **The take is never cut.** `footage/EDL.json` stretches are contiguous; `scripts/take.mjs` plays each at 0.9 to
  1.15x when output is on screen and up to 12x on typing and waits, shows a speed badge whenever it is sped up,
  and holds a frame at most 1.5 s at a time.
- **Words and picture in sync.** `footage/EDL.json` "sync" pairs a take time with a phrase of the narration: the
  value or message the phrase names is on screen when the phrase is spoken. `fitSynced` (`src/kit/edl.ts`) fits
  the footage between those points under the same rates, freezing after a run's typing rather than inside its
  output, and `npm run take` prints any point the rates cannot reach and by how much. Without a recording the word
  times are estimated from the word lengths, the same estimate the subtitles use; with one they are measured.
  Every take scene's points are checked with a still at the frame of the spoken word (decision of 2026-12-11,
  after a draft quoted a number while its command was still being typed).
- **Readable lines.** The line being narrated is shown at 2.2x, where terminal text is about 40 px tall in the
  1920 frame (18 px at 1x). A line that fits in the 1309 take pixels of that view keeps column 0; a longer one is
  framed from where the narrated words start (the cold error message, the typed `--maxclients 127`). The whole
  terminal is shown only as an establishing shot of at most 2 s or while a wait plays sped up under the badge.
- **Camera and callouts.** A zoom holds at least 2.5 s and pans on to the next line without zooming out; a
  callout is at most five words, sits above, below or beside its line (never on the line being read), and a ratio
  from the take says "this run". An overlay pinned to a take line (callout, gauge label) fades out over 40 px
  as the camera carries it past the margins or the content band (`inSafe` in `demo.tsx`), so it is never drawn
  half off the safe area during a pan.
- **Layout audit.** `npm run audit` renders every frame at quarter size and reports text under 28 px, text outside
  the margins or the content band, text that spills out of its box and text that overlaps other text. The take
  itself is video, so its terminal text is not audited; the overlays on it are.

## Caption timing

`voiceover.mp3` is a straight conversion of my original recording, `voiceover-original.m4a`, which is kept beside it.

`npm run voice` times every caption word. When `whisper-cli` (whisper.cpp, `brew install whisper-cpp`) and its
model `~/.cache/whisper-models/ggml-large-v3-turbo.bin` are installed, it transcribes each paragraph's take on this
machine, matches the heard words to the script, and starts each clause at the pause the speaker actually made; the
log says "word times from speech recognition (N of M script words heard)". `--asr off` or a missing tool falls back to
the pauses alone ("word times from the pauses only"), which can put a caption up to about 2 s off. The captions'
words always come from the script, never from the transcript. The committed `src/voice-timing.json` was made with
speech recognition on a Mac; a rerun without it (for example on Windows) changes the caption times, so do not commit
that run.

## Layout of the project

```
kit.config.json     the output names
take/               the take: demo.sh (the film's script), lib.sh (recorder), rc.sh (guest shells), tmux.conf
footage/            take.mp4, take.events.json, EDL.json (committed)
scripts/prep.mjs    brand art and the take -> public/, then the take step
scripts/take.mjs    fits the take to the scenes -> src/generated/take.json
scripts/voice.mjs   the voice step: split, cut, level, time the words, subtitles
scripts/audit.mjs   the layout audit
scripts/dev/        Windows-only test harness for the voice step
scripts/render.mjs  prep, then render (4 tabs)
scripts/frames.mjs  review frames from the MP4
scripts/sheet.py    tiles the review frames into contact sheets (out/sheets/; Python with Pillow)
src/kit/            reusable: nothing in here knows about Valkey
  demo.tsx          the take player: camera, callouts, speed badge, timer, pip
  edl.ts            the EDL fitter (tested by edl.test.ts)
  DotField.tsx      the dot field (canvas): groups, wake-ups, channel ring
  Charts.tsx        RatioChart and the stat cards
  UI.tsx, theme.ts, timing.ts, rules.ts, Audit.tsx
src/data.ts         entry-specific: scenes, narration, numbers, sources
src/scenes/         TakeScenes.tsx (scenes 1, 2 and 4 to 7), GraphicScenes.tsx (3 and 8 to 10), DotGauge.tsx,
                    marks.ts (the take's marks), field.ts (what the dot field does when), layout.ts
src/voice-timing.json  written by the voice step; committed
src/Video.tsx       the field, the scenes in order, header, captions or voiceover
clips/, make-clips.sh, show-ratios.sh, tcl-counts.sh
                    the asciinema recordings of the same results made on 2026-12-01 for the earlier cut, and the
                    scripts that made them; kept as recordings, not read by the film
```

`src/generated/`, `public/`, `out/frames/` and `out/sheets/` are written by the scripts and are not committed.
