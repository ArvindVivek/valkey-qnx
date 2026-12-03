// Everything entry-specific that is not picture: the timeline, the narration and every number on screen.
// Each number names the file it came from. Ratios are from the quiet-machine run of 2026-12-01.
import clipsJson from './generated/clips.json';
import type { ClipData } from './kit/Terminal';
import { withVoice, type SceneSpec } from './kit/timing';
import voiceTiming from './voice-timing.json';

export const clips = clipsJson as unknown as Record<'stock' | 'port' | 'loop' | 'suite' | 'ratios', ClipData>;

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
// and end here (and the scenes after it); every cue inside a scene follows the words.
const baseScenes: SceneSpec[] = [
  {
    id: 'problem',
    label: "The problem",
    start: 0,
    end: 26,
    narration:
      "A service that keeps thousands of client connections open is moved to a new platform, and the first test is simply to start it. This is the situation of Valkey, the open-source in-memory database, on QNX, the real-time operating system found in cars and medical devices. Valkey does not start there, and the reason lies in how a server waits for network activity.",
  },
  {
    id: 'failure',
    label: "Live on QNX: the failure",
    start: 26,
    end: 56,
    narration:
      "The recording that follows is from a QNX 8.0 system. Valkey needed a patch to compile, and once built it stops at startup because it cannot create its event loop, the part of a server that watches many sockets at once. QNX has no epoll, so Valkey falls back to select, and on QNX select can watch only 256 descriptors. The server therefore starts only when limited to 127 clients, and with 128 it fails.",
  },
  {
    id: 'qnx',
    label: "What is specific to QNX",
    start: 56,
    end: 86,
    narration:
      "The remedy is a new event loop designed for QNX. Every socket is armed with a QNX call named ionotify, and when data arrives, the kernel sends a small message, called a pulse, to a channel on which the server is waiting. A process may register only 256 of these, so sockets share them in groups, and after each pulse the loop asks only the sockets in that group whether they are ready.",
  },
  {
    id: 'result',
    label: "The result",
    start: 86,
    end: 123,
    narration:
      "With the new loop, the same server starts normally. It reports its event loop as qnx, and it keeps answering while three thousand idle clients hold their connections open. Valkey's own test suite was then run against it. The first run failed nine tests, none of them in the event loop. Five were caused by the C library's printing of long double values, which was corrected, and four arose because the test client and the QNX system were two separate machines. All three thousand two hundred and seventy-six tests now pass.",
  },
  {
    id: 'numbers',
    label: "The numbers",
    start: 123,
    end: 162,
    narration:
      "The new loop was then compared with select, rebuilt for about four thousand sockets. The results come from a QEMU guest on an otherwise idle PC, not from device hardware. With one client active among three thousand idle ones, the new loop serves about ten times the requests. With five hundred busy clients on top of the idle ones, it reaches only about seven tenths of what select achieves. The cause was measured: every ionotify call is a message to the network stack, and it costs about twenty-one times what select spends on one socket.",
  },
  {
    id: 'close',
    label: "",
    start: 162,
    end: 170,
    narration:
      "The repository holds the patches, the logs behind every number, and a codelab on porting an event loop to QNX.",
  },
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
  perGroup: { sockets: 12, of: 3000, groups: 256, source: 'arithmetic: 3000 / 256 = 11.7' },
  suite: {
    first: { ok: 3267, err: 9, source: 'git show 82a0d42:evidence/vm/t1-qnx.txt, its own summary line: "3267 passed, 9 failed"' },
    now: { ok: 3276, err: 0, source: 'evidence/vm/t1-qnx.txt, its own summary line: "3276 passed, 0 failed"; clip 4' },
    causes: [
      { count: 5, text: 'long doubles printed wrongly, fixed', source: 'evidence/vm/longdouble.txt, ld_fixed17.txt' },
      { count: 4, text: 'test client and QNX on two machines', source: 'evidence/vm/clock-offset.txt, clock-sync.txt' },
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
