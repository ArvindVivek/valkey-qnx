#!/bin/bash
# cap2.sh <guest>: full symbolic capture of a hung guest into hang/<guest>.iosock.txt
name=$1
H=/home/arvind/scratch/valkey-qnx/hang
out=~/qnx-vm/$name/output
cat > /tmp/vq-base-$name.cmd <<EOF
set pagination off
file $out/procnto-smp-instr.sym
target remote | socat - UNIX-CONNECT:$out/gdb.sock
hbreak ker_sched_yield
continue
python
import gdb, struct
inf = gdb.selected_inferior()
kap = int(gdb.parse_and_eval("kap"))
raw = bytes(inf.read_memory(kap - 0x100, 0x300))
for off in range(0, len(raw) - 8, 8):
    v = struct.unpack_from('<Q', raw, off)[0]
    if 0x1000000000 <= v < 0x7f0000000000 and (v >> 40) != 0xffff:
        p = v & ~0xfff
        ok = False
        for i in range(0x800):
            try:
                if bytes(inf.read_memory(p, 4)) == b'\x7fELF':
                    ok = True; break
            except Exception:
                break
            p -= 0x1000
        if ok and (v - p) < 0x700000:
            print("PROC=%s" % gdb.parse_and_eval("act->process->debug_name").string())
            print("BASE=%#x" % p)
            break
end
delete
detach
EOF
info=$(timeout 100 gdb -q -batch -x /tmp/vq-base-$name.cmd 2>&1 | grep -e '^BASE=' -e '^PROC=')
base=$(echo "$info" | sed -n 's/^BASE=//p')
{
  echo "### $name: symbolic capture $(date -u)"
  echo "$info"
  echo "### threads spinning in SchedYield()"; bash $H/gdb2.sh $name 2>&1 | grep -e '^THREAD' -e '^hits'
  echo "### io-sock threads, virtual CPU owners, mutex owners"
  bash $H/gdb5.sh $name $base 2>&1 | grep -v 'add symbol\|Hardware assisted\|prc_threads'
  echo "### user-space backtraces of the spinning threads"
  bash $H/gdb3.sh $name $base 2>&1 | grep -v '^572\|^$\|add symbol\|Hardware assisted'
} > $H/$name.iosock.txt 2>&1
wc -l $H/$name.iosock.txt
sed -n '1,/### user-space/p' $H/$name.iosock.txt | cut -c1-170
grep -c '^===' $H/$name.iosock.txt
grep -A3 '^===' $H/$name.iosock.txt | cut -c1-200 | head -60
