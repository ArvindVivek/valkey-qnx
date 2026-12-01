/* ld_fixed17_test: checks ld2stringFixed17() (patch 0001, src/util.c), the
 * exact "%.17Lf" that the QNX build uses because QNX libc's own is only
 * correct to about 21 significant digits.
 *
 * The function is taken out of the patched util.c at build time (see
 * scripts/run-tests.sh), so this tests the code that ships.
 *
 *   ld_fixed17_test            compare with this libc's "%.17Lf" on fixed and
 *                              random values (meaningful on glibc: the host gate)
 *   ld_fixed17_test gen N      print N "<%La> <%.17Lf>" vectors from this libc
 *   ld_fixed17_test check FILE check the function against such vectors
 *                              (run on QNX with vectors made on Linux)
 */
#include <math.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define LD2STRING_EXACT_FIXED 1
#include "ld_fixed17_gen.h"

#define BUFSZ 5120

static uint64_t s = 88172645463325252ULL;
static uint64_t rnd(void) {
    s ^= s << 13;
    s ^= s >> 7;
    s ^= s << 17;
    return s;
}

static long double sample(long i) {
    static const long double fixed[] = {0.0L, -0.0L, 1.0L, -1.0L, 0.5L, 1.5L, 2.5L, 0.1L, 0.2L, 0.3L, 1e17L, 1e18L,
                                        17179869185.5L, 34359738368.0L, 5.0e-18L, 4.9e-18L, 5.1e-18L, 1.5e-17L,
                                        2.5e-17L, 1e-17L, 1e-18L, 1e-30L, 123456789012345678901234567890.125L,
                                        0.000000000000000005L, 9.99999999999999999L, 99999.999999999999999995L,
                                        3.0e3L, 1.0e100L, 1.0e300L, 1.0e-300L, 1.0e4000L, 1.0e-4000L, 1.0e4930L};
    long nfixed = sizeof(fixed) / sizeof(fixed[0]);
    long double v;
    if (i < nfixed) return fixed[i];
    switch (rnd() % 6) {
    case 0: /* Decimal-looking values of the kind commands produce. */
        v = (long double)(int64_t)(rnd() % 2000000000000ULL) / 1000.0L;
        break;
    case 1: /* A full-width mantissa near 1..2^40. */
        v = ldexpl((long double)rnd(), -(int)(rnd() % 64));
        break;
    case 2: /* Near the rounding position. */
        v = ldexpl((long double)(rnd() | 1), -(int)(50 + rnd() % 40));
        break;
    case 3: /* Any exponent the format has. */
        v = ldexpl((long double)rnd() / 18446744073709551616.0L, (int)(rnd() % 32000) - 16000);
        break;
    case 4: /* Integers and halves: exact ties after scaling. */
        v = (long double)(rnd() % 100000000000ULL) + (rnd() % 2 ? 0.5L : 0.0L);
        break;
    default: /* Sums, as INCRBYFLOAT makes them. */
        v = (long double)(rnd() % 1000000) / 100.0L + (long double)(rnd() % 1000000000000ULL);
        break;
    }
    if (rnd() % 4 == 0) v = -v;
    if (isnan(v) || isinf(v)) v = 1.0L;
    return v;
}

int main(int argc, char **argv) {
    static char a[BUFSZ], b[BUFSZ], line[2 * BUFSZ];
    long n = 2000000, bad = 0, i;

    if (argc > 2 && !strcmp(argv[1], "gen")) {
        n = atol(argv[2]);
        for (i = 0; i < n; i++) {
            long double v = sample(i);
            printf("%La %.17Lf\n", v, v);
        }
        return 0;
    }
    if (argc > 2 && !strcmp(argv[1], "check")) {
        FILE *f = fopen(argv[2], "r");
        if (!f) {
            perror(argv[2]);
            return 2;
        }
        n = 0;
        while (fgets(line, sizeof(line), f)) {
            char *sp = strchr(line, ' ');
            long double v;
            if (!sp) continue;
            *sp++ = '\0';
            sp[strcspn(sp, "\r\n")] = '\0';
            v = strtold(line, NULL);
            /* -0 does not survive every strtold; the sign is in the text. */
            if (v == 0 && line[0] == '-') v = -0.0L;
            ld2stringFixed17(a, sizeof(a), v);
            n++;
            if (strcmp(a, sp)) {
                if (bad++ < 10) printf("MISMATCH %s\n  got  %s\n  want %s\n", line, a, sp);
            }
        }
        fclose(f);
        printf("ld_fixed17 vectors: %ld checked, %ld mismatches\n", n, bad);
        return bad != 0;
    }
    if (argc > 1) n = atol(argv[1]);
    for (i = 0; i < n; i++) {
        long double v = sample(i);
        int la = ld2stringFixed17(a, sizeof(a), v);
        int lb = snprintf(b, sizeof(b), "%.17Lf", v);
        if (la != lb || strcmp(a, b)) {
            if (bad++ < 10) printf("MISMATCH %La\n  got  %s\n  libc %s\n", v, a, b);
        }
    }
    /* Too small a buffer is reported, not overrun. */
    if (ld2stringFixed17(a, 10, 123456789.0L) != -1) {
        printf("short buffer not detected\n");
        bad++;
    }
    printf("ld_fixed17 against libc %%.17Lf: %ld values, %ld mismatches\n", n, bad);
    return bad != 0;
}
