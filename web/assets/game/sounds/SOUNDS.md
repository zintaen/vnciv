# Role-play ambient sounds

All 19 sounds are **synthesised in the browser** with WebAudio (`web/js/ext/game/sound.js`), so nothing is downloaded and no
third-party licence applies (dedicated CC0-1.0). Retrieved: none. The planner is `sound-plan.js`; the manifest is `sounds.json`.

Why not recordings: Freesound's API needs an account token and no CC0 library could be fetched here without one; the task
allows procedural synthesis in that case. To add a recording later, list it in `sounds.json` with `file`, `source_url`,
`author`, `licence: "CC0-1.0"`, `retrieved`, and keep the folder under 1.5 MB (`tests/test_sounds.py` enforces it).

| name | kind | source | how |
|---|---|---|---|
| traffic | bed | synthesised | filtered noise, 0.25 Hz swell |
| market | bed | synthesised | band-passed noise murmur (no voices) |
| motor | bed | synthesised | sawtooth 46 Hz, low-passed, 13 Hz pulse |
| rain | bed | synthesised | high-passed noise; light to heavy by level |
| wind | bed | synthesised | band-passed noise, slow gusts |
| waves | bed | synthesised | low-passed noise, 9 s swell |
| river | bed | synthesised | band-passed noise, 6 Hz ripple |
| insects | bed | synthesised | narrow band noise, 38 Hz pulse |
| boat | bed | synthesised | sawtooth 38 Hz, low-passed, 8 Hz pulse |
| rail | bed | synthesised | low-passed noise, 4.5 Hz clatter |
| horn | event | synthesised | two square tones |
| bell | event | synthesised | temple bell: inharmonic sine partials, 5 s decay |
| gong | event | synthesised | gong: sine partials, 7 s decay |
| church | event | synthesised | three strikes of a bright bell |
| thunder | event | synthesised | low-passed noise swell |
| birds | event | synthesised | rising sine chirps |
| frogs | event | synthesised | four triangle-wave croaks |
| rooster | event | synthesised | three falling-and-rising sawtooth calls |
| train | event | synthesised | noise rumble and a two-tone horn |
