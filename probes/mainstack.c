/* mainstack: how much stack does the main thread of a forked child get?
 * Valkey saves the RDB in a forked child, and lzf_compress() puts a 512 KB
 * hash table on the stack. Build once plain and once with
 * -Wl,-z,stack-size=8388608:
 *   qcc -Vgcc_ntox86_64 -D_QNX_SOURCE -O0 -o mainstack mainstack.c */
#include <stdio.h>
#include <string.h>
#include <unistd.h>
#include <sys/wait.h>
static int use(size_t n) { volatile char b[n]; memset((char *)b, 1, n); return b[n - 1]; }
int main(int argc, char **argv) {
    size_t mb[] = {256, 448, 480, 496, 504, 512, 640, 1024, 4096, 7168};
    for (int i = 0; i < 10; i++) {
        pid_t p = fork();
        if (p == 0) { use(mb[i] * 1024); _exit(0); }
        int st; waitpid(p, &st, 0);
        printf("%s: %zu KB of stack in the main thread of a forked child: %s\n", argv[0], mb[i], WIFSIGNALED(st) ? "killed" : "ok");
        if (WIFSIGNALED(st)) printf("  (signal %d)\n", WTERMSIG(st));
    }
    return 0;
}
