/* qnxmsg.c: a QNX message-passing front door for Valkey.
 *
 *   valkey-server --loadmodule ./qnxmsg.so [name [max-request-bytes]]
 *
 * The module attaches a name (default "valkey", so /dev/name/local/valkey)
 * and starts one receiver thread that sleeps in MsgReceive(). A client
 * sends one command per MsgSend() in the format of qnxmsg.h and gets the
 * RESP2 answer in its reply buffer. No socket, no TCP stack, no parser
 * for a byte stream: the kernel copies the request from the client to the
 * server and the answer back, and the client is blocked in between.
 *
 * Threading. The receiver thread runs the command itself, through a
 * detached thread-safe context: ValkeyModule_ThreadSafeContextLock() takes
 * the server's global lock (the "GIL"), ValkeyModule_Call() executes, and
 * the unlock propagates writes to the AOF and to replicas. The main
 * thread gives the GIL up whenever it sleeps in its event loop and takes
 * it back when it wakes, so a command from this door runs between two
 * iterations of the event loop, never beside one. This is the path
 * Valkey's own tests/modules/blockedclient.c uses for commands issued
 * from a thread. Nothing is handed to the main thread and back, so an
 * idle server answers with two context switches: client to receiver and
 * receiver to client.
 *
 * Every call is made with the flags "!ESM": replicate; errors come back
 * as replies; script mode, so the commands Valkey forbids to scripts are
 * refused here too (SHUTDOWN, MULTI, SUBSCRIBE, DEBUG, CONFIG, SAVE and
 * the like, which would exit, fork or keep state from this thread);
 * respect maxmemory. Blocking commands answer at once, as in a script.
 *
 * QNX only. Uses nothing but valkeymodule.h and the QNX C library.
 */
#include "valkeymodule.h"
#include "qnxmsg.h"

#include <errno.h>
#include <pthread.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/dispatch.h>
#include <sys/iomsg.h>
#include <sys/neutrino.h>

/* The receiver runs commands on its own stack, and a thread's default
 * stack is small. Ask for what the patched server gives its main thread. */
#define QNXMSG_STACK (8u * 1024u * 1024u)
#define QNXMSG_MIN_REQUEST 4096u
#define QNXMSG_MAX_REQUEST (64u * 1024u * 1024u)
#define QNXMSG_PULSE_WAKE (_PULSE_CODE_MINAVAIL + 1)

static struct {
    name_attach_t *att;      /* the name and its channel */
    int coid;                /* our own connection to the channel, to wake the receiver */
    pthread_t tid;
    int started;
    pthread_mutex_t mu;      /* guards stop, state and rcvid */
    int stop;                /* set by unload and shutdown: the receiver must exit */
    int state;               /* DOOR_IDLE, or where the receiver is with the GIL */
    rcvid_t rcvid;           /* the request it is serving, when not idle */
    ValkeyModuleCtx *ts;     /* detached thread-safe context, made on the main thread */
    unsigned char *buf;      /* one request */
    size_t bufsz;
    ValkeyModuleString **argv;
    size_t argv_cap;
    char name[128];
    /* Counters, written by the receiver only, read by QNXMSG.INFO. */
    unsigned long long requests, bad_frames, too_big, reply_too_big, reply_failed, connects, disconnects;
} Q = {.coid = -1, .mu = PTHREAD_MUTEX_INITIALIZER};

enum { DOOR_IDLE, DOOR_WAITING, DOOR_RUNNING };

#define BUMP(field) __atomic_add_fetch(&Q.field, 1, __ATOMIC_RELAXED)
#define READ(field) __atomic_load_n(&Q.field, __ATOMIC_RELAXED)

/* Check the frame in Q.buf (got bytes were received). Returns 0 and fills
 * *h, or the errno to fail the request with. Touches no server state. */
