export function parseReleaseHistory(markdown) {
  const ids = new Set();
  let previous = null;
  return markdown.split(/^## /m).slice(1).map(section => {
    const [date, ...lines] = section.trim().split('\n');
    const metadata = lines.filter(line => line.includes('release-id:'));
    const match = metadata[0]?.match(/^<!-- release-id: (\d{4}-\d{2}-\d{2}-\d{2}) -->$/);
    if (metadata.length > 1 || (metadata.length && !match)) throw new Error(`Invalid release ID under ${date}`);
    const id = match?.[1];
    const changes = lines.filter(line => line.startsWith('- ')).map(line => line.slice(2).trim()).filter(Boolean);
    if (id) {
      if (ids.has(id)) throw new Error(`Duplicate release ID: ${id}`);
      if (previous && id >= previous) throw new Error('Release IDs must be newest first');
      if (!changes.length) throw new Error(`Release ${id} needs a bullet`);
      ids.add(id);
      previous = id;
    }
    return { date, ...(id ? { id } : {}), changes };
  });
}
