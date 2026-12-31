// Scans public GitHub repositories tagged `landrive-plugin`, validates their latest vX.Y.Z
// release and rewrites the generated community catalog. Run with --write to update files.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { buildCommunityCatalog, createGitHubRequest } from "./catalog.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const FILES = {
  catalog: "landrive-catalog.json",
  identities: "identities.json",
  releases: "releases.lock.json",
  status: "status.json",
  killList: "kill-list.json",
  directory: "directory.json",
};

export function readExisting(root = ROOT) {
  const existing = {};
  for (const [key, file] of Object.entries(FILES)) {
    const full = path.join(root, file);
    if (existsSync(full)) existing[key] = JSON.parse(readFileSync(full, "utf8"));
  }
  return existing;
}

export function formatOutputs(result) {
  return {
    [FILES.catalog]: result.catalog,
    [FILES.identities]: result.identities,
    [FILES.releases]: result.releases,
    [FILES.status]: result.status,
    [FILES.killList]: result.killList,
    [FILES.directory]: result.directory,
  };
}

async function main() {
  const write = process.argv.includes("--write");
  const existing = readExisting(ROOT);
  const request = createGitHubRequest();
  const result = await buildCommunityCatalog({
    request,
    existing,
    now: new Date().toISOString(),
  });
  const outputs = formatOutputs(result);
  if (write) {
    for (const [file, data] of Object.entries(outputs)) {
      writeFileSync(path.join(ROOT, file), `${JSON.stringify(data, null, 2)}\n`, "utf8");
    }
  }
  console.log(JSON.stringify({
    written: write,
    plugins: result.catalog.plugins.length,
    repositories: Object.keys(result.status.repos).length,
    rejected: Object.values(result.status.repos).filter(repo => repo.state === "rejected").length,
    generated_at: result.generatedAt,
  }));
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  main().catch(error => {
    console.error(`Catalog update failed: ${error instanceof Error ? error.message : "unexpected error"}`);
    process.exitCode = 1;
  });
}
