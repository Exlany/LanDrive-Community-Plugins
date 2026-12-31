# LanDrive Community Plugins

English | [简体中文](README.zh-CN.md)

## What Is This?

This is the community plugin catalog for LanDrive. It automatically discovers public GitHub repositories that opt in to share plugins with the LanDrive community.

Listing is automated and does **not** imply official review, endorsement, or trust. Except for [`kill-list.json`](kill-list.json), all JSON catalog files in this repository are maintained by automated workflows — please do not edit them manually.

## Using Community Plugins

- Browse the discovered plugins in this catalog (for example via [`landrive-catalog.json`](landrive-catalog.json) or [`directory.json`](directory.json)) and visit each plugin's source repository to learn what it does.
- Add the plugin author's GitHub repository address directly in the LanDrive app to install plugins you want to use.
- Before installing or enabling any community plugin, review its source repository, documentation, and requested permissions.

## Publish Your Plugin in 3 Steps

Plugins are discovered automatically — you do **not** need to open a pull request to get listed (see [CONTRIBUTING.md](CONTRIBUTING.md)).

1. **Prepare a public plugin repository**: Publish your plugin in a **public**, **non-fork**, **non-archived** GitHub repository following the LanDrive plugin repository structure, with a root `landrive.repository.json` and each plugin directory containing `landrive.plugin.json`, `README.md`, `BUILD.md`, `LICENSE`, and an SVG icon.
2. **Add the discovery topic**: Add the `landrive-plugin` topic to your GitHub repository.
3. **Tag a stable release**: Push a stable release tag (for example `v1.0.0`), wait for the automatic scan to run, and check [`status.json`](status.json) to see your listing result.

## Reporting & Security

- **Security vulnerabilities or active malicious behavior**: Report privately via [GitHub Security Advisories](https://github.com/Exlany/LanDrive-Community-Plugins/security/advisories/new) (see [SECURITY.md](SECURITY.md)). Do not post exploit details, credentials, or personal data in public issues.
- **Broken, misleading, or problematic plugins**: Submit a [Report a plugin](https://github.com/Exlany/LanDrive-Community-Plugins/issues/new?template=report-plugin.yml) issue. Maintainers handle takedowns through the delisting list ([`kill-list.json`](kill-list.json)).

---

Looking for catalog file definitions, content hash calculation, or local maintenance commands? See [`docs/catalog-spec.md`](docs/catalog-spec.md).
