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

## Editable projects

Open Image uses the browser’s image upload picker, or the native Android Photo
Picker when available, and accepts images only. Projects contains Open, Save, Save As, and Close.
Projects → Open accepts `.snip` project files. Save stores the original image and
edit/undo history in one file; Save As chooses a new destination for future saves.
Export produces a finished PNG. On Android and browsers with file access, repeated saves
update the same project file, including after reopening it or restoring a session.
Other browsers download a copy. Close clears the automatically restored session.
Unsaved projects offer Save & close, Discard, or Cancel before closing or replacing them.

## Development

See the [development guide](docs/development.md) for source layout, setup, testing,
previews, and deployment. Coding agents should start with [AGENTS.md](AGENTS.md).
