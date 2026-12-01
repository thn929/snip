import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parseReleaseHistory } from '../scripts/release-history.mjs';

test('release history preserves approved wording and untagged historical entries', () => {
  const entries = parseReleaseHistory('# What’s new\n\n## November 30, 2026\n<!-- release-id: 2026-11-30-02 -->\n\n- Approved wording.\n\n## November 30, 2026\n<!-- release-id: 2026-11-30-01 -->\n\n- Earlier wording.\n\n## Earlier\n\n- Historical wording.');
  assert.deepEqual(entries.map(e => e.id), ['2026-11-30-02', '2026-11-30-01', undefined]);
  assert.deepEqual(entries[0].changes, ['Approved wording.']);
});
test('invalid, duplicate, empty and out of order release IDs are rejected', () => {
  for (const markdown of [
    '## Date\n<!-- release-id: bad -->\n- Note',
    '## Date\n<!-- release-id: 2026-11-30-01 -->',
    '## Date\n<!-- release-id: 2026-11-30-01 -->\n- Note\n## Date\n<!-- release-id: 2026-11-30-01 -->\n- Note',
    '## Date\n<!-- release-id: 2026-11-30-01 -->\n- Note\n## Date\n<!-- release-id: 2026-11-30-02 -->\n- Note',
  ]) assert.throws(() => parseReleaseHistory(markdown));
});
test('bundled notes match the Markdown source', async () => {
  const { releaseNotes } = await import('../web/release-notes-data.mjs');
  assert.deepEqual(releaseNotes, parseReleaseHistory(await readFile(new URL('../RELEASE_NOTES.md', import.meta.url), 'utf8')));
});
