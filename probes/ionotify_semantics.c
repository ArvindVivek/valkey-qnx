/* ionotify_semantics: questions the second version of ae_qnx.c depends on.
 *
 *   S1  An fd armed with event A is armed again with event B before anything
 *       happens. When data arrives, which pulses come: A, B or both?
 *   S2  What does ionotify(POLLARM) report, compared with poll(), for
 *         a) data waiting            b) peer closed (FIN)
 *         c) peer reset (RST)        d) non-blocking connect() refused
 *         e) pipe with data          f) pipe whose writer closed
 *       and does an arm placed before the condition deliver a pulse?
 *   S3  An fd is armed for input and output while only output is possible.
 *       POLLARM returns OUTPUT. Is input still armed afterwards?
 *   S4  Does a second arm with the same event, with nothing ready, deliver
 *       one pulse or two when data arrives?
 *
 *   qcc -Vgcc_ntox86_64 -D_QNX_SOURCE -Wall -o ionotify_semantics ionotify_semantics.c -lsocket
 */
#include <errno.h>
#include <fcntl.h>
#include <netinet/in.h>
#include <poll.h>
#include <stdio.h>
#include <string.h>
#include <sys/iomsg.h>
#include <sys/neutrino.h>
#include <sys/socket.h>
#include <unistd.h>

#define CODE_A (_PULSE_CODE_MINAVAIL + 1)
#define CODE_B (_PULSE_CODE_MINAVAIL + 2)

static int chid, coid, anchor, panchor;
static struct sigevent evA, evB, pevA;

/* Drain the channel for up to ms milliseconds; report how many A and B pulses came. */
static void drain(int ms, int *a, int *b) {
    struct _pulse p;
    uint64_t ns = (uint64_t)ms * 1000000ULL;
    *a = *b = 0;
    for (;;) {
        TimerTimeout(CLOCK_MONOTONIC, _NTO_TIMEOUT_RECEIVE, NULL, &ns, NULL);
        if (MsgReceivePulse(chid, &p, sizeof(p), NULL) == -1) return;
        if (p.code == CODE_A) (*a)++;
        if (p.code == CODE_B) (*b)++;
        ns = 20 * 1000000ULL;
    }
}

static const char *conds(int c) {
    static char buf[4][64];
    static int k;
    char *s = buf[k++ & 3];
    if (c == -1) {
        snprintf(s, 64, "-1 (%s)", strerror(errno));
        return s;
    }
    snprintf(s, 64, "%s%s%s%s", c & _NOTIFY_COND_INPUT ? "INPUT " : "", c & _NOTIFY_COND_OUTPUT ? "OUTPUT " : "",
             c & _NOTIFY_COND_OBAND ? "OBAND " : "", (c & (_NOTIFY_COND_INPUT | _NOTIFY_COND_OUTPUT | _NOTIFY_COND_OBAND)) ? "" : "none");
    return s;
}

static const char *revents(int fd, int ev) {
    static char buf[4][80];
    static int k;
    char *s = buf[k++ & 3];
    struct pollfd p = {fd, ev, 0};
    int r = poll(&p, 1, 0);
    snprintf(s, 80, "poll=%d %s%s%s%s%s", r, p.revents & POLLIN ? "IN " : "", p.revents & POLLOUT ? "OUT " : "",
             p.revents & POLLHUP ? "HUP " : "", p.revents & POLLERR ? "ERR " : "", p.revents & POLLNVAL ? "NVAL " : "");
    return s;
}

static int listener(struct sockaddr_in *sa) {
    int l = socket(AF_INET, SOCK_STREAM, 0);
    socklen_t n = sizeof(*sa);
    memset(sa, 0, sizeof(*sa));
    sa->sin_family = AF_INET;
    sa->sin_addr.s_addr = htonl(INADDR_LOOPBACK);
    bind(l, (struct sockaddr *)sa, sizeof(*sa));
    listen(l, 8);
    getsockname(l, (struct sockaddr *)sa, &n);
    return l;
}

static void tcp_pair(int *c, int *s) {
    struct sockaddr_in sa;
    int l = listener(&sa);
    *c = socket(AF_INET, SOCK_STREAM, 0);
    connect(*c, (struct sockaddr *)&sa, sizeof(sa));
    *s = accept(l, NULL, NULL);
    close(l);
}

