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
