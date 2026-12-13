# YouTube upload sheet: Valkey for QNX

**Title** (under 100 characters)

Valkey for QNX: an ionotify event loop that holds thousands of clients on QNX 8.0

**Description**

```
Valkey, the open-source in-memory database, doesn't start on QNX 8.0 out of the box, because QNX has no epoll, so Valkey falls back to select(), which on QNX can watch only 256 sockets. I ported it with a new event loop built on QNX's ionotify() and pulses, where sockets share the 256 events a process may register in groups, and a pulse wakes only the group that has work.

Most of the video is one real screen recording made on QNX 8.0 in a QEMU/KVM virtual machine (inside WSL2 on Windows 11), not on device hardware. In it the stock build exits at start-up, the select() build stops at 127 clients, and the patched server starts with its default settings and holds 3000 idle clients (3,001 with the counter's own connection) while it keeps answering. A client then reaches it over MsgSend with no TCP, and the new loop races select() on the same guest. The numbers after the recording are the published ratios over repeated runs, 9.5 to 10.6 times the requests with one active client among 3000 idle ones and 0.65 to 0.77 with 500 busy clients, and Valkey's own test suite, which passes 3276 tests with 0 failures.

0:00 Stock Valkey fails to start
0:14 The select() wall at 127 clients
0:35 What is specific to QNX
0:51 Past the wall: 3000 idle clients
1:15 It still answers
1:33 A second way in with MsgSend
1:48 The race against select()
2:10 The published numbers
2:25 Valkey's test suite on QNX
2:40 What is in the entry

Code, patches, logs behind every number and a codelab: https://github.com/ArvindVivek/valkey-qnx

Built for the QNX Global Hackathon.
```

**Tags**

QNX, QNX 8.0, Valkey, Redis, ionotify, event loop, porting, open source, embedded, real-time operating system, C, QEMU

**Visibility:** Public (Devpost rejects unlisted and private videos)

**Category:** Science & Technology

**Made for kids:** No

**Thumbnail:** `media/thumbnail.png` (1280x720, 16:9)

**Chapters:** the ten times in the description are approx., worked out from the scene list in `video/src/data.ts`. The real voice re-times the scenes, so before uploading replace them with the start times of the scene table that `npm --prefix video run voice` prints (the first must stay 0:00, and each must be at least 10 seconds after the one before).

**Subtitles:** upload `video/out/valkey-qnx-demo-draft.srt` (written by the build in step 2) under Subtitles, English.

## Owner steps

Every command uses absolute paths, so it runs from any folder. The full pipeline is documented in
`video/README.md`, "Record and rebuild on the Mac".

**1. Record the voice.** Read `docs/voiceover-script.md`, section "The script", from the first paragraph to
the last in one take. One paragraph is one scene: pause about 2 seconds between paragraphs (the build finds
those gaps and cuts the scenes there), keep pauses inside a paragraph under a second, and leave about a second
of silence at the start and the end. If a sentence goes wrong, pause 2 seconds and read the whole paragraph
again, then cut the bad take out before the next step. Say "three thousand two hundred and seventy-six" in full.
Voice Memos files cannot be read in place, so drag the recording to Downloads first, then convert it (replace
`Recording.m4a` with the real file name):

```sh
ffmpeg -i ~/Downloads/Recording.m4a -codec:a libmp3lame -q:a 2 "/Users/arvind/Documents/Hackathons/QNX Global Hackathon 2026/valkey-qnx/video/voiceover.mp3"
```

**2. Build the video with the voice.** The first command installs the pinned packages (once), the second runs
the voice step (`video/scripts/voice.mjs`: split, level, time the scenes and subtitles, and print the scene
table), and the third renders the take and the graphic scenes with your voice.

```sh
npm --prefix "/Users/arvind/Documents/Hackathons/QNX Global Hackathon 2026/valkey-qnx/video" install
npm --prefix "/Users/arvind/Documents/Hackathons/QNX Global Hackathon 2026/valkey-qnx/video" run voice
npm --prefix "/Users/arvind/Documents/Hackathons/QNX Global Hackathon 2026/valkey-qnx/video" run render
```

Outputs, in `video/out/`: `valkey-qnx-demo-draft-nosubs.mp4` (upload this one, with the `.srt`),
`valkey-qnx-demo-draft.srt`, and `valkey-qnx-demo-draft.mp4` (subtitles burned in, the alternative if you would
rather not upload the `.srt`). The voice step stops with a message if the film would run over 2:58 and if it
found the wrong number of paragraphs, and in the second case it prints the gaps. Run
`npm --prefix video run voice -- --min-silence 1.4` until it passes, then add `"voice": { "minSilence": 1.4 }` to
`video/kit.config.json`, because render runs the voice step again without the flag, and render again. See "Fix a
mis-split" in `video/README.md` for the other options.

**3. Check the length** (must print a number under 180):

```sh
ffprobe -v error -show_entries format=duration -of default=nw=1:nk=1 "/Users/arvind/Documents/Hackathons/QNX Global Hackathon 2026/valkey-qnx/video/out/valkey-qnx-demo-draft-nosubs.mp4"
```

The voice step already refuses a film over 2:58, so this is a second check.

**4. Upload.** On YouTube, upload `video/out/valkey-qnx-demo-draft-nosubs.mp4`, paste the title, description and
tags above, set the thumbnail, add the `.srt`, choose Public, then open the link in a private window to confirm
it plays logged out. Paste the URL into "Demo video URL" in [SUBMISSION.md](SUBMISSION.md) and on Devpost.
`video/README.md` asks to commit `video/voiceover.mp3` and `video/src/voice-timing.json` afterwards, so the
repo rebuilds the same video on any machine.
