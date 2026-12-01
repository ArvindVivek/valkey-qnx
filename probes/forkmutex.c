/* forkmutex: does a mutex locked before fork() belong to the child's thread
 * afterwards? On Linux it does. On QNX 8.0 it does not: the child's unlock
 * fails with EPERM and the mutex stays locked. Valkey locks its module GIL
 * at startup and forks in daemonize(), so this decides whether
 * `--daemonize yes` works (patch 0001, moduleReinitGILAfterFork).
 * Build for QNX: qcc -Vgcc_ntox86_64 -D_QNX_SOURCE -o forkmutex forkmutex.c
 * Released under the BSD 3-Clause license (see LICENSE). */
#include <pthread.h>
#include <stdio.h>
#include <string.h>
#include <sys/wait.h>
#include <unistd.h>

static pthread_mutex_t m = PTHREAD_MUTEX_INITIALIZER;

int main(void) {
    printf("parent lock: %d\n", pthread_mutex_lock(&m));
    fflush(stdout);
    pid_t pid = fork();
    if (pid == 0) {
        int rc = pthread_mutex_unlock(&m);
        printf("child unlock: %d (%s)\n", rc, rc ? strerror(rc) : "ok");
        rc = pthread_mutex_trylock(&m);
        printf("child trylock after that: %d (%s)\n", rc, rc ? strerror(rc) : "ok");
        return 0;
    }
    waitpid(pid, NULL, 0);
    printf("parent unlock: %d\n", pthread_mutex_unlock(&m));
    return 0;
}
