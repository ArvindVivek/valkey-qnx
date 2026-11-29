/* Stub <sys/iomsg.h>: the ionotify() part only. See sys/neutrino.h. */
#ifndef QNXSIM_SYS_IOMSG_H
#define QNXSIM_SYS_IOMSG_H

#include <sys/neutrino.h>

#define _NOTIFY_ACTION_POLL 0
#define _NOTIFY_ACTION_POLLARM 1
#define _NOTIFY_ACTION_TRANARM 2
#define _NOTIFY_ACTION_CONDARM 3
#define _NOTIFY_ACTION_EDGEARM 4

/* These three values match the QNX 6.4.1 resource-manager docs. */
#define _NOTIFY_COND_INPUT 0x10000000
#define _NOTIFY_COND_OUTPUT 0x20000000
#define _NOTIFY_COND_OBAND 0x40000000

int ionotify(int fd, int action, int flags, const struct sigevent *event);

#endif
