# Contributing to LanDrive Community Plugins

Thank you for your interest in the LanDrive community plugin catalog.

## Do Not Open PRs to Add Plugins

This repository does **not** accept pull requests that manually add or edit plugin entries.

To get a plugin listed:
1. Publish your plugin in your own **public**, **non-fork**, **non-archived** GitHub repository following the LanDrive plugin repository layout and manifest format.
2. Add the GitHub topic `landrive-plugin` to your repository.
3. Push a stable `vX.Y.Z` semantic version tag (pre-release tags such as `-rc` are ignored).

The automated `Update community catalog` workflow scans opted-in repositories and updates the catalog files. Check [`status.json`](status.json) if your repository was rejected or delisted.

## What Pull Requests Are For

Pull requests to this repository are reserved for:
- Maintainer operations (such as updating [`kill-list.json`](kill-list.json)).
- Improvements and bug fixes to the catalog scripts (`scripts/`), schema (`schemas/`), workflows (`.github/`), and documentation (see [`docs/catalog-spec.md`](docs/catalog-spec.md)).

Except for [`kill-list.json`](kill-list.json), **do not edit any JSON catalog files by hand** (`landrive-catalog.json`, `identities.json`, `releases.lock.json`, `status.json`, `directory.json`). Never rewrite or remove historical entries in `identities.json` or `releases.lock.json`, as both are append-only immutable records.

## Local Verification

Before opening a pull request, run the test suite and catalog consistency check with **Node.js `>= 24`**:

```sh
node --test scripts/catalog.test.mjs
node scripts/check-catalog.mjs
```

Maintainers refreshing the catalog locally can run:

```sh
GITHUB_TOKEN=... node scripts/update-catalog.mjs --write
```

## Reporting Issues

- **Security vulnerabilities or active malicious behavior:** Follow [SECURITY.md](SECURITY.md) and report privately via [GitHub Security Advisories](https://github.com/Exlany/LanDrive-Community-Plugins/security/advisories/new).
- **Problematic or broken listed plugins:** Use the [Report a plugin](https://github.com/Exlany/LanDrive-Community-Plugins/issues/new?template=report-plugin.yml) issue template.
- **LanDrive application bugs:** This repository only maintains the community plugin catalog; please report issues with the LanDrive application itself through LanDrive's official support channels.
