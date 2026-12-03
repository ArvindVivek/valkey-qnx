# valkey-qnx: Valkey 9.2.1 on QNX 8.0 with an ionotify event loop.
#
#   make test        host gate (macOS or Linux): patches apply, upstream
#                    builds and answers, ae_qnx.c passes the ae suite over
#                    the qnxsim model, the probe runs. See scripts/run-tests.sh.
#   make prepare     fetch 9.2.1 and make $(WORK)/pristine and $(WORK)/patched
#   make qnx         cross-build patched Valkey for QNX (SDP 8.0 env sourced)
#   make qnx-baseline  cross-build the two select() baselines (T4 and SEL)
#   make qnx-tests   cross-build the probe, the ae tests and idlehold for QNX
#   make bundle      pack $(WORK)/out/qnx-$(QNX_ARCH) plus bench/ for the VM
#   make clean       remove the default work dir, /tmp/valkey-qnx-work
#
# WORK must be a path without spaces (upstream's Lua link breaks on them).

WORK ?= /tmp/valkey-qnx-work
QNX_ARCH ?= x86_64
export WORK QNX_ARCH

.PHONY: test prepare host qnx qnx-baseline qnx-tests bundle clean

test:
	bash scripts/run-tests.sh

prepare:
	bash scripts/fetch-and-build.sh prepare

host:
	bash scripts/fetch-and-build.sh host

qnx:
	bash scripts/fetch-and-build.sh qnx

qnx-baseline:
	bash scripts/fetch-and-build.sh qnx-baseline

qnx-tests: prepare
	$(MAKE) -f build/qnx.mk WORK=$(WORK) QNX_ARCH=$(QNX_ARCH)

# One tarball to scp to the VM: binaries at the top, scripts beside them.
bundle:
	cp bench/run_ab.sh bench/run_vm_tests.sh bench/count_fds.sh bench/qos_iothreads.sh $(WORK)/out/qnx-$(QNX_ARCH)/
	tar -czf $(WORK)/valkey-qnx-vm.tgz -C $(WORK)/out qnx-$(QNX_ARCH)
	@echo "bundle: $(WORK)/valkey-qnx-vm.tgz"

clean:
	rm -rf /tmp/valkey-qnx-work
