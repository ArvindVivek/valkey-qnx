/* qnxmsg.h: the wire format of the qnxmsg front door.
 *
 * A client finds the server with name_open("valkey", 0) and sends one
 * request per MsgSend(). A request is this header followed by argc
 * arguments, each a uint32_t length and then that many bytes, with no
 * padding and no terminator. Arguments are binary safe. All integers are
 * in host byte order: the channel is local to one machine.
 *
 *   +--------+---------+-------+-------+------+-----------+----------+
 *   | type   | version | magic | total | argc | reply_max | reserved |
 *   | u16    | u16     | u32   | u32   | u32  | u32       | u32      |
 *   +--------+---------+-------+-------+------+-----------+----------+
 *   | u32 len | len bytes |   ... argc times, exactly up to `total`
 *
 * The reply is the command's answer in RESP2, exactly as a TCP client
 * would read it, placed in the MsgSend() reply buffer. MsgSend() returns
 * its length in bytes. A request that is not executed, or whose answer
 * cannot be delivered, fails with MsgSend() returning -1 and errno:
 *
 *   EBADMSG   the frame is malformed (magic, version, lengths, argc 0)
 *   EMSGSIZE  the request is larger than the server accepts
 *   ERANGE    the answer is larger than reply_max; the command DID run
 *   ENOSYS    a message type the door does not speak
 *   ESHUTDOWN the module is stopping
 *
 * A client needs this file and nothing else from the module.
 */
#ifndef QNXMSG_H
#define QNXMSG_H

#include <stdint.h>

#define QNXMSG_DEFAULT_NAME "valkey"
#define QNXMSG_TYPE 0x5651u        /* above _IO_MAX (0x1FF): not a system message */
#define QNXMSG_VERSION 1u
#define QNXMSG_MAGIC 0x514D4B56u   /* "VKMQ" in memory on a little-endian CPU */
#define QNXMSG_DEFAULT_MAX_REQUEST (1024u * 1024u)

struct qnxmsg_hdr {
    uint16_t type;      /* QNXMSG_TYPE */
    uint16_t version;   /* QNXMSG_VERSION */
    uint32_t magic;     /* QNXMSG_MAGIC */
    uint32_t total;     /* bytes in the whole request, header included */
    uint32_t argc;      /* number of arguments, at least 1 (the command name) */
    uint32_t reply_max; /* size of the client's reply buffer in bytes */
    uint32_t reserved;  /* 0 */
};

#endif
