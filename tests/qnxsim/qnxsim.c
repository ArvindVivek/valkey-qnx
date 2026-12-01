/* qnxsim.c: a small user-space model of the QNX calls ae_qnx.c depends on,
 * built on the host's poll(). It exists so the backend's bookkeeping (lazy
 * arming, shared buckets, re-arming after poll(), stale pulses) runs under
 * `make test` on a Mac. It proves nothing about QNX itself; real behavior is
 * measured by probes/ionotify_probe.c on the VM.
 *
 * Modeled, from the QNX 8.0 docs:
 *  - ionotify(POLLARM): if a requested condition already holds, nothing is
 *    armed and the met conditions are returned; otherwise the event is armed.
 *  - Arms are one-shot: delivering the pulse disarms.
 *  - poll() cancels the arms of the fds it checks (observed by qnx-async-rust).
 *  - Identical queued pulses (same code and value) may merge.
 *  - MsgRegisterEvent() fails with EAGAIN past RLIMIT_SIGEVENT_NP.
 *  - TimerTimeout(..., NULL ntime, ...) makes the next receive time out at once.
 *  - MsgRegisterEvent(event, coid) binds the event to the server behind coid,
 *    unless coid is _NTO_REGEVENT_ALLOW_ANY_SERVER. A delivery by any other
 *    server is refused, so the client never sees that pulse. The model takes
 *    a descriptor's file type as its server: every socket is io-sock, every
 *    FIFO is the pipe manager.
 *  - A resource manager watches only the conditions it was asked for.
 *
 * Choices the docs leave open (each one is a day-1 probe item):
 *  - A peer close or EOF counts as "input" (P3, P5).
 *  - Arming the same fd again with the same event replaces the old arm (P7).
 */
#define QNXSIM_IMPL
#include <sys/iomsg.h>
#include <sys/neutrino.h>

#include <errno.h>
#include <poll.h>
#include <pthread.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <time.h>

#define SIM_MAX_ARMS 16384
#define SIM_MAX_CHANNELS 16
#define SIM_QUEUE 4096
#define SIM_COID_BASE _NTO_SIDE_CHANNEL
#define SIM_SLICE_MS 5 /* wake this often so pulses sent by other threads are seen */

typedef struct {
    int fd;
    int conds;
    int chid;
    int code;
    int value;
    int server; /* server of the fd: its file type */
    int bound;  /* server the event is bound to, or SIM_ANY_SERVER */
} simArm;

#define SIM_ANY_SERVER (-1)

typedef struct {
    int used;
    int head, count;
    struct {
        int code, value;
    } q[SIM_QUEUE];
} simChannel;

static pthread_mutex_t sim_lock = PTHREAD_MUTEX_INITIALIZER;
static simArm sim_arms[SIM_MAX_ARMS];
static int sim_narms;
static simChannel sim_chans[SIM_MAX_CHANNELS];
static int sim_registered;
static int sim_limit = -1;
static struct qnxsim_stats sim_stats;

static _Thread_local int sim_timeout_set;
static _Thread_local int sim_timeout_now;
static _Thread_local uint64_t sim_timeout_ns;

/* The model's kernel clock. It must have nanosecond resolution, like QNX's
 * CLOCK_MONOTONIC. Darwin's CLOCK_MONOTONIC is truncated to whole
 * microseconds, so a deadline taken from it starts up to 999 ns early, and
 * a TimerTimeout() wait could end just before the ae timer it waits for is
 * due on Valkey's own clock (monotonic.c reads the CPU counter on aarch64).
 * ae then returned with nothing done: the conformance flake "an idle wait
 * lasts until the timer". CLOCK_UPTIME_RAW is the CPU counter in ns. */
static uint64_t simNow(void) {
    struct timespec ts;
#ifdef __APPLE__
    clock_gettime(CLOCK_UPTIME_RAW, &ts);
#else
    clock_gettime(CLOCK_MONOTONIC, &ts);
#endif
    return (uint64_t)ts.tv_sec * 1000000000ULL + (uint64_t)ts.tv_nsec;
}

