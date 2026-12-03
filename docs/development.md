# Development guide

Project working rules, preview requirements, and release-note approval conventions
are in [AGENTS.md](../AGENTS.md). Read those before making changes.

## Source and setup

The editor lives in `web/`. Android wraps the same editor; Gradle copies it into
generated assets before building. Edit the source, not generated assets.

| Location | Contents |
| --- | --- |
| `web/app.mjs`, `web/index.html`, `web/style.css` | Editor UI |
| `web/editor/` | Pixel operations, project history, resizing, and gestures |
| `web/platform/` | Browser and Android storage, import, and export adapters |
| `app/src/main/java/com/snip/` | Android shell, native preferences, and file handling |
| `scripts/` | Preview, builds, signing, and bundle verification |

Android disables browser DOM storage. Persistent settings must go through the
platform adapter and native preferences. The website uses browser storage.

Use Node.js 22+ and Python 3. Android builds also need JDK 17, Android SDK platform
35, and build tools 35.0.0. Set `JAVA_HOME` and `ANDROID_HOME`, or set `sdk.dir` in
`local.properties` for the SDK.

```sh
npm ci
npm test
npm run test:ux
npm run preview
```

The preview serves `web/` at `http://127.0.0.1:8800`. For phone review, use a
private HTTPS preview and check the layout at phone size. Keep machine-specific
URLs and setup notes under ignored `.local/`; `.local/preview.json` can supply
`browserPreviewHosts` for the in-app browser simulation. Copy that configuration
alongside `scripts/serve-private.py` when using a separate preview runtime.

For Android checks:

```sh
./gradlew testDebugUnitTest lintDebug assembleDebug assembleDebugAndroidTest
```

Run native instrumentation only on a dedicated emulator: it replaces the test
session and writes a PNG to its gallery. Debug and test APKs need matching signatures.

```sh
adb install -r app/build/outputs/apk/debug/app-debug.apk
adb install -r app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk
adb shell am instrument -w com.snip.test/com.snip.EndToEndTest
adb shell am force-stop com.snip
adb shell am instrument -w -e restore true com.snip.test/com.snip.EndToEndTest
```

## Updating the website or APK

Website deployment uses Cloudflare Workers static assets at `snip.tuan.fyi`:

```sh
npm run build:site
npm run deploy
```

The site build includes the existing signed APK from `release-assets/` and verifies
its checksum. Deploying the website does not build Android. A Git push alone does
not deploy the website.

The site build generates `/downloads/android-update.json` from the archived
release manifest. Android checks it when the app comes to the foreground and
offers the versioned download when the published version code is newer.

Build, sign, or distribute a new Android release only when explicitly requested.
For an authorized release, bump `versionCode` and `versionName` in `app/build.gradle`,
then run with the JDK and SDK configured:

```sh
./gradlew testDebugUnitTest lintDebug assembleRelease
python3 scripts/package-release.py
npm run verify:android
npm run deploy
```

Signing uses the existing identity in `~/.local/share/snip/signing/`, outside Git.
The packaging script archives the APK and checksum in `release-assets/` and updates
`web/downloads/`. Commit the archive and manifest with the source. Refresh the
private preview’s download copies too. Verify the hosted APK against the archive.
Google Play publishing is separate.

`RELEASE_NOTES.md` supplies What’s new. Add only approved wording, using the dated
sections and IDs described in [AGENTS.md](../AGENTS.md), then run `npm run update-notes`.
Routine changes can stay silent; preserve existing history and unread updates.

## Image loading and project internals

Image loading reuses existing static PNG bytes on the web and the PNGs already
prepared by Android. Other formats and animated PNGs are normalized to a still
PNG. Editable projects retain the source image; Resize and Export still encode
when preparing output. Native PNG bytes use bounded chunks over the existing
local message port. The browser reads the bundled sample once from the same
origin for both decoding and storage. Images are never uploaded.
