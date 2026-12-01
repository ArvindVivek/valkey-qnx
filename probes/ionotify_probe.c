/* ionotify_probe.c: day-1 checks of the QNX 8.0 behavior ae_qnx.c relies on.
 *
 * Run it on the QNX VM and keep the output as evidence:
 *     ./ionotify_probe | tee ionotify-probe.txt
 * docs/day1-probes.md says what each result means and which design choice
 * it confirms or changes. The probe never asserts; it reports what the
 * kernel did. Each line starts with the probe id, so results diff cleanly.
 *
 * It also builds on macOS against tests/qnxsim (make test). That run shows
 * only that the probe code works; its answers come from the model. */
#include <arpa/inet.h>
#include <errno.h>
#include <netinet/in.h>
#include <poll.h>
#include <pthread.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/iomsg.h>
#include <sys/neutrino.h>
#include <sys/resource.h>
#include <sys/select.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <time.h>
#include <unistd.h>

#define CODE (_PULSE_CODE_MINAVAIL + 5)

static int chid, coid;

static uint64_t nowUs(void) {
    struct timespec ts;
    clock_gettime(CLOCK_MONOTONIC, &ts);
    return (uint64_t)ts.tv_sec * 1000000ULL + (uint64_t)ts.tv_nsec / 1000ULL;
}

/* Wait up to ms for one pulse. Returns 1 with *p filled, 0 on timeout. */
static int waitPulse(int ms, struct _pulse *p, uint64_t *elapsed_us) {
    uint64_t ns = (uint64_t)ms * 1000000ULL;
    uint64_t start = nowUs();
    TimerTimeout(CLOCK_MONOTONIC, _NTO_TIMEOUT_RECEIVE, NULL, ms ? &ns : NULL, NULL);
    int r = MsgReceivePulse(chid, p, sizeof(*p), NULL);
    if (elapsed_us) *elapsed_us = nowUs() - start;
    if (r == -1) {
        if (errno != ETIMEDOUT) printf("   MsgReceivePulse: %s\n", strerror(errno));
        return 0;
    }
    return 1;
}

/* Count pulses that arrive within ms. */
static int countPulses(int ms) {
    struct _pulse p;
    int n = 0;
    while (waitPulse(ms, &p, NULL)) n++;
    return n;
}

static int makeEvent(struct sigevent *ev, int value, int bind_coid) {
    SIGEV_PULSE_INT_INIT(ev, coid, SIGEV_PULSE_PRIO_INHERIT, CODE, value);
    if (MsgRegisterEvent(ev, bind_coid) == -1) {
        printf("   MsgRegisterEvent(coid=%d): %s\n", bind_coid, strerror(errno));
        return -1;
    }
    return 0;
}

static int tcpPair(int sv[2]) {
    struct sockaddr_in a;
    socklen_t len = sizeof(a);
    int l = socket(AF_INET, SOCK_STREAM, 0);
    memset(&a, 0, sizeof(a));
    a.sin_family = AF_INET;
    a.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
    if (l == -1 || bind(l, (struct sockaddr *)&a, sizeof(a)) == -1 || listen(l, 4) == -1 ||
        getsockname(l, (struct sockaddr *)&a, &len) == -1) {
        perror("tcpPair listen");
        exit(2);
    }
    sv[1] = socket(AF_INET, SOCK_STREAM, 0);
    if (sv[1] == -1 || connect(sv[1], (struct sockaddr *)&a, sizeof(a)) == -1) {
        perror("tcpPair connect");
        exit(2);
    }
    sv[0] = accept(l, NULL, NULL);
    if (sv[0] == -1) {
        perror("tcpPair accept");
        exit(2);
    }
    close(l);
    return 0;
}

static const char *revStr(short re) {
    static char buf[64];
    snprintf(buf, sizeof(buf), "%s%s%s%s%s", re & POLLIN ? "IN " : "", re & POLLOUT ? "OUT " : "",
             re & POLLHUP ? "HUP " : "", re & POLLERR ? "ERR " : "", re & POLLNVAL ? "NVAL " : "");
    if (!re) snprintf(buf, sizeof(buf), "none");
    return buf;
}

