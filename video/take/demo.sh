#!/bin/bash
# The valkey-qnx demo take ("Past the wall"): one continuous screen recording of three shells on the QNX 8.0
# guest. Writes video/footage/take.mp4 and take.events.json. See video/take/README.md (MANIFEST, decisions).
#
# Run in WSL (Ubuntu), with the guest up and the bundle unpacked in /data/qnx-x86_64 on it:
#   GUEST_CPUS=2 ~/bin/qnx-guest.sh start valkey-qnx 2303
#   bash "/mnt/c/.../valkey-qnx/video/take/demo.sh"
#   ~/bin/qnx-guest.sh stop valkey-qnx
# REHEARSE=1 runs the same steps without recording (no files written).
set -uo pipefail
HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)

# ---------- look (from video/src/kit/theme.ts and doc 15, section 3.2) ----------
TAKE_FONT="Fira Code"
TAKE_FONT_SIZE=28
TAKE_BORDER=24
TAKE_BG="#07130f"
TAKE_FG="#ecf6f1"
TAKE_CURSOR="#5ef0b0"
# ANSI 0-15. Green (2, 10) is the mint accent: the guest prompt uses it.
TAKE_PALETTE=('#0e1f19' '#ff7a66' '#5ef0b0' '#f2d27a' '#7fb4e6' '#ea5fb4' '#6fd6c8' '#ecf6f1'
              '#2a4a3f' '#ff9a8a' '#8ff5c8' '#f6e0a0' '#a5cbef' '#f08ccb' '#9fe6dc' '#ffffff')
TAKE_PS1='\[\e[32m\]$\[\e[0m\] '
TAKE_TMUX_CONF="$HERE/tmux.conf"
TAKE_RC="$HERE/rc.sh"
TAKE_TYPE_MIN_MS=40   # about 15 characters a second with jitter (doc 15: 14 to 18)
TAKE_TYPE_MAX_MS=90
. "$HERE/lib.sh"
. "$HERE/rc.sh"

GUEST_DIR=/data/qnx-x86_64
PORT=6390
# Server output filter: the pipe stops Valkey printing its start-up logo; substr keeps lines inside pane A's
# 123 columns; fflush, because QNX's cut and sed hold their output until the input ends (measured; doc 15 said cut).
TRIM="awk '{print substr(\$0,1,120); fflush()}'"
guest true 2>/dev/null || take_die "the QNX guest does not answer on port $GUEST_PORT: GUEST_CPUS=2 ~/bin/qnx-guest.sh start valkey-qnx $GUEST_PORT"
for f in valkey-server valkey-server-select valkey-server-sel4096 valkey-cli valkey-benchmark idlehold run_ab.sh ae_conformance qnxmsg.so qnxmsg-cli; do
  guest "test -e $GUEST_DIR/$f" || take_die "the guest has no $GUEST_DIR/$f (see video/take/README.md, Guest files)"
done

# ---------- before frame 0 (doc 15, 3.2) ----------
guest "sysctl -w net.inet.tcp.per_cpu_timers=0 >/dev/null; slay -f idlehold >/dev/null 2>&1; cd $GUEST_DIR && ./valkey-cli -p $PORT shutdown nosave >/dev/null 2>&1; rm -rf ab; true"
guest "cd $GUEST_DIR && ./valkey-cli -p $PORT ping" 2>/dev/null | grep -q PONG && take_die "something still answers on port $PORT"

