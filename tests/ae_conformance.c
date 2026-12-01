/* ae_conformance.c: one file-event test suite for every ae backend.
 *
 * It uses only the public ae API (aeCreateFileEvent, aeProcessEvents, ...),
 * so the same source runs against:
 *   - kqueue on macOS and epoll on Linux (the reference behavior);
 *   - ae_qnx.c on macOS, against the qnxsim kernel model (`make test`);
 *   - ae_qnx.c on the QNX 8.0 VM, against the real kernel (Windows phase).
 *
 * Output is TAP: one "ok N - name" or "not ok N - name" line per check,
 * then a summary line. Exit status is the number of failures (capped). */
#include "fmacros.h" /* first, as in every Valkey source file (glibc: no _XOPEN_SOURCE redefinition) */

#include <errno.h>
#include <pthread.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/resource.h>
#include <sys/socket.h>
#include <time.h>
#include <unistd.h>

#include "ae.h"
#include "monotonic.h"

#ifdef QNXSIM
#include <sys/neutrino.h>
#endif

#define MAX_FIRED 4096

static int checks, failures;
static int fired_fd[MAX_FIRED], fired_mask[MAX_FIRED], nfired;
static int timer_fired;

static void check(int cond, const char *name) {
    checks++;
    if (!cond) failures++;
    printf("%sok %d - %s\n", cond ? "" : "not ", checks, name);
    fflush(stdout);
}

static void onFile(aeEventLoop *el, int fd, void *clientData, int mask) {
    (void)el;
    (void)clientData;
    if (nfired < MAX_FIRED) {
        fired_fd[nfired] = fd;
        fired_mask[nfired] = mask;
        nfired++;
    }
}

/* Handler that deletes the read event of the fd passed as clientData. */
static void onFileDeleteOther(aeEventLoop *el, int fd, void *clientData, int mask) {
    onFile(el, fd, NULL, mask);
    aeDeleteFileEvent(el, (int)(long)clientData, AE_READABLE);
}

static long long onTimer(aeEventLoop *el, long long id, void *clientData) {
    (void)el;
    (void)id;
    (void)clientData;
    timer_fired = 1;
    return AE_NOMORE;
}

static int firedCount(int fd, int mask) {
    int n = 0;
    for (int i = 0; i < nfired; i++)
        if (fired_fd[i] == fd && (fired_mask[i] & mask)) n++;
    return n;
}

static long long nowMs(void) {
    struct timespec ts;
    clock_gettime(CLOCK_MONOTONIC, &ts);
    return (long long)ts.tv_sec * 1000 + ts.tv_nsec / 1000000;
}

/* One non-blocking round. */
static void roundNow(aeEventLoop *el) {
    nfired = 0;
    aeProcessEvents(el, AE_FILE_EVENTS | AE_DONT_WAIT);
}

/* Block until a file event fires or ms elapse. Returns elapsed ms. */
static long long roundWait(aeEventLoop *el, int ms) {
    nfired = 0;
    timer_fired = 0;
    long long id = aeCreateTimeEvent(el, ms, onTimer, NULL, NULL);
    long long start = nowMs();
    aeProcessEvents(el, AE_ALL_EVENTS);
    long long elapsed = nowMs() - start;
    if (!timer_fired) aeDeleteTimeEvent(el, id);
    return elapsed;
}

static void pairOrDie(int sv[2]) {
    if (socketpair(AF_UNIX, SOCK_STREAM, 0, sv) == -1) {
        perror("socketpair");
        exit(100);
    }
}

static void writeByte(int fd) {
    if (write(fd, "x", 1) != 1) {
        perror("write");
        exit(100);
    }
}

