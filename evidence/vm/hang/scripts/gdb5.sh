#!/bin/bash
# gdb5.sh <guest> <base>: owners of io-sock's virtual CPU mutexes; every io-sock thread's state and priority
name=$1; base=${2:-0x55780d9000}
out=~/qnx-vm/$name/output
source ~/qnx800/qnxsdp-env.sh >/dev/null
SYM=$QNX_TARGET/x86_64/sbin/io-sock.sym
cat > /tmp/vq-gdb5-$name.cmd <<EOF
set pagination off
file $out/procnto-smp-instr.sym
add-symbol-file $SYM -o $base
target remote | socat - UNIX-CONNECT:$out/gdb.sock
hbreak ker_sched_yield
continue
python
import gdb, struct
inf = gdb.selected_inferior()
def u32(a): return struct.unpack('<I', bytes(inf.read_memory(a, 4)))[0]
act = gdb.parse_and_eval("act")
proc = act['process']
print("in process", proc['debug_name'].string(), "pid", int(proc['pid']))
pcpu = int(gdb.parse_and_eval("(unsigned long)&__pcpu"))
maxid = int(gdb.parse_and_eval("mp_maxid"))
print("mp_maxid =", maxid, " all_cpus =", gdb.parse_and_eval("all_cpus"))
owners = []
for c in range(maxid + 1):
    cnt = u32(pcpu + c * 0x1000 + 0xb8); own = u32(pcpu + c * 0x1000 + 0xbc)
    owners.append(own & 0xffff)
    print("virtual cpu %d: mutex count word %#x owner word %#x -> owner tid %d%s" % (c, cnt, own, own & 0xffff, " (waiters bit)" if own & 0x80000000 else ""))
vec = proc['prc_threads']
print("prc_threads:", vec)
STATES = {0:'DEAD',1:'RUNNING',2:'READY',3:'STOPPED',4:'SEND',5:'RECEIVE',6:'REPLY',7:'STACK',8:'WAITTHREAD',9:'WAITPAGE',10:'SIGSUSPEND',11:'SIGWAITINFO',12:'NANOSLEEP',13:'MUTEX',14:'CONDVAR',15:'JOIN',16:'INTR',17:'SEM',18:'WAITCTX',19:'NET_SEND',20:'NET_REPLY'}
try:
    n = int(vec['vec_size'])
    arr = vec['vec_data']
    tp = gdb.lookup_type('THREAD').pointer()
    for i in range(n):
        p = int(arr[i])
        if p == 0 or (p & 3): continue
        t = gdb.Value(p).cast(tp)
        try:
            nm = t['thr_name']; st = int(t['state'])
            tid = int(t['thr_tid'])
            mark = "  <== OWNS A VIRTUAL CPU" if tid in owners else ""
            ms = t['args']['ms']
            print("  tid %3d %-26s state %-10s prio %3d boost %3d blocked_on %#x%s" % (tid, nm.string() if int(nm) else '-', STATES.get(st, st), int(t['real_priority']), int(t['server_boost_priority']), int(t['blocked_on']), mark))
        except Exception as e:
            print("  entry", i, "ERR", e)
except Exception as e:
    print("vector walk ERR", e)
print("mutexes that threads are blocked on:")
seenm = set()
for i in range(n):
    q = int(arr[i])
    if q == 0 or (q & 3): continue
    t = gdb.Value(q).cast(tp)
    if int(t['state']) == 13:
        m = int(t['blocked_on'])
        if m in seenm: continue
        seenm.add(m)
        print("  blocked_on %#x points at the owner word of the mutex: %#x -> owner tid %d%s" % (m, u32(m), u32(m) & 0xffff, " (waiters bit set)" if u32(m) & 0x80000000 else ""))
end
delete
detach
EOF
timeout 200 gdb -q -batch -x /tmp/vq-gdb5-$name.cmd 2>&1 | grep -v '^warning\|No such file\|Switching\|ebuginfod\|^817\|^Thread . hit\|^$' | cut -c1-200 | head -120