static simChannel *simChan(int chid) {
    if (chid < 1 || chid > SIM_MAX_CHANNELS || !sim_chans[chid - 1].used) return NULL;
    return &sim_chans[chid - 1];
}

/* Caller holds sim_lock. */
static void simEnqueue(simChannel *ch, int code, int value) {
    for (int i = 0; i < ch->count; i++) {
        int j = (ch->head + i) % SIM_QUEUE;
        if (ch->q[j].code == code && ch->q[j].value == value) {
            sim_stats.merged_pulses++;
            return;
        }
    }
    if (ch->count == SIM_QUEUE) return;
    int tail = (ch->head + ch->count) % SIM_QUEUE;
    ch->q[tail].code = code;
    ch->q[tail].value = value;
    ch->count++;
    sim_stats.pulses++;
}

static int simCondsOf(short revents) {
    int conds = 0;
    if (revents & (POLLIN | POLLPRI | POLLHUP | POLLERR)) conds |= _NOTIFY_COND_INPUT;
    if (revents & (POLLOUT | POLLERR)) conds |= _NOTIFY_COND_OUTPUT;
    return conds;
}

/* The model's notion of the server behind fd: its file type. -1 if fd is
 * not open. */
static int simServerOf(int fd) {
    struct stat st;
    if (fstat(fd, &st) == -1) return -1;
    return (int)(st.st_mode & S_IFMT);
}

/* The host poll() events a resource manager watches for these conditions. */
static short simEventsOf(int conds) {
    short events = 0;
    if (conds & _NOTIFY_COND_INPUT) events |= POLLIN;
    if (conds & _NOTIFY_COND_OUTPUT) events |= POLLOUT;
    return events;
}

/* Caller holds sim_lock. */
static void simCompactArms(void) {
    int j = 0;
    for (int i = 0; i < sim_narms; i++)
        if (sim_arms[i].fd >= 0) sim_arms[j++] = sim_arms[i];
    sim_narms = j;
}

int ChannelCreate(unsigned flags) {
    (void)flags;
    pthread_mutex_lock(&sim_lock);
    for (int i = 0; i < SIM_MAX_CHANNELS; i++) {
        if (!sim_chans[i].used) {
            memset(&sim_chans[i], 0, sizeof(sim_chans[i]));
            sim_chans[i].used = 1;
            pthread_mutex_unlock(&sim_lock);
            return i + 1;
        }
    }
    pthread_mutex_unlock(&sim_lock);
    errno = EAGAIN;
    return -1;
}

int ChannelDestroy(int chid) {
    pthread_mutex_lock(&sim_lock);
    simChannel *ch = simChan(chid);
    if (ch == NULL) {
        pthread_mutex_unlock(&sim_lock);
        errno = EINVAL;
        return -1;
    }
    ch->used = 0;
    for (int i = 0; i < sim_narms; i++)
        if (sim_arms[i].chid == chid) sim_arms[i].fd = -1;
    simCompactArms();
    pthread_mutex_unlock(&sim_lock);
    return 0;
}

int ConnectAttach(uint32_t nd, pid_t pid, int chid, unsigned index, int flags) {
    (void)nd;
    (void)pid;
    (void)flags;
    if (!(index & _NTO_SIDE_CHANNEL) || simChan(chid) == NULL) {
        errno = EINVAL;
        return -1;
    }
    return SIM_COID_BASE + chid;
}

int ConnectDetach(int coid) {
    (void)coid;
    return 0;
}

void qnxsim_set_event_limit(int limit) {
    pthread_mutex_lock(&sim_lock);
    sim_limit = limit;
    pthread_mutex_unlock(&sim_lock);
}

