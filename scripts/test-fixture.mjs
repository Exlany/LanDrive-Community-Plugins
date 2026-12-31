import { createHash } from "node:crypto";

const sha1 = text => createHash("sha1").update(text).digest("hex");
const sha256 = text => createHash("sha256").update(text).digest("hex");

export const INDEX = JSON.stringify({
  repository_version: 1,
  repository_id: "org.acme.plugins",
  name: { en: "Acme plugins" },
  description: { en: "Acme community plugins" },
  groups: [{ id: "text", name: { en: "Text" }, description: { en: "Text tools" } }],
  plugins: [{ plugin_id: "org.acme.notes", path: "plugins/notes", groups: ["text"] }],
});

export const MANIFEST = JSON.stringify({
  manifest_version: 1,
  plugin_id: "org.acme.notes",
  publisher_id: "org.acme",
  version: "1.2.0",
  metadata: {
    name: { en: "Notes", "zh-Hans": "笔记" },
    description: { en: "Notes plugin", "zh-Hans": "笔记插件" },
    authors: ["Acme"],
    license: "MIT",
    icon: { kind: "svg", path: "assets/icon.svg" },
  },
  host_api_major: 1,
  runtime: { kind: "wasm-component", world: "landrive:plugin/processor@1.0.0", entry: "component.wasm" },
  provides: [{
    id: "org.acme.notes.normalize@1",
    input_schema: "schemas/input.json",
    output_schema: "schemas/output.json",
    effect: "pure",
    feature_id: "normalize",
    error_codes: [],
  }],
  requires: [],
  optional: [],
  scopes: ["space"],
  permissions: [],
  resources: { memory_bytes: 1, fuel: 1, deadline_ms: 1, max_input_bytes: 1, max_output_bytes: 1, max_host_calls: 0, temporary_bytes: 0 },
  config_schema: "schemas/config.json",
  features: [{ id: "normalize", commercial: { kind: "free" }, display: { en: "Normalize" } }],
  contributions: [],
  data_definitions: [],
});

const FILES = {
  "landrive.plugin.json": MANIFEST,
  "README.md": "# Notes\n",
  "BUILD.md": "# Build\n",
  "LICENSE": "MIT\n",
  "assets/icon.svg": "<svg xmlns=\"http://www.w3.org/2000/svg\"></svg>\n",
  "schemas/config.json": "{\"type\":\"object\"}",
  "schemas/input.json": "{\"type\":\"object\"}",
  "schemas/output.json": "{\"type\":\"object\"}",
};

export function makeRepository(overrides = {}) {
  const blobs = new Map();
  const entries = [];
  const add = (path, content, kind = "blob") => {
    if (kind === "tree") {
      entries.push({ path, mode: "040000", type: "tree", sha: sha1(path) });
      return;
    }
    const sha = sha1(content);
    blobs.set(sha, Buffer.from(content));
    entries.push({ path, mode: "100644", type: "blob", sha, size: Buffer.byteLength(content) });
  };
  add("landrive.repository.json", overrides.index ?? INDEX);
  add("plugins", "", "tree");
  add("plugins/notes", "", "tree");
  for (const [name, content] of Object.entries({ ...FILES, ...(overrides.files ?? {}) })) add(`plugins/notes/${name}`, content);
  // Add directory tree entries for nested paths.
  const directories = new Set();
  for (const entry of entries) {
    if (entry.type !== "blob") continue;
    const parts = entry.path.split("/");
    for (let i = 1; i < parts.length; i++) directories.add(parts.slice(0, i).join("/"));
  }
  for (const dir of directories) {
    if (!entries.some(entry => entry.path === dir && entry.type === "tree")) add(dir, "", "tree");
  }
  return {
    blobs,
    entries: entries.sort((a, b) => a.path.localeCompare(b.path)),
    repo: {
      id: 4242,
      full_name: "acme/landrive-notes",
      owner: { id: 77 },
      stargazers_count: 9,
      archived: false,
    },
    tag: "v1.2.0",
    commit: "a".repeat(40),
  };
}

export function makeRequest(fixture) {
  const calls = [];
  const request = async (url, options = {}) => {
    calls.push({ url, options });
    const parsed = new URL(url);
    if (parsed.pathname === "/search/repositories") {
      return { items: [fixture.repo] };
    }
    const base = `/repos/${fixture.repo.full_name}`;
    if (parsed.pathname === `${base}/tags`) return (fixture.tags ?? ["v1.1.0", fixture.tag, "not-a-release"]).map(name => ({ name }));
    if (parsed.pathname.startsWith(`${base}/commits/`)) return { sha: fixture.commit };
    if (parsed.pathname === `${base}/git/trees/${fixture.commit}`) {
      return { sha: sha1("tree"), truncated: false, tree: fixture.entries };
    }
    if (parsed.pathname.startsWith(`${base}/git/blobs/`)) {
      const sha = parsed.pathname.split("/").pop();
      if (!fixture.blobs.has(sha)) throw Object.assign(new Error("not found"), { status: 404 });
      return fixture.blobs.get(sha);
    }
    throw new Error(`unexpected URL ${url}`);
  };
  request.calls = calls;
  return request;
}

export function expectedContentHash(fixture) {
  const hash = createHash("sha256");
  const files = fixture.entries
    .filter(entry => entry.type === "blob" && entry.path.startsWith("plugins/notes/"))
    .map(entry => ({ path: entry.path.slice("plugins/notes/".length), bytes: fixture.blobs.get(entry.sha) }))
    .sort((a, b) => a.path.localeCompare(b.path));
  for (const file of files) {
    hash.update(file.path, "utf8");
    hash.update("\0");
    hash.update(String(file.bytes.length), "utf8");
    hash.update("\0");
    hash.update(file.bytes);
    hash.update("\0");
  }
  return hash.digest("hex");
}

export { sha256 };