static int checkFrame(size_t got, struct qnxmsg_hdr *h) {
    if (got < sizeof(*h)) return EBADMSG;
    memcpy(h, Q.buf, sizeof(*h));
    if (h->magic != QNXMSG_MAGIC || h->version != QNXMSG_VERSION) return EBADMSG;
    /* A request longer than the buffer arrives cut to the buffer's size,
     * with the length its sender declared still in the header. */
    if (h->total > Q.bufsz) return EMSGSIZE;
    if (h->total != got || h->argc == 0) return EBADMSG;
    if (h->argc > (h->total - sizeof(*h)) / sizeof(uint32_t)) return EBADMSG;
    size_t off = sizeof(*h);
    for (uint32_t i = 0; i < h->argc; i++) {
        uint32_t len;
        if (h->total - off < sizeof(len)) return EBADMSG;
        memcpy(&len, Q.buf + off, sizeof(len));
        off += sizeof(len);
        if (len > h->total - off) return EBADMSG;
        off += len;
    }
    return off == h->total ? 0 : EBADMSG;
}

/* Run the checked request and reply. */
static void serveRequest(rcvid_t rcvid, const struct qnxmsg_hdr *h) {
    char cmd[128];
    char errbuf[96];
    uint32_t len;
    size_t off = sizeof(*h);

    if (h->argc > Q.argv_cap) {
        ValkeyModuleString **p = realloc(Q.argv, h->argc * sizeof(*p));
        if (p == NULL) {
            MsgError(rcvid, ENOMEM);
            return;
        }
        Q.argv = p;
        Q.argv_cap = h->argc;
    }

    /* The command name must be a C string for ValkeyModule_Call(). */
    memcpy(&len, Q.buf + off, sizeof(len));
    off += sizeof(len);
    if (len == 0 || len >= sizeof(cmd) || memchr(Q.buf + off, 0, len) != NULL) {
        static const char unknown[] = "-ERR unknown command\r\n";
        if (sizeof(unknown) - 1 > h->reply_max) {
            MsgError(rcvid, ERANGE);
        } else {
            MsgReply(rcvid, sizeof(unknown) - 1, unknown, sizeof(unknown) - 1);
        }
        return;
    }
    memcpy(cmd, Q.buf + off, len);
    cmd[len] = '\0';
    off += len;

    /* From here until the lock is ours this thread does nothing but wait
     * for the GIL: qnxmsgStop() relies on that. */
    pthread_mutex_lock(&Q.mu);
    if (Q.stop) {
        pthread_mutex_unlock(&Q.mu);
        MsgError(rcvid, ESHUTDOWN);
        return;
    }
    Q.state = DOOR_WAITING;
    Q.rcvid = rcvid;
    pthread_mutex_unlock(&Q.mu);
    ValkeyModule_ThreadSafeContextLock(Q.ts);
    pthread_mutex_lock(&Q.mu);
    Q.state = DOOR_RUNNING;
    pthread_mutex_unlock(&Q.mu);

    size_t nargs = h->argc - 1;
    for (size_t i = 0; i < nargs; i++) {
        memcpy(&len, Q.buf + off, sizeof(len));
        off += sizeof(len);
        Q.argv[i] = ValkeyModule_CreateString(NULL, (const char *)Q.buf + off, len);
        off += len;
    }

    ValkeyModuleCallReply *reply = ValkeyModule_Call(Q.ts, cmd, "v!ESM", Q.argv, nargs);
    int call_errno = errno;
    const char *proto = NULL;
    size_t plen = 0;
    if (reply != NULL) proto = ValkeyModule_CallReplyProto(reply, &plen);
    if (proto == NULL) {
        plen = (size_t)snprintf(errbuf, sizeof(errbuf), "-ERR qnxmsg: the command could not be run (errno %d)\r\n", call_errno);
        proto = errbuf;
    }

    /* MsgReply() never blocks: the kernel copies into the waiting client. */
    if (plen > h->reply_max) {
        BUMP(reply_too_big);
        MsgError(rcvid, ERANGE);
    } else if (MsgReply(rcvid, (long)plen, proto, plen) == -1) {
        BUMP(reply_failed); /* the client died while it waited */
    }

    if (reply != NULL) ValkeyModule_FreeCallReply(reply);
    for (size_t i = 0; i < nargs; i++) ValkeyModule_FreeString(NULL, Q.argv[i]);

    ValkeyModule_ThreadSafeContextUnlock(Q.ts);
    pthread_mutex_lock(&Q.mu);
    Q.state = DOOR_IDLE;
    pthread_mutex_unlock(&Q.mu);
}

