# qnx.mk: cross-builds this repo's own test programs for QNX 8.0.
# Valkey itself is built by scripts/fetch-and-build.sh qnx; this file builds
# what runs next to it on the VM:
#
#   ionotify_probe     day-1 kernel checks (docs/day1-probes.md)
#   ae_conformance     the ae file-event suite against the real ae_qnx.c
#   ae_file_events     patches/0000's gtest file, on the gtest_lite runner
#   ae_qnx_tu.o        ae_qnx.c under -Werror with the real QNX headers
#   idlehold           opens and holds N idle client connections (M2)
#   guest-clock        reads and steps the guest clock (tools/clocksync.sh)
#   ld_fixed17_test    checks the exact "%.17Lf" of patch 0001 against vectors made on the host
#
# Used as:  make -f build/qnx.mk WORK=/tmp/valkey-qnx-work QNX_ARCH=x86_64
# with qnxsdp-env.sh sourced. Output goes to $(WORK)/out/qnx-$(QNX_ARCH).

WORK ?= /tmp/valkey-qnx-work
QNX_ARCH ?= x86_64
ifeq ($(QNX_ARCH),x86_64)
QNX_VARIANT := gcc_ntox86_64
else
QNX_VARIANT := gcc_ntoaarch64le
endif

QCC := qcc -V$(QNX_VARIANT)
QXX := q++ -V$(QNX_VARIANT)_cxx
OUT := $(WORK)/out/qnx-$(QNX_ARCH)
SRC := $(WORK)/patched/src
STRICT := -std=c11 -Wall -Wextra -Werror
DEFS := -D_QNX_SOURCE
AE_SRCS := $(SRC)/ae.c $(SRC)/anet.c $(SRC)/zmalloc.c $(SRC)/monotonic.c $(SRC)/serverassert.c tests/ae_deps_shim.c

.PHONY: all
all: $(OUT)/ionotify_probe $(OUT)/ae_conformance $(OUT)/ae_file_events $(OUT)/ae_qnx_tu.o $(OUT)/idlehold $(OUT)/ld_fixed17_test $(OUT)/guest-clock

$(OUT):
	mkdir -p $@

$(OUT)/ionotify_probe: probes/ionotify_probe.c | $(OUT)
	$(QCC) $(STRICT) $(DEFS) -O2 -o $@ $< -lsocket

$(OUT)/idlehold: tools/idlehold.c | $(OUT)
	$(QCC) $(STRICT) $(DEFS) -O2 -o $@ $< -lsocket

# ae.c and friends are upstream code: built without -Werror, as upstream does.
$(OUT)/ae_conformance: tests/ae_conformance.c $(AE_SRCS) | $(OUT)
	$(QCC) -std=c11 $(DEFS) -O2 -I$(SRC) -o $@ $^ -lsocket

$(OUT)/ae_file_events: $(SRC)/unit/test_ae_file_events.cpp tests/gtest_lite/main.cpp $(AE_SRCS) | $(OUT)
	$(QCC) -std=c11 $(DEFS) -O2 -I$(SRC) -c $(AE_SRCS)
	$(QXX) -std=c++17 $(DEFS) -O2 -Itests/gtest_lite -I$(SRC) -o $@ $(SRC)/unit/test_ae_file_events.cpp \
		tests/gtest_lite/main.cpp ae.o anet.o zmalloc.o monotonic.o serverassert.o ae_deps_shim.o -lsocket
	rm -f ae.o anet.o zmalloc.o monotonic.o serverassert.o ae_deps_shim.o

$(OUT)/ae_qnx_tu.o: tests/ae_qnx_tu.c src/ae_qnx.c | $(OUT)
	$(QCC) $(STRICT) $(DEFS) -I$(SRC) -c -o $@ $<

# ld_fixed17_test: ld2stringFixed17() is cut out of the patched util.c, so the
# test checks the code that ships. The vectors ("%La" and "%.17Lf" of 20000
# values) are made on the host with glibc, whose printf is exact.
$(OUT)/ld_fixed17_gen.h: $(SRC)/util.c | $(OUT)
	awk '/^#if defined\(__QNX__\) \|\| defined\(LD2STRING_EXACT_FIXED\)$$/ && !done {on=1} on {print} on && /^#endif$$/ {on=0; done=1}' $< > $@

$(OUT)/ld_fixed17_test: tests/ld_fixed17_test.c $(OUT)/ld_fixed17_gen.h | $(OUT)
	$(QCC) -Wall -Wextra $(DEFS) -O2 -I$(OUT) -o $@ tests/ld_fixed17_test.c -lm
	cc -O2 -I$(OUT) -o $(OUT)/ld_fixed17_test.host tests/ld_fixed17_test.c -lm
	$(OUT)/ld_fixed17_test.host gen 20000 > $(OUT)/ld_vectors.txt
	rm -f $(OUT)/ld_fixed17_test.host

$(OUT)/guest-clock: tools/guest-clock.c | $(OUT)
	$(QCC) $(STRICT) $(DEFS) -O2 -o $@ $< -lsocket
