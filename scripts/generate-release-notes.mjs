import { readFile, writeFile } from 'node:fs/promises';
import { parseReleaseHistory } from './release-history.mjs';
const history = parseReleaseHistory(await readFile(new URL('../RELEASE_NOTES.md', import.meta.url), 'utf8'));
await writeFile(new URL('../web/release-notes-data.mjs', import.meta.url),
  '// Generated from RELEASE_NOTES.md. Do not edit directly.\nexport const releaseNotes = ' + JSON.stringify(history, null, 2) + ';\n');
