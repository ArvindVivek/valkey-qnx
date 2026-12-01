/* qnxsim_prelude.h: force-included (-include) first in every simulator build.
 *
 * macOS <signal.h> declares its own struct sigevent. Renaming it here, before
 * any system header is read, lets the stub <sys/neutrino.h> declare the QNX
 * layout under the real name. */
#ifndef QNXSIM_PRELUDE_H
#define QNXSIM_PRELUDE_H
/* glibc under -std=c11 hides union sigval, clock_gettime() and S_IFMT unless
 * a feature macro is set before the first system header. _DEFAULT_SOURCE is
 * enough, and unlike _GNU_SOURCE it does not make <features.h> define an
 * _XOPEN_SOURCE that Valkey's fmacros.h would then redefine. */
#if defined(__linux__) && !defined(_DEFAULT_SOURCE)
#define _DEFAULT_SOURCE 1
#endif
#define sigevent qnxsim_host_sigevent
#endif