static short pollNow(int fd, short events) {
    struct pollfd p = {.fd = fd, .events = events, .revents = 0};
    if (poll(&p, 1, 0) == -1) return -1;
    return p.revents;
}

static void p1RoundTrip(struct sigevent *ev) {
    int sv[2];
    struct _pulse p;
    uint64_t us;
    tcpPair(sv);
    int r = ionotify(sv[0], _NOTIFY_ACTION_POLLARM, _NOTIFY_COND_INPUT, ev);
    printf("P1 arm idle TCP socket for input: ionotify returned %d (%s)\n", r, r == -1 ? strerror(errno) : "armed");
    uint64_t t0 = nowUs();
    if (write(sv[1], "x", 1) != 1) perror("write");
    int got = waitPulse(1000, &p, &us);
    if (got)
        printf("P1 pulse after peer write: yes, %llu us after the write, code=%d value=0x%x\n",
               (unsigned long long)(nowUs() - t0), p.code, (unsigned)p.value.sival_int);
    else
        printf("P1 pulse after peer write: NO (timed out after 1 s)\n");
    /* P4: does the resource manager rewrite the value with condition bits? */
    if (got)
        printf("P4 pulse value as sent: %s (sent 0x%x, got 0x%x)\n",
               (unsigned)p.value.sival_int == 0x7u ? "unchanged" : "CHANGED", 0x7u, (unsigned)p.value.sival_int);
    close(sv[0]);
    close(sv[1]);
}

static void p2AlreadyReady(struct sigevent *ev) {
    int sv[2];
    tcpPair(sv);
    if (write(sv[1], "x", 1) != 1) perror("write");
    usleep(20000);
    int r = ionotify(sv[0], _NOTIFY_ACTION_POLLARM, _NOTIFY_COND_INPUT | _NOTIFY_COND_OUTPUT, ev);
    printf("P2 POLLARM when already readable+writable: returned 0x%x (INPUT bit %s, OUTPUT bit %s)\n", (unsigned)r,
           (r != -1 && (r & _NOTIFY_COND_INPUT)) ? "set" : "clear", (r != -1 && (r & _NOTIFY_COND_OUTPUT)) ? "set" : "clear");
    printf("P2 pulses within 200 ms after that (expect 0, nothing armed): %d\n", countPulses(200));
    close(sv[0]);
    close(sv[1]);
}

static void p3HangUp(struct sigevent *ev) {
    int sv[2];
    struct _pulse p;
    tcpPair(sv);
    ionotify(sv[0], _NOTIFY_ACTION_POLLARM, _NOTIFY_COND_INPUT, ev);
    close(sv[1]);
    int got = waitPulse(1000, &p, NULL);
    short re = pollNow(sv[0], POLLIN);
    printf("P3 TCP peer close while armed for input: pulse %s; poll() revents: %s\n", got ? "yes" : "NO", revStr(re));
    char c;
    printf("P3 read() after peer close returns %zd\n", read(sv[0], &c, 1));
    close(sv[0]);

    tcpPair(sv);
    ionotify(sv[0], _NOTIFY_ACTION_POLLARM, _NOTIFY_COND_INPUT, ev);
    shutdown(sv[1], SHUT_WR);
    got = waitPulse(1000, &p, NULL);
    printf("P3 TCP peer half-close (SHUT_WR): pulse %s; poll() revents: %s\n", got ? "yes" : "NO",
           revStr(pollNow(sv[0], POLLIN)));
    close(sv[0]);
    close(sv[1]);
}

static void p5Pipe(struct sigevent *ev) {
    int pf[2];
    struct _pulse p;
    if (pipe(pf) == -1) return;
    int r = ionotify(pf[0], _NOTIFY_ACTION_POLLARM, _NOTIFY_COND_INPUT, ev);
    printf("P5 arm pipe read end: returned %d (%s)\n", r, r == -1 ? strerror(errno) : "ok");
    if (write(pf[1], "x", 1) != 1) perror("write");
    printf("P5 pipe data: pulse %s\n", waitPulse(1000, &p, NULL) ? "yes" : "NO");
    char c;
    if (read(pf[0], &c, 1) != 1) perror("read");
    ionotify(pf[0], _NOTIFY_ACTION_POLLARM, _NOTIFY_COND_INPUT, ev);
    close(pf[1]);
    int got = waitPulse(1000, &p, NULL);
    printf("P5 pipe writer close: pulse %s; poll() revents: %s\n", got ? "yes" : "NO", revStr(pollNow(pf[0], POLLIN)));
    close(pf[0]);
}

