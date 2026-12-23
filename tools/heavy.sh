#!/bin/sh
# Heavy commands on this machine, shared by the agent sessions (regress, sweeps, Blender, 3D generation, big builds): up to
# HEAVY_SLOTS (3) at a time, first come first served, each with nice -n 10 and only while a quarter of the memory is free.
# A measurement of time or fps runs alone: HEAVY_ALONE=1 waits for the others to end and for the load to fall to 12
# (10 minutes at most, then it says so). CI and other machines have their own.
#   sh tools/heavy.sh uv run --with playwright python tools/regress.py
#   HEAVY_ALONE=1 sh tools/heavy.sh python fps.py
D=${HEAVY_DIR:-/tmp}
L=$D/vnciv-heavy.lock    # held by a command that runs alone
Q=$D/vnciv-heavy.queue   # one ticket per waiter, <epoch seconds>-<pid>
S=$D/vnciv-heavy.slots   # one folder per running command, named by its number, holding its pid
N=${HEAVY_SLOTS:-3}
Y=0; [ -n "$HEAVY_ALONE" ] && Y=${HEAVY_YIELD:-1200}  # a measurement lets the work of its first 20 minutes go before it: slots stay full
T=$(($(date +%s) + Y))-$$
mine=
live() { p=$(cat "$1/pid" 2>/dev/null); if [ -n "$p" ] && ! kill -0 "$p" 2>/dev/null; then rm -rf "$1"; fi; [ -d "$1" ]; }  # a dead holder's is dropped
first() {  # the oldest ticket whose process lives; dead ones are dropped
  for f in $(ls "$Q" | sort -n); do
    if kill -0 "${f#*-}" 2>/dev/null; then echo "$f"; return; fi
    rm -f "$Q/$f"
  done
}
busy() { for s in $(ls "$S"); do live "$S/$s" && return 0; done; return 1; }
take() {
  if [ "$mine" = "$L" ]; then ! busy; return; fi  # the lock is ours: nothing new starts, and the running ones end
  [ "$(first)" = "$T" ] || return 1
  if [ -n "$HEAVY_ALONE" ]; then
    busy && [ "$(date +%s)" -lt "${T%-*}" ] && return 1
    live "$L" && return 1
    mkdir "$L" 2>/dev/null || return 1
    echo $$ > "$L/pid"; mine=$L
    ! busy; return
  fi
  live "$L" && return 1
  i=1; while [ "$i" -le "$N" ]; do
    if ! live "$S/$i" && mkdir "$S/$i" 2>/dev/null; then echo $$ > "$S/$i/pid"; mine=$S/$i; return 0; fi
    i=$((i + 1))
  done
  return 1
}
load() { uptime | sed 's/.*averages*: *//' | tr -s ', ' ' ' | cut -d' ' -f1 | cut -d. -f1; }
free() { memory_pressure 2>/dev/null | sed -n 's/.*free percentage: *\([0-9]*\).*/\1/p'; }
mkdir -p "$Q" "$S" && : > "$Q/$T"
trap 'rm -f "$Q/$T"; [ -n "$mine" ] && rm -rf "$mine"' EXIT
trap 'exit 130' INT TERM
until take; do sleep 2; done
while f=$(free); [ -n "$f" ] && [ "$f" -lt 25 ]; do sleep 10; done
rm -f "$Q/$T"  # running: the next in line may take the next slot
if [ -n "$HEAVY_ALONE" ]; then
  n=0; while [ "$(load)" -gt "${HEAVY_LOAD:-12}" ]; do
    n=$((n + 1)); [ "$n" -gt 40 ] && { echo "heavy.sh: measured under a load of $(load), other programs are busy" >&2; break; }
    sleep 15
  done
fi
nice -n 10 "$@"
