# modules/qnxmsg: cross-build for QNX 8.0. QNX only; not part of the
# upstream patches.
#
#   . ~/qnx800/qnxsdp-env.sh
#   make VALKEY_SRC=/tmp/valkey-qnx-work/patched/src        # x86_64
#   make QNX_ARCH=aarch64le VALKEY_SRC=...                  # aarch64le
#
# VALKEY_SRC is only needed for valkeymodule.h (Valkey 9.2.1).
# Output: build/qnx-$(QNX_ARCH)/qnxmsg.so and qnxmsg-cli.

QNX_ARCH ?= x86_64
VALKEY_SRC ?= /tmp/valkey-qnx-work/patched/src

ifeq ($(QNX_ARCH),x86_64)
QNX_VARIANT = gcc_ntox86_64
else ifeq ($(QNX_ARCH),aarch64le)
QNX_VARIANT = gcc_ntoaarch64le
else
$(error unknown QNX_ARCH '$(QNX_ARCH)': x86_64 or aarch64le)
endif

CC = qcc -V$(QNX_VARIANT)
CFLAGS = -O2 -g -std=gnu11 -Wall -Wextra -Werror -D_QNX_SOURCE
OUT = build/qnx-$(QNX_ARCH)

all: $(OUT)/qnxmsg.so $(OUT)/qnxmsg-cli

$(OUT):
	mkdir -p $@

$(OUT)/qnxmsg.so: qnxmsg.c qnxmsg.h $(VALKEY_SRC)/valkeymodule.h | $(OUT)
	$(CC) $(CFLAGS) -fPIC -I$(VALKEY_SRC) -shared -o $@ qnxmsg.c

$(OUT)/qnxmsg-cli: qnxmsg-cli.c qnxmsg.h | $(OUT)
	$(CC) $(CFLAGS) -o $@ qnxmsg-cli.c -lsocket

clean:
	rm -rf build

.PHONY: all clean
