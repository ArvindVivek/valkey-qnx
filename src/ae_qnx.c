/* ae_qnx.c: QNX Neutrino (8.0) backend for the ae event library.
 *
 * QNX has no epoll, kqueue or event ports. Its native readiness primitive
 * is ionotify(): a one-shot request to the resource manager behind an fd
 * (io-sock for sockets) to deliver a sigevent once an input or output
 * condition holds. This backend asks for that sigevent as a pulse on a
 * private channel and sleeps in MsgReceivePulse().
 *
 * Four rules shape the code:
 *
 * 1. A pulse is a hint, never the truth. Every pulse names a bucket, and
 *    the fds of that bucket are checked with one zero-timeout poll(). That
 *    poll() is also the only way to learn about hang-ups and errors,
 *    because ionotify() reports neither. (This lesson comes from the
 *    qnx-async-rust selector for mio and tokio, which polls only the fds
 *    that just pulsed.)
 *
 * 2. Registered events are scarce. MsgRegisterEvent() is capped per
 *    process by RLIMIT_SIGEVENT_NP, which defaults to 256. That is also the
 *    hard limit, and raising it needs the PROCMGR_AID_RLIMIT ability, so
 *    the backend takes the limit as it finds it. Valkey wants maxclients +
 *    128 descriptors, so fds share events: fd belongs to bucket
 *    (fd % nbuckets). When the limit allows one bucket per fd, each pulse
 *    names exactly one fd and the extra poll() covers one fd.
 *
 * 3. Each registered event is bound to one server. A bucket event is
 *    registered against an unconnected socket that stays open for the life
 *    of the loop, so io-sock, which serves every socket, may deliver it for
 *    any socket in the bucket. Pipes are served by a different process, so
 *    they share one more event, bound to the read end of a pipe of our own.
 *    An fd that is neither a socket nor a FIFO is refused with ENOTSUP, the
 *    way epoll refuses regular files. Build with -DAE_QNX_ANY_SERVER=1 to
 *    register every event with _NTO_REGEVENT_ALLOW_ANY_SERVER instead; rule
 *    1 then makes a forged pulse cost one poll() and nothing else.
 *
 * 4. QNX poll() cancels the notifications armed on the fds it checks. Each
 *    fd that went through poll() is therefore armed again at the start of
 *    the next aeApiPoll(). POLLARM returns the conditions that are already
 *    true instead of arming, so nothing that became ready in between is
 *    lost.
 *
 * Arming is lazy: aeApiAddEvent() only records the mask and queues the fd.
 * Mask changes made by handlers during one loop iteration collapse into a
 * single ionotify() call. Deleting an event does not disarm it; a stale
 * pulse costs one poll() of its bucket and reports nothing.
 *
 * QNX API references (8.0): docs/design.md lists every call with its URL.
 *
 * This file is released under the BSD 3-Clause license, like the rest of
 * Valkey.
 */

#include <fcntl.h>
#include <limits.h>
#include <poll.h>
#include <signal.h>
#include <stdint.h>
#include <sys/iomsg.h>
#include <sys/neutrino.h>
#include <sys/resource.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <unistd.h>

/* Pulse codes. Codes from _PULSE_CODE_MINAVAIL up are free for
 * applications; the offset only makes the values easy to spot in a kernel
 * trace. */
#define AE_QNX_PULSE_CODE (_PULSE_CODE_MINAVAIL + 5) /* value: bucket number */
#define AE_QNX_PIPE_CODE (_PULSE_CODE_MINAVAIL + 6)  /* the shared pipe event */

/* Registered events left free for the rest of the process (libc, timers,
 * modules, other event loops). 32 matches the descriptors Valkey keeps in
 * reserve for itself (CONFIG_MIN_RESERVED_FDS). */
#define AE_QNX_SIGEVENT_RESERVE 32

/* Documented default of RLIMIT_SIGEVENT_NP, used if getrlimit() fails. */
#define AE_QNX_SIGEVENT_DEFAULT 256

/* Rule 3. 0: events bound to io-sock and the pipe manager through anchor
 * descriptors. 1: _NTO_REGEVENT_ALLOW_ANY_SERVER, for a system where probe
 * P11 shows that binding does not work. */
#ifndef AE_QNX_ANY_SERVER
#define AE_QNX_ANY_SERVER 0
#endif

/* Optional hang-up sweep: every AE_QNX_SWEEP_MS milliseconds, poll() all
 * registered fds once. Off by default. Turn it on only if probe P3 shows
 * that a peer close can leave an armed fd without any pulse. */
