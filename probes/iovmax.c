/* iovmax: how many iovec entries does writev() take on this system?
 * QNX 8.0 defines no IOV_MAX and sysconf(_SC_IOV_MAX) returns -1; Valkey
 * sizes its reply batches by IOV_MAX, so the port needs the real number.
 * Build for QNX: qcc -Vgcc_ntox86_64 -D_QNX_SOURCE -o iovmax iovmax.c -lsocket
 * Released under the BSD 3-Clause license (see LICENSE). */
#include <errno.h>
#include <limits.h>
#include <stdio.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/uio.h>
#include <unistd.h>

int main(void) {
    static struct iovec iov[4096];
    static char c = 'x';
    int sv[2], p[2];

    if (socketpair(AF_UNIX, SOCK_STREAM, 0, sv) == -1 || pipe(p) == -1) {
        perror("iovmax");
        return 1;
    }
    for (int i = 0; i < 4096; i++) {
        iov[i].iov_base = &c;
        iov[i].iov_len = 1;
    }
    errno = 0;
    printf("sysconf(_SC_IOV_MAX) = %ld (errno %d)\n", sysconf(_SC_IOV_MAX), errno);
#ifdef IOV_MAX
    printf("IOV_MAX = %d\n", (int)IOV_MAX);
#else
    printf("IOV_MAX is not defined\n");
#endif
#ifdef UIO_MAXIOV
    printf("UIO_MAXIOV = %d\n", (int)UIO_MAXIOV);
#endif
    static const int ns[] = {16, 17, 256, 1024, 1025, 4096};
    for (unsigned k = 0; k < sizeof(ns) / sizeof(*ns); k++) {
        errno = 0;
        ssize_t r = writev(sv[1], iov, ns[k]);
        printf("writev, socket, %4d entries: %zd %s\n", ns[k], r, r < 0 ? strerror(errno) : "");
    }
    errno = 0;
    ssize_t r = writev(p[1], iov, 1024);
    printf("writev, pipe,   1024 entries: %zd %s\n", r, r < 0 ? strerror(errno) : "");
    return 0;
}
