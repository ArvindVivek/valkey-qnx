/* qnxmsg-cli.c: a client for the qnxmsg front door.
 *
 *   qnxmsg-cli [-n name] [-r reply-bytes] [-x] CMD [ARG...]
 *   qnxmsg-cli [-n name] -b N CMD [ARG...]        time N round trips
 *   qnxmsg-cli -T port -b N CMD [ARG...]          the same loop over TCP loopback
 *
 * Exit status: 0 the command was answered, 1 the answer was an error
 * reply, 2 the request could not be sent or was refused by the door.
 *
 * -x reads the last argument from standard input, so any bytes can be
 * sent. -M sends a deliberately broken frame, for the test script.
 */
#include <arpa/inet.h>
#include <errno.h>
#include <netinet/in.h>
#include <netinet/tcp.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/dispatch.h>
#include <sys/neutrino.h>
#include <sys/socket.h>
#include <sys/syspage.h>
#include <unistd.h>

#include "qnxmsg.h"

static const char *prog = "qnxmsg-cli";

static void die(const char *what) {
    fprintf(stderr, "%s: %s: %s\n", prog, what, strerror(errno));
    exit(2);
}

static void usage(void) {
    fprintf(stderr,
            "usage: %s [-n name] [-r reply-bytes] [-x] CMD [ARG...]\n"
            "       %s [-n name] -b N CMD [ARG...]\n"
            "       %s -T port -b N CMD [ARG...]\n",
            prog, prog, prog);
    exit(2);
}

/* ---- RESP ------------------------------------------------------------ */

/* Length of the first line at p (CRLF included), or 0 if it is not all there. */
static size_t lineLen(const char *p, size_t n) {
    for (size_t i = 1; i < n; i++)
        if (p[i - 1] == '\r' && p[i] == '\n') return i + 1;
    return 0;
}

/* Bytes taken by the one complete reply at p, or 0 if more are needed. */
static size_t respLen(const char *p, size_t n) {
    size_t l = lineLen(p, n);
    if (l == 0) return 0;
    long long v = strtoll(p + 1, NULL, 10);
    switch (p[0]) {
    case '$':
    case '=':
    case '!':
        if (v < 0) return l;
        return n - l >= (size_t)v + 2 ? l + (size_t)v + 2 : 0;
    case '*':
    case '~':
    case '>':
    case '%':
    case '|': {
        size_t off = l;
        long long items = (p[0] == '%' || p[0] == '|') ? v * 2 : v;
        for (long long i = 0; i < items; i++) {
            size_t e = respLen(p + off, n - off);
            if (e == 0) return 0;
            off += e;
        }
        if (p[0] == '|') { /* an attribute is followed by the real reply */
            size_t e = respLen(p + off, n - off);
            if (e == 0) return 0;
            off += e;
        }
        return off;
    }
    default: return l;
    }
}

/* Print the reply at p; returns the bytes it took. *err is set on an error reply. */
static size_t printReply(const char *p, size_t n, int depth, int *err) {
    size_t l = lineLen(p, n);
    if (l == 0) {
        fprintf(stderr, "%s: truncated reply\n", prog);
        exit(2);
    }
    long long v = strtoll(p + 1, NULL, 10);
    switch (p[0]) {
    case '+': printf("%.*s\n", (int)(l - 3), p + 1); return l;
    case '-':
        printf("(error) %.*s\n", (int)(l - 3), p + 1);
        *err = 1;
        return l;
    case ':': printf("(integer) %.*s\n", (int)(l - 3), p + 1); return l;
    case '_': printf("(nil)\n"); return l;
    case '$':
        if (v < 0) {
            printf("(nil)\n");
            return l;
        }
        if (n - l < (size_t)v + 2) {
            fprintf(stderr, "%s: truncated reply\n", prog);
            exit(2);
        }
        fwrite(p + l, 1, (size_t)v, stdout);
        putchar('\n');
        return l + (size_t)v + 2;
    case '*': {
        if (v < 0) {
            printf("(nil)\n");
            return l;
        }
        if (v == 0) {
            printf("(empty array)\n");
            return l;
        }
        size_t off = l;
        for (long long i = 0; i < v; i++) {
            if (i > 0) printf("%*s", depth * 3, "");
            printf("%lld) ", i + 1);
            off += printReply(p + off, n - off, depth + 1, err);
        }
        return off;
    }
    default: /* RESP3 types are not asked for; show them as they are */
        printf("%.*s\n", (int)(l - 2), p);
        return respLen(p, n);
    }
}

/* ---- requests -------------------------------------------------------- */

static unsigned char *readAll(FILE *f, size_t *len) {
    size_t cap = 65536, n = 0;
    unsigned char *b = malloc(cap);
    if (b == NULL) die("malloc");
    for (;;) {
        size_t r = fread(b + n, 1, cap - n, f);
        n += r;
        if (r == 0) break;
        if (n == cap) {
            cap *= 2;
            b = realloc(b, cap);
            if (b == NULL) die("realloc");
        }
    }
    *len = n;
    return b;
}