#ifndef AE_QNX_SWEEP_MS
#define AE_QNX_SWEEP_MS 0
#endif

/* Per-fd flags. */
#define AE_QNX_QUEUED 1  /* on the rearm list */
#define AE_QNX_CHECKED 2 /* on the check list for this round */
#define AE_QNX_PIPE 4    /* a FIFO: armed with pipe_ev, not a bucket event */

typedef struct aeApiState {
    int chid; /* private channel that receives the pulses */
    int coid; /* side-channel connection the pulses are sent through */
    int setsize;

    int sock_anchor; /* unconnected socket the bucket events are bound to */
    int pipe_anchor; /* pipe read end pipe_ev is bound to */

    int nbuckets;
    struct sigevent *bucket_ev;  /* registered events, one per bucket */
    unsigned char *bucket_hit;   /* bucket pulsed during this round */
    int *hits;                   /* buckets pulsed during this round */
    int nhits;
    struct sigevent pipe_ev;     /* registered event shared by all FIFOs */
    int has_pipe_ev;
    int pipe_hit;                /* pipe_ev pulsed during this round */

    unsigned char *mask;  /* AE_READABLE | AE_WRITABLE the caller wants */
    unsigned char *armed; /* mask covered by an ionotify() arm in flight */
    unsigned char *flags; /* AE_QNX_QUEUED | AE_QNX_CHECKED | AE_QNX_PIPE */
    int *rearm;           /* fds to arm at the start of the next round */
    int nrearm;
    int *check;           /* fds to verify with poll() this round */
    int ncheck;
    struct pollfd *pfds;

#if AE_QNX_SWEEP_MS > 0
    uint64_t next_sweep_ns;
#endif
} aeApiState;

/* Registered events held by all ae loops in this process. Shared so that a
 * second loop (valkey-benchmark runs one per thread) leaves room for the
 * others instead of taking the whole limit. */
static int aeQnxEventsInUse = 0;

static int aeQnxEventBudget(void) {
    struct rlimit rl;

    if (getrlimit(RLIMIT_SIGEVENT_NP, &rl) == -1) return AE_QNX_SIGEVENT_DEFAULT;
    if (rl.rlim_cur == RLIM_INFINITY || rl.rlim_cur > INT_MAX) return INT_MAX;
    return (int)rl.rlim_cur;
}

static int aeQnxConditions(int mask) {
    int conds = 0;
    if (mask & AE_READABLE) conds |= _NOTIFY_COND_INPUT;
    if (mask & AE_WRITABLE) conds |= _NOTIFY_COND_OUTPUT;
    return conds;
}

/* Grow or shrink every per-fd array to setsize. New slots start empty. */
static int aeQnxSizeFds(aeApiState *state, int setsize) {
    int old = state->setsize;

    state->mask = zrealloc(state->mask, setsize);
    state->armed = zrealloc(state->armed, setsize);
    state->flags = zrealloc(state->flags, setsize);
    state->rearm = zrealloc(state->rearm, sizeof(int) * setsize);
    state->check = zrealloc(state->check, sizeof(int) * setsize);
    state->pfds = zrealloc(state->pfds, sizeof(struct pollfd) * setsize);
    if (setsize > old) {
        memset(state->mask + old, 0, setsize - old);
        memset(state->armed + old, 0, setsize - old);
        memset(state->flags + old, 0, setsize - old);
    }

    /* ae.c only shrinks below maxfd + 1, so queued fds past the new end
     * have no mask left. Drop them. */
    int j = 0;
    for (int i = 0; i < state->nrearm; i++)
        if (state->rearm[i] < setsize) state->rearm[j++] = state->rearm[i];
    state->nrearm = j;
    state->setsize = setsize;
    return 0;
}

static void aeApiFree(aeApiState *state) {
    if (state == NULL) return;
    for (int b = 0; b < state->nbuckets; b++) MsgUnregisterEvent(&state->bucket_ev[b]);
    if (state->has_pipe_ev) MsgUnregisterEvent(&state->pipe_ev);
    __atomic_sub_fetch(&aeQnxEventsInUse, state->nbuckets + state->has_pipe_ev, __ATOMIC_RELAXED);
    if (state->coid != -1) ConnectDetach(state->coid);
    if (state->chid != -1) ChannelDestroy(state->chid);
    if (state->sock_anchor != -1) close(state->sock_anchor);
    if (state->pipe_anchor != -1) close(state->pipe_anchor);
    zfree(state->bucket_ev);
    zfree(state->bucket_hit);
    zfree(state->hits);
    zfree(state->mask);
    zfree(state->armed);
    zfree(state->flags);
    zfree(state->rearm);
    zfree(state->check);
    zfree(state->pfds);
    zfree(state);
}