static void testBasics(void) {
    aeEventLoop *el = aeCreateEventLoop(64);
    int sv[2];
    pairOrDie(sv);

    aeCreateFileEvent(el, sv[0], AE_READABLE, onFile, NULL);
    roundNow(el);
    check(nfired == 0, "idle socket reports nothing");

    writeByte(sv[1]);
    roundWait(el, 1000);
    check(firedCount(sv[0], AE_READABLE) == 1, "readable fires after the peer writes");

    roundWait(el, 1000);
    check(firedCount(sv[0], AE_READABLE) == 1, "unread data fires again (level-triggered)");

    aeDeleteFileEvent(el, sv[0], AE_READABLE);
    roundNow(el);
    check(nfired == 0, "deleted read event stays quiet with data pending");

    char c;
    check(read(sv[0], &c, 1) == 1, "drain the pending byte");

    aeCreateFileEvent(el, sv[0], AE_WRITABLE, onFile, NULL);
    roundWait(el, 1000);
    check(firedCount(sv[0], AE_WRITABLE) == 1, "writable fires at once on an empty socket");
    aeDeleteFileEvent(el, sv[0], AE_WRITABLE);

    aeCreateFileEvent(el, sv[0], AE_READABLE, onFile, NULL);
    aeCreateFileEvent(el, sv[0], AE_WRITABLE, onFile, NULL);
    roundWait(el, 1000);
    check(firedCount(sv[0], AE_WRITABLE) == 1 && firedCount(sv[0], AE_READABLE) == 0,
          "adding write to a read event reports write only");

    aeDeleteFileEvent(el, sv[0], AE_WRITABLE);
    writeByte(sv[1]);
    roundWait(el, 1000);
    check(firedCount(sv[0], AE_READABLE) == 1 && firedCount(sv[0], AE_WRITABLE) == 0,
          "removing write keeps read working");
    check(read(sv[0], &c, 1) == 1, "drain the second byte");

    aeDeleteFileEvent(el, sv[0], AE_READABLE);
    close(sv[0]);
    close(sv[1]);
    aeDeleteEventLoop(el);
}

static void testHangups(void) {
    aeEventLoop *el = aeCreateEventLoop(64);
    int sv[2], pfd[2];
    char c;

    pairOrDie(sv);
    aeCreateFileEvent(el, sv[0], AE_READABLE, onFile, NULL);
    roundNow(el);
    close(sv[1]);
    roundWait(el, 1000);
    check(firedCount(sv[0], AE_READABLE) == 1, "peer close wakes the reader");
    check(read(sv[0], &c, 1) == 0, "read() then returns EOF");
    aeDeleteFileEvent(el, sv[0], AE_READABLE);
    close(sv[0]);

    if (pipe(pfd) == -1) exit(100);
    aeCreateFileEvent(el, pfd[0], AE_READABLE, onFile, NULL);
    roundNow(el);
    close(pfd[1]);
    roundWait(el, 1000);
    check(firedCount(pfd[0], AE_READABLE) == 1, "pipe writer close wakes the reader");
    aeDeleteFileEvent(el, pfd[0], AE_READABLE);
    close(pfd[0]);
    aeDeleteEventLoop(el);
}

static int wake_fd;
static void *lateWriter(void *arg) {
    (void)arg;
    usleep(30 * 1000);
    writeByte(wake_fd);
    return NULL;
}

static void testWaiting(void) {
    aeEventLoop *el = aeCreateEventLoop(64);
    int sv[2];
    pthread_t t;
    pairOrDie(sv);
    aeCreateFileEvent(el, sv[0], AE_READABLE, onFile, NULL);

    long long ms = roundWait(el, 80);
    if (!(timer_fired && nfired == 0 && ms >= 70))
        printf("# idle wait: timer_fired=%d nfired=%d elapsed=%lld ms\n", timer_fired, nfired, ms);
    check(timer_fired && nfired == 0 && ms >= 70, "an idle wait lasts until the timer");

    wake_fd = sv[1];
    pthread_create(&t, NULL, lateWriter, NULL);
    ms = roundWait(el, 3000);
    pthread_join(t, NULL);
    check(firedCount(sv[0], AE_READABLE) == 1 && ms < 1000, "a blocked wait wakes when data arrives");

    aeDeleteFileEvent(el, sv[0], AE_READABLE);
    close(sv[0]);
    close(sv[1]);
    aeDeleteEventLoop(el);
}

