/* Probe: how exact are strtold() and printf("%Lf") on this libc?
 *
 * Valkey's INCRBYFLOAT parses with strtold(), adds, and prints with
 * snprintf("%.17Lf"). Two upstream tests expect 17179869184 + 1.5 to print
 * as 17179869185.5. This prints each step so a wrong digit can be traced
 * to the parse, the arithmetic or the formatting.
 *
 *   qcc -Vgcc_ntox86_64 -o longdouble longdouble.c
 */
#include <float.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static void hex(const char *name, long double v) {
    unsigned char b[sizeof(v)];
    memcpy(b, &v, sizeof(v));
    printf("%-28s bytes:", name);
    for (int i = 9; i >= 0; i--) printf("%02x", b[i]);
    printf("\n");
}

int main(void) {
    char buf[128];
    printf("sizeof(long double)=%zu LDBL_MANT_DIG=%d LDBL_DIG=%d\n", sizeof(long double), LDBL_MANT_DIG, LDBL_DIG);

    long double a = strtold("17179869184", NULL);
    long double b = strtold("1.5", NULL);
    long double sum = a + b;
    long double lit = 17179869185.5L;
    hex("strtold(17179869184)", a);
    hex("strtold(1.5)", b);
    hex("sum", sum);
    hex("literal 17179869185.5L", lit);
    printf("sum == literal: %s\n", sum == lit ? "yes" : "NO");

    snprintf(buf, sizeof(buf), "%.17Lf", lit);
    printf("%%.17Lf of literal : %s\n", buf);
    snprintf(buf, sizeof(buf), "%.17Lf", sum);
    printf("%%.17Lf of sum     : %s\n", buf);
    snprintf(buf, sizeof(buf), "%.17Lg", lit);
    printf("%%.17Lg of literal : %s\n", buf);
    snprintf(buf, sizeof(buf), "%.17g", (double)lit);
    printf("%%.17g of (double) : %s\n", buf);
    snprintf(buf, sizeof(buf), "%.17Lf", 34359738368.0L);
    printf("%%.17Lf of 2^35    : %s\n", buf);
    snprintf(buf, sizeof(buf), "%.10Lf", lit);
    printf("%%.10Lf of literal : %s\n", buf);
    snprintf(buf, sizeof(buf), "%.12Lf", lit);
    printf("%%.12Lf of literal : %s\n", buf);
    snprintf(buf, sizeof(buf), "%.0Lf", 1e30L);
    printf("%%.0Lf of 1e30     : %s\n", buf);
    snprintf(buf, sizeof(buf), "%.17Lf", 0.5L);
    printf("%%.17Lf of 0.5     : %s\n", buf);
    snprintf(buf, sizeof(buf), "%.17Lf", 1.5L);
    printf("%%.17Lf of 1.5     : %s\n", buf);
    return 0;
}
