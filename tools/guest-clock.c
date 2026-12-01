/* guest-clock: read or step the QNX guest's CLOCK_REALTIME.
 *
 *   guest-clock now          print the clock in milliseconds since the epoch
 *   guest-clock step MS      add MS (may be negative, may be fractional) to it
 *
 * tools/clocksync.sh uses it so that the guest clock agrees with the machine
 * that runs the Tcl suite to within a millisecond or two; see
 * evidence/vm/clock-sync.txt for why the suite needs that.
 */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>

int main(int argc, char **argv) {
    struct timespec ts;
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
    fprintf(stderr, "usage: guest-clock now | step MS\n");
    return 2;
}
