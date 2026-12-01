<p align="center">
  <img src="web/assets/snip-icon-light.svg" alt="snip logo" width="96">
</p>

# snip

<p align="center">
  <img src="docs/assets/snip-demo.webp" alt="Animated demonstration of cutting a strip out of a screenshot in snip" width="360">
</p>

I kept running into the same thing when screenshotting social media while on my phone: I just wanted a quick way to cut a chunk out of the middle of a screenshot and join the remaining parts together. 

[I’m not alone in wanting this](https://www.reddit.com/r/iphone/comments/cpoy2s/is_there_an_app_to_crop_out_the_middle_of_a/), and [this app already does it](https://play.google.com/store/apps/details?id=com.hiroshistudio.sscut). But it was a good enough excuse to vibecode my own.

I started by scratching an itch, then got happily carried away tinkering. Enjoy!

[Open snip](https://snip.tuan.fyi) · [Download the Android APK](https://snip.tuan.fyi/downloads/snip-latest.apk)

## Using it

Open an image or try the sample, then:

- **Cut** removes a horizontal or vertical strip and joins the remaining parts.
- **Crop** keeps a rectangle, with freeform and fixed-ratio options.
- **Redact** covers details with opaque, editable marks.
- **Resize** scales the image down before sharing.

Use two fingers to move around and pinch to zoom. Undo and Redo let you try things
out. Export saves or shares a PNG copy; your original stays untouched.

On Android, you can also share an image into snip or use **Edit with** when another
app offers it. Android 8+ and an up-to-date Android System WebView are required.
For the website, use a full browser rather than Instagram’s or Facebook’s built-in
browser.

The menu has Settings, What’s new, and About. About appears on first opening,
before the gesture hint. What’s new contains dates and bullets, with a dot for
bundled updates you haven’t read yet.

## Your images stay local

The website processes images on your device and saves the current session in
browser storage. There are no accounts, analytics, or image uploads. Browser
storage can be cleared or evicted, so export anything you want to keep.

The Android app bundles the editor and works offline, without Internet or storage
permissions. Images and sessions stay in private app storage. Export uses the
system file picker or share sheet.

Exported PNGs contain the resulting pixels, including opaque redactions, without
the editable source or undo history. Browser and Android sessions are separate.

## Working on it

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
sections and IDs described in [AGENTS.md](AGENTS.md), then run `npm run update-notes`.
Routine changes can stay silent; preserve existing history and unread updates.

## Editable projects

Open Image uses the browser’s image upload picker, or the native Android Photo
Picker when available, and accepts images only. Projects contains Open, Save, Save As, and Close.
Projects → Open accepts `.snip` project files. Save stores the original image and
edit/undo history in one file; Save As chooses a new destination for future saves.
Export produces a finished PNG. On Android and browsers with file access, repeated saves
update the same project file, including after reopening it or restoring a session.
Other browsers download a copy. Close clears the automatically restored session.
Unsaved projects offer Save & close, Discard, or Cancel before closing or replacing them.

Image loading reuses existing static PNG bytes on the web and the PNGs already
prepared by Android. Other formats and animated PNGs are normalized to a still
PNG. Editable projects retain the source image; Resize and Export still encode
when preparing output. Native PNG bytes use bounded chunks over the existing
local message port. The browser reads the bundled sample once from the same
origin for both decoding and storage. Images are never uploaded.
