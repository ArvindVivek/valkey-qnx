// Everything entry-specific that is not picture: the timeline, the narration and every number on screen.
// Numbers in the take scenes are read from the take (footage/take.events.json); the numbers below appear only in
// the graphic scenes, and each names the file it came from. Ratios are from the quiet-machine run of 2026-12-01.
import { withVoice, type SceneSpec } from './kit/timing';
import voiceTiming from './voice-timing.json';
export const product = {
  name: 'valkey-qnx',
  tagline: 'An event loop for Valkey on QNX 8.0, built on ionotify.',
  target: '8.0 · QEMU guest',
  repo: 'github.com/ArvindVivek/valkey-qnx',
  license: 'BSD 3-Clause',
  category: 'Open-Source Contribution & Ports',
  event: 'QNX Global Hackathon 2026',
  upstream: 'Valkey 9.2.1',
};

// The scene times and the words are copied from docs/voiceover-script.md. To re-time a scene, change its start
// and end here (and the scenes after it); every cue inside a scene follows the words. A scene whose id is in
// footage/EDL.json shows its stretch of the take, fitted to the scene's length by scripts/take.mjs.
const baseScenes: SceneSpec[] = [
  { id: 'cold', label: '', start: 0, end: 14, narration: 'Valkey is an in-memory database that many services depend on. On QNX 8.0 the stock build exits at start-up, because it cannot create its event loop.' },
  { id: 'wall', label: '', start: 14, end: 35, narration: 'QNX has no epoll and no kqueue, so Valkey falls back to select, which watches at most 256 descriptors here. Capped at 127 clients the server starts. Three hundred idle clients then try to connect: it holds 127, and the next connection fails. The counter on the right is refused as well.' },
  { id: 'buckets', label: 'What is specific to QNX', start: 35, end: 51, narration: 'The new backend arms each connection with ionotify, and the kernel sends a pulse to a channel when data arrives. A process may register 256 such events, so connections share them in buckets, and a pulse asks about one bucket only.' },
  { id: 'past', label: '', start: 51, end: 75, narration: "The same server, built with the new backend, starts with its default settings and reports the qnx event loop and a limit of ten thousand clients. Three thousand idle connections then open one after another. The count passes 127 without a pause and settles at 3,001, which includes the counter's own connection." },
  { id: 'answers', label: '', start: 75, end: 93, narration: 'The server still answers at once. Its main thread waits in a QNX message receive and wakes only when a pulse arrives, then asks about the bucket that pulsed. The event-loop conformance suite passes all forty of its tests on QNX.' },
  { id: 'msgsend', label: '', start: 93, end: 108, narration: 'A module adds a second way in. A client on the same device sends a command with MsgSend and reads the reply, with no socket and no TCP. The key it sets is the key a network client reads.' },
  { id: 'race', label: '', start: 108, end: 130, narration: 'Finally the new loop runs back to back against select, rebuilt for four thousand sockets, on the same guest. With one active client among three thousand idle ones it serves about eleven times the requests in this run. With five hundred busy clients it is slower, and that row is shown too.' },
  { id: 'ratios', label: 'The published numbers', start: 130, end: 145, narration: 'Over repeated runs the medians are 9.5 to 10.6 times with one active client, and 0.65 to 0.77 with five hundred. The slow corner has a measured cause: one ionotify call costs about twenty-one select checks.' },
  { id: 'suite', label: 'Valkey test suite on QNX', start: 145, end: 160, narration: "Valkey's own test suite ran against the server on QNX. The first run had nine failures: five from decimal printing in the C library, since fixed, and four from the test set-up. Now 3,276 tests pass and none fail." },
  { id: 'close', label: '', start: 160, end: 173, narration: 'The entry holds three patches, a recipe for the QNX ports collection and a codelab. Every number was measured on QNX 8.0 in a QEMU virtual machine, not on device hardware.' },
];

// With a recording (npm run voice), every scene's start and end follow its real voice: see video/README.md.
export const scenes: SceneSpec[] = withVoice(baseScenes, voiceTiming as never);

export const scene = (id: string): SceneSpec => {
  const s = scenes.find((x) => x.id === id);
  if (!s) throw new Error(`no scene "${id}"`);
  return s;
};

export const TARGET_CAPTION = 'QNX 8.0 in a QEMU/KVM virtual machine, not device hardware';

// ---- numbers -----------------------------------------------------------------------------------
// Every figure drawn in the video is here, with the evidence file it came from.
export const numbers = {
  note: 'quiet-machine run of 2026-12-01 for the ratios; the other figures are from the runs in evidence/vm',
  connections: { shown: 3000, held: 3001, source: 'evidence/vm/m1.txt, clip 2 (connected_clients:3001)' },
  selectLimit: { descriptors: 256, source: 'evidence/vm/probe.txt, P8 (FD_SETSIZE 256)' },
  registrations: { limit: 256, source: 'evidence/vm/probe.txt, P8 (RLIMIT_SIGEVENT_NP soft 256, hard 256)' },
  maxclients: { starts: 127, fails: 128, source: 'evidence/vm/summary.txt (T4), t4-127.log, t4-128.log; clip 1' },
  // 3000 sockets in 256 groups is 11.7 sockets a group: arithmetic on the two numbers above, not a measurement.
  // With defaults: 256 events - 32 kept in reserve = 224, one of them the pipe event.
  buckets: { count: 223, quiet: 55, busy: 168, source: 'docs/design.md, section 4 (sizing the bucket budget)' },
  perGroup: { sockets: 12, of: 3000, groups: 256, source: 'arithmetic: 3000 / 256 = 11.7' },
  suite: {
    first: { ok: 3267, err: 9, source: 'git show 82a0d42:evidence/vm/t1-qnx.txt, its own summary line: "3267 passed, 9 failed"' },
    now: { ok: 3276, err: 0, source: 'evidence/vm/t1-qnx.txt, its own summary line: "3276 passed, 0 failed"; clip 4' },
    causes: [
      { count: 5, text: 'decimal printing in libc, fixed', source: 'evidence/vm/longdouble.txt, ld_fixed17.txt' },
      { count: 4, text: 'test set-up', source: 'evidence/vm/clock-offset.txt, clock-sync.txt' },
    ],
    loopTests: { conformance: '40/40', fileEvents: '7/7', source: 'evidence/vm/summary.txt (T3, T2); clip 3' },
  },
  ratios: {
    idleActive1: { label: '3000 idle, 1 active', lo: 9.52, hi: 10.6, source: 'evidence/vm/ab/ratios.csv (3000,1 rows: GET and SET, pipeline 1 and 16)' },
    idleActive500: { label: '3000 idle, 500 active', lo: 0.65, hi: 0.77, source: 'evidence/vm/ab/ratios.csv (3000,500 rows: GET and SET, pipeline 1 and 16)' },
  },
  cost: {
    ionotify: { lo: 7075, hi: 7283, source: 'evidence/vm/notify-cost.txt (1500 sockets, medians of three runs: POLL and POLLARM)' },
    select: { ns: 338, source: 'evidence/vm/notify-cost.txt (select() per fd)' },
    times: { value: 21, upTo: 22, source: 'evidence/vm/notify-cost.txt (21 and 22 times select)' },
  },
  environment: 'one QNX 8.0 x86_64 guest under QEMU 10.2.1 with KVM inside WSL2, idle PC (evidence/vm/ab/host-load.txt)',
};
