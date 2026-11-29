/* ae_deps_shim.c: the one symbol the ae test build needs from util.c.
 * anet.c (pulled in for anetCloexec) references valkey_strlcpy; linking all
 * of util.c would drag in most of the server. */
#include <stddef.h>
#include <string.h>

size_t valkey_strlcpy(char *dst, const char *src, size_t dsize);

size_t valkey_strlcpy(char *dst, const char *src, size_t dsize) {
    size_t len = strlen(src);
    if (dsize) {
        size_t n = len < dsize - 1 ? len : dsize - 1;
        memcpy(dst, src, n);
        dst[n] = '\0';
    }
    return len;
}