# ---------- helpers ----------
PROMPT_RE='^qnx# ?$'
# Seconds since the epoch plus N, for deadlines.
_deadline() { awk -v n="$EPOCHREALTIME" -v t="$1" 'BEGIN { printf "%.3f", n + t }'; }
_past() { awk -v n="$EPOCHREALTIME" -v e="$1" 'BEGIN { exit !(n > e) }'; }
# Lines in the pane's whole history matching an extended regex.
count_lines() { tm capture-pane -p -J -t "$1" -S - | grep -Ec -- "$2"; }
# wait_more <pane> <regex> <count before> <timeout>: until more lines match than before.
wait_more() {
  local end; end=$(_deadline "$4")
  while [ "$(count_lines "$1" "$2")" -le "$3" ]; do
    _past "$end" && take_die "timed out after $4 s waiting for a new /$2/ in pane $1"
    sleep 0.05
  done
}
# say <pane> <regex> <command> [timeout]: type a command and wait for a new line matching the regex.
say() {
  local n; n=$(count_lines "$1" "$2")
  take_type "$1" "$3"
  wait_more "$1" "$2" "$n" "${4:-20}"
}
# wait_prompt <pane> [timeout]: until the pane's last non-blank line is a bare guest prompt.
wait_prompt() {
  local end l; end=$(_deadline "${2:-20}")
  while :; do
    l=$(tm capture-pane -p -t "$1" | awk 'NF { l = $0 } END { sub(/[ \t]+$/, "", l); print l }')
    [[ $l =~ $PROMPT_RE ]] && return 0
    _past "$end" && take_die "timed out after ${2:-20} s waiting for the prompt in pane $1 (last line: $l)"
    sleep 0.05
  done
}
# Pixel box of a whole pane.
pane_box() { local w h; read -r w h < <(tm display -p -t "$1" '#{pane_width} #{pane_height}'); take_cellbox "$1" 0 0 "$w" "$h"; }
# The counter in pane C: the number on its last connected_clients line.
count_now() { take_value "$C" 'connected_clients:[0-9]+' 2>/dev/null || echo 0; }
# follow_count <prefix> <stop regex> <timeout>: while pane C's counter moves, log one mark per new reading
# (<prefix>-1, -2, ...), boxed on that line, with the reading as its value. The film's dot gauge follows
# these marks. Returns when pane C's last line matches the stop regex, or, with FOLLOW_UNTIL_PANE set, when
# that pane holds more lines matching it than FOLLOW_UNTIL_N. Readings of 0 (pane C empty: no server) are
# logged only with FOLLOW_ZERO set. Sets FOLLOW_PASSED when a reading above 127 appears (and logs pass-127
# at that moment if FOLLOW_PASS is set).
follow_count() {
  local prefix=$1 stop=$2 end last="" v k=0 l
  end=$(_deadline "$3")
  while :; do
    v=$(count_now)
    if [ "$v" != "$last" ] && { [ "$v" != 0 ] || [ -n "${FOLLOW_ZERO:-}" ]; }; then
      k=$((k + 1)); last=$v
      if [ "$v" = 0 ]; then take_mark "$prefix-$k" --value 0; else take_mark "$prefix-$k" --line "$C" "connected_clients:$v" --value "$v"; fi
      if [ -n "${FOLLOW_PASS:-}" ] && [ "$v" -gt 127 ] && [ -z "${FOLLOW_PASSED:-}" ]; then
        FOLLOW_PASSED=1; take_mark pass-127 --line "$C" "connected_clients:$v" --value "$v"
      fi
    fi
    if [ -n "${FOLLOW_UNTIL_PANE:-}" ]; then
      [ "$(count_lines "$FOLLOW_UNTIL_PANE" "$stop")" -gt "${FOLLOW_UNTIL_N:-0}" ] && return 0
      l="(pane $FOLLOW_UNTIL_PANE)"
    else
      l=$(tm capture-pane -p -t "$C" | awk 'NF { l = $0 } END { print l }')
      [[ $l =~ $stop ]] && return 0
    fi
    _past "$end" && take_die "timed out after $3 s waiting for /$stop/ in pane C (last line: $l)"
    sleep 0.03
  done
}
# Field 5 (rps_qnx_over_sel) of a row of ab/ratios.csv as printed in pane B.
ratio_of() { tm capture-pane -p -t "$B" | awk -F, -v re="$1" '$0 ~ re { v = $5 } END { if (v == "") exit 1; print v }'; }

# One pane = one interactive shell on the guest, set up off camera, then cleared.
guest_pane() {
  local p=$1
  take_send "$p" "guest_shell"
  local end; end=$(_deadline 20)
  until tm capture-pane -p -t "$p" | grep -q '# *$'; do _past "$end" && take_die "no guest shell in pane $p"; sleep 0.2; done
  # pdksh: no line editor (it has no vi option), so long command lines wrap at the pane edge like plain output.
  take_send "$p" "set +o emacs; HISTFILE=/dev/null; PS1=\"\$(printf '\\033[32mqnx#\\033[0m') \"; cd $GUEST_DIR; ulimit -n 4200; printf '\\033[H\\033[2J'"
  sleep 0.8
  tm clear-history -t "$p"
}