static void testReuseAndDelete(void) {
    aeEventLoop *el = aeCreateEventLoop(64);
    int a[2], b[2];

    pairOrDie(a);
    aeCreateFileEvent(el, a[0], AE_READABLE, onFile, NULL);
    roundNow(el); /* arms a[0] */
    aeDeleteFileEvent(el, a[0], AE_READABLE);
    int old = a[0];
    close(a[0]);
    close(a[1]);
    pairOrDie(a);
    aeCreateFileEvent(el, a[0], AE_READABLE, onFile, NULL);
    writeByte(a[1]);
    roundWait(el, 1000);
    check(firedCount(a[0], AE_READABLE) == 1, a[0] == old ? "reused fd number is armed again" : "new fd after close is armed");

    /* Two readable fds; whichever handler runs first deletes the other. */
    pairOrDie(b);
    writeByte(b[1]);
    aeCreateFileEvent(el, a[0], AE_READABLE, onFileDeleteOther, (void *)(long)b[0]);
    aeCreateFileEvent(el, b[0], AE_READABLE, onFileDeleteOther, (void *)(long)a[0]);
    roundWait(el, 1000);
    check(nfired == 1, "a handler can delete another fd's event in the same round");

    aeDeleteFileEvent(el, a[0], AE_READABLE);
    aeDeleteFileEvent(el, b[0], AE_READABLE);
    close(a[0]);
    close(a[1]);
    close(b[0]);
    close(b[1]);
    aeDeleteEventLoop(el);
}

static void testResize(void) {
    aeEventLoop *el = aeCreateEventLoop(16);
    int sv[2];
    int pad[24];
    int npad = 0;

    /* Push fd numbers past the original set size. */
    while (npad < 24 && (pad[npad] = dup(0)) != -1 && pad[npad] < 20) npad++;
    pairOrDie(sv);
    check(aeCreateFileEvent(el, sv[0], AE_READABLE, onFile, NULL) == AE_ERR, "fd past setsize is refused");
    check(aeResizeSetSize(el, 256) == AE_OK, "grow the set");
    check(aeCreateFileEvent(el, sv[0], AE_READABLE, onFile, NULL) == AE_OK, "fd fits after growing");
    writeByte(sv[1]);
    roundWait(el, 1000);
    check(firedCount(sv[0], AE_READABLE) == 1, "events work after growing");
    check(aeResizeSetSize(el, 8) == AE_ERR, "shrinking below maxfd is refused");
    aeDeleteFileEvent(el, sv[0], AE_READABLE);
    close(sv[0]);
    close(sv[1]);
    for (int i = 0; i <= npad && i < 24; i++)
        if (pad[i] >= 0) close(pad[i]);
    aeDeleteEventLoop(el);
}

