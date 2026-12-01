#!/bin/sh
# CI: Playwright's Chromium and its system packages (fonts …). security.ubuntu.com timed out for hours on some runners
# (exit 100, "Could not wait for server fd"): its pocket is read from the runner's Azure archive mirror instead, which
# carries the same pool, and apt retries each file; the whole install runs up to 3 times.
for f in /etc/apt/sources.list /etc/apt/sources.list.d/*; do
  [ -f "$f" ] && sudo sed -i 's#https\?://security.ubuntu.com/ubuntu#http://azure.archive.ubuntu.com/ubuntu#g' "$f"
done
echo 'Acquire::Retries "5";' | sudo tee /etc/apt/apt.conf.d/80-retries > /dev/null
sudo apt-get update -q > /dev/null || true
for i in 1 2 3; do
  uv run --no-project --with "$PW" playwright install --with-deps chromium && exit 0
  sleep 60
  sudo apt-get update -q > /dev/null || true
done
exit 1
