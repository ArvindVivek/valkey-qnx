/* notify_cost: what one readiness question costs on QNX 8.0, per fd.
 *
 * N connected TCP sockets on loopback, all idle. Times, per fd:
 *   poll()      one call over all N, zero timeout
 *   select()    one call over all N, zero timeout (if N fits FD_SETSIZE)
 *   ionotify(_NOTIFY_ACTION_POLL)      ask, never arm
 *   ionotify(_NOTIFY_ACTION_POLLARM)   ask and arm a registered pulse
 * and, for scale, one write()+read() round trip of a byte on a pair and
 * the delivery and receipt of one pulse.
 *
 *   qcc -Vgcc_ntox86_64 -D_QNX_SOURCE -DFD_SETSIZE=4096 -O2 -Wall -o notify_cost notify_cost.c -lsocket
 *   ./notify_cost [N=3000] [rounds=50]
 */
#include <errno.h>
#include <netinet/in.h>
#include <netinet/tcp.h>
#include <poll.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/iomsg.h>
#include <sys/neutrino.h>
#include <sys/resource.h>
#include <sys/select.h>
#include <sys/socket.h>
#include <time.h>
#include <unistd.h>

static double now(void) {
    struct timespec ts;
    clock_gettime(CLOCK_MONOTONIC, &ts);
    return ts.tv_sec * 1e9 + ts.tv_nsec;
}

int main(int argc, char **argv) {
    int n = argc > 1 ? atoi(argv[1]) : 3000, rounds = argc > 2 ? atoi(argv[2]) : 50;
    struct rlimit rl = {2 * n + 64, 2 * n + 64};
    struct sockaddr_in sa;
    socklen_t len = sizeof(sa);
    int *srv = malloc(sizeof(int) * n), *cli = malloc(sizeof(int) * n);
    struct pollfd *pfds = malloc(sizeof(*pfds) * n);
    double t0, t1;
    char c = 'x';
    int one = 1;

    setrlimit(RLIMIT_NOFILE, &rl);
    int l = socket(AF_INET, SOCK_STREAM, 0);
    memset(&sa, 0, sizeof(sa));
    sa.sin_family = AF_INET;
    sa.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
    if (bind(l, (struct sockaddr *)&sa, sizeof(sa)) == -1 || listen(l, 128) == -1) return perror("listen"), 1;
    getsockname(l, (struct sockaddr *)&sa, &len);
    for (int i = 0; i < n; i++) {
        cli[i] = socket(AF_INET, SOCK_STREAM, 0);
        if (cli[i] == -1 || connect(cli[i], (struct sockaddr *)&sa, sizeof(sa)) == -1) return perror("connect"), 1;
        srv[i] = accept(l, NULL, NULL);
        if (srv[i] == -1) return perror("accept"), 1;
        /* Without this, one-byte writes wait for the delayed ACK of the previous one. */
        setsockopt(cli[i], IPPROTO_TCP, TCP_NODELAY, &one, sizeof(one));
        pfds[i].fd = srv[i];
        pfds[i].events = POLLIN;
    }

    int chid = ChannelCreate(_NTO_CHF_PRIVATE | _NTO_CHF_FIXED_PRIORITY);
    int coid = ConnectAttach(0, 0, chid, _NTO_SIDE_CHANNEL, 0);
    struct sigevent ev;
    SIGEV_PULSE_INT_INIT(&ev, coid, SIGEV_PULSE_PRIO_INHERIT, _PULSE_CODE_MINAVAIL + 1, 0);
    if (MsgRegisterEvent(&ev, srv[0]) == -1) return perror("MsgRegisterEvent"), 1;

    printf("notify_cost: %d idle TCP sockets, %d rounds; nanoseconds per fd\n", n, rounds);

    t0 = now();
    for (int r = 0; r < rounds; r++)
        if (poll(pfds, n, 0) != 0) return perror("poll"), 1;
    t1 = now();
    printf("poll(), all fds in one call           %8.0f ns per fd\n", (t1 - t0) / rounds / n);

    if (srv[n - 1] < FD_SETSIZE) {
        struct timeval tv;
        fd_set rfds;
        t0 = now();
        for (int r = 0; r < rounds; r++) {
            FD_ZERO(&rfds);
            for (int i = 0; i < n; i++) FD_SET(srv[i], &rfds);
            tv.tv_sec = tv.tv_usec = 0;
            if (select(srv[n - 1] + 1, &rfds, NULL, NULL, &tv) != 0) return perror("select"), 1;
        }
        t1 = now();
        printf("select(), all fds in one call         %8.0f ns per fd\n", (t1 - t0) / rounds / n);
    } else {
        printf("select(): fd %d does not fit FD_SETSIZE %d (use N <= 1500)\n", srv[n - 1], (int)FD_SETSIZE);
    }

    t0 = now();
    for (int r = 0; r < rounds; r++)
        for (int i = 0; i < n; i++)
            if (ionotify(srv[i], _NOTIFY_ACTION_POLL, _NOTIFY_COND_INPUT, NULL) != 0) return perror("ionotify POLL"), 1;
    t1 = now();
    printf("ionotify(POLL), one call per fd       %8.0f ns per fd\n", (t1 - t0) / rounds / n);

    t0 = now();
    for (int r = 0; r < rounds; r++)
        for (int i = 0; i < n; i++)
            if (ionotify(srv[i], _NOTIFY_ACTION_POLLARM, _NOTIFY_COND_INPUT, &ev) != 0) return perror("ionotify POLLARM"), 1;
    t1 = now();
    printf("ionotify(POLLARM), one call per fd    %8.0f ns per fd  (arms renewed, never fired)\n", (t1 - t0) / rounds / n);

    /* poll() once more: it has to cancel the n arms just made. */
    t0 = now();
    if (poll(pfds, n, 0) != 0) return perror("poll"), 1;
    t1 = now();
    printf("poll() over fds that are armed        %8.0f ns per fd\n", (t1 - t0) / n);

    int m = 5000;
    t0 = now();
    for (int r = 0; r < m; r++) {
        if (write(cli[0], &c, 1) != 1 || read(srv[0], &c, 1) != 1) return perror("rw"), 1;
    }
    t1 = now();
    printf("write() then read() of one byte       %8.0f ns per pair of calls\n", (t1 - t0) / m);

    struct _pulse pulse;
    t0 = now();
    for (int r = 0; r < m; r++) {
        if (ionotify(srv[0], _NOTIFY_ACTION_POLLARM, _NOTIFY_COND_INPUT, &ev) != 0) return perror("arm"), 1;
        if (write(cli[0], &c, 1) != 1) return perror("w"), 1;
        if (MsgReceivePulse(chid, &pulse, sizeof(pulse), NULL) == -1) return perror("pulse"), 1;
        if (read(srv[0], &c, 1) != 1) return perror("r"), 1;
    }
    t1 = now();
    printf("arm, write, receive the pulse, read   %8.0f ns per cycle\n", (t1 - t0) / m);

    t0 = now();
    for (int r = 0; r < m; r++) {
        if (MsgSendPulse(coid, -1, _PULSE_CODE_MINAVAIL + 2, 0) == -1) return perror("sendpulse"), 1;
        if (MsgReceivePulse(chid, &pulse, sizeof(pulse), NULL) == -1) return perror("pulse"), 1;
    }
    t1 = now();
    printf("MsgSendPulse() then MsgReceivePulse() %8.0f ns per pair of calls\n", (t1 - t0) / m);
    return 0;
}
