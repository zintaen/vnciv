# Security policy

## Reporting a vulnerability

Please report security problems **privately** through GitHub's private vulnerability reporting:
[Report a vulnerability](https://github.com/zintaen/vnciv/security/advisories/new) (the repository's **Security** tab →
**Report a vulnerability**). Do not open a public issue, pull request or discussion for it.

Include what is affected, the steps to reproduce (a request, a URL or a short script), the impact you expect, and
whether you have seen it on the live site or only locally. Please do not access, change or delete other people's
data, do not run load or denial-of-service tests, and do not use social engineering.

The maintainers aim to acknowledge a report within 7 days and to agree a disclosure date with you once a fix is ready.
Credit is given in the advisory unless you ask otherwise.

## Scope

In scope:

- The site at https://atlasvn.online (and the GitHub Pages fallback): the static app in `web/`, including cross-site
  scripting through data, links, embeds (`?embed=1`) or the URL hash.
- The Cloudflare Worker in `worker/` (`/api/*`): role-play accounts (email + 6-digit PIN, PIN hashing and lockout,
  reset codes, session cookies), rate limits, the Origin check, presence rooms and co-op parties (WebSockets), progress
  signing and the leaderboard's plausibility checks.
- The Supabase Edge Functions in `supabase/functions/` (contact form, anonymous telemetry, weather upload) and their
  SQL in `supabase/migrations/`.
- The CI workflows in `.github/workflows/` and the build (`tools/build.py`).

Out of scope: third-party services themselves (Cloudflare, Supabase, Resend, GitHub), vendored libraries unless the
problem comes from how this project uses them (report upstream otherwise), findings that need a compromised device or
browser, missing security headers without a working attack, and rate-limit tuning without a concrete abuse.

## Supported versions

Only the current `main` branch receives fixes; https://atlasvn.online serves the last version (the newest tag `v*`) and gets them with the next one.