# ---------- terminal ----------
take_start
A=$TAKE_PANE0
take_title "$A" "server"
B=$(take_split v 66 "client")
C=$(take_split h 30 "live · info clients")
tm resize-pane -t "$A" -y 10
tm resize-pane -t "$C" -x 36
sleep 0.3
take_log "panes: A $(tm display -p -t "$A" '#{pane_width}x#{pane_height}'), B $(tm display -p -t "$B" '#{pane_width}x#{pane_height}'), C $(tm display -p -t "$C" '#{pane_width}x#{pane_height}')"
guest_pane "$A"; guest_pane "$B"; guest_pane "$C"
# Pane C: the live counter, started before frame 0; its command is in video/take/README.md (MANIFEST).
# Each reading is drawn in place (home, clear, print), so the pane holds one line and the rest stays empty.
take_send "$C" "while :; do o=\$(./valkey-cli -p $PORT info clients 2>/dev/null | grep -E 'connected_clients|max number'); printf '\\033[H\\033[J%s\\n' \"\$o\"; sleep 0.2; done"
sleep 0.8
tm clear-history -t "$C"
# Step 1 opens half typed (doc 15, 3.3 P1).
STEP1_A="./valkey-server-select --port $PORT"
STEP1_B=" --save '' | tail -2"
tm send-keys -t "$A" -l -- "$STEP1_A"
take_focus "$A"
sleep 1

if [ -n "${REHEARSE:-}" ]; then
  take_record_start() { TAKE_T0=$EPOCHREALTIME; : >"$TAKE_TMP/events.tsv"; take_log "rehearsal: not recording"; }
  take_record_stop() { take_log "rehearsal done; events:"; cut -f2 "$TAKE_TMP/events.tsv" | grep '"mark"' >&2; for p in "$A" "$B" "$C"; do echo "--- pane $p" >&2; tm capture-pane -p -t "$p" >&2; done; }
fi

take_record_start
T_START=$EPOCHREALTIME
# Where the panes are, for the overlays (the dot gauge sits in pane C under its two live lines).
take_mark pane-a --box $(pane_box "$A")
take_mark pane-b --box $(pane_box "$B")
take_mark pane-c --box $(pane_box "$C")

# P1: the stock build exits at start-up.
take_pause 5.0
n=$(count_lines "$A" 'Failed creating the event loop')
take_type "$A" "$STEP1_B"
wait_more "$A" 'Failed creating the event loop' "$n" 15
take_mark fail --line "$A" 'Failed creating the event loop'
wait_prompt "$A" 10
take_pause 4.0
take_mark fail-read

# P2: capped at 127 clients, select() starts; the counter stops at the wall.
say "$A" 'Ready to accept connections' "./valkey-server-select --port $PORT --save '' --maxclients 127 | $TRIM" 20
take_mark sel-up --line "$A" 'Ready to accept connections'
take_pause 1.5
say "$B" 'multiplexing_api:select' "./valkey-cli -p $PORT info server | grep multiplexing_api"
take_mark api-select --line "$B" 'multiplexing_api:select'
take_pause 2.6
take_type "$B" "./idlehold 127.0.0.1 $PORT 300 5"
take_mark climb1
follow_count c1 'max number' 20
take_wait_for "$B" '^held [0-9]+' 20
take_mark wall --line "$C" 'max number' --value "$(take_value "$B" '^held [0-9]+')"
take_mark held-wall --line "$B" '^held [0-9]+' --value "$(take_value "$B" '^held [0-9]+')"
take_pause 3.0
take_mark wall-read
wait_prompt "$B" 15
take_pause 0.5
take_type "$B" "./valkey-cli -p $PORT shutdown nosave"
wait_prompt "$A" 15
take_mark sel-down --line "$A" '^qnx#'
take_pause 1.0
take_mark sel-down-read