/* Build a qnxmsg frame from argc arguments. */
static unsigned char *buildFrame(int argc, char **args, const size_t *lens, uint32_t reply_max, size_t *total) {
    size_t n = sizeof(struct qnxmsg_hdr);
    for (int i = 0; i < argc; i++) n += sizeof(uint32_t) + lens[i];
    if (n > UINT32_MAX) {
        errno = EMSGSIZE;
        die("request");
    }
    unsigned char *m = malloc(n);
    if (m == NULL) die("malloc");
    struct qnxmsg_hdr h = {QNXMSG_TYPE, QNXMSG_VERSION, QNXMSG_MAGIC, (uint32_t)n, (uint32_t)argc, reply_max, 0};
    memcpy(m, &h, sizeof(h));
    size_t off = sizeof(h);
    for (int i = 0; i < argc; i++) {
        uint32_t len = (uint32_t)lens[i];
        memcpy(m + off, &len, sizeof(len));
        off += sizeof(len);
        memcpy(m + off, args[i], lens[i]);
        off += lens[i];
    }
    *total = n;
    return m;
}

/* The same command as a RESP array, for the TCP loop. */
static unsigned char *buildResp(int argc, char **args, const size_t *lens, size_t *total) {
    size_t n = 32;
    for (int i = 0; i < argc; i++) n += 32 + lens[i];
    unsigned char *m = malloc(n);
    if (m == NULL) die("malloc");
    size_t off = (size_t)sprintf((char *)m, "*%d\r\n", argc);
    for (int i = 0; i < argc; i++) {
        off += (size_t)sprintf((char *)m + off, "$%zu\r\n", lens[i]);
        memcpy(m + off, args[i], lens[i]);
        off += lens[i];
        m[off++] = '\r';
        m[off++] = '\n';
    }
    *total = off;
    return m;
}

/* Break a good frame in one named way. Returns the number of bytes to send. */
static size_t mangle(const char *how, unsigned char *m, size_t n) {
    struct qnxmsg_hdr h;
    memcpy(&h, m, sizeof(h));
    if (strcmp(how, "magic") == 0) h.magic ^= 1;
    else if (strcmp(how, "version") == 0) h.version = 99;
    else if (strcmp(how, "type") == 0) h.type = 0x7777;
    else if (strcmp(how, "argc0") == 0) h.argc = 0;
    else if (strcmp(how, "argc+") == 0) h.argc += 1;          /* one more argument than is there */
    else if (strcmp(how, "argchuge") == 0) h.argc = 0xFFFFFFFFu;
    else if (strcmp(how, "total") == 0) h.total += 4;         /* declares more than is sent */
    else if (strcmp(how, "short") == 0) n = 6;                /* not even a header */
    else if (strcmp(how, "cut") == 0) { n -= 1; h.total -= 1; } /* last argument runs off the end */
    else if (strcmp(how, "len") == 0) {                       /* first length far past the end */
        uint32_t big = 0xFFFFFFF0u;
        memcpy(m + sizeof(h), &big, sizeof(big));
    } else {
        fprintf(stderr, "%s: -M magic|version|type|argc0|argc+|argchuge|total|short|cut|len\n", prog);
        exit(2);
    }
    memcpy(m, &h, sizeof(h));
    return n;
}

static int cmpU64(const void *a, const void *b) {
    uint64_t x = *(const uint64_t *)a, y = *(const uint64_t *)b;
    return x < y ? -1 : x > y;
}

static void report(const char *mode, uint64_t *lat, long n, long errors, uint64_t elapsed) {
    double cps = (double)SYSPAGE_ENTRY(qtime)->cycles_per_sec;
    double sum = 0;
    for (long i = 0; i < n; i++) sum += (double)lat[i];
    qsort(lat, (size_t)n, sizeof(*lat), cmpU64);
    printf("mode=%s n=%ld errors=%ld rps=%.1f avg_us=%.2f p50_us=%.2f p99_us=%.2f max_us=%.2f\n", mode, n, errors,
           (double)n / ((double)elapsed / cps), sum / (double)n / cps * 1e6, (double)lat[n * 50 / 100] / cps * 1e6,
           (double)lat[n * 99 / 100] / cps * 1e6, (double)lat[n - 1] / cps * 1e6);
}