static void p6Reuse(struct sigevent *shared) {
    int a[2], b[2];
    tcpPair(a);
    tcpPair(b);
    int ra = ionotify(a[0], _NOTIFY_ACTION_POLLARM, _NOTIFY_COND_INPUT, shared);
    int rb = ionotify(b[0], _NOTIFY_ACTION_POLLARM, _NOTIFY_COND_INPUT, shared);
    printf("P6 one ALLOW_ANY_SERVER event armed on two sockets: %d / %d (%s)\n", ra, rb,
           (ra == -1 || rb == -1) ? strerror(errno) : "both accepted");
    if (write(a[1], "x", 1) != 1 || write(b[1], "x", 1) != 1) perror("write");
    printf("P6 pulses after both peers write (1 = merged, 2 = separate): %d\n", countPulses(300));

    /* An event bound to socket a, armed on socket b. */
    struct sigevent bound;
    if (makeEvent(&bound, 0x9, a[0]) == 0) {
        char c;
        if (read(b[0], &c, 1) != 1) perror("read");
        int r = ionotify(b[0], _NOTIFY_ACTION_POLLARM, _NOTIFY_COND_INPUT, &bound);
        if (write(b[1], "x", 1) != 1) perror("write");
        printf("P6 event bound to fd a, armed on fd b: ionotify %d; pulses delivered: %d\n", r, countPulses(300));
        MsgUnregisterEvent(&bound);
    }
    close(a[0]);
    close(a[1]);
    close(b[0]);
    close(b[1]);
}

static void p7Rearm(struct sigevent *ev) {
    int sv[2];
    tcpPair(sv);
    ionotify(sv[0], _NOTIFY_ACTION_POLLARM, _NOTIFY_COND_INPUT, ev);
    ionotify(sv[0], _NOTIFY_ACTION_POLLARM, _NOTIFY_COND_INPUT, ev);
    if (write(sv[1], "x", 1) != 1) perror("write");
    printf("P7 same fd armed twice, one write: %d pulse(s)\n", countPulses(300));
    close(sv[0]);
    close(sv[1]);
}

static void p8Limits(void) {
    struct rlimit rl;
    if (getrlimit(RLIMIT_SIGEVENT_NP, &rl) == 0)
        printf("P8 RLIMIT_SIGEVENT_NP: soft %lld, hard %lld\n", (long long)rl.rlim_cur, (long long)rl.rlim_max);
    else
        printf("P8 RLIMIT_SIGEVENT_NP: getrlimit failed: %s\n", strerror(errno));
    /* Report only. The docs give 256 as the hard limit, and raising it
     * needs PROCMGR_AID_RLIMIT, so ae_qnx.c never tries. */

    static struct sigevent evs[10000];
    int n = 0;
    for (; n < 10000; n++) {
        SIGEV_PULSE_INT_INIT(&evs[n], coid, SIGEV_PULSE_PRIO_INHERIT, CODE, n);
        if (MsgRegisterEvent(&evs[n], _NTO_REGEVENT_ALLOW_ANY_SERVER) == -1) break;
    }
    printf("P8 MsgRegisterEvent until failure: %d registered, then %s\n", n, n < 10000 ? strerror(errno) : "no failure");
    for (int i = 0; i < n; i++) MsgUnregisterEvent(&evs[i]);

    if (getrlimit(RLIMIT_NOFILE, &rl) == 0)
        printf("P8 RLIMIT_NOFILE: soft %lld, hard %lld; FD_SETSIZE %d\n", (long long)rl.rlim_cur, (long long)rl.rlim_max,
               (int)FD_SETSIZE);
}