static void *receiver(void *arg) {
    (void)arg;
    pthread_setname_np(pthread_self(), "qnxmsg");

    for (;;) {
        struct _msg_info info;
        rcvid_t rcvid = MsgReceive(Q.att->chid, Q.buf, Q.bufsz, &info);
        if (rcvid == -1) {
            if (errno == EINTR) continue;
            ValkeyModule_Log(Q.ts, "warning", "qnxmsg: MsgReceive failed: %s; the door is closed", strerror(errno));
            return NULL;
        }

        if (rcvid == 0) {
            /* A pulse. name_attach() channels get one when a client goes
             * away, and the server must then release its side of the
             * connection. Unblock pulses need no action: this thread
             * answers each request before it receives the next, so the
             * request an unblock pulse names has already been answered.
             * The wake pulse only brings us to the stop check below. */
            struct _pulse *pulse = (struct _pulse *)Q.buf;
            if (pulse->code == _PULSE_CODE_DISCONNECT) {
                ConnectDetach(pulse->scoid);
                BUMP(disconnects);
            }
            pthread_mutex_lock(&Q.mu);
            int stop = Q.stop;
            pthread_mutex_unlock(&Q.mu);
            if (stop) return NULL;
            continue;
        }

        pthread_mutex_lock(&Q.mu);
        int stop = Q.stop;
        pthread_mutex_unlock(&Q.mu);
        if (stop) {
            MsgError(rcvid, ESHUTDOWN);
            return NULL;
        }

        size_t got = (size_t)info.msglen;
        uint16_t type = 0;
        if (got >= sizeof(type)) memcpy(&type, Q.buf, sizeof(type));

        if (got >= sizeof(type) && type == _IO_CONNECT) {
            /* name_open() sends this; EOK lets it return a connection. */
            MsgReply(rcvid, EOK, NULL, 0);
            BUMP(connects);
        } else if (got >= sizeof(type) && type <= _IO_MAX) {
            MsgError(rcvid, ENOSYS); /* some other system message, e.g. from open() */
        } else if (type != QNXMSG_TYPE) {
            BUMP(bad_frames);
            MsgError(rcvid, got < sizeof(type) ? EBADMSG : ENOSYS);
        } else {
            struct qnxmsg_hdr h;
            int err = checkFrame(got, &h);
            if (err == 0) {
                BUMP(requests);
                serveRequest(rcvid, &h);
            } else {
                if (err == EMSGSIZE) BUMP(too_big);
                else BUMP(bad_frames);
                MsgError(rcvid, err);
            }
        }
    }
}

/* Stop the receiver and give everything back. Runs on the main thread,
 * which holds the GIL, so the receiver is in one of two places: asleep in
 * MsgReceive() (or on its way there), where a pulse wakes it and it sees
 * `stop`; or waiting for the GIL with a request in hand, where nothing can
 * wake it and joining it would never return.
 *
 * In the second case an unload is refused (returns -1, nothing changed).
 * At shutdown (final != 0) there is no later, and the thread must not be
 * left waiting either: Valkey 9.2.1 lets go of the GIL for a moment while
 * it unloads the Lua engine during shutdown, the waiting thread would get
 * it, and the server would then die on its own assertion
 * (module.c 'server.execution_nesting == 0'; seen on the guest). So the
 * waiting thread is destroyed. It owns no lock and has changed nothing,
 * and its client is told ESHUTDOWN. */