int MsgRegisterEvent(struct sigevent *event, int coid) {
    int server = SIM_ANY_SERVER;
    if (coid != _NTO_REGEVENT_ALLOW_ANY_SERVER) {
        server = simServerOf(coid);
        if (server == -1) {
            errno = EBADF;
            return -1;
        }
    }
    pthread_mutex_lock(&sim_lock);
    if (sim_limit < 0) {
        const char *env = getenv("QNXSIM_SIGEVENT_LIMIT");
        sim_limit = env ? atoi(env) : 256;
    }
    if (sim_registered >= sim_limit) {
        pthread_mutex_unlock(&sim_lock);
        errno = EAGAIN;
        return -1;
    }
    sim_registered++;
    event->qnxsim_registered = 1;
    event->qnxsim_server = server;
    pthread_mutex_unlock(&sim_lock);
    return 0;
}

int MsgUnregisterEvent(const struct sigevent *event) {
    (void)event;
    pthread_mutex_lock(&sim_lock);
    if (sim_registered > 0) sim_registered--;
    pthread_mutex_unlock(&sim_lock);
    return 0;
}

int ionotify(int fd, int action, int flags, const struct sigevent *event) {
    struct pollfd p = {.fd = fd, .events = POLLIN | POLLOUT, .revents = 0};

    pthread_mutex_lock(&sim_lock);
    sim_stats.ionotify_calls++;
    pthread_mutex_unlock(&sim_lock);

    if (poll(&p, 1, 0) == -1) return -1;
    if (p.revents & POLLNVAL) {
        errno = EBADF;
        return -1;
    }
    int met = simCondsOf(p.revents) & flags;
    if (action == _NOTIFY_ACTION_POLL || met) return met;
    if (action != _NOTIFY_ACTION_POLLARM) {
        errno = ENOTSUP; /* the backend only uses POLLARM */
        return -1;
    }
    if (event == NULL || event->sigev_notify != SIGEV_PULSE || !event->qnxsim_registered) {
        errno = EINVAL; /* "Unregistered events are rejected." */
        return -1;
    }

    int chid = event->sigev_coid - SIM_COID_BASE;
    pthread_mutex_lock(&sim_lock);
    int slot = -1;
    for (int i = 0; i < sim_narms; i++) {
        /* One arm per fd: a new one replaces the old one, whatever event
         * that named (measured on QNX by probes/ionotify_semantics.c, S1). */
        if (sim_arms[i].fd == fd) {
            slot = i;
            break;
        }
    }
    if (slot == -1) {
        if (sim_narms == SIM_MAX_ARMS) {
            pthread_mutex_unlock(&sim_lock);
            errno = ENOMEM;
            return -1;
        }
        slot = sim_narms++;
    }
    sim_arms[slot].fd = fd;
    sim_arms[slot].conds = flags;
    sim_arms[slot].chid = chid;
    sim_arms[slot].code = event->sigev_code;
    sim_arms[slot].value = event->sigev_value.sival_int;
    sim_arms[slot].server = simServerOf(fd);
    sim_arms[slot].bound = event->qnxsim_server;
    sim_stats.arms++;
    pthread_mutex_unlock(&sim_lock);
    return 0;
}

int qnxsim_poll(struct pollfd *fds, nfds_t nfds, int timeout) {
    pthread_mutex_lock(&sim_lock);
    for (nfds_t k = 0; k < nfds; k++) {
        for (int i = 0; i < sim_narms; i++) {
            if (sim_arms[i].fd == fds[k].fd) {
                sim_arms[i].fd = -1;
                sim_stats.cancelled_by_poll++;
            }
        }
    }
    simCompactArms();
    pthread_mutex_unlock(&sim_lock);
    return poll(fds, nfds, timeout);
}

int MsgSendPulse(int coid, int priority, int code, int value) {
    (void)priority;
    pthread_mutex_lock(&sim_lock);
    simChannel *ch = simChan(coid - SIM_COID_BASE);
    if (ch == NULL) {
        pthread_mutex_unlock(&sim_lock);
        errno = EBADF;
        return -1;
    }
    simEnqueue(ch, code, value);
    pthread_mutex_unlock(&sim_lock);
    return 0;
}

