#!/bin/sh
# polite.sh COMMAND: heavy.sh, but while a measurement is waiting (HEAVY_ALONE: ticket beginning with 9) and nothing else runs any more, it goes first; a long row of steps would keep it waiting for ever
D=${HEAVY_DIR:-/tmp}; Q=$D/vnciv-heavy.queue; n=0
while [ $n -lt 360 ]; do  # half an hour at most
  w=; b=; for f in $(ls "$Q" 2>/dev/null | grep '^9[0-9]\{10\}-'); do kill -0 "${f#*-}" 2>/dev/null && w=1; done
  for f in "$D"/vnciv-heavy.slots/*/pid; do [ -f "$f" ] && kill -0 "$(cat "$f")" 2>/dev/null && b=1; done  # others are still at work: it could not start anyway
  { [ -z "$w" ] || [ -n "$b" ]; } && [ ! -d "$D/vnciv-heavy.lock" ] && break; n=$((n+1)); sleep 5
done
exec sh "$HEAVY" "$@"
