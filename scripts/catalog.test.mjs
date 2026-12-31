import { test } from "node:test";
import assert from "node:assert/strict";
import { buildCommunityCatalog, CatalogError, checkCommunityCatalog, parseStrictJson } from "./catalog.mjs";
import { expectedContentHash, makeRepository, makeRequest, MANIFEST } from "./test-fixture.mjs";

const NOW = "2026-12-17T00:00:00.000Z";

test("aggregates a tagged repository into deterministic catalog records", async () => {
  const fixture = makeRepository();
  const result = await buildCommunityCatalog({ request: makeRequest(fixture), now: NOW });
  assert.equal(result.catalog.plugins.length, 1);
  const entry = result.catalog.plugins[0];
  assert.equal(entry.id, "org.acme.notes");
  assert.equal(entry.ownerId, 77);
  assert.equal(entry.source.repository, "acme/landrive-notes");
  assert.equal(entry.source.commit, fixture.commit);
  assert.equal(entry.source.path, "plugins/notes");
  assert.equal(entry.releases[0].version, "1.2.0");
  assert.equal(entry.releases[0].content_hash, expectedContentHash(fixture));
  assert.deepEqual(entry.categories, ["text"]);
  assert.deepEqual(result.identities["org.acme.notes"], { repoId: 4242, ownerId: 77, repository: "acme/landrive-notes", firstSeen: NOW });
  assert.deepEqual(result.releases["org.acme.notes@1.2.0"], {
    commit: fixture.commit,
    contentHash: expectedContentHash(fixture),
    repoId: 4242,
    firstSeen: NOW,
  });
  assert.deepEqual(result.status.repos["acme/landrive-notes"], { state: "listed", ref: "refs/tags/v1.2.0", plugins: ["org.acme.notes"] });
  assert.deepEqual(checkCommunityCatalog(result), { catalog_checked: true, plugins: 1, repositories: 1 });
});

test("an unchanged release is stable across rescans", async () => {
  const fixture = makeRepository();
  const first = await buildCommunityCatalog({ request: makeRequest(fixture), now: NOW });
  const second = await buildCommunityCatalog({ request: makeRequest(fixture), existing: first, now: "2026-12-18T00:00:00.000Z" });
  assert.deepEqual(second.catalog, first.catalog);
  assert.deepEqual(second.identities, first.identities);
  assert.deepEqual(second.releases, first.releases);
});

test("a moved tag or changed release content is refused by the release lock", async () => {
  const fixture = makeRepository();
  const existing = {
    identities: { "org.acme.notes": { repoId: 4242, ownerId: 77, repository: "acme/landrive-notes", firstSeen: NOW } },
    releases: { "org.acme.notes@1.2.0": { commit: fixture.commit, contentHash: "0".repeat(64), repoId: 4242, firstSeen: NOW } },
    killList: { version: 1, generatedAt: NOW, plugins: [] },
  };
  const result = await buildCommunityCatalog({ request: makeRequest(fixture), existing, now: NOW });
  assert.equal(result.catalog.plugins.length, 0);
  assert.equal(result.status.repos["acme/landrive-notes"].state, "rejected");
  assert.equal(result.status.repos["acme/landrive-notes"].reasons[0].category, "release-lock-mismatch");
});

test("identity changes are held instead of silently transferred", async () => {
  const fixture = makeRepository();
  const existing = {
    identities: { "org.acme.notes": { repoId: 999, ownerId: 77, repository: "other/notes", firstSeen: NOW } },
    releases: {},
    killList: { version: 1, generatedAt: NOW, plugins: [] },
  };
  const result = await buildCommunityCatalog({ request: makeRequest(fixture), existing, now: NOW });
  assert.equal(result.catalog.plugins.length, 0);
  assert.equal(result.status.repos["acme/landrive-notes"].reasons[0].category, "identity-mismatch");
  assert.equal(result.identities["org.acme.notes"].repoId, 999);
});

test("archived repositories and repositories without release tags are reported", async () => {
  const archived = makeRepository();
  archived.repo = { ...archived.repo, archived: true };
  const archivedResult = await buildCommunityCatalog({ request: makeRequest(archived), now: NOW });
  assert.equal(archivedResult.status.repos["acme/landrive-notes"].reasons[0].category, "archived");
  const noTag = makeRepository();
  noTag.tag = "latest";
  noTag.tags = ["latest"];
  const noTagResult = await buildCommunityCatalog({ request: makeRequest(noTag), now: NOW });
  assert.equal(noTagResult.status.repos["acme/landrive-notes"].reasons[0].category, "missing-release-tag");
});

test("symlinks and malformed manifests are refused", async () => {
  const symlink = makeRepository();
  symlink.entries.push({ path: "plugins/notes/link", mode: "120000", type: "blob", sha: "b".repeat(40) });
  const symlinkResult = await buildCommunityCatalog({ request: makeRequest(symlink), now: NOW });
  assert.equal(symlinkResult.status.repos["acme/landrive-notes"].reasons[0].category, "unsupported-tree-entry");

  const dupKey = makeRepository({ files: { "landrive.plugin.json": MANIFEST.replace("{", "{\"plugin_id\":\"org.acme.notes\",") } });
  const dupResult = await buildCommunityCatalog({ request: makeRequest(dupKey), now: NOW });
  assert.equal(dupResult.status.repos["acme/landrive-notes"].reasons[0].category, "duplicate-json-key");

  const unsafeIcon = makeRepository({ files: { "assets/icon.svg": "<svg><script>alert(1)</script></svg>" } });
  const iconResult = await buildCommunityCatalog({ request: makeRequest(unsafeIcon), now: NOW });
  assert.equal(iconResult.status.repos["acme/landrive-notes"].reasons[0].category, "invalid-icon");
});

test("kill list removes a plugin from the catalog but keeps append-only records", async () => {
  const fixture = makeRepository();
  const existing = {
    identities: { "org.acme.notes": { repoId: 4242, ownerId: 77, repository: "acme/landrive-notes", firstSeen: NOW } },
    releases: {},
    killList: { version: 1, generatedAt: NOW, plugins: [{ id: "org.acme.notes", reason: "malicious" }] },
  };
  const result = await buildCommunityCatalog({ request: makeRequest(fixture), existing, now: NOW });
  assert.equal(result.catalog.plugins.length, 0);
  assert.equal(result.status.repos["acme/landrive-notes"].state, "delisted");
  assert.ok(result.identities["org.acme.notes"]);
});

test("checks reject tampered release locks", async () => {
  const fixture = makeRepository();
  const result = await buildCommunityCatalog({ request: makeRequest(fixture), now: NOW });
  result.releases["org.acme.notes@1.2.0"].contentHash = "f".repeat(64);
  assert.throws(() => checkCommunityCatalog(result), CatalogError);
});

test("strict JSON rejects duplicate keys and trailing data", () => {
  assert.equal(parseStrictJson("{\"a\":1}").a, 1);
  assert.throws(() => parseStrictJson("{\"a\":1,\"a\":2}"), /duplicate-json-key/);
  assert.throws(() => parseStrictJson("{} trailing"), /invalid-json/);
});