static int qnxmsgStop(int final) {
    if (Q.started) {
        int destroyed = 0;
        rcvid_t pending = 0;
        pthread_mutex_lock(&Q.mu);
        if (Q.state != DOOR_IDLE) {
            if (!final) {
                pthread_mutex_unlock(&Q.mu);
                return -1;
            }
            ThreadDestroy(Q.tid, -1, NULL);
            destroyed = 1;
            pending = Q.rcvid;
        }
        Q.stop = 1;
        pthread_mutex_unlock(&Q.mu);
        if (!destroyed) MsgSendPulse(Q.coid, -1, QNXMSG_PULSE_WAKE, 0);
        pthread_join(Q.tid, NULL);
        if (destroyed) MsgError(pending, ESHUTDOWN);
        Q.started = 0;
        Q.state = DOOR_IDLE;
    }
    if (Q.coid != -1) ConnectDetach(Q.coid);
    Q.coid = -1;
    /* Destroys the channel: clients still queued on it fail in MsgSend(). */
    if (Q.att != NULL) name_detach(Q.att, 0);
    Q.att = NULL;
    if (Q.ts != NULL) ValkeyModule_FreeThreadSafeContext(Q.ts);
    Q.ts = NULL;
    free(Q.buf);
    Q.buf = NULL;
    free(Q.argv);
    Q.argv = NULL;
    Q.argv_cap = 0;
    return 0;
}

/* QNXMSG.INFO: the door's name, limits and counters, as a flat array. */
static int infoCommand(ValkeyModuleCtx *ctx, ValkeyModuleString **argv, int argc) {
    (void)argv;
    if (argc != 1) return ValkeyModule_WrongArity(ctx);
    ValkeyModule_ReplyWithArray(ctx, 20);
    ValkeyModule_ReplyWithCString(ctx, "name");
    ValkeyModule_ReplyWithCString(ctx, Q.name);
    ValkeyModule_ReplyWithCString(ctx, "chid");
    ValkeyModule_ReplyWithLongLong(ctx, Q.att ? Q.att->chid : -1);
    ValkeyModule_ReplyWithCString(ctx, "max_request_bytes");
    ValkeyModule_ReplyWithLongLong(ctx, (long long)Q.bufsz);
    ValkeyModule_ReplyWithCString(ctx, "requests");
    ValkeyModule_ReplyWithLongLong(ctx, (long long)READ(requests));
    ValkeyModule_ReplyWithCString(ctx, "bad_frames");
    ValkeyModule_ReplyWithLongLong(ctx, (long long)READ(bad_frames));
    ValkeyModule_ReplyWithCString(ctx, "requests_too_big");
    ValkeyModule_ReplyWithLongLong(ctx, (long long)READ(too_big));
    ValkeyModule_ReplyWithCString(ctx, "replies_too_big");
    ValkeyModule_ReplyWithLongLong(ctx, (long long)READ(reply_too_big));
    ValkeyModule_ReplyWithCString(ctx, "replies_to_dead_clients");
    ValkeyModule_ReplyWithLongLong(ctx, (long long)READ(reply_failed));
    ValkeyModule_ReplyWithCString(ctx, "connects");
    ValkeyModule_ReplyWithLongLong(ctx, (long long)READ(connects));
    ValkeyModule_ReplyWithCString(ctx, "disconnects");
    ValkeyModule_ReplyWithLongLong(ctx, (long long)READ(disconnects));
    return VALKEYMODULE_OK;
}

/* The server is about to exit: after this event nothing calls it back. */
static void onShutdown(ValkeyModuleCtx *ctx, ValkeyModuleEvent e, uint64_t sub, void *data) {
    (void)e;
    (void)sub;
    (void)data;
    if (Q.att == NULL) return;
    qnxmsgStop(1);
    ValkeyModule_Log(ctx, "notice", "qnxmsg: stopped");
}

