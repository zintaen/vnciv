# Contributing

Thank you for helping. The rules live in one place: **[docs/CONTRIBUTING.md](../docs/CONTRIBUTING.md)**
(sourcing, isolation, i18n, the verification checklist). Start with [docs/README.md](../docs/README.md) for the
architecture and the data contracts.

Want to build a street, an area or a model with an AI agent, without knowing how to program? [docs/BUILD_GUIDE.md](../docs/BUILD_GUIDE.md)
(from an empty computer to handing in). With write access: [docs/MAINTAINER_GUIDE.md](../docs/MAINTAINER_GUIDE.md).
(Tiếng Việt, English).

In short:

- Every number and place comes from a downloaded source registered in `pipeline/sources_<name>.py`; nothing typed from memory.
- New features go in new files (`pipeline/build/ext_<name>.py`, `web/js/ext/<name>/`, `tests/test_<name>.py`).
- Vietnamese is the default language: every visible string goes through `t()` with its translation.
- Before a pull request: `uv run python -m unittest discover -s tests`, `python3 tools/i18n/gen.py` (untranslated 0),
  `node tools/i18n/check_dups.mjs`, and screenshots in Vietnamese and English on desktop.

Every commit carries your sign-off (`git commit -s`); what it confirms: [Your sign-off](../docs/CONTRIBUTING.md#your-sign-off).

Wrong data? Open a **Data error** issue with a link to the source. Security problem? See [SECURITY.md](SECURITY.md).
By taking part you agree to the [Code of Conduct](CODE_OF_CONDUCT.md).
