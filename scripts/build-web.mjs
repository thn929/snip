import "./generate-release-notes.mjs";
import "./generate-theme-startup.mjs";
import { readdir, readFile, writeFile, mkdir, rm, cp } from "node:fs/promises";
import { resolve, relative, join } from "node:path";
import { createHash } from "node:crypto";
const root = resolve(import.meta.dirname, ".."),
  source = join(root, "web");
const target = join(root, "app/build/generated/editorAssets/editor");
async function inventory(dir) {
  let result = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (["downloads", "brand"].includes(entry.name)) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) result.push(...(await inventory(path)));
    else result.push(path);
  }
  return result.sort();
}
await rm(target, { recursive: true, force: true });
await mkdir(target, { recursive: true });
const hashes = {};
for (const path of await inventory(source)) {
  const name = relative(source, path),
    dest = join(target, name);
  await mkdir(resolve(dest, ".."), { recursive: true });
  await cp(path, dest);
  hashes[name] = createHash("sha256")
    .update(await readFile(path))
    .digest("hex");
}
await writeFile(
  join(target, "build-manifest.json"),
  JSON.stringify({ version: 1, files: hashes }, null, 2),
);
console.log(
  `Bundled ${Object.keys(hashes).length} shared editor files for Android.`,
);
