import { drawCutSeam } from "./cut-seam.mjs";
import { texturePixels, paintTape } from "./texture.mjs";
import { resizeFrame } from "./resize.mjs";
// Shared by the website and the bundled Android editor. No platform or DOM APIs.
export const PROJECT_VERSION = 1;
export function opaqueColor(value) {
  if (typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value))
    return parseInt(value.slice(1), 16) | 0xff000000 | 0;
  if (Number.isInteger(value)) return value | 0xff000000 | 0;
  throw new Error("Invalid redaction color");
}
export const cssColor = (value) =>
  "#" + (opaqueColor(value) >>> 0).toString(16).slice(2).padStart(6, "0");
const cloneOps = (ops) => ops.map((op) => op.slice());
function ranges(size, edits) {
  let result = [[0, size]];
  for (const [start, end, keep] of edits) {
    const next = [];
    let at = 0;
    for (const [left, right] of result) {
      const length = right - left;
      const before = Math.max(0, Math.min(length, start - at));
      const after = Math.max(0, Math.min(length, end - at));
      if (keep) {
        if (after > before) next.push([left + before, left + after]);
      } else {
        if (before) next.push([left, left + before]);
        if (after < length) next.push([left + after, right]);
      }
      at += length;
    }
    result = next;
  }
  return result;
}
function clip(box, x, y, width, height) {
  const right = Math.min(box.x + box.w, x + width) - x;
  const bottom = Math.min(box.y + box.h, y + height) - y;
  box.x = Math.max(box.x, x) - x;
  box.y = Math.max(box.y, y) - y;
  box.w = right - box.x;
  box.h = bottom - box.y;
}
function materialize(source, width, height, horizontal, vertical) {
  let data = source.data;
  if (horizontal.length || vertical.length) {
    data = new Uint8ClampedArray(width * height * 4);
    const rows = ranges(source.height, horizontal),
      columns = ranges(source.width, vertical);
    let y = 0;
    for (const [top, bottom] of rows)
      for (let sy = top; sy < bottom; sy++, y++) {
        let x = 0;
        for (const [left, right] of columns) {
          const start = (sy * source.width + left) * 4;
          data.set(
            source.data.subarray(start, start + (right - left) * 4),
            (y * width + x) * 4,
          );
          x += right - left;
        }
      }
  }
  return { width, height, data };
}
function validateSource(source) {
  if (
    !source ||
    !Number.isSafeInteger(source.width) ||
    !Number.isSafeInteger(source.height) ||
    source.width < 1 ||
    source.height < 1 ||
    !(source.data instanceof Uint8ClampedArray) ||
    source.data.length !== source.width * source.height * 4
  ) throw new Error("Invalid source image");
}
export function replay(source, edits) {
  validateSource(source);
  let base = source;
  let width = source.width,
    height = source.height,
    boxes = [];
  const horizontal = [],
    vertical = [];
  for (let index = 0; index < edits.length; index++) {
    const op = edits[index];
    if (!Array.isArray(op) || op.length < 2 || !op.every(Number.isSafeInteger))
      throw new Error("Invalid edit record");
    const type = op.length > 2 ? op[2] : 0;
    if (type === 6) {
      if (op.length !== 3) throw new Error("Invalid resize");
      const next = resizeFrame(
        { ...materialize(base, width, height, horizontal, vertical), boxes },
        op[0],
        op[1],
      );
      base = next;
      width = next.width;
      height = next.height;
      boxes = next.boxes;
      horizontal.length = 0;
      vertical.length = 0;
    } else if (type === 3 || type === 4) {
      if (op.length !== 5 && op.length !== 7 && op.length !== 8 && op.length !== 9)
        throw new Error("Invalid redaction");
      const box = {
        x: op[0],
        y: op[3],
        w: op[1] - op[0],
        h: op[4] - op[3],
        color: cssColor(op.length >= 7 ? op[5] : 0xff000000),
        id: op.length >= 7 ? op[6] : index + 1,
      };
      if (
        box.x < 0 ||
        box.y < 0 ||
        box.w < 1 ||
        box.h < 1 ||
        box.x + box.w > width ||
        box.y + box.h > height ||
        box.id < 1
      )
        throw new Error("Redaction outside image");
      if (op.length >= 8) {
        if (op[7] < 1 || op[7] > 9) throw new Error("Invalid texture");
        box.texture = op[7];
        if (op.length === 9) {
          if (!Number.isInteger(op[8]) || op[8] < 1 || op[8] > 2147483647) throw new Error("Invalid texture seed");
          box.textureSeed = op[8];
        }
      }
      const existing = boxes.findIndex((item) => item.id === box.id);
      if (type === 4) {
        if (existing < 0) throw new Error("Missing redaction");
        boxes[existing] = box;
      } else {
        if (existing >= 0) throw new Error("Duplicate redaction");
        boxes.push(box);
      }
    } else if (type === 5) {
      const existing = boxes.findIndex((box) => box.id === op[0]);
      if (op.length !== 3 || existing < 0) throw new Error("Missing redaction");
      boxes.splice(existing, 1);
    } else if (type === 2) {
      const x = op[0],
        y = op[3],
        w = op[1] - x,
        h = op[4] - y;
      if (
        op.length !== 5 ||
        x < 0 ||
        y < 0 ||
        w < 1 ||
        h < 1 ||
        x + w > width ||
        y + h > height
      )
        throw new Error("Invalid crop");
      horizontal.push([y, y + h, true]);
      vertical.push([x, x + w, true]);
      boxes.forEach((box) => clip(box, x, y, w, h));
      width = w;
      height = h;
    } else if (type === 0 || type === 1 || type === 7) {
      const [start, end] = op,
        styled = type === 7,
        isVertical = styled ? op[3] === 1 : type === 1,
        keep = !styled && op.length > 3 && op[3] === 1,
        extent = isVertical ? width : height;
      if (
        (styled ? ![5,6].includes(op.length) || (op.length === 6 && (op[5] < 0 || op[5] > 0xffffff)) || ![0,1].includes(op[3]) || ![1,2,3].includes(op[4]) : op.length > 4) ||
        start < 0 ||
        end <= start ||
        end > extent ||
        (!keep && end - start >= extent)
      )
        throw new Error("Invalid cut");
      (isVertical ? vertical : horizontal).push([start, end, keep]);
      for (const box of boxes) {
        if (keep)
          clip(
            box,
            isVertical ? start : 0,
            isVertical ? 0 : start,
            isVertical ? end - start : width,
            isVertical ? height : end - start,
          );
        else {
          const map = (p) => p - Math.max(0, Math.min(end - start, p - start));
          if (isVertical) {
            const right = map(box.x + box.w);
            box.x = map(box.x);
            box.w = right - box.x;
          } else {
            const bottom = map(box.y + box.h);
            box.y = map(box.y);
            box.h = bottom - box.y;
          }
        }
      }
      if (isVertical) width = keep ? end - start : width - (end - start);
      else height = keep ? end - start : height - (end - start);
      if (styled) {
        base = drawCutSeam(materialize(base,width,height,horizontal,vertical),start,isVertical,op[4],index+1,op.length === 6 ? cssColor(op[5]) : undefined);
        horizontal.length = 0;
        vertical.length = 0;
      }
    } else throw new Error("Unknown edit type");
    boxes = boxes.filter((box) => box.w > 0 && box.h > 0);
  }
  const { data } = materialize(base, width, height, horizontal, vertical);
  return { width, height, data, boxes };
}
export function flatten(frame) {
  const data = new Uint8ClampedArray(frame.data);
  for (const box of frame.boxes) {
    if (box.texture === 8) {
      paintTape(data,frame.width,frame.height,box);
      continue;
    }
    if (box.texture) {
      const pixels = texturePixels(box.color, box.texture, box.w, box.h, box.textureSeed ?? box.id);
      for (let y = 0; y < pixels.height; y++) for (let x = 0; x < pixels.width; x++) {
        const dx = box.x + x - pixels.pad, dy = box.y + y - pixels.pad;
        if (dx < 0 || dy < 0 || dx >= frame.width || dy >= frame.height) continue;
        const src = (y * pixels.width + x) * 4, dst = (dy * frame.width + dx) * 4;
        const alpha = pixels.data[src+3] / 255;
        if (!alpha) continue;
        const destinationAlpha = data[dst+3] / 255, combinedAlpha = alpha + destinationAlpha * (1-alpha);
        for (let c = 0; c < 3; c++) data[dst+c] = Math.round((pixels.data[src+c]*alpha + data[dst+c]*destinationAlpha*(1-alpha)) / combinedAlpha);
        data[dst+3] = Math.round(combinedAlpha * 255);
      }
      continue;
    }
    const color = opaqueColor(box.color),
      red = (color >>> 16) & 255,
      green = (color >>> 8) & 255,
      blue = color & 255;
    for (let y = box.y; y < box.y + box.h; y++)
      for (let x = box.x; x < box.x + box.w; x++) {
        const i = (y * frame.width + x) * 4;
        data[i] = red;
        data[i + 1] = green;
        data[i + 2] = blue;
        data[i + 3] = 255;
      }
  }
  return { width: frame.width, height: frame.height, data };
}
// Project owns the imported pixels and all committed history. Frame metadata and
// boxes are immutable; frame.data is a borrowed read-only buffer for rendering and
// workers. Use copyFrame() when a consumer needs pixels it can mutate or transfer.
const CUT_STYLE_CODES = Object.freeze({ clean: 0, "paper-tear": 1, zigzag: 2, stitch: 3 });
const readonlyFrame = (frame) => Object.freeze({
  ...frame,
  boxes: Object.freeze(frame.boxes.map((box) => Object.freeze({ ...box }))),
});
export class Project {
  #source;
  #edits;
  #redoEdits;
  #frame;
  #revision = 0;

