/* qnxsim_prelude.h: force-included (-include) first in every simulator build.
 *
 * macOS <signal.h> declares its own struct sigevent. Renaming it here, before
 * any system header is read, lets the stub <sys/neutrino.h> declare the QNX
 * layout under the real name. */
#ifndef QNXSIM_PRELUDE_H
#define QNXSIM_PRELUDE_H
#define sigevent qnxsim_host_sigevent
#endif
