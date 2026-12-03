import "./generate-release-notes.mjs";
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { resolve, join } from "node:path";
import { androidApkUrl } from "../web/config.mjs";

const root = resolve(import.meta.dirname, "..");
const target = join(root, "dist");
const release = JSON.parse(await readFile(join(root, "release-assets/release.json"), "utf8"));
if (androidApkUrl !== "./downloads/snip-latest.apk")
  throw new Error("The website download must match the approved release manifest.");
const { filename, versionCode, versionName } = release;
if (!Number.isInteger(versionCode) || versionCode < 1 || versionCode > 2100000000 ||
    typeof versionName !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(versionName) ||
    filename !== `snip-${versionName}.apk`)
  throw new Error("Invalid APK version in the approved release manifest.");
const apk = await readFile(join(root, "release-assets", release.filename));
if (createHash("sha256").update(apk).digest("hex") !== release.sha256)
  throw new Error("The APK checksum does not match the approved release.");

// Explicit production inventory: never upload brand studies or preview downloads.
const entries = [
  "index.html", "app.mjs", "release-notes.mjs", "release-notes-data.mjs", "tool-drawer.mjs", "config.mjs", "style.css", "palettes.mjs",
  "theme-palettes.json", "theme-startup.js", "assets", "editor", "platform", "vendor",
];
await rm(target, { recursive: true, force: true });
await mkdir(join(target, "downloads"), { recursive: true });
for (const entry of entries)
  await cp(join(root, "web", entry), join(target, entry), { recursive: true });
await cp(join(root, "deploy/_headers"), join(target, "_headers"));
await cp(join(root, "release-assets", release.filename), join(target, "downloads", release.filename));
await cp(join(root, "release-assets", release.filename), join(target, "downloads", "snip-latest.apk"));
await writeFile(join(target, "downloads", "android-update.json"), JSON.stringify({
  versionCode, versionName, apkPath: `/downloads/${filename}`,
}) + "\n");
console.log(`Built public editor and verified ${release.filename} in dist/.`);