/* P11: events registered against anchors, without ALLOW_ANY_SERVER, the way
 * ae_qnx.c registers them by default. An anchor is a descriptor kept open
 * only so an event can be bound to its server: an unconnected socket for
 * io-sock, the read end of a pipe for the pipe manager. */
static void p11Anchors(void) {
    int anchor = socket(AF_INET, SOCK_STREAM, 0);
    int ap[2];
    if (anchor == -1 || pipe(ap) == -1) {
        printf("P11 anchor setup failed: %s\n", strerror(errno));
        return;
    }
    close(ap[1]);
    struct stat st;
    int sock_ok = fstat(anchor, &st) == 0 && S_ISSOCK(st.st_mode);
    int fifo_ok = fstat(ap[0], &st) == 0 && S_ISFIFO(st.st_mode);
    printf("P11 fstat: socket is S_IFSOCK %s, pipe is S_IFIFO %s\n", sock_ok ? "yes" : "NO", fifo_ok ? "yes" : "NO");

    struct sigevent sev, pev;
    if (makeEvent(&sev, 0x11, anchor) == -1) return;
    if (makeEvent(&pev, 0x12, ap[0]) == -1) {
        MsgUnregisterEvent(&sev);
        return;
    }
    printf("P11 events registered against a socket anchor (fd %d) and a pipe anchor (fd %d)\n", anchor, ap[0]);

    char c;
    int t[2], u[2], s[2], q[2];
    tcpPair(t);
    int r = ionotify(t[0], _NOTIFY_ACTION_POLLARM, _NOTIFY_COND_INPUT, &sev);
    if (write(t[1], "x", 1) != 1) perror("write");
    printf("P11a socket-bound event armed on a TCP socket: ionotify %d; pulses after a peer write: %d (1 = works)\n", r,
           countPulses(300));
    if (read(t[0], &c, 1) != 1) perror("read");

    if (socketpair(AF_UNIX, SOCK_STREAM, 0, s) == -1) {
        perror("socketpair");
        exit(2);
    }
    r = ionotify(s[0], _NOTIFY_ACTION_POLLARM, _NOTIFY_COND_INPUT, &sev);
    if (write(s[1], "x", 1) != 1) perror("write");
    printf("P11b socket-bound event armed on an AF_UNIX socket: ionotify %d; pulses after a peer write: %d (1 = works)\n",
           r, countPulses(300));

    if (pipe(q) == -1) {
        perror("pipe");
        exit(2);
    }
    r = ionotify(q[0], _NOTIFY_ACTION_POLLARM, _NOTIFY_COND_INPUT, &pev);
    if (write(q[1], "x", 1) != 1) perror("write");
    printf("P11c pipe-bound event armed on another pipe: ionotify %d; pulses after a write: %d (1 = works)\n", r,
           countPulses(300));
    if (read(q[0], &c, 1) != 1) perror("read");

    tcpPair(u);
    int ra = ionotify(t[0], _NOTIFY_ACTION_POLLARM, _NOTIFY_COND_INPUT, &sev);
    int rb = ionotify(u[0], _NOTIFY_ACTION_POLLARM, _NOTIFY_COND_INPUT, &sev);
    if (write(t[1], "x", 1) != 1 || write(u[1], "x", 1) != 1) perror("write");
    printf("P11d socket-bound event armed on two sockets: %d / %d; pulses after both write: %d (1 = merged, 2 = separate)\n",
           ra, rb, countPulses(300));
    if (read(t[0], &c, 1) != 1 || read(u[0], &c, 1) != 1) perror("read");

    r = ionotify(q[0], _NOTIFY_ACTION_POLLARM, _NOTIFY_COND_INPUT, &sev);
    if (write(q[1], "x", 1) != 1) perror("write");
    printf("P11e socket-bound event armed on a pipe (wrong server): ionotify %d (%s); pulses after a write: %d "
           "(0 = binding enforced)\n",
           r, r == -1 ? strerror(errno) : "accepted", countPulses(300));
    if (read(q[0], &c, 1) != 1) perror("read");

    close(anchor);
    r = ionotify(t[0], _NOTIFY_ACTION_POLLARM, _NOTIFY_COND_INPUT, &sev);
    if (write(t[1], "x", 1) != 1) perror("write");
    printf("P11f socket anchor closed, event armed on a TCP socket: ionotify %d; pulses: %d "
           "(1 = bound to the server, 0 = bound to the anchor)\n",
           r, countPulses(300));

    MsgUnregisterEvent(&sev);
    MsgUnregisterEvent(&pev);
    close(ap[0]);
    int fds[] = {t[0], t[1], u[0], u[1], s[0], s[1], q[0], q[1]};
    for (size_t i = 0; i < sizeof(fds) / sizeof(fds[0]); i++) close(fds[i]);
}