# P4: the port starts with default settings and holds 3,000 idle clients.
say "$A" 'Ready to accept connections' "./valkey-server --port $PORT --save '' --loadmodule ./qnxmsg.so | $TRIM" 20
take_mark qnx-up --line "$A" 'Ready to accept connections'
take_pause 1.5
say "$B" 'multiplexing_api:qnx' "./valkey-cli -p $PORT info server | grep -E '^os:|multiplexing_api'"
take_mark api-qnx --line "$B" 'multiplexing_api:qnx'
take_pause 2.5
say "$B" '"10000"$' "./valkey-cli -p $PORT config get maxclients"
# The reply is `2) "10000"`: the value is the quoted number, not the first one on the line.
take_mark maxclients --line "$B" '"10000"$' --value "$(tm capture-pane -p -t "$B" | awk -F'"' '/"10000"$/ { v = $2 } END { print v }')"
take_pause 2.0
take_mark api-qnx-read
FOLLOW_PASS=1
take_type "$B" "./idlehold 127.0.0.1 $PORT 3000 90 &"
take_mark climb2
follow_count c2 'connected_clients:3001' 40
take_mark count-3001 --line "$C" 'connected_clients:3001' --value "$(count_now)"
take_wait_for "$B" 'held 3000$' 20
take_mark held-3000 --line "$B" 'held 3000$' --value 3000
take_pause 3.0
take_mark count-read
# The background job printed after the prompt: Enter gives a fresh prompt.
_x xdotool key Return
wait_prompt "$B" 5
take_pause 0.6

# P5: it still answers; the loop sleeps in a message receive.
say "$B" '^PONG' "./valkey-cli -p $PORT ping"
take_pause 0.6
say "$B" '^OK' "./valkey-cli -p $PORT set hello qnx"
take_pause 0.6
say "$B" '^"qnx"' "./valkey-cli -p $PORT get hello"
take_mark answers --block "$B" 'ping$' '^"qnx"'
take_pause 2.0
say "$B" 'RECEIVE' "pidin -P valkey-server -F '%N %J %B' | head -2"
take_mark receive --line "$B" 'RECEIVE'
take_pause 3.0
say "$B" '[0-9]+/[0-9]+ passed' "./ae_conformance 1000 | tail -2" 60
take_mark tests --line "$B" '[0-9]+/[0-9]+ passed' --value "$(take_value "$B" '[0-9]+/[0-9]+ passed')"
take_pause 3.0
take_mark tests-read

# P6: a second way in, MsgSend to the module.
n=$(count_lines "$B" '^PONG')
take_type "$B" "./qnxmsg-cli PING"
take_mark msgsend
wait_more "$B" '^PONG' "$n" 10
take_mark msgsend-pong --line "$B" '^PONG'
take_pause 1.4
say "$B" '^OK' "./qnxmsg-cli SET greeting \"hello qnx\""
take_mark msgsend-ok --line "$B" '^OK'
take_pause 1.4
say "$B" '^"hello qnx"' "./valkey-cli -p $PORT get greeting"
take_mark msgsend-done --line "$B" '^"hello qnx"'
take_pause 3.0
take_mark msgsend-read

# P7: back to back against select() rebuilt for 4096 descriptors, on the same guest.
take_type "$B" "slay idlehold; ./valkey-cli -p $PORT shutdown nosave"
take_mark drain
wait_prompt "$A" 20
wait_prompt "$B" 20
take_pause 1.0
take_type "$B" "PORT=$PORT OUT=ab REPS=1 IDLE=3000 CLIENTS=\"1 500\" PIPE=16 ./run_ab.sh"
take_mark ab-start --line "$B" 'run_ab.sh$'
# The dot gauge follows pane C through the race: it rises to about 3,001 and falls as the servers take turns.
FOLLOW_ZERO=1 FOLLOW_UNTIL_PANE=$B FOLLOW_UNTIL_N=$(count_lines "$B" '^wrote ab/ratios.csv') follow_count c3 '^wrote ab/ratios.csv' 400
take_mark ab-done --line "$B" '^wrote ab/ratios.csv'
wait_prompt "$B" 10
take_pause 1.0
say "$B" '^3000,500,16,SET' "cat ab/ratios.csv"
take_mark ratio --line "$B" '^idle,clients,pipeline,test'
take_pause 1.5
take_mark win-row --line "$B" '^3000,1,16,GET,' --value "$(ratio_of '^3000,1,16,GET,')"
take_pause 3.0
take_mark lose-row --line "$B" '^3000,500,16,GET,' --value "$(ratio_of '^3000,500,16,GET,')"
take_pause 4.0
take_mark end
take_log "take length $(awk -v a="$T_START" -v b="$EPOCHREALTIME" 'BEGIN { printf "%.1f", b - a }') s"
take_record_stop
guest "slay -f idlehold >/dev/null 2>&1; cd $GUEST_DIR && ./valkey-cli -p $PORT shutdown nosave >/dev/null 2>&1; true"
exit 0