#if !AE_QNX_ANY_SERVER
/* Open the two anchors: descriptors that are never armed or read, only
 * kept open so the events bound to their servers stay valid. */
static int aeQnxOpenAnchors(aeApiState *state) {
    int p[2];

    state->sock_anchor = socket(AF_INET, SOCK_STREAM, 0);
    if (state->sock_anchor == -1) return -1;
    fcntl(state->sock_anchor, F_SETFD, FD_CLOEXEC);
    if (pipe(p) == -1) return -1;
    close(p[1]);
    state->pipe_anchor = p[0];
    fcntl(state->pipe_anchor, F_SETFD, FD_CLOEXEC);
    return 0;
}
#endif

static aeApiState *aeApiCreate(int setsize) {
    aeApiState *state = zcalloc(sizeof(aeApiState));
    int bucket_server = _NTO_REGEVENT_ALLOW_ANY_SERVER;

    state->chid = state->coid = state->sock_anchor = state->pipe_anchor = -1;
    /* FIXED_PRIORITY: a pulse must not change the priority of the thread
     * that runs the event loop. */
    state->chid = ChannelCreate(_NTO_CHF_PRIVATE | _NTO_CHF_FIXED_PRIORITY);
    if (state->chid == -1) goto err;
    state->coid = ConnectAttach(0, 0, state->chid, _NTO_SIDE_CHANNEL, _NTO_COF_CLOEXEC);
    if (state->coid == -1) goto err;
    aeQnxSizeFds(state, setsize);

#if !AE_QNX_ANY_SERVER
    if (aeQnxOpenAnchors(state) == -1) goto err;
    bucket_server = state->sock_anchor;
    SIGEV_PULSE_INT_INIT(&state->pipe_ev, state->coid, SIGEV_PULSE_PRIO_INHERIT, AE_QNX_PIPE_CODE, 0);
    if (MsgRegisterEvent(&state->pipe_ev, state->pipe_anchor) == -1) goto err;
    state->has_pipe_ev = 1;
    __atomic_add_fetch(&aeQnxEventsInUse, 1, __ATOMIC_RELAXED);
#endif

    int used = __atomic_load_n(&aeQnxEventsInUse, __ATOMIC_RELAXED);
    long want = (long)aeQnxEventBudget() - AE_QNX_SIGEVENT_RESERVE - used;
    if (want > setsize) want = setsize;
    if (want < 1) want = 1;

    state->bucket_ev = zcalloc(sizeof(struct sigevent) * want);
    state->bucket_hit = zcalloc(want);
    state->hits = zcalloc(sizeof(int) * want);
    for (long b = 0; b < want; b++) {
        struct sigevent *ev = &state->bucket_ev[b];
        SIGEV_PULSE_INT_INIT(ev, state->coid, SIGEV_PULSE_PRIO_INHERIT, AE_QNX_PULSE_CODE, (int)b);
        if (MsgRegisterEvent(ev, bucket_server) == -1) break;
        state->nbuckets++;
    }
    __atomic_add_fetch(&aeQnxEventsInUse, state->nbuckets, __ATOMIC_RELAXED);
    if (state->nbuckets == 0) goto err;
    return state;

err:
    aeApiFree(state);
    return NULL;
}

static int aeApiResize(aeApiState *state, int setsize) {
    /* Buckets stay as they are: fd % nbuckets is valid for any fd. */
    return aeQnxSizeFds(state, setsize);
}

/* Rule 3: which registered event can serve fd. Returns AE_QNX_PIPE for a
 * FIFO, 0 for a socket (a bucket event), or -1 with errno set. */
static int aeQnxRoute(int fd) {
#if AE_QNX_ANY_SERVER
    AE_NOTUSED(fd);
    return 0;
#else
    struct stat st;

    if (fstat(fd, &st) == -1) return -1;
    if (S_ISSOCK(st.st_mode)) return 0;
    if (S_ISFIFO(st.st_mode)) return AE_QNX_PIPE;
    errno = ENOTSUP;
    return -1;
#endif
}

static void aeQnxQueueRearm(aeApiState *state, int fd) {
    if (state->flags[fd] & AE_QNX_QUEUED) return;
    state->flags[fd] |= AE_QNX_QUEUED;
    state->rearm[state->nrearm++] = fd;
}

static void aeQnxQueueCheck(aeApiState *state, int fd) {
    if (state->flags[fd] & AE_QNX_CHECKED) return;
    state->flags[fd] |= AE_QNX_CHECKED;
    state->check[state->ncheck++] = fd;
}

