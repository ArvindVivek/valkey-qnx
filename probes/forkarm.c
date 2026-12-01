/* forkarm: what does fork() plus the child's exit do to ionotify() arms and
 * registered events of the parent? Valkey forks for BGSAVE and for a
 * replica's full sync while client sockets are armed.
 * Build: qcc -Vgcc_ntox86_64 -D_QNX_SOURCE -o forkarm forkarm.c -lsocket */
#include <errno.h>
#include <netinet/in.h>
#include <poll.h>
#include <stdio.h>
#include <string.h>
#include <sys/iomsg.h>
#include <sys/neutrino.h>
#include <sys/socket.h>
#include <sys/wait.h>
#include <unistd.h>

static int chid, coid, anchor;
static struct sigevent ev[8];

static void tcp_pair(int *srv, int *cli) {
    struct sockaddr_in sa;
    socklen_t len = sizeof(sa);
    int l = socket(AF_INET, SOCK_STREAM, 0);
    memset(&sa, 0, sizeof(sa));
    sa.sin_family = AF_INET;
    sa.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
    bind(l, (struct sockaddr *)&sa, sizeof(sa));
    listen(l, 4);
    getsockname(l, (struct sockaddr *)&sa, &len);
    *cli = socket(AF_INET, SOCK_STREAM, 0);
    connect(*cli, (struct sockaddr *)&sa, sizeof(sa));
    *srv = accept(l, NULL, NULL);
    close(l);
}

/* pulses that arrive within ms milliseconds; prints their values */
static int pulses(int ms) {
    int n = 0;
    for (;;) {
        struct _pulse p;
        uint64_t ns = (uint64_t)ms * 1000000ULL;
        TimerTimeout(CLOCK_MONOTONIC, _NTO_TIMEOUT_RECEIVE, NULL, &ns, NULL);
        if (MsgReceivePulse(chid, &p, sizeof(p), NULL) == -1) break;
        n++;
        ms = 20;
    }
    return n;
}

static int arm(int fd, int i) {
    return ionotify(fd, _NOTIFY_ACTION_POLLARM, _NOTIFY_COND_INPUT, &ev[i]);
}

int main(int argc, char **argv) {
    int mode = argc > 1 ? argv[1][0] : 'e'; /* e: child exits at once; c: child closes its copies first; n: no fork */
    int a, ac, b, bc;

    chid = ChannelCreate(_NTO_CHF_PRIVATE | _NTO_CHF_FIXED_PRIORITY);
    coid = ConnectAttach(0, 0, chid, _NTO_SIDE_CHANNEL, _NTO_COF_CLOEXEC);
    anchor = socket(AF_INET, SOCK_STREAM, 0);
    for (int i = 0; i < 8; i++) {
        SIGEV_PULSE_INT_INIT(&ev[i], coid, SIGEV_PULSE_PRIO_INHERIT, _PULSE_CODE_MINAVAIL + 5, i);
        if (MsgRegisterEvent(&ev[i], anchor) == -1) perror("MsgRegisterEvent");
    }
    tcp_pair(&a, &ac);
    printf("mode %c: arm a before fork: %d\n", mode, arm(a, 0));

    if (mode != 'n') {
        pid_t pid = fork();
        if (pid == 0) {
            if (mode == 'c') {
                close(a);
                close(ac);
                close(anchor);
            }
            _exit(0);
        }
        int st;
        waitpid(pid, &st, 0);
        printf("child done (status %d)\n", st);
    }

    write(ac, "x", 1);
    printf("a armed before the fork, peer writes after the child is gone: %d pulse(s)\n", pulses(200));
    struct pollfd pf = {a, POLLIN, 0};
    printf("poll(a) says revents 0x%x\n", (poll(&pf, 1, 0), pf.revents));
    char c;
    read(a, &c, 1);

    printf("re-arm a after the fork: %d\n", arm(a, 0));
    write(ac, "y", 1);
    printf("a re-armed after the fork, peer writes: %d pulse(s)\n", pulses(200));

    tcp_pair(&b, &bc);
    printf("arm new socket b after the fork: %d\n", arm(b, 1));
    write(bc, "z", 1);
    printf("b, peer writes: %d pulse(s)\n", pulses(200));

    struct sigevent late;
    SIGEV_PULSE_INT_INIT(&late, coid, SIGEV_PULSE_PRIO_INHERIT, _PULSE_CODE_MINAVAIL + 5, 99);
    printf("register a new event after the fork: %d\n", MsgRegisterEvent(&late, anchor));
    read(b, &c, 1);
    printf("arm b with the new event: %d\n", ionotify(b, _NOTIFY_ACTION_POLLARM, _NOTIFY_COND_INPUT, &late));
    write(bc, "w", 1);
    printf("b with the new event, peer writes: %d pulse(s)\n", pulses(200));
    return 0;
}
