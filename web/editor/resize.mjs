// Deterministic, alpha-aware resampling shared by preview and edit replay.
export function resizeFrame(frame, width, height) {
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    width > 32768 ||
    height > 32768 ||
    width * height > 32000000
  )
    throw new Error("Choose dimensions up to 32 megapixels.");
  if (width === frame.width && height === frame.height)
    return { ...frame, boxes: (frame.boxes || []).map((box) => ({ ...box })) };
  const data = new Uint8ClampedArray(width * height * 4);
  const sx = frame.width / width,
    sy = frame.height / height;
  for (let y = 0; y < height; y++) {
    const py = Math.max(0, Math.min(frame.height - 1, (y + 0.5) * sy - 0.5));
    const y0 = Math.floor(py),
      y1 = Math.min(frame.height - 1, y0 + 1),
      fy = py - y0;
    for (let x = 0; x < width; x++) {
      const px = Math.max(0, Math.min(frame.width - 1, (x + 0.5) * sx - 0.5));
      const x0 = Math.floor(px),
        x1 = Math.min(frame.width - 1, x0 + 1),
        fx = px - x0;
      const indexes = [
        (y0 * frame.width + x0) * 4,
        (y0 * frame.width + x1) * 4,
        (y1 * frame.width + x0) * 4,
        (y1 * frame.width + x1) * 4,
      ];
      const weights = [
        (1 - fx) * (1 - fy),
        fx * (1 - fy),
        (1 - fx) * fy,
        fx * fy,
      ];
      let alpha = 0,
        red = 0,
        green = 0,
        blue = 0;
      for (let k = 0; k < 4; k++) {
        const i = indexes[k],
          weight = weights[k] * frame.data[i + 3];
        alpha += weight;
        red += frame.data[i] * weight;
        green += frame.data[i + 1] * weight;
        blue += frame.data[i + 2] * weight;
      }
      const out = (y * width + x) * 4;
      if (alpha) {
        data[out] = red / alpha;
        data[out + 1] = green / alpha;
        data[out + 2] = blue / alpha;
      }
      data[out + 3] = alpha;
    }
  }
  const fx = width / frame.width,
    fy = height / frame.height;
  // Cover the resampling footprint too, so hidden source pixels cannot bleed out.
  const boxes = (frame.boxes || []).map((box) => {
    const x = Math.max(
      0,
      Math.min(
        Math.floor(box.x * fx),
        Math.floor((box.x - 0.5) * fx - 0.5) + 1,
      ),
    );
    const y = Math.max(
      0,
      Math.min(
        Math.floor(box.y * fy),
        Math.floor((box.y - 0.5) * fy - 0.5) + 1,
      ),
    );
    const right = Math.min(
      width,
      Math.max(
        Math.ceil((box.x + box.w) * fx),
        Math.ceil((box.x + box.w + 0.5) * fx - 0.5),
      ),
    );
    const bottom = Math.min(
      height,
      Math.max(
        Math.ceil((box.y + box.h) * fy),
        Math.ceil((box.y + box.h + 0.5) * fy - 0.5),
      ),
    );
    return { ...box, x, y, w: right - x, h: bottom - y };
  });
  return { width, height, data, boxes };
}
