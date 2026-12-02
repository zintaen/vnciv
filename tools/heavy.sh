#!/bin/sh
# Run one heavy command at a time across the agent sessions on this machine (CI and other machines have their own) (regress, perf_heap, full validate_world, sweeps,
# Blender, big builds): wait for the shared lock and for the 5-minute load to be <= 12, then run it with nice -n 10.
#   sh tools/heavy.sh uv run --with playwright python tools/regress.py
L=/tmp/vnciv-heavy.lock
until mkdir "$L" 2>/dev/null; do
  p=$(cat "$L/pid" 2>/dev/null)
  if [ -n "$p" ] && ! kill -0 "$p" 2>/dev/null; then rm -rf "$L"; continue; fi  # a dead holder's lock
  sleep 20
done
echo $$ > "$L/pid"
trap 'rm -rf "$L"' EXIT INT TERM
while [ "$(uptime | sed 's/.*averages*: *//' | tr -s ', ' ' ' | cut -d' ' -f2 | cut -d. -f1)" -gt 12 ]; do sleep 30; done
nice -n 10 "$@"
