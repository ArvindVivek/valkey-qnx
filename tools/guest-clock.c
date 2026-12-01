/* guest-clock: read or step the QNX guest's CLOCK_REALTIME.
 *
 *   guest-clock now          print the clock in milliseconds since the epoch
 *   guest-clock step MS      add MS (may be negative, may be fractional) to it
 *   guest-clock serve PORT   answer every byte received on TCP PORT with the clock
 *                            (a time server that does not touch the Valkey server)
 *
 * tools/clocksync.sh uses it so that the guest clock agrees with the machine
 * that runs the Tcl suite to within a millisecond or two; see
 * evidence/vm/clock-sync.txt for why the suite needs that.
 */
#include <netinet/in.h>
#include <netinet/tcp.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/socket.h>
#include <time.h>
#include <unistd.h>

static int serve(int port) {
    int one = 1, l = socket(AF_INET, SOCK_STREAM, 0);
    struct sockaddr_in sa;

    memset(&sa, 0, sizeof(sa));
    sa.sin_family = AF_INET;
    sa.sin_addr.s_addr = htonl(INADDR_ANY);
    sa.sin_port = htons((unsigned short)port);
    setsockopt(l, SOL_SOCKET, SO_REUSEADDR, &one, sizeof(one));
    if (l == -1 || bind(l, (struct sockaddr *)&sa, sizeof(sa)) == -1 || listen(l, 4) == -1) {
        perror("serve");
        return 1;
    }
    for (;;) {
        int c = accept(l, NULL, NULL);
        char b, out[64];
        if (c == -1) continue;
        setsockopt(c, IPPROTO_TCP, TCP_NODELAY, &one, sizeof(one));
        while (read(c, &b, 1) == 1) {
            struct timespec ts;
            clock_gettime(CLOCK_REALTIME, &ts);
            int n = snprintf(out, sizeof(out), "%lld.%06ld\n", (long long)ts.tv_sec * 1000 + ts.tv_nsec / 1000000,
                             (long)(ts.tv_nsec % 1000000));
            if (write(c, out, n) != n) break;
        }
        close(c);
    }
}

int main(int argc, char **argv) {
    struct timespec ts;
    if (argc == 3 && strcmp(argv[1], "serve") == 0) return serve(atoi(argv[2]));
    if (clock_gettime(CLOCK_REALTIME, &ts) != 0) { perror("clock_gettime"); return 1; }
    if (argc == 2 && strcmp(argv[1], "now") == 0) {
        printf("%lld.%06ld\n", (long long)ts.tv_sec * 1000 + ts.tv_nsec / 1000000, (long)(ts.tv_nsec % 1000000));
        return 0;
    }
    if (argc == 3 && strcmp(argv[1], "step") == 0) {
        double ms = atof(argv[2]);
        long long ns = (long long)(ms * 1e6);
        long long total = (long long)ts.tv_sec * 1000000000LL + ts.tv_nsec + ns;
        ts.tv_sec = total / 1000000000LL;
        ts.tv_nsec = total % 1000000000LL;
        if (clock_settime(CLOCK_REALTIME, &ts) != 0) { perror("clock_settime"); return 1; }
        return 0;
    }
    fprintf(stderr, "usage: guest-clock now | step MS | serve PORT\n");
    return 2;
}
