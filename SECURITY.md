# Security Policy

## Reporting a Vulnerability or Malicious Plugin

If you discover malicious plugin behavior, supply-chain tampering, or an exploitable security vulnerability related to this catalog or a listed community plugin, **do not open a public issue**.

Report it privately using [GitHub Security Advisories](https://github.com/Exlany/LanDrive-Community-Plugins/security/advisories/new). Please do not include credentials, secrets, or real personal data in your report; use synthetic data when demonstrating reproduction steps.

## Scope & Trust Boundaries

- **Discovery is not a security audit or execution permission.** Catalog entries are generated from public repository metadata, schema validation, and content hashing. Listing does not constitute endorsement, trust, or authorization to install or run a plugin.
- **Immutable source references.** This repository does not store or distribute plugin source code or binaries; it records immutable GitHub commit SHAs and SHA-256 `content_hash` digests alongside append-only identity (`identities.json`) and release (`releases.lock.json`) locks.
- **Delisting response.** Confirmed malicious or abusive plugins can be added to [`kill-list.json`](kill-list.json) by maintainers and removed from `landrive-catalog.json` on the next catalog refresh.

For security issues in the LanDrive application itself, please report them privately through the official LanDrive security contact rather than opening an issue in this catalog repository.