  constructor(source, edits = [], redo = [], { sourceOwnership = "copy" } = {}) {
    // Default callers retain their input. The import shell may explicitly transfer
    // a fresh ImageData buffer instead; it must then stop using/mutating that buffer.
    if (!["copy", "transfer"].includes(sourceOwnership)) throw new Error("Invalid source ownership");
    validateSource(source);
    const owned = {
      width: source.width, height: source.height,
      data: sourceOwnership === "transfer" ? source.data : new Uint8ClampedArray(source.data),
    };
    const history = cloneOps(edits);
    this.#frame = readonlyFrame(replay(owned, history));
    this.#source = owned;
    this.#edits = history;
    this.#redoEdits = cloneOps(redo);
  }
  get frame() { return this.#frame; }
  get editCount() { return this.#edits.length; }
  get canUndo() { return this.#edits.length > 0; }
  get canRedo() { return this.#redoEdits.length > 0; }
  get revision() { return this.#revision; }
  get nextBoxId() { return this.#edits.length + 1; }

  copyFrame() {
    return {
      width: this.#frame.width,
      height: this.#frame.height,
      data: new Uint8ClampedArray(this.#frame.data),
      boxes: this.#frame.boxes.map((box) => ({ ...box })),
    };
  }
  #commit(op) {
    const edits = [...this.#edits, op],
      frame = readonlyFrame(replay(this.#source, edits));
    this.#edits = edits;
    this.#redoEdits = [];
    this.#frame = frame;
    this.#revision++;
  }
  cut({ start, end, direction, style = "clean", color }) {
    if (!["horizontal", "vertical"].includes(direction)) throw new Error("Invalid cut direction");
    if (!Object.hasOwn(CUT_STYLE_CODES, style)) throw new Error("Invalid cut style");
    const axis = direction === "vertical" ? 1 : 0;
    const styleCode = CUT_STYLE_CODES[style];
    const seamColor = color === undefined ? [] : [opaqueColor(color) & 0xffffff];
    this.#commit(styleCode ? [start, end, 7, axis, styleCode, ...seamColor] : [start, end, axis]);
  }
  crop({ left, top, right, bottom }) {
    this.#commit([left, right, 2, top, bottom]);
  }
  resize({ width, height }) {
    this.#commit([width, height, 6]);
  }
  undo() {
    if (!this.canUndo) return false;
    const edits = this.#edits.slice(0, -1),
      frame = readonlyFrame(replay(this.#source, edits));
    this.#redoEdits.push(this.#edits[this.#edits.length - 1]);
    this.#edits = edits;
    this.#frame = frame;
    this.#revision++;
    return true;
  }
  redo() {
    if (!this.canRedo) return false;
    const edits = [...this.#edits, this.#redoEdits[this.#redoEdits.length - 1]],
      frame = readonlyFrame(replay(this.#source, edits));
    this.#edits = edits;
    this.#redoEdits.pop();
    this.#frame = frame;
    this.#revision++;
    return true;
  }
  addBox(box) {
    const id = this.nextBoxId;
    this.#commit([
      box.x, box.x + box.w, 3, box.y, box.y + box.h,
      opaqueColor(box.color), id, ...(box.texture ? [box.texture, ...(box.textureSeed ? [box.textureSeed] : [])] : []),
    ]);
    return id;
  }
  updateBox(box) {
    this.#commit([
      box.x, box.x + box.w, 4, box.y, box.y + box.h,
      opaqueColor(box.color), box.id, ...(box.texture ? [box.texture, ...(box.textureSeed ? [box.textureSeed] : [])] : []),
    ]);
  }
  deleteBox(id) {
    this.#commit([id, 0, 5]);
  }
  serialize() {
    // Positional records are the version-1 persistence boundary, not commands.
    return {
      version: PROJECT_VERSION,
      edits: cloneOps(this.#edits),
      redo: cloneOps(this.#redoEdits),
    };
  }
}