int ValkeyModule_OnLoad(ValkeyModuleCtx *ctx, ValkeyModuleString **argv, int argc) {
    if (ValkeyModule_Init(ctx, "qnxmsg", 1, VALKEYMODULE_APIVER_1) == VALKEYMODULE_ERR) return VALKEYMODULE_ERR;

    const char *name = QNXMSG_DEFAULT_NAME;
    size_t namelen = strlen(name);
    long long maxreq = QNXMSG_DEFAULT_MAX_REQUEST;
    if (argc > 2) {
        ValkeyModule_Log(ctx, "warning", "qnxmsg: usage: qnxmsg.so [name [max-request-bytes]]");
        return VALKEYMODULE_ERR;
    }
    if (argc >= 1) name = ValkeyModule_StringPtrLen(argv[0], &namelen);
    if (namelen == 0 || namelen >= sizeof(Q.name) || memchr(name, 0, namelen) != NULL) {
        ValkeyModule_Log(ctx, "warning", "qnxmsg: bad name");
        return VALKEYMODULE_ERR;
    }
    if (argc == 2 && (ValkeyModule_StringToLongLong(argv[1], &maxreq) != VALKEYMODULE_OK ||
                      maxreq < QNXMSG_MIN_REQUEST || maxreq > QNXMSG_MAX_REQUEST)) {
        ValkeyModule_Log(ctx, "warning", "qnxmsg: max-request-bytes must be %u to %u", QNXMSG_MIN_REQUEST,
                         QNXMSG_MAX_REQUEST);
        return VALKEYMODULE_ERR;
    }
    memcpy(Q.name, name, namelen);
    Q.name[namelen] = '\0';

    if (ValkeyModule_CreateCommand(ctx, "qnxmsg.info", infoCommand, "readonly fast", 0, 0, 0) == VALKEYMODULE_ERR)
        return VALKEYMODULE_ERR;

    if (ValkeyModule_SubscribeToServerEvent(ctx, ValkeyModuleEvent_Shutdown, onShutdown) == VALKEYMODULE_ERR)
        return VALKEYMODULE_ERR;

    Q.bufsz = (size_t)maxreq;
    Q.buf = malloc(Q.bufsz);
    if (Q.buf == NULL) return VALKEYMODULE_ERR;

    /* The channel name_attach() makes asks for disconnect and unblock
     * pulses; the receiver handles both. */
    Q.att = name_attach(NULL, Q.name, 0);
    if (Q.att == NULL) {
        ValkeyModule_Log(ctx, "warning", "qnxmsg: name_attach(\"%s\") failed: %s", Q.name, strerror(errno));
        qnxmsgStop(0);
        return VALKEYMODULE_ERR;
    }
    Q.coid = ConnectAttach(0, 0, Q.att->chid, _NTO_SIDE_CHANNEL, 0);
    if (Q.coid == -1) {
        ValkeyModule_Log(ctx, "warning", "qnxmsg: ConnectAttach failed: %s", strerror(errno));
        qnxmsgStop(0);
        return VALKEYMODULE_ERR;
    }
    Q.ts = ValkeyModule_GetDetachedThreadSafeContext(ctx);
    Q.stop = 0;
    Q.state = DOOR_IDLE;

    /* The server's signals belong to its main thread. */
    pthread_attr_t attr;
    sigset_t all, old;
    pthread_attr_init(&attr);
    pthread_attr_setstacksize(&attr, QNXMSG_STACK);
    sigfillset(&all);
    pthread_sigmask(SIG_BLOCK, &all, &old);
    int rc = pthread_create(&Q.tid, &attr, receiver, NULL);
    pthread_sigmask(SIG_SETMASK, &old, NULL);
    pthread_attr_destroy(&attr);
    if (rc != 0) {
        ValkeyModule_Log(ctx, "warning", "qnxmsg: pthread_create failed: %s", strerror(rc));
        qnxmsgStop(0);
        return VALKEYMODULE_ERR;
    }
    Q.started = 1;

    ValkeyModule_Log(ctx, "notice", "qnxmsg: listening on name \"%s\" (channel %d), requests up to %lld bytes", Q.name,
                     Q.att->chid, maxreq);
    return VALKEYMODULE_OK;
}

int ValkeyModule_OnUnload(ValkeyModuleCtx *ctx) {
    if (Q.att == NULL) return VALKEYMODULE_OK; /* already stopped by the shutdown event */
    if (qnxmsgStop(0) == -1) {
        ValkeyModule_Log(ctx, "warning", "qnxmsg: a request is in progress, not unloading; try again");
        return VALKEYMODULE_ERR;
    }
    ValkeyModule_Log(ctx, "notice", "qnxmsg: stopped");
    return VALKEYMODULE_OK;
}