static void *sendLate(void *arg) {
    (void)arg;
    usleep(500000);
    MsgSendPulse(coid, -1, CODE, 0x55);
    return NULL;
}

static void p9Timeouts(void) {
    struct _pulse p;
    uint64_t t0 = nowUs();
    TimerTimeout(CLOCK_MONOTONIC, _NTO_TIMEOUT_RECEIVE, NULL, NULL, NULL);
    int r = MsgReceivePulse(chid, &p, sizeof(p), NULL);
    int err = errno;
    printf("P9 TimerTimeout(NULL time) then receive on empty channel: %s after %llu us\n",
           r == -1 ? strerror(err) : "got a pulse", (unsigned long long)(nowUs() - t0));

    /* Time 0: a helper sends a pulse after 500 ms, so the probe cannot hang. */
    pthread_t t;
    pthread_create(&t, NULL, sendLate, NULL);
    uint64_t zero = 0;
    t0 = nowUs();
    TimerTimeout(CLOCK_MONOTONIC, _NTO_TIMEOUT_RECEIVE, NULL, &zero, NULL);
    r = MsgReceivePulse(chid, &p, sizeof(p), NULL);
    err = errno;
    unsigned long long us = (unsigned long long)(nowUs() - t0);
    printf("P9 TimerTimeout(time 0) then receive on empty channel: %s after %llu us (%s)\n",
           r == -1 ? strerror(err) : "got the late pulse", us, us > 400000 ? "time 0 BLOCKS" : "time 0 is immediate");
    pthread_join(t, NULL);
    countPulses(50);
}

static void p10PollCancels(struct sigevent *ev) {
    int sv[2];
    tcpPair(sv);
    ionotify(sv[0], _NOTIFY_ACTION_POLLARM, _NOTIFY_COND_INPUT, ev);
    pollNow(sv[0], POLLIN);
    if (write(sv[1], "x", 1) != 1) perror("write");
    int n = countPulses(300);
    printf("P10 arm, then poll() the same fd, then peer writes: %d pulse(s) (0 = poll() cancelled the arm)\n", n);
    close(sv[0]);
    close(sv[1]);
}

int main(void) {
#ifdef QNXSIM
    printf("# ionotify_probe on the qnxsim model (host build): results describe the model, not QNX\n");
#else
    printf("# ionotify_probe on QNX\n");
#endif
    chid = ChannelCreate(_NTO_CHF_PRIVATE | _NTO_CHF_FIXED_PRIORITY);
    coid = ConnectAttach(0, 0, chid, _NTO_SIDE_CHANNEL, _NTO_COF_CLOEXEC);
    if (chid == -1 || coid == -1) {
        printf("P0 channel setup failed: %s\n", strerror(errno));
        return 1;
    }
    struct sigevent ev;
    if (makeEvent(&ev, 0x7, _NTO_REGEVENT_ALLOW_ANY_SERVER) == -1) return 1;
    printf("P0 channel %d, side connection %d, ALLOW_ANY_SERVER event registered\n", chid, coid);

    p1RoundTrip(&ev);
    p2AlreadyReady(&ev);
    p3HangUp(&ev);
    p5Pipe(&ev);
    p6Reuse(&ev);
    p7Rearm(&ev);
    p10PollCancels(&ev);
    p11Anchors();
    p9Timeouts();
    MsgUnregisterEvent(&ev);
    p8Limits();
    printf("# done\n");
    return 0;
}
