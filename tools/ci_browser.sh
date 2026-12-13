#!/bin/sh
# CI: Playwright's Chromium and its system packages (fonts …). A browser restored by gates.yml's cache
# (~/.cache/ms-playwright, keyed on the runner OS and $PW) that launches skips apt: the Ubuntu mirrors took 3-5 min on
# some runs. Otherwise security.ubuntu.com times out for hours on some runners (apt exit 100, "Could not wait for server
# fd"), so apt retries each file; if the packages still fail, Chromium is installed alone (the runner image already has
# its libraries, and some fonts) with a warning in the log.
if [ "$(uname -s)" = "Darwin" ]; then
  if uv run --no-project --with "$PW" python -c \
    "from playwright.sync_api import sync_playwright as s; p = s().start(); p.chromium.launch().close(); p.stop()" 2>/dev/null; then
    echo "Chromium launches (macOS cache)"
    exit 0
  fi
  uv run --no-project --with "$PW" playwright install chromium
  exit $?
fi
if [ -d "$HOME/.cache/ms-playwright" ] && uv run --no-project --with "$PW" python -c \
  "from playwright.sync_api import sync_playwright as s; p = s().start(); p.chromium.launch().close(); p.stop()"; then
  echo "Chromium from the cache launches: no apt"
  exit 0
fi
echo 'Acquire::Retries "3";' | sudo tee /etc/apt/apt.conf.d/80-retries > /dev/null
uv run --no-project --with "$PW" playwright install --with-deps chromium && exit 0
echo "::warning::Playwright's system packages failed to install (Ubuntu mirror); Chromium without them"
uv run --no-project --with "$PW" playwright install chromium