int main(int argc, char **argv) {
    const char *name = QNXMSG_DEFAULT_NAME;
    const char *bad = NULL;
    long bench = 0, tcp_port = 0;
    size_t reply_max = 1024 * 1024;
    int from_stdin = 0, c;

    while ((c = getopt(argc, argv, "n:r:b:T:M:x")) != -1) {
        switch (c) {
        case 'n': name = optarg; break;
        case 'r': reply_max = (size_t)strtoul(optarg, NULL, 10); break;
        case 'b': bench = strtol(optarg, NULL, 10); break;
        case 'T': tcp_port = strtol(optarg, NULL, 10); break;
        case 'M': bad = optarg; break;
        case 'x': from_stdin = 1; break;
        default: usage();
        }
    }
    argc -= optind;
    argv += optind;
    if (argc < 1 && !from_stdin) usage();
    if (bench < 0 || (tcp_port != 0 && bench == 0) || reply_max == 0 || reply_max > UINT32_MAX) usage();

    int nargs = argc + (from_stdin ? 1 : 0);
    char **args = malloc((size_t)nargs * sizeof(*args));
    size_t *lens = malloc((size_t)nargs * sizeof(*lens));
    if (args == NULL || lens == NULL) die("malloc");
    for (int i = 0; i < argc; i++) {
        args[i] = argv[i];
        lens[i] = strlen(argv[i]);
    }
    if (from_stdin) args[argc] = (char *)readAll(stdin, &lens[argc]);

    char *rbuf = malloc(reply_max);
    if (rbuf == NULL) die("malloc");
    uint64_t *lat = NULL;
    if (bench > 0 && (lat = malloc((size_t)bench * sizeof(*lat))) == NULL) die("malloc");

    if (tcp_port != 0) {
        /* The comparison loop: the same command, one blocking socket. */
        size_t n;
        unsigned char *m = buildResp(nargs, args, lens, &n);
        int fd = socket(AF_INET, SOCK_STREAM, 0), one = 1;
        struct sockaddr_in sa = {0};
        sa.sin_family = AF_INET;
        sa.sin_port = htons((uint16_t)tcp_port);
        sa.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
        if (fd == -1 || connect(fd, (struct sockaddr *)&sa, sizeof(sa)) == -1) die("connect");
        setsockopt(fd, IPPROTO_TCP, TCP_NODELAY, &one, sizeof(one));
        long errors = 0;
        uint64_t t0 = ClockCycles();
        for (long i = 0; i < bench; i++) {
            uint64_t a = ClockCycles();
            if (write(fd, m, n) != (ssize_t)n) die("write");
            size_t have = 0;
            while (respLen(rbuf, have) == 0) {
                if (have == reply_max) {
                    errno = ERANGE;
                    die("reply");
                }
                ssize_t r = read(fd, rbuf + have, reply_max - have);
                if (r <= 0) die("read");
                have += (size_t)r;
            }
            lat[i] = ClockCycles() - a;
            if (rbuf[0] == '-') errors++;
        }
        report("tcp", lat, bench, errors, ClockCycles() - t0);
        return errors ? 1 : 0;
    }

    size_t n;
    unsigned char *m = buildFrame(nargs, args, lens, (uint32_t)reply_max, &n);
    if (bad != NULL) n = mangle(bad, m, n);

    int coid = name_open(name, 0);
    if (coid == -1) die("name_open");

    if (bench > 0) {
        long errors = 0;
        uint64_t t0 = ClockCycles();
        for (long i = 0; i < bench; i++) {
            uint64_t a = ClockCycles();
            long got = MsgSend(coid, m, n, rbuf, reply_max);
            lat[i] = ClockCycles() - a;
            if (got == -1) die("MsgSend");
            if (got == 0 || rbuf[0] == '-') errors++;
        }
        report("msg", lat, bench, errors, ClockCycles() - t0);
        name_close(coid);
        return errors ? 1 : 0;
    }

    long got = MsgSend(coid, m, n, rbuf, reply_max);
    if (got == -1) {
        if (errno == ERANGE) {
            fprintf(stderr, "%s: the reply is larger than the reply buffer (%zu bytes); the command ran. Use -r\n", prog,
                    reply_max);
        } else if (errno == EMSGSIZE) {
            fprintf(stderr, "%s: the request (%zu bytes) is larger than the server accepts\n", prog, n);
        } else if (errno == ESHUTDOWN) {
            fprintf(stderr, "%s: the server is shutting down; the command did not run\n", prog);
        } else if (errno == EBADMSG) {
            fprintf(stderr, "%s: the server rejected the frame as malformed\n", prog);
        } else {
            fprintf(stderr, "%s: MsgSend: %s\n", prog, strerror(errno));
        }
        return 2;
    }
    if ((size_t)got > reply_max) { /* cannot happen with this module; never print a cut reply */
        fprintf(stderr, "%s: reply of %ld bytes was cut to %zu\n", prog, got, reply_max);
        return 2;
    }
    int err = 0;
    size_t used = printReply(rbuf, (size_t)got, 0, &err);
    if (used != (size_t)got) {
        fprintf(stderr, "%s: %zu stray bytes after the reply\n", prog, (size_t)got - used);
        return 2;
    }
    name_close(coid);
    return err;
}
