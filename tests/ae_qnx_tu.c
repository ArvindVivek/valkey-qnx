/* ae_qnx_tu.c: compiles src/ae_qnx.c on its own, the way ae.c includes it,
 * under -std=c11 -Wall -Wextra -Werror. Upstream ae.c is not built with
 * -Werror, so this is where warnings in our file are caught.
 *
 * Built twice by `make test`: against the qnxsim stub headers on the host,
 * and (on the Windows phase) with qcc against the real QNX 8.0 headers. */
#include <errno.h>
#include <stdio.h>
#include <string.h>
#include <sys/time.h>

#include "ae.h"
#include "serverassert.h"
#include "zmalloc.h"

#include "../src/ae_qnx.c"

/* Reference every backend entry point so -Wunused-function stays quiet and
 * the signatures are checked against the ones ae.c calls. */
aeApiState *(*const ae_qnx_create)(int) = aeApiCreate;
int (*const ae_qnx_resize)(aeApiState *, int) = aeApiResize;
void (*const ae_qnx_free)(aeApiState *) = aeApiFree;
int (*const ae_qnx_add)(aeApiState *, int, int, int) = aeApiAddEvent;
void (*const ae_qnx_del)(aeApiState *, int, int, int) = aeApiDelEvent;
int (*const ae_qnx_poll)(aeApiState *, aeFiredEvent *, aeFileEvent *, int, int, struct timeval *) = aeApiPoll;
int (*const ae_qnx_pollfd)(aeApiState *) = aeApiGetPollFd;
char *(*const ae_qnx_name)(void) = aeApiName;
