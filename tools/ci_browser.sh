#!/bin/sh
# CI: Playwright's Chromium and its system packages (fonts …). security.ubuntu.com times out for hours on some runners
# (apt exit 100, "Could not wait for server fd"), so apt retries each file; if the packages still fail, Chromium is
# installed alone (the runner image already has its libraries, and some fonts) with a warning in the log. A slow mirror
# counts as failed: some runners fetch at ~40 kB/s, and 14 min of apt left the regress shard too little of its 25.
echo 'Acquire::Retries "3";' | sudo tee /etc/apt/apt.conf.d/80-retries > /dev/null
timeout 300 uv run --no-project --with "$PW" playwright install --with-deps chromium && exit 0
echo "::warning::Playwright's system packages failed to install (Ubuntu mirror); Chromium without them"
uv run --no-project --with "$PW" playwright install chromium
