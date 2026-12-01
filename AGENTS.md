# Working in this repository

Read [docs/development.md](docs/development.md) before changing code for the source
map, environment setup, and testing instructions. Read its deployment section
before updating the website or preparing an explicitly authorized Android release.

- The editor source lives in `web/`; Android wraps the same editor. Gradle copies
  it into generated assets. Edit source files, not generated assets.
- `web/editor/` contains pixel operations, project history, resizing, and gestures.
  `web/platform/` contains platform adapters. The Android shell and native file
  handling live in `app/src/main/java/com/snip/`.
- Android disables browser DOM storage. Persistent settings must use the platform
  adapter and native preferences; the website uses browser storage.
- Use Node.js 22+ and Python 3. Install dependencies with `npm ci`; standard web
  checks are `npm test` and `npm run test:ux`.
- Android changes also need the Android checks in the development guide. Run native
  instrumentation only on a dedicated emulator because it replaces the test
  session and writes to its gallery.
- A Git push does not deploy the website. Website deployment includes the existing
  signed APK and does not build a new Android release.

# Mobile preview preference

The user reviews work on mobile. Do not use inline `visualize` as a deliverable
unless the user explicitly asks to retry it or confirms that it works again.
For interactive mockups, animation comparisons, and adjustable prototypes, provide
a normal browser-accessible preview with a clickable HTTPS URL and native page
controls. Prefer an existing private preview service for the project. Keep private
data and prototypes private; do not publish publicly to work around this limitation.
Verify previews with a phone-sized viewport and provide concise opening/reload
instructions. A local file path, screenshot, or raw visualization reference is not
a substitute for a working interactive mobile preview.

# Android release preference

Do not build, sign, publish, or distribute a new Android release unless the user
explicitly requests it. Website preview updates and Android source changes may
proceed without creating a release. Existing downloads may remain available.

# Release notes convention

`RELEASE_NOTES.md` is the single source of truth. Generated JavaScript is build
output; never maintain separate announcement wording there.

## Release-note impact check

Before committing, pushing, or releasing, assess the pending change or group of
changes from the end user's perspective. Consider their combined impact, not
just each individual edit.

- Propose notes for new capabilities, meaningful workflow or menu changes,
  noticeable behavior changes, or fixes that materially improve everyday use,
  reliability, saving, or recovery. Ask whether users would benefit from knowing
  what changed or how to use it.
- Keep internal refactors, build/test changes, documentation, and minor polish
  silent unless their combined effect is meaningful to users.
- For changes that warrant notes, proactively present concise, user-facing
  bullet drafts in chat before committing, pushing, or releasing. Describe the
  resulting benefit or behavior, without implementation details or inferred
  extras. Do not add drafts to `RELEASE_NOTES.md` yet.
- Wait for the user to approve, tweak, or reject the notes entirely. If they
  request tweaks, present revised wording and wait for approval. A general
  request to commit, push, or release does not approve draft wording or skip
  this review. An explicit instruction to skip notes, including “silent commit
  and push,” counts as rejecting notes for that batch.
- After approval, use only the approved wording and follow the release format
  and checks below. After rejection, leave `RELEASE_NOTES.md` unchanged and
  continue any already-authorized commit, push, or release silently. Approval
  or rejection of notes alone does not authorize those actions or an APK release.

## Wording and authorization

- “Release note?” means draft one concise user-facing bullet in chat only.
- Discuss and revise wording in chat. Approval of wording alone does not release anything.
- “Ship with that” approves the latest draft and authorizes adding it, completing relevant checks, then committing and pushing. It does not authorize an Android release unless explicitly requested.
- “Commit and push” (including “silent commit and push”) adds no new notes unless the user explicitly directs inclusion of approved wording. Preserve existing history and unread notes.
- Only use approved wording; never infer extra bullets. Routine changes stay silent.

Prepend each approved release as its own dated section, newest first:

```md
## November 30, 2026
<!-- release-id: 2026-11-30-01 -->

- Approved user-facing note.
```

Use a unique `YYYY-MM-DD-NN` ID newer than all existing IDs, with a two-digit
sequence for multiple releases that day. Never change released IDs or append
bullets to a released entry. Leave untagged history untagged; it is visible but
does not trigger the dot. Releases without notes leave the Markdown unchanged.
Run `npm run update-notes` after approved edits; website and Android asset builds
also generate the bundled data automatically. Verify the build and private phone
preview before shipping notes.

Show unread notes only from the running app's bundle. The hamburger and What’s
new dots remain until the user opens the history, which acknowledges bundled
notes locally. No automatic popup or manual Update button. Silent builds must
preserve earlier unread notes. Google Play update handling is deferred.
