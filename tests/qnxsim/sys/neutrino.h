/* Stub <sys/neutrino.h> for building QNX code on macOS against qnxsim.c.
 *
 * Only the names ae_qnx.c and the probe use are declared. Prototypes follow
 * the QNX 8.0 library reference (URLs in docs/design.md); macro and flag
 * values are placeholders, since only the real header defines them. This is
 * a model of the documented behavior, not QNX: anything the docs leave open
 * is a day-1 probe item (docs/day1-probes.md). */
#ifndef QNXSIM_SYS_NEUTRINO_H
#define QNXSIM_SYS_NEUTRINO_H

#include <poll.h>
#include <signal.h>
#include <stddef.h>
#include <stdint.h>
#include <sys/types.h>
#include <time.h>

#undef sigevent

/* <sys/siginfo.h> on QNX */
struct sigevent {
    int sigev_notify;
    int sigev_coid;
    short sigev_priority;
    short sigev_code;
    union sigval sigev_value;
    /* Simulator bookkeeping; QNX keeps both in the kernel. */
    int qnxsim_registered;
    int qnxsim_server; /* file type of the server that may deliver it, or -1 for any */
};

#define SIGEV_PULSE 4
#define SIGEV_PULSE_PRIO_INHERIT (-1)
#define SIGEV_PULSE_INT_INIT(__e, __f, __p, __c, __v)                                \
    ((__e)->sigev_notify = SIGEV_PULSE, (__e)->sigev_coid = (__f),                 \
     (__e)->sigev_priority = (short)(__p), (__e)->sigev_code = (short)(__c),       \
     (__e)->sigev_value.sival_int = (__v), (__e)->qnxsim_registered = 0,           \
     (__e)->qnxsim_server = 0)

#define _PULSE_CODE_MINAVAIL 0
#define _PULSE_CODE_MAXAVAIL 127

struct _pulse {
    uint16_t type;
    uint16_t subtype;
    int8_t code;
    uint8_t zero[3];
    union sigval value;
    int32_t scoid;
};

struct _msg_info;

#define _NTO_CHF_FIXED_PRIORITY 0x0001u
#define _NTO_CHF_PRIVATE 0x0002u
#define _NTO_SIDE_CHANNEL 0x40000000
#define _NTO_COF_CLOEXEC 0x0001
#define _NTO_TIMEOUT_RECEIVE (1u << 2)
#define _NTO_REGEVENT_ALLOW_ANY_SERVER (-1)

int ChannelCreate(unsigned flags);
int ChannelDestroy(int chid);
int ConnectAttach(uint32_t nd, pid_t pid, int chid, unsigned index, int flags);
int ConnectDetach(int coid);
int MsgRegisterEvent(struct sigevent *event, int coid);
int MsgUnregisterEvent(const struct sigevent *event);
int MsgReceivePulse(int chid, void *pulse, size_t bytes, struct _msg_info *info);
int MsgSendPulse(int coid, int priority, int code, int value);
int TimerTimeout(clockid_t id, uint32_t flags, const struct sigevent *notify, const uint64_t *ntime, uint64_t *otime);

/* QNX poll() cancels the ionotify() arms of the fds it checks. Routing
 * poll() through the simulator models that. qnxsim.c itself calls the
 * host poll(). */
#ifndef QNXSIM_IMPL
#define poll qnxsim_poll
#endif
int qnxsim_poll(struct pollfd *fds, nfds_t nfds, int timeout);

/* Simulator controls and counters, for tests only. */
void qnxsim_set_event_limit(int limit);
struct qnxsim_stats {
    long ionotify_calls;
    long arms;
    long pulses;
    long merged_pulses;
    long cancelled_by_poll;
    long refused_deliveries; /* pulses dropped: the event is bound to another server */
};
void qnxsim_get_stats(struct qnxsim_stats *out);

#endif
