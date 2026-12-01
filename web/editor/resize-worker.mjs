import { flatten } from './project.mjs';
import { resizeFrame } from './resize.mjs';
let frame, currentBytes;
async function encode(input) {
  const pixels = flatten(input);
  const canvas = new OffscreenCanvas(pixels.width, pixels.height);
  canvas.getContext('2d').putImageData(new ImageData(pixels.data, pixels.width, pixels.height), 0, 0);
  return (await canvas.convertToBlob({ type: 'image/png' })).size;
}
self.onmessage = async ({ data }) => {
  try {
    if (typeof OffscreenCanvas === 'undefined' || !OffscreenCanvas.prototype.convertToBlob) {
      self.postMessage({ id: data.id, unavailable: true }); return;
    }
    if (data.frame) { frame = data.frame; currentBytes = null; }
    if (currentBytes === null) currentBytes = await encode(frame);
    const bytes = data.width === frame.width && data.height === frame.height
      ? currentBytes : await encode(resizeFrame(frame, data.width, data.height));
    self.postMessage({ id: data.id, currentBytes, bytes });
  } catch (error) { self.postMessage({ id: data.id, error: error.message }); }
};
