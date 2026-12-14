# YouTube upload sheet: Valkey for QNX

**Title** (under 100 characters)

Valkey for QNX: an ionotify event loop that holds thousands of clients on QNX 8.0

**Description**

```
Valkey, the open-source in-memory database, doesn't start on QNX 8.0 out of the box, because QNX has no epoll, so Valkey falls back to select(), which on QNX can watch only 256 sockets. I ported it with a new event loop built on QNX's ionotify() and pulses, where sockets share the 256 events a process may register in groups, and a pulse wakes only the group that has work.

Most of the video is one real screen recording made on QNX 8.0 in a QEMU/KVM virtual machine (inside WSL2 on Windows 11), not on device hardware. In it the stock build exits at start-up, the select() build stops at 127 clients, and the patched server starts with its default settings and holds 3000 idle clients (3,001 with the counter's own connection) while it keeps answering. A client then reaches it over MsgSend with no TCP, and the new loop races select() on the same guest. The numbers after the recording are the published ratios over repeated runs, 9.5 to 10.6 times the requests with one active client among 3000 idle ones and 0.65 to 0.77 with 500 busy clients, and Valkey's own test suite, which passes 3276 tests with 0 failures.

0:00 Stock Valkey fails to start
0:12 The select() wall at 127 clients
0:32 What is specific to QNX
0:49 Past the wall: 3000 idle clients
1:10 It still answers
1:25 A second way in with MsgSend
1:37 The race against select()
1:55 The published numbers
2:11 Valkey's test suite on QNX
2:28 What is in the entry

Code, patches, logs behind every number and a codelab: https://github.com/ArvindVivek/valkey-qnx

Built for the QNX Global Hackathon.
```

**Tags**

QNX, QNX 8.0, Valkey, Redis, ionotify, event loop, porting, open source, embedded, real-time operating system, C, QEMU

**Visibility:** Public (Devpost rejects unlisted and private videos)

**Category:** Science & Technology

**Made for kids:** No

**Thumbnail:** `media/thumbnail.png` (1280x720, 16:9)

**Subtitles:** upload `video/out/valkey-qnx-demo-draft.srt` under Subtitles, English.

## Upload steps

All paths are inside the repo, `/Users/arvind/Documents/Hackathons/QNX Global Hackathon 2026/valkey-qnx`.

The film is built with my recorded voice and runs 2:44.4. The file to upload is `video/out/valkey-qnx-demo-draft-nosubs.mp4`, and the captions are in `video/out/valkey-qnx-demo-draft.srt`.

1. Upload `video/out/valkey-qnx-demo-draft-nosubs.mp4` to YouTube.
2. Paste the title, description and tags from above, and set the thumbnail to `media/thumbnail.png`.
3. Set Category to Science & Technology and Made for kids to No.
4. Under Subtitles choose Add language > English > Upload file > "With timing", and pick `video/out/valkey-qnx-demo-draft.srt`.
5. Set Visibility to Public.
6. Paste the video URL under "Demo video URL" in [SUBMISSION.md](SUBMISSION.md) and into the Devpost form.

To rebuild the same film, run `npm --prefix video ci` and then `npm --prefix video run render`. It uses the committed `video/voiceover.mp3` and `video/voice-splits.json`.
