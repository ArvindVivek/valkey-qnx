/* Stub <sys/resource.h>: the host header plus the QNX-only limit name.
 * macOS getrlimit() rejects the value with EINVAL, so ae_qnx.c falls back to
 * the documented default of 256, and qnxsim.c enforces the limit itself in
 * MsgRegisterEvent(). */
#ifndef QNXSIM_SYS_RESOURCE_H
#define QNXSIM_SYS_RESOURCE_H
#include_next <sys/resource.h>
#ifndef RLIMIT_SIGEVENT_NP
#define RLIMIT_SIGEVENT_NP 0x7fff
#endif
#endif