static int aeApiAddEvent(aeApiState *state, int fd, int curr_mask, int add_mask) {
    if (fd >= state->setsize) {
        errno = ERANGE;
        return -1;
    }
    /* A descriptor is routed when it first gets a mask; aeApiDelEvent()
     * clears the mask before the fd can be closed and its number reused. */
    if (state->mask[fd] == 0) {
        int route = aeQnxRoute(fd);
        if (route == -1) return -1;
        state->flags[fd] = (state->flags[fd] & ~AE_QNX_PIPE) | route;
    }
    state->mask[fd] = (curr_mask | add_mask) & (AE_READABLE | AE_WRITABLE);
    /* An arm in flight that already covers the new mask is enough. */
    if (state->mask[fd] & ~state->armed[fd]) aeQnxQueueRearm(state, fd);
    return 0;
}

static void aeApiDelEvent(aeApiState *state, int fd, int curr_mask, int del_mask) {
    AE_NOTUSED(curr_mask);
    if (fd >= state->setsize) return;
    state->mask[fd] &= ~del_mask;
    /* Once nothing is wanted, forget the arm: if this fd number is closed
     * and reused, the new descriptor must be armed again. */
    if (state->mask[fd] == 0) state->armed[fd] = 0;
}

static const struct sigevent *aeQnxEventOf(aeApiState *state, int fd) {
    if (state->flags[fd] & AE_QNX_PIPE) return &state->pipe_ev;
    return &state->bucket_ev[fd % state->nbuckets];
}

/* Arm every queued fd. An fd whose conditions already hold, or whose arm
 * fails, goes straight to the check list: poll() reports the readiness, or
 * POLLNVAL/POLLERR, which the caller then sees as readable and writable. */
static void aeQnxArmQueued(aeApiState *state) {
    for (int i = 0; i < state->nrearm; i++) {
        int fd = state->rearm[i];
        state->flags[fd] &= ~AE_QNX_QUEUED;
        int mask = state->mask[fd];
        if (mask == 0) continue;

        int conds = aeQnxConditions(mask);
        int met = ionotify(fd, _NOTIFY_ACTION_POLLARM, conds, aeQnxEventOf(state, fd));
        if (met == -1 || (met & conds)) {
            state->armed[fd] = 0;
            aeQnxQueueCheck(state, fd);
        } else {
            state->armed[fd] = mask;
        }
    }
    state->nrearm = 0;
}

static void aeQnxMarkHit(aeApiState *state, const struct _pulse *pulse) {
    if (pulse->code == AE_QNX_PIPE_CODE) {
        state->pipe_hit = 1;
        return;
    }
    if (pulse->code != AE_QNX_PULSE_CODE) return;
    int b = pulse->value.sival_int;
    if (b < 0 || b >= state->nbuckets || state->bucket_hit[b]) return;
    state->bucket_hit[b] = 1;
    state->hits[state->nhits++] = b;
}

/* Receive one pulse. ns == NULL blocks; *ns == 0 does not block at all.
 * Returns 1 if a pulse arrived, 0 on timeout or signal. */
static int aeQnxReceive(aeApiState *state, const uint64_t *ns) {
    struct _pulse pulse;

    if (ns != NULL) {
        /* A NULL time makes the next receive fail with ETIMEDOUT at once
         * when nothing is queued. */
        if (TimerTimeout(CLOCK_MONOTONIC, _NTO_TIMEOUT_RECEIVE, NULL, *ns ? ns : NULL, NULL) == -1)
            panic("aeApiPoll: TimerTimeout, %s", strerror(errno));
    }
    if (MsgReceivePulse(state->chid, &pulse, sizeof(pulse), NULL) == -1) {
        if (errno == ETIMEDOUT || errno == EINTR) return 0;
        panic("aeApiPoll: MsgReceivePulse, %s", strerror(errno));
    }
    aeQnxMarkHit(state, &pulse);
    return 1;
}

#if AE_QNX_SWEEP_MS > 0
static uint64_t aeQnxNow(void) {
    struct timespec ts;
    clock_gettime(CLOCK_MONOTONIC, &ts);
    return (uint64_t)ts.tv_sec * 1000000000ULL + (uint64_t)ts.tv_nsec;
}
#endif

