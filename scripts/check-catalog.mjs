// Validates the generated community catalog files for internal consistency.
import { readFileSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { checkCommunityCatalog } from "./catalog.mjs";

const FILES = {
  catalog: "landrive-catalog.json",
  identities: "identities.json",
  releases: "releases.lock.json",
  status: "status.json",
  killList: "kill-list.json",
  directory: "directory.json",
};

export function checkDirectory(root) {
  const data = {};
  for (const [key, file] of Object.entries(FILES)) {
    data[key] = JSON.parse(readFileSync(path.join(root, file), "utf8"));
  }
  return checkCommunityCatalog(data);
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  try {
    console.log(JSON.stringify(checkDirectory(path.resolve(process.argv[2] ?? path.join(import.meta.dirname, "..")))));
  } catch (error) {
    console.error(`Catalog check failed: ${error instanceof Error ? error.message : "unexpected error"}`);
    process.exitCode = 1;
  }
}