static void testManyFds(int npairs, const char *label) {
    char name[160];
    aeEventLoop *el = aeCreateEventLoop(npairs * 2 + 64);
    int (*sv)[2] = calloc(npairs, sizeof(*sv));

    for (int i = 0; i < npairs; i++) {
        pairOrDie(sv[i]);
        aeCreateFileEvent(el, sv[i][0], AE_READABLE, onFile, NULL);
    }
    roundNow(el);
    snprintf(name, sizeof(name), "%s: %d idle sockets report nothing", label, npairs);
    check(nfired == 0, name);

    int one = npairs / 3;
    writeByte(sv[one][1]);
    roundWait(el, 1000);
    snprintf(name, sizeof(name), "%s: one active among %d fires exactly once", label, npairs);
    check(nfired == 1 && firedCount(sv[one][0], AE_READABLE) == 1, name);
    char c;
    if (read(sv[one][0], &c, 1) != 1) exit(100);

    int picks[3] = {0, npairs / 2, npairs - 1};
    for (int k = 0; k < 3; k++) writeByte(sv[picks[k]][1]);
    /* Let all three land, then collect them in one or more rounds. */
    usleep(20 * 1000);
    int seen = 0;
    for (int tries = 0; tries < 5 && seen < 3; tries++) {
        roundWait(el, 200);
        for (int k = 0; k < 3; k++) {
            if (firedCount(sv[picks[k]][0], AE_READABLE)) {
                if (read(sv[picks[k]][0], &c, 1) == 1) seen++;
            }
        }
    }
    snprintf(name, sizeof(name), "%s: three active among %d all fire", label, npairs);
    check(seen == 3, name);

    for (int i = 0; i < npairs; i++) {
        aeDeleteFileEvent(el, sv[i][0], AE_READABLE);
        close(sv[i][0]);
        close(sv[i][1]);
    }
    free(sv);
    aeDeleteEventLoop(el);
}

#ifdef QNXSIM
/* ae_qnx.c binds each registered event to one server (io-sock or the pipe
 * manager), so it refuses descriptors that neither serves, the way epoll
 * refuses regular files. The ALLOW_ANY_SERVER build accepts them. */
static void testRefusedKinds(void) {
    aeEventLoop *el = aeCreateEventLoop(64);
    FILE *f = tmpfile();
    if (f == NULL) exit(100);
    int rc = aeCreateFileEvent(el, fileno(f), AE_READABLE, onFile, NULL);
#if AE_QNX_ANY_SERVER
    check(rc == AE_OK, "ALLOW_ANY_SERVER build: a regular file is accepted");
#else
    check(rc == AE_ERR && errno == ENOTSUP, "a regular file is refused with ENOTSUP");
#endif
    if (rc == AE_OK) aeDeleteFileEvent(el, fileno(f), AE_READABLE);
    fclose(f);
    aeDeleteEventLoop(el);
}
#endif

static void raiseFdLimit(int want) {
    struct rlimit rl;
    if (getrlimit(RLIMIT_NOFILE, &rl) == 0 && rl.rlim_cur < (rlim_t)want) {
        rl.rlim_cur = (rl.rlim_max == RLIM_INFINITY || rl.rlim_max >= (rlim_t)want) ? (rlim_t)want : rl.rlim_max;
        setrlimit(RLIMIT_NOFILE, &rl);
    }
}

int main(int argc, char **argv) {
    int npairs = argc > 1 ? atoi(argv[1]) : 1000;

    monotonicInit();
    raiseFdLimit(npairs * 2 + 256);

    aeEventLoop *probe = aeCreateEventLoop(16);
    printf("# backend: %s\n", aeGetApiName());
    aeDeleteEventLoop(probe);

    testBasics();
    testHangups();
    testWaiting();
    testReuseAndDelete();
    testResize();
    testManyFds(npairs, "default limit");
#ifdef QNXSIM
    /* 40 registered events for 2,000+ fds: buckets are shared ~50 ways. */
    qnxsim_set_event_limit(40);
    testManyFds(npairs, "40 registered events");
    testRefusedKinds();
    struct qnxsim_stats st;
    qnxsim_get_stats(&st);
    printf("# qnxsim: ionotify=%ld arms=%ld pulses=%ld merged=%ld cancelled_by_poll=%ld refused=%ld\n",
           st.ionotify_calls, st.arms, st.pulses, st.merged_pulses, st.cancelled_by_poll, st.refused_deliveries);
    /* Sockets and pipes each got an event their own server may deliver. */
    check(st.refused_deliveries == 0, "every pulse came from the server its event is bound to");
#endif

    printf("# %d/%d passed\n", checks - failures, checks);
    return failures > 100 ? 100 : failures;
}
