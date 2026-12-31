// Community catalog aggregation for LanDrive. Reads public GitHub repositories that opt in
// with the `landrive-plugin` topic and a `vX.Y.Z` release tag, validates their LanDrive
// repository index and plugin manifests, and emits deterministic catalog metadata.
// Discovery metadata is not trust, signature verification, installation or execution.
import { createHash } from "node:crypto";

export const CATALOG_VERSION = 1;
export const TOPIC = "landrive-plugin";
export const TOPIC_QUERY = `topic:${TOPIC}+fork:false`;
export const REPOSITORY_ID = "landrive.community";

const IDENTIFIER = /^[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;
const GROUP_ID = /^[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const SAFE_PATH = /^(?:[a-z0-9][a-z0-9._-]*\/)*[a-z0-9][a-z0-9._-]*$/;
const SEMVER_TAG = /^v((0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*))$/;
const PLUGIN_VERSION = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
const SHA = /^[0-9a-f]{40}$/;
const LOCALE = /^[a-z]{2,3}(?:-(?:[A-Z]{2}|[A-Z][a-z]{3}|[0-9]{3}))*$/;
const WINDOWS_RESERVED = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;
const MAX_FILES = 2048;
const MAX_PLUGIN_BYTES = 16 * 1024 * 1024;
const MAX_BLOB_BYTES = 4 * 1024 * 1024;
const MAX_PAGES = 10;

export class CatalogError extends Error {
  constructor(code, detail) {
    super(detail ? `${code}: ${detail}` : code);
    this.name = "CatalogError";
    this.code = code;
  }
}

const fail = (code, detail) => { throw new CatalogError(code, detail); };

/** Strict JSON without duplicate keys, prototype pollution or trailing content. */
export function parseStrictJson(text, limit = 64 * 1024) {
  if (typeof text !== "string") fail("invalid-json");
  if (Buffer.byteLength(text, "utf8") > limit) fail("json-too-large");
  let index = 0;
  const skip = () => {
    while (index < text.length && (text[index] === " " || text[index] === "\t" || text[index] === "\n" || text[index] === "\r")) index++;
  };
  const stringToken = () => {
    if (text[index] !== '"') fail("invalid-json");
    const start = index++;
    let escaped = false;
    while (index < text.length) {
      const ch = text[index++];
      if (escaped) {
        escaped = false;
        if (ch === "u") {
          if (!/^[0-9a-fA-F]{4}$/.test(text.slice(index, index + 4))) fail("invalid-json");
          index += 4;
        } else if (!'"\\/bfnrt'.includes(ch)) fail("invalid-json");
      } else if (ch === "\\") escaped = true;
      else if (ch === '"') return JSON.parse(text.slice(start, index));
      else if (ch.charCodeAt(0) < 0x20) fail("invalid-json");
    }
    return fail("invalid-json");
  };
  const value = depth => {
    if (depth > 32) fail("json-too-deep");
    skip();
    const ch = text[index];
    if (ch === "{") {
      index++;
      const result = Object.create(null);
      const keys = new Set();
      skip();
      if (text[index] === "}") { index++; return result; }
      while (true) {
        skip();
        const key = stringToken();
        if (keys.has(key)) fail("duplicate-json-key");
        keys.add(key);
        skip();
        if (text[index++] !== ":") fail("invalid-json");
        result[key] = value(depth + 1);
        skip();
        const next = text[index++];
        if (next === "}") return result;
        if (next !== ",") fail("invalid-json");
      }
    }
    if (ch === "[") {
      index++;
      const result = [];
      skip();
      if (text[index] === "]") { index++; return result; }
      while (true) {
        result.push(value(depth + 1));
        skip();
        const next = text[index++];
        if (next === "]") return result;
        if (next !== ",") fail("invalid-json");
      }
    }
    if (ch === '"') return stringToken();
    for (const [literal, result] of [["true", true], ["false", false], ["null", null]]) {
      if (text.startsWith(literal, index)) { index += literal.length; return result; }
    }
    const number = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/.exec(text.slice(index));
    if (number) {
      index += number[0].length;
      const result = Number(number[0]);
      if (!Number.isFinite(result)) fail("invalid-json");
      return result;
    }
    return fail("invalid-json");
  };
  const result = value(0);
  skip();
  if (index !== text.length) fail("invalid-json");
  return result;
}

const isObject = value => value !== null && typeof value === "object" && !Array.isArray(value);
const utf8Length = value => Buffer.byteLength(value, "utf8");

function validateLocalized(value, maxBytes) {
  if (!isObject(value)) fail("invalid-manifest");
  const keys = Object.keys(value);
  if (!keys.length || keys.length > 16 || !Object.hasOwn(value, "en")) fail("invalid-manifest");
  for (const key of keys) {
    if (!LOCALE.test(key)) fail("invalid-manifest");
    const text = value[key];
    if (typeof text !== "string" || !text || text.trim() !== text || utf8Length(text) > maxBytes || /[\u0000-\u001f\u007f-\u009f]/.test(text)) fail("invalid-manifest");
  }
}

function validateSafePath(path, maxBytes = 240, maxSegments = 16) {
  if (typeof path !== "string" || !path || utf8Length(path) > maxBytes || path.split("/").length > maxSegments || !SAFE_PATH.test(path)) fail("invalid-json");
  if (path.split("/").some(part => part.endsWith(".") || WINDOWS_RESERVED.test(part))) fail("invalid-json");
  return path;
}

function validateRepositoryIndex(index) {
  if (!isObject(index)) fail("invalid-repository-index");
  const required = ["repository_version", "repository_id", "name", "description", "groups", "plugins"];
  if (Object.keys(index).sort().join(",") !== [...required].sort().join(",")) fail("invalid-repository-index");
  if (index.repository_version !== 1 || typeof index.repository_id !== "string" || !IDENTIFIER.test(index.repository_id)) fail("invalid-repository-index");
  validateLocalized(index.name, 128);
  validateLocalized(index.description, 2048);
  if (!Array.isArray(index.groups) || index.groups.length > 32) fail("invalid-repository-index");
  const groupIds = new Set();
  for (const group of index.groups) {
    if (!isObject(group) || Object.keys(group).sort().join(",") !== "description,id,name") fail("invalid-repository-index");
    if (typeof group.id !== "string" || !GROUP_ID.test(group.id) || groupIds.has(group.id)) fail("invalid-repository-index");
    groupIds.add(group.id);
    validateLocalized(group.name, 128);
    validateLocalized(group.description, 2048);
  }
  if (!Array.isArray(index.plugins) || !index.plugins.length || index.plugins.length > 128) fail("invalid-repository-index");
  const ids = new Set();
  const paths = new Set();
  const plugins = [];
  for (const plugin of index.plugins) {
    if (!isObject(plugin) || Object.keys(plugin).sort().join(",") !== "groups,path,plugin_id") fail("invalid-repository-index");
    if (typeof plugin.plugin_id !== "string" || !IDENTIFIER.test(plugin.plugin_id) || ids.has(plugin.plugin_id)) fail("invalid-repository-index");
    validateSafePath(plugin.path);
    if (paths.has(plugin.path)) fail("invalid-repository-index");
    if (!Array.isArray(plugin.groups) || plugin.groups.length > 32) fail("invalid-repository-index");
    const groups = [];
    for (const group of plugin.groups) {
      if (typeof group !== "string" || !groupIds.has(group) || groups.includes(group)) fail("invalid-repository-index");
      groups.push(group);
    }
    ids.add(plugin.plugin_id);
    paths.add(plugin.path);
    plugins.push({ plugin_id: plugin.plugin_id, path: plugin.path, groups });
  }
  return plugins;
}

function validateManifest(manifest, expectedId) {
  if (!isObject(manifest)) fail("invalid-plugin-manifest");
  const required = ["manifest_version", "plugin_id", "publisher_id", "version", "metadata", "host_api_major", "runtime", "provides", "requires", "optional", "scopes", "permissions", "data_definitions", "resources", "config_schema", "features", "contributions"];
  for (const key of required) if (!Object.hasOwn(manifest, key)) fail("invalid-plugin-manifest");
  if (manifest.manifest_version !== 1 || manifest.host_api_major !== 1) fail("invalid-plugin-manifest");
  if (typeof manifest.plugin_id !== "string" || manifest.plugin_id !== expectedId || !IDENTIFIER.test(manifest.plugin_id)) fail("invalid-plugin-manifest");
  if (typeof manifest.publisher_id !== "string" || !IDENTIFIER.test(manifest.publisher_id)) fail("invalid-plugin-manifest");
  if (typeof manifest.version !== "string" || !PLUGIN_VERSION.test(manifest.version)) fail("invalid-plugin-manifest");
  if (!isObject(manifest.metadata)) fail("invalid-plugin-manifest");
  validateLocalized(manifest.metadata.name, 128);
  validateLocalized(manifest.metadata.description, 2048);
  if (typeof manifest.metadata.license !== "string" || !manifest.metadata.license.trim()) fail("invalid-plugin-manifest");
  if (!isObject(manifest.metadata.icon) || manifest.metadata.icon.kind !== "svg" || typeof manifest.metadata.icon.path !== "string") fail("invalid-plugin-manifest");
  validateSafePath(manifest.metadata.icon.path);
  if (!isObject(manifest.runtime) || typeof manifest.runtime.kind !== "string" || typeof manifest.runtime.world !== "string" || typeof manifest.runtime.entry !== "string") fail("invalid-plugin-manifest");
  validateSafePath(manifest.config_schema);
  const schemas = new Set([manifest.config_schema]);
  if (!Array.isArray(manifest.provides) || !manifest.provides.length) fail("invalid-plugin-manifest");
  const capabilities = [];
  for (const provides of manifest.provides) {
    if (!isObject(provides) || typeof provides.id !== "string" || typeof provides.input_schema !== "string" || typeof provides.output_schema !== "string" || typeof provides.feature_id !== "string") fail("invalid-plugin-manifest");
    validateSafePath(provides.input_schema);
    validateSafePath(provides.output_schema);
    schemas.add(provides.input_schema);
    schemas.add(provides.output_schema);
    capabilities.push(provides.id);
  }
  if (!Array.isArray(manifest.features) || !manifest.features.length) fail("invalid-plugin-manifest");
  const features = [];
  for (const feature of manifest.features) {
    if (!isObject(feature) || typeof feature.id !== "string" || !isObject(feature.commercial)) fail("invalid-plugin-manifest");
    features.push(feature.id);
  }
  if (new Set(features).size !== features.length) fail("invalid-plugin-manifest");
  if (!Array.isArray(manifest.permissions) || !Array.isArray(manifest.contributions) || !Array.isArray(manifest.data_definitions)) fail("invalid-plugin-manifest");
  if (!Array.isArray(manifest.requires) || !Array.isArray(manifest.optional) || !Array.isArray(manifest.scopes)) fail("invalid-plugin-manifest");
  if (!isObject(manifest.resources)) fail("invalid-plugin-manifest");
  return {
    capabilities,
    features,
    schemas,
    publisherId: manifest.publisher_id,
    version: manifest.version,
    license: manifest.metadata.license,
    name: manifest.metadata.name,
    description: manifest.metadata.description,
  };
}

function tagVersion(tag) {
  const match = SEMVER_TAG.exec(tag);
  return match ? match[1].split(".").map(Number) : null;
}

function compareSemverDesc(a, b) {
  for (let i = 0; i < 3; i++) if (a.version[i] !== b.version[i]) return b.version[i] - a.version[i];
  return a.tag.localeCompare(b.tag);
}

function comparePluginVersions(a, b) {
  const parse = value => {
    const match = /^(\d+)\.(\d+)\.(\d+)/.exec(value);
    return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : [0, 0, 0];
  };
  const left = parse(a), right = parse(b);
  for (let i = 0; i < 3; i++) if (left[i] !== right[i]) return right[i] - left[i];
  return b.localeCompare(a);
}

function validateTree(tree) {
  if (!isObject(tree) || !Array.isArray(tree.tree) || tree.truncated !== false || tree.tree.length > 50_000) fail("invalid-tree");
  const entries = new Map();
  for (const raw of tree.tree) {
    if (!isObject(raw) || typeof raw.path !== "string" || !raw.path || typeof raw.sha !== "string" || !raw.sha || typeof raw.type !== "string" || typeof raw.mode !== "string") fail("invalid-tree-entry");
    if (/[\\\u0000-\u001f\u007f]/.test(raw.path) || raw.path.split("/").some(part => !part || part === "." || part === "..") || entries.has(raw.path)) fail("invalid-tree-entry");
    if (raw.mode === "120000" || raw.type === "commit") fail("unsupported-tree-entry");
    const valid = (raw.type === "tree" && raw.mode === "040000") || (raw.type === "blob" && (raw.mode === "100644" || raw.mode === "100755"));
    if (!valid) fail("invalid-tree-entry");
    entries.set(raw.path, { path: raw.path, sha: raw.sha, type: raw.type, mode: raw.mode, size: Number.isInteger(raw.size) && raw.size >= 0 ? raw.size : undefined });
  }
  return entries;
}

function directoryExists(entries, path) {
  const parts = path.split("/");
  return parts.every((_, index) => {
    const entry = entries.get(parts.slice(0, index + 1).join("/"));
    return entry?.type === "tree";
  });
}

function pluginEntries(entries, path) {
  const prefix = `${path}/`;
  return [...entries.values()].filter(entry => entry.path.startsWith(prefix));
}

const decoder = new TextDecoder("utf-8", { fatal: true });

export function createGitHubRequest(fetchImpl = fetch, token = process.env.GITHUB_TOKEN) {
  return async (url, options = {}) => {
    const headers = {
      Accept: options.binary ? "application/vnd.github.raw+json" : "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "landrive-community-catalog",
    };
    if (token) headers.Authorization = `Bearer ${token}`;
    const response = await fetchImpl(url, { headers, redirect: "error", credentials: "omit" });
    if (response.status === 403 || response.status === 429) fail("rate-limited");
    if (!response.ok) fail(`http-${response.status}`);
    if (options.binary) return Buffer.from(await response.arrayBuffer());
    return response.json();
  };
}

const encodeRepo = fullName => fullName.split("/").map(encodeURIComponent).join("/");

async function scanRepository(repo, request, existing) {
  const fullName = repo.full_name;
  if (!Number.isInteger(repo.id) || !Number.isInteger(repo.owner?.id)) fail("invalid-repository-metadata");
  const base = `https://api.github.com/repos/${encodeRepo(fullName)}`;
  if (repo.archived) return { rejected: [{ category: "archived" }] };
  const tags = await request(`${base}/tags?per_page=100`);
  if (!Array.isArray(tags)) fail("invalid-tags");
  const releases = tags
    .filter(tag => typeof tag?.name === "string" && tagVersion(tag.name))
    .map(tag => ({ tag: tag.name, version: tagVersion(tag.name) }))
    .sort(compareSemverDesc);
  if (!releases.length) return { rejected: [{ category: "missing-release-tag" }] };
  const latestTag = releases[0].tag;
  const commitResponse = await request(`${base}/commits/${encodeURIComponent(latestTag)}`);
  const commit = commitResponse?.sha;
  if (typeof commit !== "string" || !SHA.test(commit)) fail("invalid-commit");
  const treeResponse = await request(`${base}/git/trees/${commit}?recursive=1`);
  const entries = validateTree(treeResponse);
  const indexEntry = entries.get("landrive.repository.json");
  if (!indexEntry || indexEntry.type !== "blob") return { rejected: [{ category: "missing-repository-index" }] };
  if (indexEntry.size !== undefined && indexEntry.size > 128 * 1024) fail("file-too-large");
  const blobCache = new Map();
  const blob = async (sha, limit) => {
    if (blobCache.has(sha)) {
      const cached = blobCache.get(sha);
      if (cached.length > limit) fail("file-too-large");
      return cached;
    }
    const bytes = await request(`${base}/git/blobs/${sha}`, { binary: true });
    if (!Buffer.isBuffer(bytes) || bytes.length > limit) fail("file-too-large");
    blobCache.set(sha, bytes);
    return bytes;
  };
  const text = async (entry, limit) => {
    if (!entry || entry.type !== "blob") fail("missing-file");
    if (entry.size !== undefined && entry.size > limit) fail("file-too-large");
    try { return decoder.decode(await blob(entry.sha, limit)); }
    catch (error) { throw error instanceof CatalogError ? error : fail("invalid-utf8"); }
  };
  const index = parseStrictJson(await text(indexEntry, 128 * 1024), 128 * 1024);
  const indexedPlugins = validateRepositoryIndex(index);
  const plugins = [];
  for (const item of indexedPlugins) {
    if (!directoryExists(entries, item.path)) return { rejected: [{ category: "invalid-plugin-directory", path: item.path }] };
    const files = pluginEntries(entries, item.path);
    if (files.some(file => file.type !== "blob" && file.type !== "tree")) fail("invalid-plugin-directory");
    const blobsInPlugin = files.filter(file => file.type === "blob");
    const manifestEntry = entries.get(`${item.path}/landrive.plugin.json`);
    const manifest = parseStrictJson(await text(manifestEntry, 64 * 1024), 64 * 1024);
    const info = validateManifest(manifest, item.plugin_id);
    for (const doc of ["README.md", "BUILD.md", "LICENSE"]) {
      const entry = entries.get(`${item.path}/${doc}`);
      if (!entry || entry.type !== "blob") fail("missing-document");
      await text(entry, 64 * 1024);
    }
    for (const schema of info.schemas) {
      const entry = entries.get(`${item.path}/${schema}`);
      if (!entry || entry.type !== "blob") fail("missing-schema");
      parseStrictJson(await text(entry, 64 * 1024), 64 * 1024);
    }
    const iconEntry = entries.get(`${item.path}/${manifest.metadata.icon.path}`);
    const icon = await text(iconEntry, 32 * 1024);
    if (!/<svg[\s>]/i.test(icon) || /<script[\s>]/i.test(icon) || /javascript:/i.test(icon)) fail("invalid-icon");
    if (blobsInPlugin.length > MAX_FILES) fail("too-many-files");
    let total = 0;
    const contents = [];
    for (const file of blobsInPlugin.sort((a, b) => a.path.localeCompare(b.path))) {
      if (file.size !== undefined && file.size > MAX_BLOB_BYTES) fail("file-too-large");
      const bytes = await blob(file.sha, MAX_BLOB_BYTES);
      total += bytes.length;
      if (total > MAX_PLUGIN_BYTES) fail("plugin-too-large");
      contents.push({ path: file.path.slice(item.path.length + 1), bytes });
    }
    const hash = createHash("sha256");
    for (const file of contents) {
      hash.update(file.path, "utf8");
      hash.update("\0");
      hash.update(String(file.bytes.length), "utf8");
      hash.update("\0");
      hash.update(file.bytes);
      hash.update("\0");
    }
    const contentHash = hash.digest("hex");
    const identity = existing.identities[item.plugin_id];
    if (identity && (identity.repoId !== repo.id || identity.ownerId !== repo.owner?.id || identity.repository.toLowerCase() !== fullName.toLowerCase())) {
      return { rejected: [{ category: "identity-mismatch", plugin_id: item.plugin_id }] };
    }
    const releaseKey = `${item.plugin_id}@${info.version}`;
    const locked = existing.releases[releaseKey];
    if (locked && (locked.commit !== commit || locked.contentHash !== contentHash || locked.repoId !== repo.id)) {
      return { rejected: [{ category: "release-lock-mismatch", plugin_id: item.plugin_id, version: info.version }] };
    }
    plugins.push({
      plugin_id: item.plugin_id,
      publisher_id: info.publisherId,
      owner_id: repo.owner?.id,
      repository_id: repo.id,
      groups: item.groups,
      path: item.path,
      description: info.description.en ?? Object.values(info.description)[0],
      version: info.version,
      tag: latestTag,
      commit,
      contentHash,
      name: info.name,
      license: info.license,
      capabilities: info.capabilities,
      features: info.features,
    });
  }
  return { plugins, index };
}

/** Pure aggregation step. Existing append-only records are read and preserved. */
export async function buildCommunityCatalog({ request, existing = {}, now = new Date().toISOString(), repositories } = {}) {
  if (typeof request !== "function") throw new Error("request function required");
  const identities = { ...(existing.identities ?? {}) };
  const releases = { ...(existing.releases ?? {}) };
  const killList = existing.killList ?? { version: 1, generatedAt: now, plugins: [] };
  if (!Array.isArray(killList.plugins)) fail("invalid-kill-list");
  const killed = new Set(killList.plugins.map(item => typeof item === "string" ? item : item?.id).filter(Boolean));
  let repos = repositories;
  if (!repos) {
    const discovered = [];
    for (let page = 1; page <= MAX_PAGES; page++) {
      const response = await request(`https://api.github.com/search/repositories?q=${TOPIC_QUERY}&per_page=100&page=${page}`);
      if (!isObject(response) || !Array.isArray(response.items)) fail("invalid-search");
      discovered.push(...response.items);
      if (response.items.length < 100) break;
    }
    repos = discovered;
  }
  repos = [...repos]
    .filter(repo => isObject(repo) && typeof repo.full_name === "string" && /\//.test(repo.full_name))
    .sort((a, b) => a.full_name.toLowerCase().localeCompare(b.full_name.toLowerCase()));
  const previousCatalog = existing.catalog ?? { plugins: [] };
  const previousEntries = new Map((previousCatalog.plugins ?? []).map(entry => [entry.id, entry]));
  const listedPlugins = [];
  const statusRepos = {};
  const directoryPlugins = [];
  for (const repo of repos) {
    const fullName = repo.full_name;
    const pendingIdentities = [];
    const pendingReleases = [];
    try {
      const result = await scanRepository(repo, request, { identities, releases });
      if (result.rejected) {
        statusRepos[fullName] = { state: "rejected", reasons: result.rejected };
        continue;
      }
      const accepted = [];
      for (const plugin of result.plugins) {
        if (killed.has(plugin.plugin_id)) {
          statusRepos[fullName] = { state: "delisted", reasons: [{ category: "kill-listed", plugin_id: plugin.plugin_id }] };
          continue;
        }
        const priorEntry = previousEntries.get(plugin.plugin_id);
        const releaseRecord = {
          version: plugin.version,
          ref: `refs/tags/${plugin.tag}`,
          commit: plugin.commit,
          path: plugin.path,
          content_hash: plugin.contentHash,
          publisher_id: plugin.publisher_id,
          name: plugin.name,
          license: plugin.license,
          capabilities: plugin.capabilities,
          features: plugin.features,
        };
        const priorReleases = (priorEntry?.releases ?? []).filter(item => item.version !== releaseRecord.version);
        const allReleases = [releaseRecord, ...priorReleases].sort((a, b) => comparePluginVersions(a.version, b.version));
        listedPlugins.push({
          id: plugin.plugin_id,
          publisher_id: plugin.publisher_id,
          ownerId: plugin.owner_id,
          source: {
            kind: "github",
            url: `https://github.com/${fullName}`,
            repository: fullName,
            repositoryId: plugin.repository_id,
            ref: `refs/tags/${plugin.tag}`,
            commit: plugin.commit,
            path: plugin.path,
          },
          description: plugin.description,
          categories: plugin.groups,
          releases: allReleases,
        });
        pendingIdentities.push([plugin.plugin_id, identities[plugin.plugin_id] ?? {
          repoId: plugin.repository_id,
          ownerId: plugin.owner_id,
          repository: fullName,
          firstSeen: now,
        }]);
        pendingReleases.push([`${plugin.plugin_id}@${plugin.version}`, releases[`${plugin.plugin_id}@${plugin.version}`] ?? {
          commit: plugin.commit,
          contentHash: plugin.contentHash,
          repoId: plugin.repository_id,
          firstSeen: now,
        }]);
        directoryPlugins.push({ id: plugin.plugin_id, stars: Number.isInteger(repo.stargazers_count) ? repo.stargazers_count : 0, stats: null });
        accepted.push(plugin.plugin_id);
      }
      if (!accepted.length) {
        statusRepos[fullName] = statusRepos[fullName] ?? { state: "rejected", reasons: [{ category: "no-listable-plugins" }] };
      } else {
        const newest = result.plugins[0];
        statusRepos[fullName] = { state: "listed", ref: `refs/tags/${newest.tag}`, plugins: accepted.sort() };
        // Commit append-only records only after every plugin in this repository passed checks.
        for (const [id, identity] of pendingIdentities) identities[id] = identity;
        for (const [key, lock] of pendingReleases) releases[key] = lock;
      }
    } catch (error) {
      const category = error instanceof CatalogError ? error.code : "scan-error";
      statusRepos[fullName] = { state: "rejected", reasons: [{ category }] };
    }
  }
  const sortedIdentities = Object.fromEntries(Object.entries(identities).sort(([a], [b]) => a.localeCompare(b)));
  const sortedReleases = Object.fromEntries(Object.entries(releases).sort(([a], [b]) => a.localeCompare(b)));
  const sortedStatus = Object.fromEntries(Object.entries(statusRepos).sort(([a], [b]) => a.localeCompare(b)));
  return {
    catalog: {
      catalog_version: CATALOG_VERSION,
      name: "LanDrive Community Plugins",
      repository_id: REPOSITORY_ID,
      plugins: listedPlugins.sort((a, b) => a.id.localeCompare(b.id)),
    },
    identities: sortedIdentities,
    releases: sortedReleases,
    status: { statusVersion: 1, repos: sortedStatus },
    killList,
    directory: { directoryVersion: 1, plugins: directoryPlugins.sort((a, b) => a.id.localeCompare(b.id)) },
    generatedAt: now,
  };
}

/** Validate generated community catalog files as a consistent append-only snapshot. */
export function checkCommunityCatalog({ catalog, identities, releases, status, killList, directory }) {
  if (!isObject(catalog) || catalog.catalog_version !== CATALOG_VERSION || catalog.repository_id !== REPOSITORY_ID || !Array.isArray(catalog.plugins)) fail("invalid-catalog");
  if (!isObject(identities) || !isObject(releases)) fail("invalid-catalog");
  if (!isObject(status) || status.statusVersion !== 1 || !isObject(status.repos)) fail("invalid-status");
  if (!isObject(killList) || killList.version !== 1 || !Array.isArray(killList.plugins)) fail("invalid-kill-list");
  if (!isObject(directory) || directory.directoryVersion !== 1 || !Array.isArray(directory.plugins)) fail("invalid-directory");
  const killed = new Set(killList.plugins.map(item => typeof item === "string" ? item : item?.id));
  const ids = new Set();
  const listedByRepo = new Map();
  for (const entry of catalog.plugins) {
    if (!isObject(entry) || typeof entry.id !== "string" || !IDENTIFIER.test(entry.id) || ids.has(entry.id)) fail("invalid-catalog-entry");
    ids.add(entry.id);
    if (killed.has(entry.id)) fail("killed-plugin-listed");
    if (!isObject(entry.source) || entry.source.kind !== "github" || typeof entry.source.repository !== "string" || typeof entry.source.ref !== "string" || !SHA.test(entry.source.commit ?? "")) fail("invalid-source");
    if (!Array.isArray(entry.releases) || !entry.releases.length) fail("invalid-releases");
    const identity = identities[entry.id];
    if (!identity || identity.repository.toLowerCase() !== entry.source.repository.toLowerCase() || identity.repoId !== entry.source.repositoryId || identity.ownerId !== entry.ownerId) fail("identity-mismatch");
    for (const release of entry.releases) {
      if (typeof release.version !== "string" || !PLUGIN_VERSION.test(release.version) || !SHA.test(release.commit ?? "") || !/^[0-9a-f]{64}$/.test(release.content_hash ?? "")) fail("invalid-release");
      const lock = releases[`${entry.id}@${release.version}`];
      if (!lock || lock.commit !== release.commit || lock.contentHash !== release.content_hash || lock.repoId !== entry.source.repositoryId) fail("release-lock-mismatch");
    }
    const list = listedByRepo.get(entry.source.repository) ?? [];
    list.push(entry.id);
    listedByRepo.set(entry.source.repository, list);
  }
  for (const [repo, plugins] of listedByRepo) {
    const record = status.repos[repo];
    if (!record || record.state !== "listed" || [...record.plugins].sort().join(",") !== [...plugins].sort().join(",")) fail("status-mismatch");
  }
  const dirIds = directory.plugins.map(item => item?.id);
  if (dirIds.length !== ids.size || new Set(dirIds).size !== dirIds.length || dirIds.some(id => !ids.has(id))) fail("directory-mismatch");
  return { catalog_checked: true, plugins: ids.size, repositories: listedByRepo.size };
}
