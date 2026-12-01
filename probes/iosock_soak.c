/* iosock_soak: loopback TCP load with no Valkey code and no readiness API.
 *
 * Written to answer one question: does the guest's network stack stop when
 * the load is plain blocking read() and write() on many TCP connections,
 * with no select(), poll() or ionotify() anywhere?
 *
 * One process. Per iteration:
 *   1. open IDLE connections to an "idle" listener; they are accepted and
 *      held, and never carry data;
 *   2. open ACTIVE connections to an "echo" listener; each gets one server
 *      thread that echoes 64-byte messages and one client thread that does
 *      ROUNDS request/reply round trips;
 *   3. close everything.
 * After each iteration it prints one line. If the stack stops, the lines stop.
 *
 *   qcc -Vgcc_ntox86_64 -D_QNX_SOURCE -O2 -Wall -o iosock_soak iosock_soak.c -lsocket
 *   ./iosock_soak [iterations=200] [idle=3000] [active=50] [rounds=2000]
 */
#include <errno.h>
#include <netinet/in.h>
#include <netinet/tcp.h>
#include <pthread.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/resource.h>
#include <sys/socket.h>
#include <time.h>
#include <unistd.h>

#define MSG 64
static int rounds = 2000;

static int listener(struct sockaddr_in *sa) {
    int l = socket(AF_INET, SOCK_STREAM, 0), one = 1;
    socklen_t n = sizeof(*sa);
    memset(sa, 0, sizeof(*sa));
    sa->sin_family = AF_INET;
    sa->sin_addr.s_addr = htonl(INADDR_LOOPBACK);
    setsockopt(l, SOL_SOCKET, SO_REUSEADDR, &one, sizeof(one));
    if (bind(l, (struct sockaddr *)sa, sizeof(*sa)) == -1 || listen(l, 511) == -1) {
        perror("listen");
        exit(1);
    }
    getsockname(l, (struct sockaddr *)sa, &n);
    return l;
}

static int full(int fd, char *buf, int n, int wr) {
    int done = 0;
    while (done < n) {
        ssize_t r = wr ? write(fd, buf + done, n - done) : read(fd, buf + done, n - done);
        if (r <= 0) return -1;
        done += r;
    }
    return 0;
}

static void *echo_thread(void *arg) {
    int fd = (int)(long)arg;
    char buf[MSG];
    while (full(fd, buf, MSG, 0) == 0 && full(fd, buf, MSG, 1) == 0);
    close(fd);
    return NULL;
}

static void *client_thread(void *arg) {
    int fd = (int)(long)arg;
    char buf[MSG];
    long ok = 0;
    memset(buf, 'x', MSG);
    for (int i = 0; i < rounds; i++) {
        if (full(fd, buf, MSG, 1) == -1 || full(fd, buf, MSG, 0) == -1) break;
        ok++;
    }
    close(fd);
    return (void *)ok;
}

static int dial(struct sockaddr_in *sa) {
    int c = socket(AF_INET, SOCK_STREAM, 0), one = 1;
    if (c == -1 || connect(c, (struct sockaddr *)sa, sizeof(*sa)) == -1) {
        perror("connect");
        exit(1);
    }
    setsockopt(c, IPPROTO_TCP, TCP_NODELAY, &one, sizeof(one));
    return c;
}

int main(int argc, char **argv) {
    int iters = argc > 1 ? atoi(argv[1]) : 200;
    int idle = argc > 2 ? atoi(argv[2]) : 3000;
    int active = argc > 3 ? atoi(argv[3]) : 50;
    if (argc > 4) rounds = atoi(argv[4]);
    struct rlimit rl = {2 * idle + 4 * active + 64, 2 * idle + 4 * active + 64};
    if (setrlimit(RLIMIT_NOFILE, &rl) == -1) perror("setrlimit");

    struct sockaddr_in isa, esa;
    int il = listener(&isa), el = listener(&esa);
    int *ic = malloc(sizeof(int) * idle), *is = malloc(sizeof(int) * idle);
    pthread_t *et = malloc(sizeof(pthread_t) * active), *ct = malloc(sizeof(pthread_t) * active);
    pthread_attr_t at;
    pthread_attr_init(&at);
    pthread_attr_setstacksize(&at, 64 * 1024);
    setvbuf(stdout, NULL, _IOLBF, 0);
    printf("iosock_soak: %d iterations, %d idle, %d active, %d round trips each; no select/poll/ionotify\n", iters, idle, active, rounds);

    for (int it = 1; it <= iters; it++) {
        struct timespec t0, t1;
        long total = 0;
        clock_gettime(CLOCK_MONOTONIC, &t0);
        for (int i = 0; i < idle; i++) {
            ic[i] = dial(&isa);
            is[i] = accept(il, NULL, NULL);
        }
        for (int i = 0; i < active; i++) {
            int c = dial(&esa);
            int s = accept(el, NULL, NULL);
            pthread_create(&et[i], &at, echo_thread, (void *)(long)s);
            pthread_create(&ct[i], &at, client_thread, (void *)(long)c);
        }
        for (int i = 0; i < active; i++) {
            void *r;
            pthread_join(ct[i], &r);
            total += (long)r;
            pthread_join(et[i], NULL);
        }
        for (int i = 0; i < idle; i++) {
            close(ic[i]);
            close(is[i]);
        }
        clock_gettime(CLOCK_MONOTONIC, &t1);
        time_t now = time(NULL);
        char ts[32];
        strftime(ts, sizeof(ts), "%H:%M:%S", gmtime(&now));
        printf("iter %d/%d ok: %ld round trips in %.1f s  %s\n", it, iters, total,
               (t1.tv_sec - t0.tv_sec) + (t1.tv_nsec - t0.tv_nsec) / 1e9, ts);
    }
    printf("DONE %d iterations\n", iters);
    return 0;
}