int TimerTimeout(clockid_t id, uint32_t flags, const struct sigevent *notify, const uint64_t *ntime, uint64_t *otime) {
    (void)id;
    (void)notify;
    (void)otime;
    if (!(flags & _NTO_TIMEOUT_RECEIVE)) {
        errno = EINVAL;
        return -1;
    }
    sim_timeout_set = 1;
    sim_timeout_now = (ntime == NULL);
    sim_timeout_ns = ntime ? *ntime : 0;
    return 0;
}

int MsgReceivePulse(int chid, void *pulse, size_t bytes, struct _msg_info *info) {
    (void)info;
    int has_deadline = sim_timeout_set, immediate = sim_timeout_now;
    uint64_t deadline = simNow() + sim_timeout_ns;
    sim_timeout_set = sim_timeout_now = 0; /* a timeout covers one kernel call */

    if (bytes < sizeof(struct _pulse)) {
        errno = EFAULT;
        return -1;
    }
    struct pollfd *pfds = NULL;
    int *owner = NULL;
    int cap = 0;

    for (;;) {
        pthread_mutex_lock(&sim_lock);
        simChannel *ch = simChan(chid);
        if (ch == NULL) {
            pthread_mutex_unlock(&sim_lock);
            free(pfds);
            free(owner);
            errno = EINVAL;
            return -1;
        }
        if (ch->count > 0) {
            struct _pulse *p = pulse;
            memset(p, 0, sizeof(*p));
            p->code = (int8_t)ch->q[ch->head].code;
            p->value.sival_int = ch->q[ch->head].value;
            ch->head = (ch->head + 1) % SIM_QUEUE;
            ch->count--;
            pthread_mutex_unlock(&sim_lock);
            free(pfds);
            free(owner);
            return 0;
        }
        /* Nothing queued: let the "resource managers" look at the arms. */
        if (sim_narms > cap) {
            cap = sim_narms;
            pfds = realloc(pfds, sizeof(*pfds) * cap);
            owner = realloc(owner, sizeof(*owner) * cap);
        }
        int n = 0;
        for (int i = 0; i < sim_narms; i++) {
            if (sim_arms[i].chid != chid) continue;
            pfds[n].fd = sim_arms[i].fd;
            pfds[n].events = simEventsOf(sim_arms[i].conds);
            pfds[n].revents = 0;
            owner[n++] = i;
        }
        pthread_mutex_unlock(&sim_lock);

        int wait_ms = SIM_SLICE_MS;
        if (immediate) {
            wait_ms = 0;
        } else if (has_deadline) {
            uint64_t now = simNow();
            uint64_t left = deadline > now ? deadline - now : 0;
            int left_ms = (int)((left + 999999) / 1000000);
            if (left_ms < wait_ms) wait_ms = left_ms;
        }
        int r = poll(pfds, n, wait_ms);

        pthread_mutex_lock(&sim_lock);
        if (r > 0) {
            /* Arms only move by compaction under the lock, and only this
             * thread waits on this channel, so owner[] is still valid. */
            for (int k = 0; k < n; k++) {
                simArm *a = &sim_arms[owner[k]];
                if (a->fd != pfds[k].fd) continue;
                int met = simCondsOf(pfds[k].revents) & a->conds;
                if (!met) continue;
                if (a->bound != SIM_ANY_SERVER && a->bound != a->server)
                    sim_stats.refused_deliveries++; /* lost: the pulse never arrives */
                else
                    simEnqueue(&sim_chans[chid - 1], a->code, a->value);
                a->fd = -1; /* delivered or refused, so disarmed */
            }
            simCompactArms();
        }
        int queued = sim_chans[chid - 1].count;
        pthread_mutex_unlock(&sim_lock);
        if (queued) continue;
        if (immediate || (has_deadline && simNow() >= deadline)) {
            free(pfds);
            free(owner);
            errno = ETIMEDOUT;
            return -1;
        }
    }
}

void qnxsim_get_stats(struct qnxsim_stats *out) {
    pthread_mutex_lock(&sim_lock);
    *out = sim_stats;
    pthread_mutex_unlock(&sim_lock);
}