static int aeApiPoll(aeApiState *state,
                     aeFiredEvent *fired,
                     aeFileEvent *events,
                     int setsize,
                     int maxfd,
                     struct timeval *tvp) {
    AE_NOTUSED(events);
    AE_NOTUSED(setsize);
    int numevents = 0;

    aeQnxArmQueued(state);

    /* Wait. Never sleep while some fd is known to be ready. */
    uint64_t wait_ns = 0;
    const uint64_t *wait = &wait_ns;
    if (state->ncheck == 0) {
        if (tvp == NULL) {
            wait = NULL;
        } else {
            wait_ns = (uint64_t)tvp->tv_sec * 1000000000ULL + (uint64_t)tvp->tv_usec * 1000ULL;
        }
    }
#if AE_QNX_SWEEP_MS > 0
    uint64_t now = aeQnxNow();
    if (state->next_sweep_ns == 0) state->next_sweep_ns = now + AE_QNX_SWEEP_MS * 1000000ULL;
    if (now >= state->next_sweep_ns) {
        wait_ns = 0;
        wait = &wait_ns;
    } else if (wait == NULL || wait_ns > state->next_sweep_ns - now) {
        wait_ns = state->next_sweep_ns - now;
        wait = &wait_ns;
    }
#endif

    if (aeQnxReceive(state, wait)) {
        /* Drain what else is queued without blocking. Identical pending
         * pulses are merged by the kernel, so there are at most
         * nbuckets + 1 of ours; the cap only guards against a flood of
         * foreign ones. */
        uint64_t zero = 0;
        for (int n = 0; n < state->nbuckets + 16 && aeQnxReceive(state, &zero); n++);
    }

    /* Collect: every fd of a pulsed bucket that had an arm in flight. */
    for (int h = 0; h < state->nhits; h++) {
        int b = state->hits[h];
        state->bucket_hit[b] = 0;
        for (int fd = b; fd <= maxfd; fd += state->nbuckets)
            if (state->mask[fd] && state->armed[fd] && !(state->flags[fd] & AE_QNX_PIPE))
                aeQnxQueueCheck(state, fd);
    }
    state->nhits = 0;
    /* The pipe event is shared by every FIFO. Valkey keeps only a few
     * pipes (module, RDB and slot-migration children), so a scan is fine. */
    if (state->pipe_hit) {
        state->pipe_hit = 0;
        for (int fd = 0; fd <= maxfd; fd++)
            if (state->mask[fd] && state->armed[fd] && (state->flags[fd] & AE_QNX_PIPE)) aeQnxQueueCheck(state, fd);
    }

#if AE_QNX_SWEEP_MS > 0
    now = aeQnxNow();
    if (now >= state->next_sweep_ns) {
        for (int fd = 0; fd <= maxfd; fd++)
            if (state->mask[fd]) aeQnxQueueCheck(state, fd);
        state->next_sweep_ns = now + AE_QNX_SWEEP_MS * 1000000ULL;
    }
#endif

    if (state->ncheck == 0) return 0;

    /* Verify: one zero-timeout poll() over the candidates. */
    for (int i = 0; i < state->ncheck; i++) {
        int fd = state->check[i];
        int mask = state->mask[fd];
        state->pfds[i].fd = fd;
        state->pfds[i].events = (mask & AE_READABLE ? POLLIN : 0) | (mask & AE_WRITABLE ? POLLOUT : 0);
        state->pfds[i].revents = 0;
    }
    int retval;
    do {
        retval = poll(state->pfds, state->ncheck, 0);
    } while (retval == -1 && errno == EINTR);
    if (retval == -1) panic("aeApiPoll: poll, %s", strerror(errno));

    for (int i = 0; i < state->ncheck; i++) {
        int fd = state->check[i];
        int re = state->pfds[i].revents;
        int mask = 0;

        state->flags[fd] &= ~AE_QNX_CHECKED;
        /* poll() cancelled whatever was armed on this fd. */
        state->armed[fd] = 0;
        aeQnxQueueRearm(state, fd);

        if (re & (POLLIN | POLLPRI)) mask |= AE_READABLE;
        if (re & POLLOUT) mask |= AE_WRITABLE;
        /* Same mapping as the epoll backend: a hang-up or error wakes both
         * handlers, and the next read() or write() reports what happened. */
        if (re & (POLLERR | POLLHUP | POLLNVAL)) mask |= AE_READABLE | AE_WRITABLE;
        mask &= state->mask[fd];
        if (mask) {
            fired[numevents].fd = fd;
            fired[numevents].mask = mask;
            numevents++;
        }
    }
    state->ncheck = 0;
    return numevents;
}

static int aeApiGetPollFd(aeApiState *state) {
    /* No pollable descriptor stands for a QNX channel, so the
     * high-priority (QoS) loop stays off, as with select and evport. */
    AE_NOTUSED(state);
    return -1;
}

static char *aeApiName(void) {
    return "qnx";
}
