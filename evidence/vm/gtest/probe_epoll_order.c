/* probe_epoll_order.c (Linux): the registration and readiness sequence of
 * SocketPrioritizationConnTest.WriteHandlerPriorityPreemption when no QoS
 * loop exists, i.e. both fds sit in the one epoll set:
 *   1. read end of pipe A added for EPOLLIN (not ready yet)
 *   2. write end of pipe B added for EPOLLOUT (ready at once)
 *   3. one byte written to pipe A
 * In which order does epoll_wait() report them? ae.c runs handlers in that order. */
#include <stdio.h>
#include <sys/epoll.h>
#include <unistd.h>

int main(void) {
    int a[2], b[2];
    if (pipe(a) || pipe(b)) return 1;
    int ep = epoll_create(1024);
    struct epoll_event ee = {0}, out[8];
    ee.events = EPOLLIN;
    ee.data.fd = a[0];
    epoll_ctl(ep, EPOLL_CTL_ADD, a[0], &ee);
    ee.events = EPOLLOUT;
    ee.data.fd = b[1];
    epoll_ctl(ep, EPOLL_CTL_ADD, b[1], &ee);
    if (write(a[1], "w", 1) != 1) return 1;
    int n = epoll_wait(ep, out, 8, 0);
    printf("registered: normal read fd %d first, then \"QoS\" write fd %d\n", a[0], b[1]);
    for (int i = 0; i < n; i++)
        printf("epoll_wait event %d: fd %d (%s)\n", i, out[i].data.fd,
               out[i].data.fd == b[1] ? "the write end, the test's 999" : "the normal read end");
    return 0;
}
