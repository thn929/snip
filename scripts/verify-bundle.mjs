// Fail release review if the APK differs from the website editor source.
import { readdir, readFile } from "node:fs/promises";
import { resolve, join, relative } from "node:path";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
const root = resolve(import.meta.dirname, "..");
const release = JSON.parse(await readFile(join(root, "release-assets/release.json"), "utf8"));
const apk = resolve(process.argv[2] || join(root, "release-assets", release.filename));
const manifest = JSON.parse(
  execFileSync("unzip", ["-p", apk, "assets/editor/build-manifest.json"], {
    encoding: "utf8",
  }),
);
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
async function inventory(dir) {
  const files = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (["downloads", "brand"].includes(entry.name)) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...(await inventory(path)));
    else files.push(path);
  }
  return files;
}
const source = join(root, "web"),
  files = await inventory(source);
if (files.length !== Object.keys(manifest.files).length)
  throw new Error("Bundled file inventory differs");
for (const path of files) {
  const name = relative(source, path),
    expected = hash(await readFile(path));
  const bundled = execFileSync("unzip", ["-p", apk, "assets/editor/" + name], {
    maxBuffer: 16 * 1024 * 1024,
  });
  if (manifest.files[name] !== expected || hash(bundled) !== expected)
    throw new Error("Editor differs: " + name);
}
console.log(
  `PASS: all ${files.length} website files match the signed APK byte for byte.`,
);