int main(void) {
    int a, b, c, s, r, p[2];

    chid = ChannelCreate(_NTO_CHF_PRIVATE);
    coid = ConnectAttach(0, 0, chid, _NTO_SIDE_CHANNEL, 0);
    anchor = socket(AF_INET, SOCK_STREAM, 0);
    pipe(p);
    panchor = p[0];
    close(p[1]);
    SIGEV_PULSE_INT_INIT(&evA, coid, SIGEV_PULSE_PRIO_INHERIT, CODE_A, 1);
    SIGEV_PULSE_INT_INIT(&evB, coid, SIGEV_PULSE_PRIO_INHERIT, CODE_B, 2);
    SIGEV_PULSE_INT_INIT(&pevA, coid, SIGEV_PULSE_PRIO_INHERIT, CODE_A, 3);
    if (MsgRegisterEvent(&evA, anchor) == -1 || MsgRegisterEvent(&evB, anchor) == -1 || MsgRegisterEvent(&pevA, panchor) == -1) {
        perror("MsgRegisterEvent");
        return 1;
    }

    /* S1 */
    tcp_pair(&c, &s);
    r = ionotify(s, _NOTIFY_ACTION_POLLARM, _NOTIFY_COND_INPUT, &evA);
    printf("S1 arm A: %s\n", conds(r));
    r = ionotify(s, _NOTIFY_ACTION_POLLARM, _NOTIFY_COND_INPUT, &evB);
    printf("S1 arm B: %s\n", conds(r));
    write(c, "x", 1);
    drain(300, &a, &b);
    printf("S1 after data: pulses A=%d B=%d  => %s\n", a, b,
           a == 0 && b == 1 ? "the second arm REPLACES the first" : a == 1 && b == 1 ? "BOTH arms stay" : a == 1 && b == 0 ? "the second arm is IGNORED" : "unexpected");
    /* S4 */
    read(s, &r, 1);
    ionotify(s, _NOTIFY_ACTION_POLLARM, _NOTIFY_COND_INPUT, &evA);
    ionotify(s, _NOTIFY_ACTION_POLLARM, _NOTIFY_COND_INPUT, &evA);
    write(c, "x", 1);
    drain(300, &a, &b);
    printf("S4 armed twice with A, then data: pulses A=%d\n", a);
    /* S2a */
    printf("S2a data waiting: ionotify=%s  %s\n", conds(ionotify(s, _NOTIFY_ACTION_POLLARM, _NOTIFY_COND_INPUT | _NOTIFY_COND_OUTPUT, &evA)), revents(s, POLLIN | POLLOUT));
    read(s, &r, 1);
    /* S3: only output possible, armed for both */
    r = ionotify(s, _NOTIFY_ACTION_POLLARM, _NOTIFY_COND_INPUT | _NOTIFY_COND_OUTPUT, &evA);
    printf("S3 arm IN|OUT on an idle writable socket: %s\n", conds(r));
    write(c, "x", 1);
    drain(300, &a, &b);
    printf("S3 then data arrives: pulses A=%d  => input %s armed when POLLARM returned OUTPUT\n", a, a ? "WAS" : "was NOT");
    read(s, &r, 1);
    /* S2b: peer close, arm first */
    r = ionotify(s, _NOTIFY_ACTION_POLLARM, _NOTIFY_COND_INPUT, &evA);
    close(c);
    drain(300, &a, &b);
    printf("S2b peer closed: armed before (%s) -> pulses A=%d; ionotify now=%s  %s\n", conds(r), a,
           conds(ionotify(s, _NOTIFY_ACTION_POLLARM, _NOTIFY_COND_INPUT, &evA)), revents(s, POLLIN));
    close(s);
    /* S2c: peer reset */
    tcp_pair(&c, &s);
    r = ionotify(s, _NOTIFY_ACTION_POLLARM, _NOTIFY_COND_INPUT, &evA);
    struct linger lg = {1, 0};
    setsockopt(c, SOL_SOCKET, SO_LINGER, &lg, sizeof(lg));
    close(c);
    drain(300, &a, &b);
    printf("S2c peer reset: armed before (%s) -> pulses A=%d; ionotify IN now=%s OUT now=%s  %s\n", conds(r), a,
           conds(ionotify(s, _NOTIFY_ACTION_POLLARM, _NOTIFY_COND_INPUT, &evA)),
           conds(ionotify(s, _NOTIFY_ACTION_POLLARM, _NOTIFY_COND_OUTPUT, &evA)), revents(s, POLLIN | POLLOUT));
    close(s);
    drain(50, &a, &b);
    /* S2d: non-blocking connect refused */
    struct sockaddr_in sa;
    int l = listener(&sa);
    close(l); /* the port is now closed */
    c = socket(AF_INET, SOCK_STREAM, 0);
    fcntl(c, F_SETFL, O_NONBLOCK);
    r = connect(c, (struct sockaddr *)&sa, sizeof(sa));
    printf("S2d connect to a closed port: %d (%s)\n", r, r == -1 ? strerror(errno) : "ok");
    int r2 = ionotify(c, _NOTIFY_ACTION_POLLARM, _NOTIFY_COND_OUTPUT, &evA);
    drain(500, &a, &b);
    int soerr = 0;
    socklen_t sl = sizeof(soerr);
    printf("S2d refused: arm OUT returned %s -> pulses A=%d; ionotify OUT now=%s  %s", conds(r2), a,
           conds(ionotify(c, _NOTIFY_ACTION_POLLARM, _NOTIFY_COND_OUTPUT, &evA)), revents(c, POLLOUT));
    getsockopt(c, SOL_SOCKET, SO_ERROR, &soerr, &sl);
    printf("  SO_ERROR=%s\n", strerror(soerr));
    close(c);
    drain(50, &a, &b);
    /* S2e, S2f: pipes */
    pipe(p);
    r = ionotify(p[0], _NOTIFY_ACTION_POLLARM, _NOTIFY_COND_INPUT, &pevA);
    write(p[1], "x", 1);
    drain(300, &a, &b);
    printf("S2e pipe data: armed before (%s) -> pulses A=%d; ionotify now=%s  %s\n", conds(r), a,
           conds(ionotify(p[0], _NOTIFY_ACTION_POLLARM, _NOTIFY_COND_INPUT, &pevA)), revents(p[0], POLLIN));
    read(p[0], &r, 1);
    r = ionotify(p[0], _NOTIFY_ACTION_POLLARM, _NOTIFY_COND_INPUT, &pevA);
    close(p[1]);
    drain(300, &a, &b);
    printf("S2f pipe writer closed: armed before (%s) -> pulses A=%d; ionotify now=%s  %s\n", conds(r), a,
           conds(ionotify(p[0], _NOTIFY_ACTION_POLLARM, _NOTIFY_COND_INPUT, &pevA)), revents(p[0], POLLIN));
    return 0;
}
