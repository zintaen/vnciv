#!/bin/sh
# CI: Playwright's Chromium and its system packages (fonts …). Ubuntu's mirrors fail now and then (exit 100: "Could not
# wait for server fd"), so apt retries each file and the whole install runs up to 3 times.
echo 'Acquire::Retries "5";' | sudo tee /etc/apt/apt.conf.d/80-retries > /dev/null
for i in 1 2 3; do
  uv run --no-project --with "$PW" playwright install --with-deps chromium && exit 0
  sleep 60
  sudo apt-get update -q || true
done
exit 1
