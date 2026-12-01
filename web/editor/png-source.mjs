const signature = [137, 80, 78, 71, 13, 10, 26, 10];

// Callers still decode the image before adoption. Inspect bytes rather than MIME
// labels, and flatten animated PNGs so saved projects keep the captured frame.
export async function reusablePng(blob) {
  if (!blob || blob.size < 33) return null;
  const first = new Uint8Array(await blob.slice(0, 8).arrayBuffer());
  if (!signature.every((byte, index) => first[index] === byte)) return null;
  let offset = 8;
  while (offset + 12 <= blob.size) {
    const header = new DataView(await blob.slice(offset, offset + 8).arrayBuffer());
    const length = header.getUint32(0), type = header.getUint32(4);
    if (length > blob.size - offset - 12) return null;
    if (offset === 8 && (type !== 0x49484452 || length !== 13)) return null; // IHDR
    if (type === 0x6163544c) return null; // acTL precedes IDAT in animated PNGs.
    if (type === 0x49444154) // IDAT: decoder will validate the image itself.
      return blob.type === 'image/png' ? blob : new Blob([blob], { type: 'image/png' });
    if (type === 0x49454e44) return null; // IEND without image data.
    offset += length + 12;
  }
  return null;
}
