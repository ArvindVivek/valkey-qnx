/* idlehold: open N client connections to a Valkey server and keep them
 * idle, so a benchmark can measure how the event loop copes with many
 * quiet fds (metric M2 in docs/build-plan.md).
 *
 *   idlehold HOST PORT N [SECONDS]
 *
 * Each connection sends one PING and waits for +PONG, so the server has
 * accepted it and registered its fd before the count is reported. Then the
 * connections stay silent. Prints "held K" on stdout once K connections
 * are up (K < N if the server refused one), holds them, and exits after
 * SECONDS (default: until SIGINT or SIGTERM). Exit status is 0 only if all
 * N connections came up.
 *
 * Portable C11 plus POSIX sockets; on QNX link with -lsocket.
 * Released under the BSD 3-Clause license (see LICENSE). */
#define _POSIX_C_SOURCE 200809L

#include <errno.h>
#include <netdb.h>
#include <netinet/in.h>
#include <netinet/tcp.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/resource.h>
#include <sys/socket.h>
#include <time.h>
#include <unistd.h>

static volatile sig_atomic_t stop = 0;

static void onSignal(int sig) {
    (void)sig;
    stop = 1;
}

/* Raise RLIMIT_NOFILE so N connections plus stdio fit. */
static void raiseFdLimit(long n) {
    struct rlimit rl;
    if (getrlimit(RLIMIT_NOFILE, &rl) == -1) return;
    rlim_t want = (rlim_t)n + 16;
    if (rl.rlim_cur >= want) return;
    rl.rlim_cur = (rl.rlim_max == RLIM_INFINITY || rl.rlim_max >= want) ? want : rl.rlim_max;
    if (setrlimit(RLIMIT_NOFILE, &rl) == -1) perror("idlehold: setrlimit(RLIMIT_NOFILE)");
}

static int connectOne(const struct addrinfo *ai) {
    int fd = socket(ai->ai_family, ai->ai_socktype, ai->ai_protocol);
    if (fd == -1) return -1;
    if (connect(fd, ai->ai_addr, ai->ai_addrlen) == -1) {
        close(fd);
        return -1;
    }
    int one = 1;
    setsockopt(fd, IPPROTO_TCP, TCP_NODELAY, &one, sizeof(one));

    static const char ping[] = "PING\r\n";
    if (write(fd, ping, sizeof(ping) - 1) != (ssize_t)(sizeof(ping) - 1)) {
        close(fd);
        return -1;
    }
    char reply[16];
    size_t got = 0;
    while (got < 7) { /* "+PONG\r\n" */
        ssize_t r = read(fd, reply + got, sizeof(reply) - got);
        if (r <= 0) {
            close(fd);
            return -1;
        }
        got += (size_t)r;
    }
    if (memcmp(reply, "+PONG\r\n", 7) != 0) {
        close(fd);
        return -1;
    }
    return fd;
}

int main(int argc, char **argv) {
    if (argc < 4 || argc > 5) {
        fprintf(stderr, "usage: %s HOST PORT N [SECONDS]\n", argv[0]);
        return 2;
    }
    long n = strtol(argv[3], NULL, 10);
    long seconds = argc == 5 ? strtol(argv[4], NULL, 10) : -1;
    if (n < 0 || n > 1000000) {
        fprintf(stderr, "idlehold: N out of range\n");
        return 2;
    }

    struct addrinfo hints, *ai = NULL;
    memset(&hints, 0, sizeof(hints));
    hints.ai_family = AF_UNSPEC;
    hints.ai_socktype = SOCK_STREAM;
    int gai = getaddrinfo(argv[1], argv[2], &hints, &ai);
    if (gai != 0) {
        fprintf(stderr, "idlehold: %s:%s: %s\n", argv[1], argv[2], gai_strerror(gai));
        return 2;
    }

    raiseFdLimit(n);
    struct sigaction sa;
    memset(&sa, 0, sizeof(sa));
    sa.sa_handler = onSignal;
    sigaction(SIGINT, &sa, NULL);
    sigaction(SIGTERM, &sa, NULL);
    signal(SIGPIPE, SIG_IGN);

    int *fds = calloc((size_t)(n > 0 ? n : 1), sizeof(int));
    if (fds == NULL) return 2;
    long held = 0;
    for (; held < n && !stop; held++) {
        fds[held] = connectOne(ai);
        if (fds[held] == -1) {
            fprintf(stderr, "idlehold: connection %ld failed: %s\n", held + 1, strerror(errno));
            break;
        }
    }
    freeaddrinfo(ai);
    printf("held %ld\n", held);
    fflush(stdout);

    /* Hold even after a failure, so the server's client count shows the
     * most it accepted (metric M1). */
    struct timespec one = {1, 0};
    for (long s = 0; !stop && (seconds < 0 || s < seconds); s++) nanosleep(&one, NULL);
    for (long i = 0; i < held; i++) close(fds[i]);
    free(fds);
    return held == n ? 0 : 1;
}
