import { reusablePng } from "./editor/png-source.mjs";
import { setupReleaseNotes } from "./release-notes.mjs";
import { createDocumentOperations } from "./editor/document-operations.mjs";
import { elasticScale, fitSpringProgress } from "./editor/elastic-zoom.mjs";
import { createToolDrawer } from "./tool-drawer.mjs";
import { createResizeEncoder } from "./editor/resize-encoding.mjs";
import { palettes } from "./palettes.mjs";
import { defaultExportName, pngName } from "./platform/export-name.mjs";
import { texturePreviewPixels, texturePadding, pixelSecondary } from "./editor/texture.mjs";
import iro from "./vendor/iro-5.5.2.mjs";
import { resizeFrame } from "./editor/resize.mjs";
import { edgeSnapTarget, releaseVelocity } from "./editor/edge-snap.mjs";
import { Project, flatten } from "./editor/project.mjs";
import { platform } from "./platform/index.mjs";
import { androidStoreUrl, androidApkUrl } from "./config.mjs";
let project = null,
  sourceName = "Screenshot",
  busy = false,
  lastSave = Promise.resolve();
const $ = (s) => document.querySelector(s),
  canvas = $("#canvas"),
  ctx = canvas.getContext("2d");
let mode = "cut",
  direction = "horizontal",
  cutStyle = 0,
  cutColor = "#fffcf5",
  a = 0.38,
  b = 0.57,
  l = 0.15,
  r = 0.85,
  t = 0.2,
  d = 0.8,
  scale = 1,
  px = 0,
  py = 0,
  dirty = false,
  redactColor = "#000000",
  redactTexture = 0,
  boxes = [],
  selectedBox = null,
  baseImage = null;
let cropPreset = "free", cropFlipped = false, cropBasis = null;
function cropRatio() {
  const ratio = { original: canvas.width / canvas.height, square: 1, "4:3": 4 / 3, "16:9": 16 / 9 }[cropPreset];
  return ratio ? (cropFlipped ? 1 / ratio : ratio) : null;
}
function rememberCropSize() {
  cropBasis = { l, r, t, d };
}
function reshapeCrop(reset = false) {
  if (reset || !cropBasis) rememberCropSize();
  const basis = cropBasis;
  const ratio = cropRatio();
  if (!ratio) { ({ l, r, t, d } = basis); return; }
  const q = ratio * canvas.height / canvas.width;
  // Reuse the user's intended area, even when a ratio must fit the image edges.
  // Deriving each preset from the last fitted rectangle compounds the shrink.
  const area = (basis.r - basis.l) * (basis.d - basis.t);
  let width = Math.sqrt(area * q), height = width / q;
  const fit = Math.min(1, 1 / width, 1 / height);
  width *= fit; height *= fit;
  const cx = (basis.l + basis.r) / 2, cy = (basis.t + basis.d) / 2;
  l = clamp(cx - width / 2, 0, 1 - width); r = l + width;
  t = clamp(cy - height / 2, 0, 1 - height); d = t + height;
}
function dragCrop(g, x, y) {
  const ratio = cropRatio();
  if (!ratio) return false;
  const q = ratio * canvas.height / canvas.width, o = g.selection;
  const left = g.corner?.includes("l") || g.edge === "left";
  const top = g.corner?.includes("t") || (g.kind === "handle" && !g.last);
  const horizontal = g.kind === "edge", vertical = g.kind === "handle";
  const ax = horizontal || !vertical ? (left ? o.r : o.l) : (o.l + o.r) / 2;
  const ay = vertical || !horizontal ? (top ? o.d : o.t) : (o.t + o.d) / 2;
  let width = vertical ? Math.abs(y - ay) * q : Math.abs(x - ax);
  if (!horizontal && !vertical) width = Math.max(width, Math.abs(y - ay) * q);
  const maxW = vertical ? 2 * Math.min(ax, 1 - ax) : left ? ax : 1 - ax;
  const maxH = horizontal ? 2 * Math.min(ay, 1 - ay) : top ? ay : 1 - ay;
  width = clamp(width, Math.min(0.01, maxW, maxH * q), Math.min(maxW, maxH * q));
  const height = width / q;
  l = vertical ? ax - width / 2 : left ? ax - width : ax; r = l + width;
  t = horizontal ? ay - height / 2 : top ? ay - height : ay; d = t + height;
  return true;
}
let fitted = true;
let drawerCollapsed = false;
let drawerResizing = false;
let zoomFitFrame = 0, zoomFitTimer = null;
function fitViewport() {
  // The pull tab overlays the stage. Keep the fitted image below its lip,
  // with the same breathing room used along the other three edges.
  const top = 12 + $("#drawerHandle").offsetHeight;
  return { top, width: stage.clientWidth - 24, height: stage.clientHeight - top - 12 };
}
function fitScale() {
  const viewport = fitViewport();
  return Math.max(0.001, Math.min(viewport.width / canvas.width, viewport.height / canvas.height));
}
function clampPan(elastic = false) {
  const viewport = fitViewport();
  const w = canvas.width * scale,
    h = canvas.height * scale;
  // Let every image edge reach the viewport center, even on a fitted axis.
  const centerX = stage.clientWidth / 2;
  const centerY = viewport.top + viewport.height / 2;
  const resist = (value, min, max, extent) => {
    const bound = clamp(value, min, max);
    if (!elastic) return bound;
    const distance = value - bound;
    const allowance = Math.min(96, extent * 0.22);
    return bound + Math.sign(distance) * allowance * (1 - Math.exp(-Math.abs(distance) / allowance));
  };
  px = resist(px, centerX - w, centerX, viewport.width);
  py = resist(py, centerY - h, centerY, viewport.height);
}
function fit() {
  cancelZoomFit();
  fitted = true;
  if (!project) return;
  const viewport = fitViewport();
  scale = fitScale();
  px = (stage.clientWidth - canvas.width * scale) / 2;
  py = viewport.top + (viewport.height - canvas.height * scale) / 2;
  view();
}
function cancelZoomFit() {
  cancelAnimationFrame(zoomFitFrame);
  zoomFitFrame = 0;
  clearTimeout(zoomFitTimer);
}
function settleZoomToFit() {
  if (!project || scale >= fitScale() - 0.001) return;
  animateFit();
}
function settlePan() {
  if (!project || scale < fitScale() - 0.001) return settleZoomToFit();
  cancelZoomFit();
  const from = { x: px, y: py };
  clampPan();
  const target = { x: px, y: py };
  if (Math.abs(from.x - target.x) + Math.abs(from.y - target.y) < 0.1) return;
  if (platform.reduceMotion || matchMedia("(prefers-reduced-motion: reduce)").matches) { view(); return; }
  const start = performance.now();
  function tick(now) {
    const progress = fitSpringProgress(now - start);
    px = from.x + (target.x - from.x) * progress;
    py = from.y + (target.y - from.y) * progress;
    view();
    if (progress < 1) zoomFitFrame = requestAnimationFrame(tick);
    else zoomFitFrame = 0;
  }
  px = from.x; py = from.y;
  zoomFitFrame = requestAnimationFrame(tick);
}
function animateFit({ keepFitted = false } = {}) {
  if (!project) return;
  cancelZoomFit();
  if (matchMedia("(prefers-reduced-motion: reduce)").matches ||
      document.documentElement.dataset.reducedMotion === "true") { fit(); return; }
  const from = { scale, x: px, y: py };
  const start = performance.now();
  fitted = keepFitted;
  function tick(now) {
    const progress = fitSpringProgress(now - start);
    const viewport = fitViewport(), target = fitScale();
    scale = from.scale + (target - from.scale) * progress;
    px = from.x + ((stage.clientWidth - canvas.width * target) / 2 - from.x) * progress;
    py = from.y + (viewport.top + (viewport.height - canvas.height * target) / 2 - from.y) * progress;
    view();
    if (progress < 1) zoomFitFrame = requestAnimationFrame(tick);
    else fit();
  }
  zoomFitFrame = requestAnimationFrame(tick);
}
function view() {
  if (!project) return;
  const fitButton = $("#fit");
  const viewport = fitViewport();
  fitButton.hidden = fitted || Math.abs(scale - fitScale()) < 0.001 &&
    Math.abs(px - (stage.clientWidth - canvas.width * scale) / 2) < 1 &&
    Math.abs(py - (viewport.top + (viewport.height - canvas.height * scale) / 2)) < 1;
  const wrap = $("#imageWrap");
  wrap.style.width = canvas.width + "px";
  wrap.style.height = canvas.height + "px";
  wrap.style.transform = `translate(${px}px,${py}px) scale(${scale})`;
  wrap.style.left = "0";
  wrap.style.top = "0";
  const sel = $("#selection"),
    rect = mode === "crop",
    v = direction === "vertical";
  sel.hidden = mode === "redact" || mode === "resize";
  sel.className = rect ? "crop rectangle" : "cut " + (v ? "vertical" : "");
  Object.assign(sel.style, {
    left: (rect ? l : v ? a : 0) * 100 + "%",
    top: (rect ? t : v ? 0 : a) * 100 + "%",
    width: (rect ? r - l : v ? b - a : 1) * 100 + "%",
    height: (rect ? d - t : v ? 1 : b - a) * 100 + "%",
  });
  const mask = $("#cropMask");
  mask.hidden = !rect;
  const regions = [
    { left: 0, top: 0, width: 1, height: t },
    { left: 0, top: d, width: 1, height: 1 - d },
    { left: 0, top: t, width: l, height: d - t },
    { left: r, top: t, width: 1 - r, height: d - t },
  ];
  regions.forEach((region, i) =>
    Object.entries(region).forEach(
      ([key, value]) => (mask.children[i].style[key] = value * 100 + "%"),
    ),
  );
  sel.querySelectorAll("button").forEach((el) => {
    // Transform keeps handles in screen space without WebView's CSS zoom offset.
    const corner = el.dataset.corner,
      edge = el.dataset.edge;
    let x = 0.5,
      y = 0.5;
    if (corner) {
      x = corner.includes("r") ? 1 : 0;
      y = corner.includes("b") ? 1 : 0;
    } else if (edge) {
      x = edge === "right" ? 1 : 0;
    } else if (!rect && v) {
      x = el.classList.contains("last") ? 1 : 0;
    } else {
      y = el.classList.contains("last") ? 1 : 0;
    }
    Object.assign(el.style, {
      zoom: "1",
      left: x * 100 + "%",
      top: y * 100 + "%",
      right: "auto",
      bottom: "auto",
      transform: "translate(-50%, -50%) scale(" + 1 / scale + ")",
    });
  });
  renderBoxFills();
  renderBoxControls();
}
const icons = {
  cut: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M4 9h16M4 15h16M8 12h8" stroke-dasharray="2 2"/>',
  resize:
    '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M8 14l6-6m-5 0h5v5"/>',
  crop: '<path d="M6 3v15h15M3 6h15v15"/>',
  redact:
    '<rect x="3" y="7" width="18" height="10" rx="1" fill="currentColor" stroke="none"/>',
  horizontal:
    '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M3 15h18"/>',
  vertical:
    '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18M15 3v18"/>',
  open: '<path d="M3 19V5h7l2 3h9v11z"/><path d="M8 13h8m-4-4v8"/>',
  redo: '<path d="m16 5 5 5-5 5M21 10H11a7 7 0 0 0-7 7"/>',
  undo: '<path d="M8 5 3 10l5 5M3 10h10a7 7 0 0 1 7 7"/>',
  save: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/>',
  share:
    '<circle cx="18" cy="4" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="20" r="3"/><path d="m8.5 10.3 7-4.6m-7 8 7 4.6"/>',
  done: '<path d="m4 12 5 5L20 6"/>',
  rectangle:
    '<rect x="3" y="5" width="18" height="14" rx="1"/><path d="M7 3v4M17 17v4"/>',
};
function icon(name) {
  return `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">${icons[name]}</svg>`;
}
function labelButton(el, name, text, tip) {
  el.innerHTML = icon(name) + `<span>${text}</span>`;
  el.dataset.tip = tip;
}

let resizeBase = null,
  resizeWidth = 0,
  resizeHeight = 0,
  resizeValid = true;
let currentSizeFrame = null,
  currentPngBytes = null,
  previewCandidate = null;
let resizeWorkFrame = null,
  resizeWorkWidth = 0,
  resizeWorkHeight = 0,
  resizeJob = 0,
  resizeTimer;
let resizeError = null;
let resizeRequestedPercent = 100;
function formatBytes(bytes) {
  if (bytes === null) return "—";
  if (bytes < 1024) return bytes.toLocaleString() + " B";
  if (bytes < 1048576) return (bytes / 1024).toFixed(1) + " KB";
  return (bytes / 1048576).toFixed(2) + " MB";
}
function frameCanvas(frame) {
  const pixels = flatten(frame),
    out = document.createElement("canvas");
  out.width = pixels.width;
  out.height = pixels.height;
  out
    .getContext("2d")
    .putImageData(
      new ImageData(pixels.data, pixels.width, pixels.height),
      0,
      0,
    );
  return out;
}
function encodeFrame(frame) {
  return new Promise((resolve, reject) =>
    frameCanvas(frame).toBlob(
      (blob) =>
        blob ? resolve(blob) : reject(new Error("Could not encode this PNG.")),
      "image/png",
    ),
  );
}
const encodeResize = createResizeEncoder(
  () => new Worker(new URL('./editor/resize-worker.mjs', import.meta.url), { type: 'module' }),
  async (frame, width, height) => {
    const currentBytes = currentSizeFrame === frame ? currentPngBytes : (await encodeFrame(frame)).size;
    const bytes = width === frame.width && height === frame.height ? currentBytes
      : (await encodeFrame(resizeFrame(frame, width, height))).size;
    return { currentBytes, bytes };
  },
);
function resizeReady() {
  return (
    resizeValid &&
    previewCandidate?.frame === project?.frame &&
    previewCandidate.width === resizeWidth &&
    previewCandidate.height === resizeHeight
  );
}
function refreshResize() {
  if (!project || mode !== "resize") {
    clearTimeout(resizeTimer);
    resizeWorkFrame = null;
    resizeJob++;
    return;
  }
  const frame = project.frame;
  if (resizeBase !== frame) {
    resizeBase = frame;
    resizeRequestedPercent = 100;
    resizeError = null;
    resizeWidth = frame.width;
    resizeHeight = frame.height;
    resizeValid = true;
    previewCandidate = null;
    resizeWorkFrame = null;
  }
  $("#resizeDimensions").textContent = `${resizeWidth} × ${resizeHeight} px`;
  const percent = resizeRequestedPercent;
  $("#resizeScale").value = Math.min(100, Math.max(1, percent));
  $("#resizePercent").textContent =
    percent.toFixed(1).replace(/\.0$/, "") + "%";
  document.querySelectorAll("[data-resize-percent]").forEach((button) => {
    button.disabled = busy;
    button.setAttribute(
      "aria-pressed",
      String(Math.abs(Number(button.dataset.resizePercent) - percent) < 0.001),
    );
  });
  $("#resizeScale").disabled = busy;
  $("#resizeCurrent").textContent =
    currentSizeFrame === frame ? formatBytes(currentPngBytes) : "Encoding…";
  $("#resizePreview").textContent = resizeError
    ? "Unavailable"
    : resizeReady()
      ? formatBytes(previewCandidate.bytes)
      : resizeValid
        ? "Encoding…"
        : "—";
  for (const [id, bytes] of [
    ["resizeCurrent", currentSizeFrame === frame ? currentPngBytes : null],
    ["resizePreview", resizeReady() ? previewCandidate.bytes : null],
  ]) {
    $("#" + id).dataset.bytes = bytes === null ? "" : String(bytes);
    $("#" + id).title = bytes === null ? "" : bytes.toLocaleString() + " bytes";
  }
  $("#apply").disabled =
    busy ||
    !resizeValid ||
    (resizeWidth === frame.width && resizeHeight === frame.height);
  if (!resizeValid) {
    $("#resizeNote").textContent = "Choose a scale above 0%.";
    return;
  }
  if (resizeError) {
    $("#resizeNote").textContent = resizeError;
    return;
  }
  if (resizeReady()) {
    const delta = currentPngBytes
      ? (previewCandidate.bytes / currentPngBytes - 1) * 100
      : 0;
    $("#resizeNote").textContent =
      (Math.abs(delta) >= 0.1
        ? Math.abs(delta).toFixed(0) +
          "% " +
          (delta < 0 ? "smaller" : "larger") +
          " · "
        : "") + "PNG export sizes · proportional";
    return;
  }
  if (
    resizeWorkFrame === frame &&
    resizeWorkWidth === resizeWidth &&
    resizeWorkHeight === resizeHeight
  )
    return;
  clearTimeout(resizeTimer);
  resizeWorkFrame = frame;
  resizeWorkWidth = resizeWidth;
  resizeWorkHeight = resizeHeight;
  const width = resizeWidth,
    height = resizeHeight,
    job = ++resizeJob;
  $("#resizeNote").textContent = "Encoding proposed PNG locally…";
  resizeTimer = setTimeout(async () => {
    try {
      const result = await encodeResize(frame, width, height);
      if (job !== resizeJob || project.frame !== frame || mode !== "resize") return;
      currentSizeFrame = frame;
      currentPngBytes = result.currentBytes;
      previewCandidate = { frame, width, height, bytes: result.bytes };
      update();
    } catch (error) {
      if (job !== resizeJob) return;
      resizeError = error.message || "Try smaller dimensions.";
      update();
    }
  }, 180);
}
function setResizeTarget(width, height, percent = null) {
  const intendedPercent = percent ?? (width / project.frame.width) * 100;
  if (Number.isFinite(intendedPercent))
    resizeRequestedPercent = intendedPercent;
  clearTimeout(resizeTimer);
  resizeJob++;
  resizeError = null;
  resizeValid =
    Number.isInteger(width) &&
    Number.isInteger(height) &&
    width > 0 &&
    height > 0;
  resizeWidth = width;
  resizeHeight = height;
  previewCandidate = null;
  resizeWorkFrame = null;
  update();
}
function setResizePercent(percent) {
  if (!project) return;
  percent = Math.max(1, Math.min(100, Math.round(percent)));
  const factor = percent / 100;
  setResizeTarget(
    factor === 0 ? 0 : Math.max(1, Math.round(project.frame.width * factor)),
    factor === 0 ? 0 : Math.max(1, Math.round(project.frame.height * factor)),
    percent,
  );
}
$("#resizeScale").oninput = (event) => {
  setResizePercent(Number(event.target.value));
};
document.querySelectorAll("[data-resize-percent]").forEach((button) => {
  button.onclick = () => {
    if (!project || busy) return;
    const changed = resizeRequestedPercent !== Number(button.dataset.resizePercent);
    setResizePercent(Number(button.dataset.resizePercent));
    if (changed) editHaptic("tick");
  };
});
function applyResize() {
  if (!project || busy || !resizeValid ||
      (resizeWidth === project.frame.width && resizeHeight === project.frame.height)) return;
  clearTimeout(resizeTimer);
  resizeJob++;
  try {
    project.resize({ width: resizeWidth, height: resizeHeight });
    editHaptic();
    dirty = true;
    selectedBox = null;
    syncProject(false);
    persist();
  } catch (error) {
    toast(error.message);
  }
}

function update() {
  document.body.classList.toggle("native", platform.native);
  $("#imageWrap").hidden = !project;
  $("#emptyState").hidden = !!project;
  $("#export").disabled = !project || busy;
  $("#saveProjectAs").disabled = $("#saveProject").disabled = $("#closeProject").disabled = !project || busy;
  $("#apply").disabled = !project || busy;
  $("#open").disabled = $("#openProject").disabled = busy;
  $("#empty").disabled = busy;
  $("#emptySample").disabled = busy;
  $("#reset").disabled = busy;
  document
    .querySelectorAll("[data-mode],[data-dir],[data-color]")
    .forEach((el) => (el.disabled = !project || busy));
  const rect = mode === "crop",
    v = direction === "vertical";
  const drawer = $("#toolDrawer"),
    expanded = !drawerCollapsed;
  $("#directionOptions").hidden = mode !== "cut";
  document.querySelectorAll("[data-cut-style]").forEach((button) => {
    button.setAttribute("aria-pressed", String(Number(button.dataset.cutStyle) === cutStyle));
    button.disabled = !project || busy;
  });
  $("#redactOptions").hidden = mode !== "redact";
  $("#resizeOptions").hidden = mode !== "resize";
  $("#cropOptions").hidden = mode !== "crop";
  document.querySelectorAll("[data-crop-ratio]").forEach(button => {
    button.setAttribute("aria-pressed", String(button.dataset.cropRatio === cropPreset));
    button.disabled = !project || busy;
  });
  $("#cropSwap").disabled = !project || busy || !cropRatio() || cropPreset === "square";
  $("#cropSwap").setAttribute("aria-pressed", String(cropFlipped));
  drawer.setAttribute(
    "aria-label",
    mode === "resize"
      ? "Resize options"
      : mode === "redact"
        ? "Redaction options"
        : mode === "crop"
          ? "Crop options"
          : "Cut options",
  );
  const cutTool = $('[data-mode="cut"]');
  cutTool.setAttribute("aria-controls", "toolDrawer");
  cutTool.setAttribute("aria-expanded", String(mode === "cut" && expanded));
  document
    .querySelectorAll("[data-color]")
    .forEach((el) =>
      el.setAttribute("aria-pressed", String(el.dataset.color === redactColor)),
    );
  $("#redaction").style.background = redactColor;
  $("#redaction").style.backgroundImage = textureImage(redactColor, redactTexture);
  document.querySelectorAll("[data-texture]").forEach((button) => {
    button.setAttribute("aria-pressed", String(Number(button.dataset.texture) === redactTexture));
    button.disabled = !project || busy;
    const thumbnail = button.querySelector("span"), texture = Number(button.dataset.texture);
    thumbnail.style.backgroundColor = texture ? "transparent" : redactColor;
    const strokes = texture === 5 ? 'M4 6H19M3 11H21M5 16H20'
      : texture === 4 ? 'M3 12L14 4M4 17L19 6M9 19L21 10'
      : 'M4 9C7 6 16 4 19 5S9 10 5 12 10 12 18 9 21 9 12 15 6 17 10 17 19 14 20 15L16 18M7 11L17 8M7 13L18 10M8 15L18 12';
    if (texture === 8) {
      const artwork = `<path fill="${redactColor}" d="M2 3L3 7 1 11 3 14 2 18L22 17 21 14 23 10 21 7 23 3Z"/><path d="M3 4H21M7 7Q9 11 14 12M8 7Q8 11 12 14" fill="none" stroke="white" stroke-opacity=".3" stroke-width=".7"/>`;
      thumbnail.style.backgroundImage = `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 22">${artwork}</svg>`)}")`;
      return;
    }
    thumbnail.style.backgroundImage = texture === 7 ? `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 22"><path fill="${redactColor}" d="M0 0h24v22H0z"/><path fill="rgb(${pixelSecondary(redactColor).join(",")})" d="M0 0h4v4H0zM8 4h4v4H8zM16 0h4v4h-4zM4 12h4v4H4zM16 12h4v4h-4zM12 18h4v4h-4z"/><path fill="rgb(${pixelSecondary(redactColor).join(",")})" d="M4 4h4v4H4zM16 4h4v4h-4zM8 12h4v4H8zM20 16h4v4h-4zM0 18h4v4H0z"/></svg>`)}")` : !texture ? "none" : `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 22"><path d="${strokes}" fill="none" stroke="${redactColor}" stroke-width="${[4,5].includes(texture) ? 7 : 2.2}" stroke-linecap="round" stroke-linejoin="round"/></svg>`)}")`;
  });
  $("#cutColor").style.setProperty("--custom-color", cutColor);
  $("#customColor").style.setProperty("--custom-color", redactColor);
  $("#customColor").disabled = !project || busy;
  const handle = $("#drawerHandle");
  handle.hidden = false;
  handle.setAttribute("aria-expanded", String(expanded));
  handle.setAttribute("aria-label", `${expanded ? "Hide" : "Show"} ${mode === "redact" ? "redaction" : mode} options`);
  drawer.classList.toggle("is-open", expanded);
  drawer.inert = !expanded;
  drawer.setAttribute("aria-hidden", String(!expanded));
  drawerController.sync(mode, expanded, true);
  const cropTool = $('[data-mode="crop"]');
  cropTool.setAttribute("aria-controls", "toolDrawer");
  cropTool.setAttribute("aria-expanded", String(mode === "crop" && expanded));
  const redactTool = $('[data-mode="redact"]');
  redactTool.setAttribute("aria-controls", "toolDrawer");
  redactTool.setAttribute("aria-expanded", String(mode === "redact" && expanded));
  const resizeTool = $('[data-mode="resize"]');
  resizeTool.setAttribute("aria-controls", "toolDrawer");
  resizeTool.setAttribute("aria-expanded", String(mode === "resize" && expanded));
  document
    .querySelectorAll("[data-mode]")
    .forEach((el) => el.setAttribute("aria-pressed", el.dataset.mode === mode));
  document.querySelectorAll("[data-dir]").forEach((el) => {
    el.setAttribute("aria-pressed", el.dataset.dir === direction);
    el.disabled = !project || busy || mode === "redact" || rect;
  });
  labelButton(
    $("#apply"),
    mode === "redact" ? "done" : mode,
    {
      cut: "Apply cut",
      crop: "Apply crop",
      redact: "Done",
      resize: "Apply resize",
    }[mode],
    {
      resize: "Resize the image to the selected percentage.",
      cut: "Remove the selected strip and join the remaining sides.",
      crop: "Keep the selected area and trim away the rest.",
      redact: "Redactions apply as you draw.",
    }[mode],
  );
  $("#apply").hidden = mode === "redact";
  $("#autoApplied").hidden = mode !== "redact";
  $("#undo").disabled = busy || !project?.canUndo;
  $("#redo").disabled = busy || !project?.canRedo;
  $("#deleteBox").disabled = busy || selectedBox === null;
  const edits = project?.editCount || 0;
  const size = `${canvas.width} × ${canvas.height}`,
    selection = rect
      ? `${Math.round((r - l) * canvas.width)} × ${Math.round((d - t) * canvas.height)}`
      : `${Math.round((b - a) * (v ? canvas.width : canvas.height))} px`;
  $("#status").textContent = !project
    ? "Local editing · Open an image to start"
    : mode === "resize"
      ? size + " · aspect ratio locked"
      : mode === "redact"
        ? selectedBox !== null
          ? "Box selected · drag to move · corners resize"
          : "Draw a box · tap a box to adjust"
        : `${size} · ${mode === "crop" ? "Keep" : "Remove"} ${selection}${edits ? " · " + edits + " edit" + (edits === 1 ? "" : "s") : ""}`;
  refreshResize();
  view();
}
function snapshot() {
  return { boxes: structuredClone(boxes) };
}
function syncProject(preserve = true) {
  const selectedId = selectedBox === null ? null : boxes[selectedBox]?.id,
    frame = project.frame;
  const same = canvas.width === frame.width && canvas.height === frame.height;
  if (!same) {
    canvas.width = frame.width;
    canvas.height = frame.height;
  }
  baseImage = new ImageData(frame.data, frame.width, frame.height);
  boxes = structuredClone(frame.boxes);
  selectedBox =
    selectedId === null
      ? null
      : boxes.findIndex((box) => box.id === selectedId);
  if (selectedBox === -1) selectedBox = null;
  reshapeCrop(!same || !preserve);
  renderImage();
  if (!preserve || !same) fit();
  update();
}
function renderImage() {
  if (baseImage) ctx.putImageData(baseImage, 0, 0);
  renderBoxFills();
}
const textureImages = new Map();
function textureImage(color, texture, width = 96, height = 48, seed = 1, maxPixels = 262144) {
  if (!texture) return "none";
  width = Math.max(1, Math.round(width)); height = Math.max(1, Math.round(height));
  const key = [color, texture, width, height, seed, maxPixels].join(":");
  if (!textureImages.has(key)) {
    const image = document.createElement("canvas");
    const pixels = texturePreviewPixels(color, texture, width, height, seed, maxPixels);
    image.width = pixels.width; image.height = pixels.height;
    const context = image.getContext("2d");
    context.putImageData(new ImageData(pixels.data, pixels.width, pixels.height), 0, 0);
    if (textureImages.size >= 16) textureImages.delete(textureImages.keys().next().value);
    textureImages.set(key, `url("${image.toDataURL()}")`);
  }
  return textureImages.get(key);
}
function renderBoxFills() {
  const layer = $("#boxFills");
  while (layer.children.length > boxes.length) layer.lastElementChild.remove();
  boxes.forEach((box, index) => {
    let fill = layer.children[index];
    if (!fill) {
      fill = document.createElement("div");
      fill.className = "box-fill";
      layer.append(fill);
    }
    const preview = gesture?.kind === "boxResize" && gesture.index === index && !gesture.finishing;
    const textureKey = [box.color, box.texture || 0, box.w, box.h, box.textureSeed ?? box.id].join(":");
    let image;
    if (preview) {
      // Use the exact opaque rectangle while dragging; texture returns on release.
      image = "none";
    } else if (fill.textureKey === textureKey) {
      image = fill.textureUrl;
    } else {
      image = textureImage(box.color, box.texture, box.w, box.h, box.textureSeed ?? box.id);
      fill.textureKey = textureKey;
      fill.textureUrl = image;
    }
    const textured = box.texture && !preview;
    const pad = textured ? texturePadding(box.texture) : 0;
    Object.assign(fill.style, {
      left: (box.x - pad) + "px",
      top: (box.y - pad) + "px",
      width: (box.w + (pad * 2)) + "px",
      height: (box.h + (pad * 2)) + "px",
      backgroundColor: textured ? "transparent" : box.color,
      backgroundImage: textured ? `${image}, linear-gradient(${box.color}, ${box.color})` : "none",
      backgroundSize: textured ? `100% 100%, calc(100% - ${pad * 2}px) calc(100% - ${pad * 2}px)` : "auto",
      backgroundPosition: "center",
      backgroundRepeat: "no-repeat",
    });
  });
}
function exportCanvas() {
  const frame = flatten(project.frame),
    output = document.createElement("canvas");
  output.width = frame.width;
  output.height = frame.height;
  output
    .getContext("2d")
    .putImageData(new ImageData(frame.data, frame.width, frame.height), 0, 0);
  return output;
}

function renderBoxControls() {
  const layer = $("#boxesLayer");
  layer.hidden = mode !== "redact";
  layer.replaceChildren();
  if (mode !== "redact") return;
  boxes.forEach((box, index) => {
    const el = document.createElement("button");
    el.className = "box-target" + (index === selectedBox ? " selected" : "");
    el.dataset.box = index;
    el.setAttribute("aria-label", `Redaction box ${index + 1}`);
    el.setAttribute("aria-pressed", String(index === selectedBox));
    Object.assign(el.style, {
      left: px + box.x * scale + "px",
      top: py + box.y * scale + "px",
      width: box.w * scale + "px",
      height: box.h * scale + "px",
    });
    el.onclick = (e) => {
      if (e.detail === 0) {
        if (selectedBox !== index) editHaptic("tick");
        selectedBox = index;
        redactColor = box.color;
        redactTexture = box.texture === 9 ? 0 : box.texture || 0;
        update();
      }
    };
    layer.append(el);
    if (index === selectedBox) {
      for (const corner of ["tl", "tr", "bl", "br"]) {
        const handle = document.createElement("button");
        handle.className = "box-resize";
        handle.dataset.boxCorner = corner;
        handle.setAttribute(
          "aria-label",
          `Resize ${corner === "tl" ? "top left" : corner === "tr" ? "top right" : corner === "bl" ? "bottom left" : "bottom right"} of redaction`,
        );
        Object.assign(handle.style, {
          left:
            px +
            (box.x + (corner.includes("r") ? box.w : 0)) * scale -
            22 +
            "px",
          top:
            py +
            (box.y + (corner.includes("b") ? box.h : 0)) * scale -
            22 +
            "px",
        });
        layer.append(handle);
      }
    }
  });
}
function editHaptic(kind = "confirm") {
  // Optional feedback must never block or fail an edit.
  try { Promise.resolve(platform.haptic?.(kind)).catch(() => {}); } catch {}
}
function apply() {
  cancelEdgeSnap();
  if (!project || busy || operationAnimating || mode === "redact") return;
  if (mode === "resize") {
    applyResize();
    return;
  }
  try {
    const animationBefore = captureOperation(),
      v = direction === "vertical",
      w = canvas.width,
      h = canvas.height;
    let region;
    if (mode === "crop") {
      const x = Math.round(l * w),
        y = Math.round(t * h),
        right = Math.max(x + 1, Math.round(r * w)),
        bottom = Math.max(y + 1, Math.round(d * h));
      project.crop({ left: x, right, top: y, bottom });
      region = { type: "crop", x, y, w: right - x, h: bottom - y };
    } else {
      const n = v ? w : h,
        start = Math.round(n * a),
        end = Math.round(n * b);
      project.cut({
        start, end, direction,
        style: ["clean", "paper-tear", "zigzag", "stitch"][cutStyle],
        color: cutColor,
      });
      region = { type: "cut", vertical: v, start, end };
    }
    editHaptic();
    dirty = true;
    selectedBox = null;
    syncProject(false);
    persist();
    animateOperation(animationBefore, region);
  } catch (error) {
    toast(
      error.message || "This image is too large to edit. Try a smaller image.",
    );
  }
}
$("#apply").onclick = apply;
$("#undo").onclick = () => {
  if (project?.undo()) {
    editHaptic("tick");
    dirty = true;
    selectedBox = null;
    syncProject();
    persist();
  }
};
$("#redo").onclick = () => {
  if (project?.redo()) {
    editHaptic("tick");
    dirty = true;
    selectedBox = null;
    syncProject();
    persist();
  }
};
$("#modes").onclick = (e) => {
  cancelEdgeSnap();
  const button = e.target.closest("[data-mode]");
  if (button && !button.disabled) {
    const nextMode = button.dataset.mode;
    editHaptic("tick");
    drawerCollapsed = nextMode === mode ? !drawerCollapsed : false;
    mode = nextMode;
    pickingImageColor = false;
    stage.classList.remove("picking-color");
    update();
    persist();
  }
};
$("#cropOptions").onclick = (event) => {
  const button = event.target.closest("button");
  if (!button || button.disabled) return;
  cancelEdgeSnap();
  if (button.id === "cropSwap") cropFlipped = !cropFlipped;
  else { cropPreset = button.dataset.cropRatio; cropFlipped = false; }
  editHaptic("tick"); reshapeCrop(); update();
};
const drawerController = createToolDrawer({
  drawer: $("#toolDrawer"),
  handle: $("#drawerHandle"),
  onGrab() { editHaptic("tick"); },
  onChange(collapsed) { drawerCollapsed = collapsed; update(); },
  onMotionChange(moving) {
    drawerResizing = moving;
    if (!moving) {
      if (fitted) animateFit({ keepFitted: true });
      else { clampPan(); view(); }
    }
  },
});
$("#directions").onclick = (e) => {
  cancelEdgeSnap();
  const button = e.target.closest("[data-dir]");
  if (button && !button.disabled) {
    if (direction !== button.dataset.dir) editHaptic("tick");
    direction = button.dataset.dir;
    update();
    persist();
  }
};
$("#cutStyles").onclick = (event) => {
  const button = event.target.closest("[data-cut-style]");
  if (!button) return;
  if (cutStyle !== Number(button.dataset.cutStyle)) editHaptic("tick");
  cutStyle = Number(button.dataset.cutStyle);
  update();
  persist();
};
const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
let pointers = new Map(),
  gesture = null;
const stage = $("#stage");
let firstAboutPending = true;
let gestureLearned = false, gestureHintTimer;
function showGestureHint() {
  if (firstAboutPending) return;
  clearTimeout(gestureHintTimer);
  $("#gestureHint").classList.toggle("is-visible", !gestureLearned);
  if (!gestureLearned) gestureHintTimer = setTimeout(() => $("#gestureHint").classList.remove("is-visible"), 4000);
}
function learnImageGesture() {
  if (gestureLearned) return;
  gestureLearned = true;
  clearTimeout(gestureHintTimer);
  $("#gestureHint").classList.remove("is-visible");
  platform.setGestureLearned().catch(() => {});
}
function point(e) {
  const box = stage.getBoundingClientRect();
  return { x: e.clientX - box.left, y: e.clientY - box.top };
}
function imagePoint(p) {
  return {
    x: clamp((p.x - px) / scale, 0, canvas.width),
    y: clamp((p.y - py) / scale, 0, canvas.height),
  };
}
// A view-only precision aid: never included in exported pixels.
const loupe = document.createElement("canvas");
loupe.className = "precision-loupe";
loupe.width = 288;
loupe.height = 288;
loupe.hidden = true;
loupe.setAttribute("aria-hidden", "true");
stage.append(loupe);
let loupeFrame = 0;
let loupeSide = null, loupeFlip = null;
function hideLoupe() {
  cancelAnimationFrame(loupeFrame);
  loupeFrame = 0;
  loupe.hidden = true;
  loupeFlip?.cancel();
  loupeFlip = null;
  loupeSide = null;
}
function showLoupe(p) {
  if (!gesture || !["handle", "corner", "edge", "boxResize"].includes(gesture.kind)) {
    hideLoupe();
    return;
  }
  gesture.pointer = p;
  if (loupeFrame) return;
  const draw = () => {
    loupeFrame = 0;
    if (!gesture || gesture.finishing || pointers.size !== 1) return hideLoupe();
    const ip = imagePoint(gesture.pointer);
    // Center the precision view on the actual boundary, not the handle hit area.
    if (mode === "cut" && gesture.kind === "handle") {
      ip[direction === "vertical" ? "x" : "y"] =
        (gesture.last ? b : a) * (direction === "vertical" ? canvas.width : canvas.height);
    } else if (mode === "crop") {
      if (gesture.corner?.includes("l") || gesture.edge === "left") ip.x = l * canvas.width;
      if (gesture.corner?.includes("r") || gesture.edge === "right") ip.x = r * canvas.width;
      if (gesture.corner?.includes("t") || gesture.kind === "handle" && !gesture.last) ip.y = t * canvas.height;
      if (gesture.corner?.includes("b") || gesture.kind === "handle" && gesture.last) ip.y = d * canvas.height;
    }
    const c = loupe.getContext("2d");
    const zoom = Math.max(2, scale * 2.5);
    loupe.hidden = false;
    // Track directly, without easing; keep a finger-sized gap and clamp to the stage.
    const insetWidth = loupe.offsetWidth, insetHeight = loupe.offsetHeight;
    const margin = 8, gap = 36;
    const above = gesture.pointer.y - gap - insetHeight;
    loupe.style.left = `${clamp(gesture.pointer.x - insetWidth / 2, margin, Math.max(margin, stage.clientWidth - insetWidth - margin))}px`;
    // A small dead zone prevents repeated flips at the boundary.
    const nextSide = loupeSide === "below"
      ? (above >= margin + 12 ? "above" : "below")
      : (above >= margin ? "above" : "below");
    const targetTop = clamp(nextSide === "above" ? above : gesture.pointer.y + gap,
      margin, Math.max(margin, stage.clientHeight - insetHeight - margin));
    const previousTop = loupe.getBoundingClientRect().top;
    loupe.style.top = `${targetTop}px`;
    if (loupeSide !== null && nextSide !== loupeSide) {
      loupeFlip?.cancel();
      if (!platform.reduceMotion && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
        const delta = previousTop - loupe.getBoundingClientRect().top;
        loupeFlip = loupe.animate([
          { transform: `translateY(${delta}px)` },
          { transform: "translateY(0)" },
        ], { duration: 130, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" });
      }
    }
    loupeSide = nextSide;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.fillStyle = "#777";
    c.fillRect(0, 0, 288, 288);
    c.save();
    c.translate(144, 144);
    c.scale(zoom, zoom);
    c.translate(-ip.x, -ip.y);
    c.imageSmoothingEnabled = false;
    c.drawImage(canvas, 0, 0);
    // Include live opaque coverage, which is rendered separately from the image.
    for (const box of boxes) {
      c.fillStyle = box.color;
      c.fillRect(box.x, box.y, box.w, box.h);
    }
    if (mode === "cut" || mode === "crop") {
      const w = canvas.width, h = canvas.height;
      c.beginPath();
      if (mode === "crop") c.rect(l * w, t * h, (r - l) * w, (d - t) * h);
      else if (direction === "vertical") {
        c.moveTo(a * w, 0); c.lineTo(a * w, h);
        c.moveTo(b * w, 0); c.lineTo(b * w, h);
      } else {
        c.moveTo(0, a * h); c.lineTo(w, a * h);
        c.moveTo(0, b * h); c.lineTo(w, b * h);
      }
      // Two-tone outline stays visible over both light and dark image content.
      c.strokeStyle = "#111";
      c.lineWidth = 6 / zoom;
      c.stroke();
      c.strokeStyle = "#fff";
      c.lineWidth = 2 / zoom;
      c.stroke();
    }
    c.restore();
    c.strokeStyle = "white";
    c.lineWidth = 4;
    c.beginPath();
    c.moveTo(128, 144); c.lineTo(160, 144);
    c.moveTo(144, 128); c.lineTo(144, 160);
    c.stroke();
    c.strokeStyle = "#111";
    c.lineWidth = 2;
    c.stroke();
    loupeFrame = requestAnimationFrame(draw);
  };
  loupeFrame = requestAnimationFrame(draw);
}
stage.onpointerdown = (e) => {
  if (e.target.closest("#fit") || !project || busy || operationAnimating) return;
  cancelEdgeSnap();
  cancelZoomFit();
  e.preventDefault();
  if (pickingImageColor) {
    const p = point(e);
    if (p.x < px || p.y < py || p.x >= px + canvas.width * scale || p.y >= py + canvas.height * scale) return;
    const ip = imagePoint(p);
    const pixel = exportCanvas().getContext("2d").getImageData(Math.floor(ip.x), Math.floor(ip.y), 1, 1).data;
    const color = "#" + [...pixel.slice(0, 3)].map((v) => v.toString(16).padStart(2, "0")).join("");
    pickingImageColor = false;
    stage.classList.remove("picking-color");
    wheel.color.hexString = color;
    editHaptic("tick");
    $("#colorHex").value = color;
    $("#colorDialog").returnValue = "";
    $("#colorDialog").showModal();
    return;
  }
  stage.setPointerCapture(e.pointerId);
  const p = point(e);
  pointers.set(e.pointerId, p);
  if (pointers.size === 2) {
    hideLoupe();
    cancelBoxGesture();
    $("#redaction").style.display = "none";
    const [p1, p2] = [...pointers.values()],
      cx = (p1.x + p2.x) / 2,
      cy = (p1.y + p2.y) / 2;
    gesture = {
      kind: "pinch",
      cx, cy,
      dist: Math.hypot(p1.x - p2.x, p1.y - p2.y),
      scale,
      x: (cx - px) / scale,
      y: (cy - py) / scale,
    };
    return;
  }
  const target = e.target,
    corner = target.dataset.corner,
    edge = target.dataset.edge;
  if (mode === "redact") {
    const ip = imagePoint(p),
      hit = lastHit(ip);
    if (target.dataset.boxCorner && selectedBox !== null) {
      editHaptic("tick");
      gesture = {
        kind: "boxResize",
        corner: target.dataset.boxCorner,
        index: selectedBox,
        original: { ...boxes[selectedBox] },
        before: snapshot(),
        start: p,
        ip,
      };
      return;
    }
    if (hit >= 0) {
      const newlySelected = selectedBox !== hit;
      selectedBox = hit;
      redactColor = boxes[hit].color;
      redactTexture = boxes[hit].texture === 9 ? 0 : boxes[hit].texture || 0;
      gesture = {
        kind: "boxMove",
        newlySelected,
        index: hit,
        original: { ...boxes[hit] },
        before: snapshot(),
        start: p,
        ip,
      };
      update();
      return;
    }
    selectedBox = null;
    update();
  }
  const ip = imagePoint(p);
  const insideSelection =
    mode === "crop"
      ? ip.x >= l * canvas.width &&
        ip.x <= r * canvas.width &&
        ip.y >= t * canvas.height &&
        ip.y <= d * canvas.height
      : mode === "cut" &&
        (direction === "vertical"
          ? ip.x >= a * canvas.width && ip.x <= b * canvas.width
          : ip.y >= a * canvas.height && ip.y <= b * canvas.height);
  const insideImage =
    p.x >= px &&
    p.x <= px + canvas.width * scale &&
    p.y >= py &&
    p.y <= py + canvas.height * scale;
  gesture = {
    samples: [{ ...p, time: e.timeStamp }],
    selection: { a, b, l, r, t, d },
    kind: corner
      ? "corner"
      : edge
        ? "edge"
        : target.classList.contains("handle")
          ? "handle"
          : mode === "redact"
            ? "redact"
            : insideImage && insideSelection
              ? "selectionMove"
              : "pan",
    corner,
    edge,
    last: target.classList.contains("last"),
    start: p,
    ip: imagePoint(p),
    px,
    py,
  };
  if ((mode === "cut" || mode === "crop") &&
      ["handle", "corner", "edge"].includes(gesture.kind)) editHaptic("tick");
};
function newTextureSeed() {
  return (crypto.getRandomValues(new Uint32Array(1))[0] & 0x7fffffff) || 1;
}
function draftMarkerPreview(g, width, height) {
  const vertical = redactTexture === 5 && height > width;
  const key = vertical ? "vertical" : "horizontal";
  g.texturePreviews ??= {};
  return g.texturePreviews[key] ??= textureImage(redactColor, redactTexture, vertical ? 96 : 128, vertical ? 128 : 96, project.nextBoxId);
}
stage.onpointermove = (e) => {
  if (!pointers.has(e.pointerId) || !gesture) return;
  const p = point(e);
  pointers.set(e.pointerId, p);
  const g = gesture;
  g.pointer = p;
  showLoupe(p);
  if (g.samples) {
    for (const sample of e.getCoalescedEvents?.() || []) {
      g.samples.push({ ...point(sample), time: sample.timeStamp });
    }
    g.samples.push({ ...p, time: e.timeStamp });
    g.samples = g.samples.filter((sample) => sample.time >= e.timeStamp - 120);
  }
  if (["handle", "corner", "edge"].includes(g.kind) && !edgeFrame)
    edgeFrame = requestAnimationFrame(autoPan);
  if (g.kind === "pinch" && pointers.size === 2) {
    const [p1, p2] = [...pointers.values()];
    if (Math.abs(Math.hypot(p1.x-p2.x, p1.y-p2.y)-g.dist) > 6 ||
        Math.hypot((p1.x+p2.x)/2-g.cx, (p1.y+p2.y)/2-g.cy) > 6) learnImageGesture();
    scale = elasticScale(
      (g.scale * Math.hypot(p1.x - p2.x, p1.y - p2.y)) / g.dist,
      fitScale(),
      Math.max(8, fitScale()),
    );
    fitted = false;
    px = (p1.x + p2.x) / 2 - g.x * scale;
    py = (p1.y + p2.y) / 2 - g.y * scale;
    clampPan(true);
    view();
    return;
  }
  const ip = imagePoint(p);
  if (g.kind === "boxMove" || g.kind === "boxResize") {
    if (!g.changed && Math.hypot(p.x - g.start.x, p.y - g.start.y) < 3) return;
    if (!g.changed && g.kind === "boxMove") editHaptic("tick");
    g.changed = true;
    const original = g.original,
      box = boxes[g.index];
    if (g.kind === "boxMove") {
      box.x = Math.round(
        clamp(original.x + ip.x - g.ip.x, 0, canvas.width - original.w),
      );
      box.y = Math.round(
        clamp(original.y + ip.y - g.ip.y, 0, canvas.height - original.h),
      );
    } else {
      let left = original.x,
        right = original.x + original.w,
        top = original.y,
        bottom = original.y + original.h;
      const dx = ip.x - g.ip.x,
        dy = ip.y - g.ip.y;
      if (g.corner.includes("l"))
        left = clamp(Math.round(original.x + dx), 0, right - 1);
      else
        right = clamp(
          Math.round(original.x + original.w + dx),
          left + 1,
          canvas.width,
        );
      if (g.corner.includes("t"))
        top = clamp(Math.round(original.y + dy), 0, bottom - 1);
      else
        bottom = clamp(
          Math.round(original.y + original.h + dy),
          top + 1,
          canvas.height,
        );
      Object.assign(box, { x: left, y: top, w: right - left, h: bottom - top });
    }
    view();
    return;
  }
  const x = ip.x / canvas.width,
    y = ip.y / canvas.height;
  if (mode === "crop" && ["handle", "corner", "edge"].includes(g.kind) && dragCrop(g, x, y)) {
    update(); edgeArrivalHaptic(g);
  } else if (g.kind === "handle") {
    const rect = mode === "crop";
    if (rect) {
      if (g.last) d = clamp(y, t + 0.01, 1);
      else t = clamp(y, 0, d - 0.01);
    } else {
      const value = direction === "vertical" ? x : y;
      if (g.last) b = clamp(value, a + 0.01, 1);
      else a = clamp(value, 0, b - 0.01);
    }
    update();
    edgeArrivalHaptic(g);
  } else if (g.kind === "corner" || g.kind === "edge") {
    if (g.corner?.includes("l") || g.edge === "left") l = clamp(x, 0, r - 0.01);
    if (g.corner?.includes("r") || g.edge === "right")
      r = clamp(x, l + 0.01, 1);
    if (g.corner?.includes("t")) t = clamp(y, 0, d - 0.01);
    if (g.corner?.includes("b")) d = clamp(y, t + 0.01, 1);
    update();
    edgeArrivalHaptic(g);
  } else if (g.kind === "selectionMove") {
    if (!g.moveStarted) {
      if (Math.hypot(p.x - g.start.x, p.y - g.start.y) < 3) return;
      g.moveStarted = true;
      editHaptic("tick");
    }
    const original = g.selection;
    const dx = (p.x - g.start.x) / (scale * canvas.width);
    const dy = (p.y - g.start.y) / (scale * canvas.height);
    if (mode === "crop") {
      const width = original.r - original.l,
        height = original.d - original.t;
      l = clamp(original.l + dx, 0, 1 - width);
      r = l + width;
      t = clamp(original.t + dy, 0, 1 - height);
      d = t + height;
    } else {
      const extent = original.b - original.a;
      a = clamp(
        original.a + (direction === "vertical" ? dx : dy),
        0,
        1 - extent,
      );
      b = a + extent;
    }
    update();
    edgeArrivalHaptic(g);
  } else if (g.kind === "pan") {
    fitted = false;
    px = g.px + p.x - g.start.x;
    py = g.py + p.y - g.start.y;
    clampPan(true);
    view();
  } else if (g.kind === "redact") {
    if (!g.drawStarted) {
      if (Math.hypot(p.x - g.start.x, p.y - g.start.y) < 6) return;
      g.drawStarted = true;
    }
    const start = g.ip,
      box = $("#redaction");
    Object.assign(box.style, {
      display: "block",
      backgroundImage: [7,8,9].includes(redactTexture) ? textureImage(redactColor, redactTexture,
        Math.max(1, Math.round(Math.abs(start.x-ip.x))), Math.max(1, Math.round(Math.abs(start.y-ip.y))), redactTexture === 8 ? (g.textureSeed ??= newTextureSeed()) : project.nextBoxId, 65536)
        : draftMarkerPreview(g, Math.abs(start.x-ip.x), Math.abs(start.y-ip.y)),
      backgroundSize: "100% 100%",
      left: px + Math.min(start.x, ip.x) * scale + "px",
      top: py + Math.min(start.y, ip.y) * scale + "px",
      width: Math.abs(start.x - ip.x) * scale + "px",
      height: Math.abs(start.y - ip.y) * scale + "px",
    });
    g.end = ip;
  }
};
// Keep the opaque mask stationary; only its editing outline settles.
function settleRedaction(index) {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const box = boxes[index];
  if (!box) return;
  const cx = px + (box.x + box.w / 2) * scale;
  const cy = py + (box.y + box.h / 2) * scale;
  const controls = $("#boxesLayer").querySelectorAll(`.box-target[data-box="${index}"], .box-resize`);
  controls.forEach((control) => {
    control.style.transformOrigin = `${cx - parseFloat(control.style.left)}px ${cy - parseFloat(control.style.top)}px`;
    control.animate([
      { transform: "scale(1, 1)" },
      { transform: "scale(1.035, 0.97)", offset: 0.2 },
      { transform: "scale(0.98, 1.025)", offset: 0.43 },
      { transform: "scale(1.01, 0.99)", offset: 0.65 },
      { transform: "scale(0.997, 1.004)", offset: 0.82 },
      { transform: "scale(1, 1)" },
    ], { duration: 480, easing: "ease-in-out" });
  });
}
function finish(e) {
  hideLoupe();
  const g = gesture;
  if (g) g.finishing = true;
  let settlingBox = null;
  if (g?.kind === "boxMove" && g.newlySelected && !g.changed) editHaptic("tick");
  if ((g?.kind === "boxMove" || g?.kind === "boxResize") && g.changed) {
    const box = boxes[g.index];
    if (g.kind === "boxResize" && box.texture === 8 &&
        (box.w !== g.original.w || box.h !== g.original.h)) {
      box.textureSeed = newTextureSeed();
    }
    project.updateBox(box);
    editHaptic();
    settlingBox = g.index;
    dirty = true;
    syncProject();
    persist();
  }
  if (g?.kind === "redact" && g.end) {
    const x = Math.floor(Math.min(g.ip.x, g.end.x)),
      y = Math.floor(Math.min(g.ip.y, g.end.y)),
      w = Math.ceil(Math.max(g.ip.x, g.end.x)) - x,
      h = Math.ceil(Math.max(g.ip.y, g.end.y)) - y;
    if (w && h) {
      project.addBox({ x, y, w, h, color: redactColor, texture: redactTexture, ...(redactTexture === 8 ? {textureSeed:g.textureSeed ?? newTextureSeed()} : {}) });
      editHaptic();
      selectedBox = null;
      dirty = true;
      syncProject();
      selectedBox = boxes.length - 1;
      settlingBox = selectedBox;
      update();
      persist();
    }
  }
  $("#redaction").style.display = "none";
  pointers.delete(e.pointerId);
  gesture = null;
  if (["pinch", "pan"].includes(g?.kind)) settlePan();
  else if (scale < fitScale()) settleZoomToFit();
  if (g) snapResizeToEdge(g, e.timeStamp);
  if (mode === "crop" && ["handle", "corner", "edge", "selectionMove"].includes(g?.kind)) rememberCropSize();
  if (settlingBox !== null) settleRedaction(settlingBox);
}
stage.onpointerup = (e) => {
  stage.onpointermove(e);
  finish(e);
};
stage.onpointercancel = (e) => {
  hideLoupe();
  cancelBoxGesture();
  pointers.delete(e.pointerId);
  gesture = null;
  $("#redaction").style.display = "none";
  settlePan();
};
stage.addEventListener(
  "wheel",
  (e) => {
    e.preventDefault();
    if (!project || busy || operationAnimating) return;
    cancelZoomFit();
    const p = point(e),
      ip = { x: (p.x - px) / scale, y: (p.y - py) / scale };
    scale = elasticScale(
      scale * Math.exp(-e.deltaY * 0.002),
      fitScale(),
      Math.max(8, fitScale()),
    );
    fitted = false;
    px = p.x - ip.x * scale;
    py = p.y - ip.y * scale;
    clampPan();
    view();
    zoomFitTimer = setTimeout(settleZoomToFit, 120);
  },
  { passive: false },
);
let snapFrame = 0;
function cancelEdgeSnap() {
  cancelAnimationFrame(snapFrame);
  snapFrame = 0;
}
function edgeArrivalHaptic(g) {
  if (!["handle", "corner", "edge", "selectionMove"].includes(g.kind)) return;
  const values = { a, b, l, r, t, d };
  const keys = g.kind === "selectionMove"
    ? (mode === "crop" ? ["l", "r", "t", "d"] : ["a", "b"])
    : g.kind === "handle"
    ? [mode === "crop" ? (g.last ? "d" : "t") : (g.last ? "b" : "a")]
    : [
      ...(g.corner?.includes("l") || g.edge === "left" ? ["l"] : []),
      ...(g.corner?.includes("r") || g.edge === "right" ? ["r"] : []),
      ...(g.corner?.includes("t") ? ["t"] : []),
      ...(g.corner?.includes("b") ? ["d"] : []),
    ];
  const previous = g.edgeHapticValues || g.selection || values;
  const atEdge = value => value <= 0.000001 || value >= 0.999999;
  if (keys.some(key => atEdge(values[key]) && !atEdge(previous[key]))) editHaptic("tick");
  g.edgeHapticValues = values;
}
function snapResizeToEdge(g, releasedAt) {
  if (mode === "crop" && cropRatio()) return;
  if (!["handle", "corner", "edge"].includes(g.kind) || !g.samples) return;
  const velocity = releaseVelocity(g.samples, releasedAt);
  const from = { a, b, l, r, t, d },
    targets = {};
  const consider = (key, edge, axis) => {
    const extent = (axis === "x" ? canvas.width : canvas.height) * scale;
    const target = edgeSnapTarget(from[key], extent, velocity[axis], edge);
    if (target !== null) targets[key] = target;
  };
  if (g.kind === "handle") {
    consider(
      mode === "crop" ? (g.last ? "d" : "t") : g.last ? "b" : "a",
      g.last ? 1 : 0,
      mode === "cut" && direction === "vertical" ? "x" : "y",
    );
  } else {
    if (g.corner?.includes("l") || g.edge === "left") consider("l", 0, "x");
    if (g.corner?.includes("r") || g.edge === "right") consider("r", 1, "x");
    if (g.corner?.includes("t")) consider("t", 0, "y");
    if (g.corner?.includes("b")) consider("d", 1, "y");
  }
  if (!Object.keys(targets).length) return;
  cancelEdgeSnap();
  const selectedMode = mode,
    selectedDirection = direction,
    originalProject = project,
    originalRevision = project.revision,
    started = performance.now();
  const duration =
    platform.reduceMotion ||
    matchMedia("(prefers-reduced-motion: reduce)").matches
      ? 0
      : 220;
  const tick = (now) => {
    snapFrame = 0;
    if (
      gesture ||
      project !== originalProject ||
      project.revision !== originalRevision ||
      mode !== selectedMode ||
      direction !== selectedDirection
    )
      return;
    const progress = duration ? Math.min(1, (now - started) / duration) : 1;
    const eased = 1 - Math.pow(1 - progress, 3);
    const next = { ...from };
    for (const key of Object.keys(targets))
      next[key] = from[key] + (targets[key] - from[key]) * eased;
    ({ a, b, l, r, t, d } = next);
    if (mode === "crop") rememberCropSize();
    update();
    if (progress < 1) snapFrame = requestAnimationFrame(tick);
    edgeArrivalHaptic(g);
  };
  snapFrame = requestAnimationFrame(tick);
}
let edgeFrame = 0,
  lastEdgeTime = 0;
function autoPan(now) {
  edgeFrame = 0;
  const g = gesture;
  if (!g || !g.pointer || !["handle", "corner", "edge"].includes(g.kind)) {
    lastEdgeTime = 0;
    return;
  }
  const p = g.pointer,
    dt = Math.min(32, now - (lastEdgeTime || now));
  lastEdgeTime = now;
  const speed = (at, size) =>
    at < 36 ? (36 - at) / 36 : at > size - 36 ? -(at - size + 36) / 36 : 0;
  let dx = speed(p.x, stage.clientWidth) * dt * 0.45,
    dy = speed(p.y, stage.clientHeight) * dt * 0.45;
  if (g.kind === "handle") {
    if (direction === "vertical") dy = 0;
    else dx = 0;
  }
  const oldX = px,
    oldY = py;
  px += dx;
  py += dy;
  clampPan();
  if (px !== oldX || py !== oldY) {
    const ip = imagePoint(p),
      x = ip.x / canvas.width,
      y = ip.y / canvas.height;
    if (mode === "crop" && dragCrop(g, x, y)) {
      // Locked crop geometry follows the pointer during auto-pan too.
    } else if (g.kind === "handle") {
      const value = direction === "vertical" ? x : y;
      if (g.last) b = clamp(value, a + 0.01, 1);
      else a = clamp(value, 0, b - 0.01);
    } else {
      if (g.corner?.includes("l") || g.edge === "left")
        l = clamp(x, 0, r - 0.01);
      if (g.corner?.includes("r") || g.edge === "right")
        r = clamp(x, l + 0.01, 1);
      if (g.corner?.includes("t")) t = clamp(y, 0, d - 0.01);
      if (g.corner?.includes("b")) d = clamp(y, t + 0.01, 1);
    }
    update();
    edgeArrivalHaptic(g);
  }
  edgeFrame = requestAnimationFrame(autoPan);
}
function showSheet(panel) {
  panel.showModal();
  if (!platform.reduceMotion && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
    panel.animate([{ transform: "translateY(100%)" }, { transform: "translateY(0)" }],
      { duration: 220, easing: "cubic-bezier(.2,.8,.2,1)" });
  }
}

let pendingProjectAction = null;
let savedProjectHistory = null;
let projectSource = null;
function projectHistory() { return JSON.stringify(project.serialize()); }
function hasUnsavedProject() { return project && projectHistory() !== savedProjectHistory; }
function showReplaceImage() {
  $("#replaceDescription").textContent = "Save an editable project before closing?";
  showSheet($("#replaceImage"));
}
$("#replaceCancel").onclick = () => { pendingProjectAction = null; $("#replaceImage").close(); };
$("#replaceContinue").onclick = async () => {
  $("#replaceImage").close();
  const action = pendingProjectAction; pendingProjectAction = null;
  await action?.();
};
$("#replaceExport").onclick = async () => {
  if (await saveProject()) {
    $("#replaceImage").close();
    const action = pendingProjectAction; pendingProjectAction = null;
    await action?.();
  }
};
function requestProjectAction(action) {
  if (busy) return;
  if (hasUnsavedProject()) { pendingProjectAction = action; showReplaceImage(); }
  else return action();
}
async function openImage() {
  return requestProjectAction(chooseImage);
}
async function closeProject() {
  try {
    await documentOperations.run(async () => {
      await lastSave;
      await platform.clearSession();
      project = null; projectSource = null; boxes = []; selectedBox = null; dirty = false;
      savedProjectHistory = null;
      $("#fit").hidden = true;
      update();
    });
  } catch (error) { toast(error.message); }
}
async function saveProject(saveAs = false) {
  if (!project || busy) return false;
  try {
    // Open the picker directly from the user's tap.
    const filename = sourceName.replace(/\.[^.]+$/, "") + ".snip";
    let saved = false;
    await documentOperations.run(async () => {
      const destination = await (platform.prepareProjectSave?.(filename, saveAs) ?? platform.prepareSave?.(filename));
      const source = projectSource;
      const image = await new Promise((resolve, reject) => {
        const reader = new FileReader(); reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(reader.error); reader.readAsDataURL(source);
      });
      const state = sessionState();
      const blob = new Blob([JSON.stringify({ format: "snip", version: 1, image, state })], { type: "application/x-snip" });
      const result = platform.saveProject
        ? await platform.saveProject(blob, filename, destination)
        : await platform.exportPng(blob, "save", filename, destination);
      if (result.saved) { savedProjectHistory = projectHistory(); persist(); saved = true; toast("Project saved"); }
    });
    return saved;
  } catch (error) { if (error.name !== "AbortError") toast(error.message); return false; }
}
$("#saveProject").onclick = () => saveProject();
$("#saveProjectAs").onclick = () => saveProject(true);
$("#openProject").onclick = () => requestProjectAction(() => chooseImage("project"));
$("#closeProject").onclick = () => requestProjectAction(closeProject);
async function chooseImage(kind = "image") {
  if (busy) return;
  if (platform.native) {
    try {
      await documentOperations.run(async () => {
        const descriptor = await platform.open(kind);
        if (descriptor && !descriptor.canceled) {
          if ((kind === "project") !== !!descriptor.projectState) {
            await platform.release?.(descriptor);
            throw new Error(kind === "project" ? "Choose a .snip project file." : "Choose an image. Use Projects → Open for a snip project.");
          }
          await loadDescriptor(descriptor, descriptor.projectState);
        }
      });
    } catch (error) {
      toast(error.message);
    }
  } else if (kind === "project" && typeof window.showOpenFilePicker === "function") {
    try {
      await documentOperations.run(async () => {
        const { file, handle } = await platform.openFile(kind);
        await openBrowserFile(file, handle, kind);
      });
    } catch (error) { if (error.name !== "AbortError") toast(error.message); }
  } else $(kind === "project" ? "#projectFile" : "#file").click();
}
$("#open").onclick = openImage;
$("#empty").onclick = openImage;
async function openBrowserFile(file, handle = null, kind = "image") {
  const isProject = /\.snip$/i.test(file.name) || file.type === "application/x-snip";
  if (kind === "image" && (isProject || !file.type.startsWith("image/"))) throw new Error("Choose an image. Use Projects → Open for a snip project.");
  if (kind === "project" && !isProject) throw new Error("Choose a .snip project file.");
  if (kind === "project") {
    const saved = JSON.parse(await file.text());
    if (saved.format !== "snip" || saved.version !== 1 || !saved.image?.startsWith("data:image/png;base64,")) throw new Error("Invalid snip project");
    await loadDescriptor({ blob: new Blob([Uint8Array.from(atob(saved.image.slice(22)), char => char.charCodeAt(0))], { type: "image/png" }), name: saved.state.name, projectHandle: handle }, saved.state);
    savedProjectHistory = projectHistory(); persist();
  } else await loadDescriptor({ blob: file, name: file.name });
}
for (const [id, kind] of [["file", "image"], ["projectFile", "project"]]) {
  $(`#${id}`).onchange = async () => {
    const file = $(`#${id}`).files[0];
    if (file) try {
      await documentOperations.run(() => openBrowserFile(file, null, kind));
    } catch (error) { toast(error.message); }
    finally { $(`#${id}`).value = ""; }
  };
}
async function exportImage(action) {
  if (!project || busy) return;
  $("#exportSheet").close();
  try {
    await documentOperations.run(async () => {
      const filename = pngName($("#exportName").value);
      // Open synchronously from the Save click, before encoding consumes user activation.
      const destination = action === "save" ? await platform.prepareSave?.(filename) : null;
      const blob = await new Promise((resolve, reject) =>
        exportCanvas().toBlob(
          (blob) =>
            blob ? resolve(blob) : reject(new Error("Could not create PNG.")),
          "image/png",
        ),
      );
      if (!blob.size) throw new DOMException("Could not create PNG.", "EncodingError");
      const result = await platform.exportPng(blob, action, filename, destination);
      if (result?.saved) {
        dirty = false;
        persist();
        toast(platform.native || destination ? "PNG saved." : "PNG download started.");
      }
    });
  } catch (error) {
    if (error.name !== "AbortError")
      toast(error.message || "Could not export this image.");
  }
}
$("#save").onclick = () => exportImage("save");
$("#share").onclick = () => exportImage("share");
for (const id of ["save", "share", "replaceCancel", "closeExport", "settingsClose",
  "releaseNotesClose", "aboutClose", "close", "closeInstall"]) {
  $(`#${id}`).addEventListener("click", () => editHaptic("tick"));
}
let timer;
function toast(text) {
  $("#toast").textContent = text;
  $("#toast").style.display = "block";
  clearTimeout(timer);
  timer = setTimeout(() => ($("#toast").style.display = "none"), 3000);
}
const appMenu = $("#appMenu");
$("#menuOpen").addEventListener("click", () => editHaptic("tick"));
appMenu.classList.toggle("reduce-motion", !!platform.reduceMotion);
function showProjectMenu(show) {
  $("#mainMenu").hidden = show;
  $("#projectMenu").hidden = !show;
  $("#projectsOpen").setAttribute("aria-expanded", String(show));
}
$("#projectsOpen").onclick = () => { showProjectMenu(true); $("#projectsBack").focus(); };
$("#projectsBack").onclick = () => { showProjectMenu(false); $("#projectsOpen").focus(); };
appMenu.addEventListener("keydown", event => {
  if (!$("#projectMenu").hidden && (event.key === "ArrowLeft" || event.key === "Escape")) {
    event.preventDefault(); showProjectMenu(false); $("#projectsOpen").focus();
  }
});
appMenu.addEventListener("toggle", () => {
  if (!appMenu.matches(":popover-open")) showProjectMenu(false);
  $("#menuOpen").setAttribute("aria-expanded", String(appMenu.matches(":popover-open")));
});
appMenu.addEventListener("click", event => {
  const button = event.target.closest("button:not(:disabled)");
  if (!button) return;
  editHaptic("tick");
  if (!button.matches("#projectsOpen, #projectsBack")) appMenu.hidePopover();
}, { capture: true });
for (const id of ["settingsPanel", "exportSheet"]) {
  $(`#${id}`).addEventListener("close", () => $("#menuOpen").focus());
}
if (platform.watchAppUpdate) {
  const menuButton = $("#menuOpen");
  const updateItem = $("#appUpdateOpen");
  const notice = $("#appUpdateNotice");
  const download = $("#appUpdateDownload");
  const updateError = $("#appUpdateError");

  function closeNotice() {
    notice.hidden = true;
    updateError.hidden = true;
    menuButton.focus();
  }

  platform.watchAppUpdate(available => {
    const wasAvailable = !updateItem.hidden;
    updateItem.hidden = !available;
    menuButton.classList.toggle("has-app-update", available);
    if (available) menuButton.setAttribute("aria-describedby", "appUpdateTitle");
    else menuButton.removeAttribute("aria-describedby");
    if (!available || !wasAvailable) {
      notice.hidden = !available;
      updateError.hidden = true;
    }
  });
  $("#appUpdateLater").onclick = closeNotice;
  updateItem.onclick = download.onclick = async () => {
    updateItem.disabled = download.disabled = true;
    updateError.hidden = true;
    try {
      await platform.openAppUpdate();
      closeNotice();
    } catch (error) {
      updateError.textContent = error.message;
      updateError.hidden = false;
      notice.hidden = updateItem.hidden;
    } finally {
      updateItem.disabled = download.disabled = false;
    }
  };
}
const releaseNotesReady = setupReleaseNotes(document, platform, showSheet);
$("#aboutOpen").onclick = () => showSheet($("#about"));
$("#aboutClose").onclick = () => $("#about").close();
$("#about").addEventListener("click", event => {
  if (event.target === $("#about")) $("#about").close();
});
$("#about").addEventListener("close", () => {
  $("#menuOpen").focus();
  if (firstAboutPending) {
    firstAboutPending = false;
    platform.setAboutSeen().catch(() => {});
    if (project) showGestureHint();
  }
});
$("#settingsHelp").onclick = () => {
  $("#settingsPanel").close();
  showSheet($("#notes"));
};
$("#notes").addEventListener("close", () => {
  $("#menuOpen").focus();
});
$("#close").onclick = () => $("#notes").close();
let appearance = window.snipTheme.appearance, palette = window.snipTheme.palette;
const systemAppearance = matchMedia("(prefers-color-scheme: dark)");
function showAppearance() {
  const dark = window.snipTheme.apply(palette, appearance);
  document.querySelectorAll("[data-appearance]").forEach((button) => button.setAttribute("aria-pressed", String(button.dataset.appearance === appearance)));
  document.querySelectorAll("button[data-palette]").forEach((button) => button.setAttribute("aria-pressed", String(button.dataset.palette === palette)));
  const label = dark ? "Switch to light mode" : "Switch to dark mode";
  const symbol = dark
    ? '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/>'
    : '<path d="M20.5 13.3A9 9 0 0 1 10.7 3.5a9 9 0 1 0 9.8 9.8Z"/>';
  $("#toggleTheme").innerHTML =
    '<svg viewBox="0 0 24 24" aria-hidden="true">' + symbol + "</svg>";
  $("#toggleTheme").setAttribute("aria-label", label);
  $("#toggleTheme").dataset.tip = label;
  return dark;
}
async function chooseAppearance(next) {
  const chosen = ["light", "dark", "system"].includes(next) ? next : "system";
  if (chosen !== appearance) editHaptic("tick");
  appearance = chosen;
  const dark = showAppearance();
  try {
    await platform.setAppearance(appearance, dark);
  } catch {
    toast("Appearance changed, but could not be remembered.");
  }
}
$("#toggleTheme").onclick = () =>
  chooseAppearance(
    appearance === "dark" ||
      (appearance === "system" && systemAppearance.matches)
      ? "light"
      : "dark",
  );
$("#appearanceOptions").onclick = (event) => {
  const button = event.target.closest("[data-appearance]");
  if (button) chooseAppearance(button.dataset.appearance);
};
for (const [id, theme] of Object.entries(palettes)) {
  const button = document.createElement("button");
  button.dataset.palette = id;
  button.setAttribute("aria-pressed", String(id === palette));
  const swatch = document.createElement("span"); swatch.style.backgroundColor = theme.swatch;
  const label = document.createElement("span"); label.textContent = theme.name;
  button.append(swatch, label);
  button.onclick = async () => {
    if (palette !== id) editHaptic("tick");
    palette = id;
    const dark = showAppearance();
    try { await platform.setPalette(id); await platform.setAppearance(appearance, dark); }
    catch { toast("Theme changed, but could not be remembered."); }
  };
  $("#paletteOptions").append(button);
}
$("#settingsOpen").onclick = () => {
  showSheet($("#settingsPanel"));
};
$("#settingsClose").onclick = () => $("#settingsPanel").close();
$("#settingsPanel").onclick = (event) => { if (event.target === $("#settingsPanel")) $("#settingsPanel").close(); };

systemAppearance.addEventListener("change", () => {
  if (appearance === "system") chooseAppearance("system");
});
showAppearance();
$("#fit").onclick = () => { editHaptic("tick"); animateFit(); };
$("#reset").onclick = loadSample;
$("#emptySample").onclick = loadSample;
new ResizeObserver(() => {
  if (drawerResizing || zoomFitFrame) return;
  if (fitted) fit();
  else {
    clampPan();
    view();
  }
}).observe(stage);
function sessionState() {
  return {
    ...project.serialize(),
    mode,
    direction,
    cutStyle,
    cutColor,
    redactColor,
    redactTexture,
    dirty,
    savedProjectHistory,
    name: sourceName,
  };
}
function persist() {
  if (!project) return;
  lastSave = platform.saveSession(sessionState()).catch((error) => {
    toast(
      error.message ||
        "Session could not be saved. Export a PNG before leaving.",
    );
    throw error;
  });
  lastSave.catch(() => {});
}
async function loadDescriptor(descriptor, state = null) {
  if (state && state.version !== 1)
    throw new Error("This session needs a newer version of snip.");
  // The caller owns the document operation. Finish any old visual transition
  // before replacing the canvas and gesture state it refers to.
  await operationAnimation;
  let url, ownsUrl = false;
  try {
    const originalPng = platform.native
      ? await platform.sourceBlob(descriptor)
      : await reusablePng(descriptor.blob);
    ownsUrl = Boolean(originalPng || !descriptor.url);
    url = ownsUrl ? URL.createObjectURL(originalPng || descriptor.blob) : descriptor.url;
    const image = new Image();
    await new Promise((resolve, reject) => {
      image.onload = resolve;
      image.onerror = () =>
        reject(new Error("Could not open this image. Try a PNG or JPEG."));
      image.src = url;
    });
    // Let pending progress feedback paint before pixel readback and encoding.
    await new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));
    const input = document.createElement("canvas");
    input.width = image.naturalWidth;
    input.height = image.naturalHeight;
    const inputContext = input.getContext("2d", { willReadFrequently: true });
    inputContext.drawImage(image, 0, 0);
    const pixels = inputContext.getImageData(0, 0, input.width, input.height);
    const next = new Project(pixels, state?.edits || [], state?.redo || [], { sourceOwnership: "transfer" });
    // Reuse static PNGs from native storage, uploads, samples and saved projects.
    // Other formats and animated PNG snapshots still need normalization.
    const pngBlob = originalPng
        ? originalPng
      : await new Promise((resolve, reject) =>
          input.toBlob(
            (blob) =>
              blob
                ? resolve(blob)
                : reject(new Error("This image could not be stored.")),
            "image/png",
          ),
        );
    await platform.adopt(descriptor, pngBlob);
    project = next;
    projectSource = pngBlob;
    savedProjectHistory = descriptor.projectState ? projectHistory() : state?.savedProjectHistory ?? null;
    sourceName = descriptor.name || state?.name || "Screenshot";
    mode = state?.mode || "cut";
    direction = state?.direction || "horizontal";
    cutStyle = [1,2].includes(state?.cutStyle) ? state.cutStyle : 0;
    cutColor = /^#[0-9a-f]{6}$/i.test(state?.cutColor) ? state.cutColor : "#fffcf5";
    redactColor = state?.redactColor || "#000000";
    redactTexture = [0,4,5,6,7,8].includes(state?.redactTexture) ? state.redactTexture : state?.redactTexture === 3 ? 6 : 0;
    dirty = state?.dirty || false;
    boxes = [];
    selectedBox = null;
    syncProject(false);
    persist();
    showGestureHint();
  } finally {
    if (url && ownsUrl) URL.revokeObjectURL(url);
    // End the pending-import lease on success or failure. The native adapter
    // separately protects the active document and last committed session.
    try { await platform.release?.(descriptor); } catch { /* Retry on native maintenance/restart. */ }
  }
}
async function loadSample() {
  if (busy) return;
  if (dirty && !confirm("Replace the current image with the sample?")) return;
  try {
    await documentOperations.run(async () => {
      const descriptor = await platform.sample();
      await loadDescriptor(descriptor, descriptor.projectState);
      $("#notes").close();
    });
  } catch (error) {
    toast(error.message);
  }
}
function lastHit(point) {
  for (let i = boxes.length - 1; i >= 0; i--) {
    const box = boxes[i];
    if (
      point.x >= box.x &&
      point.x <= box.x + box.w &&
      point.y >= box.y &&
      point.y <= box.y + box.h
    )
      return i;
  }
  return -1;
}
window.addEventListener("snap-import", async (event) => {
  try {
    await documentOperations.run(async () => {
      // Confirm when this import owns the document, after prior saves/imports.
      if (hasUnsavedProject() && !confirm("Open this image? Unsaved project changes will be discarded.")) {
        try { await platform.release?.(event.detail); } catch { /* Nonessential cleanup. */ }
        return;
      }
      await loadDescriptor(event.detail, event.detail.projectState);
    });
  } catch (error) {
    toast(error.message);
  }
});
const androidLink = $("#androidLink");
androidLink.href = androidStoreUrl || androidApkUrl;
androidLink.textContent = androidStoreUrl
  ? "Get it on Google Play"
  : "Download Android APK";
androidLink.hidden = platform.native;
const installDialog = $("#installDialog");
const installDownload = $("#installDownload");
installDownload.href = androidLink.href;
installDownload.textContent = androidLink.textContent;
androidLink.onclick = (event) => {
  event.preventDefault();
  installDialog.showModal();
};
$("#closeInstall").onclick = () => installDialog.close();
installDialog.onclick = (event) => {
  if (event.target !== installDialog) return;
  const bounds = installDialog.getBoundingClientRect();
  if (event.clientX < bounds.left || event.clientX > bounds.right ||
      event.clientY < bounds.top || event.clientY > bounds.bottom) installDialog.close();
};


[
  ["open", "open", "Open Image", "Open a screenshot from your device."],
  ["undo", "undo", "Undo", "Undo the last edit."],
  ["redo", "redo", "Redo", "Restore the last undone edit."],
  [
    "save",
    "save",
    "Save PNG",
    "Choose where to save a PNG copy.",
  ],
  ["share", "share", "Share", "Share a PNG copy of your edited image."],
].forEach(([id, name, text, tip]) => labelButton($("#" + id), name, text, tip));
document.querySelectorAll("[data-mode]").forEach((el) =>
  labelButton(
    el,
    el.dataset.mode,
    el.textContent,
    {
      cut: "Move the strip or adjust its handles, then tap Apply cut.",
      resize: "Choose a percentage, then tap Apply resize.",
      crop: "Move the crop or adjust its edges, then tap Apply crop.",
      redact:
        "Draw a box to hide an area. Tap a box to adjust it.",
    }[el.dataset.mode],
  ),
);
document
  .querySelectorAll("[data-dir]")
  .forEach((el) =>
    labelButton(
      el,
      el.dataset.dir,
      el.textContent,
      el.dataset.dir === "horizontal"
        ? "Select a horizontal strip to remove."
        : "Select a vertical strip to remove.",
    ),
  );

const tooltip = document.createElement("div");
tooltip.id = "tooltip";
tooltip.setAttribute("role", "tooltip");
tooltip.hidden = true;
document.body.append(tooltip);
let holdTimer,
  hideTimer,
  heldButton = null,
  shownButton = null,
  holdStart,
  keyboardInput = false;
function hideTip() {
  clearTimeout(holdTimer);
  clearTimeout(hideTimer);
  tooltip.hidden = true;
  if (shownButton) shownButton.removeAttribute("aria-describedby");
  shownButton = null;
}
function showTip(button) {
  hideTip();
  if (button.disabled) return;
  shownButton = button;
  tooltip.textContent = button.dataset.tip;
  tooltip.hidden = false;
  button.setAttribute("aria-describedby", "tooltip");
  const box = button.getBoundingClientRect(),
    width = tooltip.offsetWidth,
    height = tooltip.offsetHeight;
  tooltip.style.left =
    Math.max(
      8,
      Math.min(innerWidth - width - 8, box.left + box.width / 2 - width / 2),
    ) + "px";
  tooltip.style.top =
    (box.top > height + 16 ? box.top - height - 8 : box.bottom + 8) + "px";
  hideTimer = setTimeout(hideTip, 4500);
}
document.addEventListener("pointerdown", (e) => {
  keyboardInput = false;
  hideTip();
  const button = e.target.closest("button[data-tip]");
  if (!button || button.disabled) return;
  holdStart = { x: e.clientX, y: e.clientY };
  holdTimer = setTimeout(() => {
    heldButton = button;
    showTip(button);
  }, 500);
});
document.addEventListener("pointermove", (e) => {
  if (
    holdStart &&
    Math.hypot(e.clientX - holdStart.x, e.clientY - holdStart.y) > 10
  )
    clearTimeout(holdTimer);
});
document.addEventListener("pointerup", () => {
  clearTimeout(holdTimer);
  holdStart = null;
  if (heldButton) setTimeout(() => (heldButton = null), 600);
});
document.addEventListener("pointercancel", () => {
  hideTip();
  heldButton = null;
});
document.addEventListener(
  "click",
  (e) => {
    if (heldButton && e.target.closest("button") === heldButton) {
      e.preventDefault();
      e.stopImmediatePropagation();
      heldButton = null;
    }
  },
  true,
);
document.addEventListener("contextmenu", (e) => {
  if (e.target.closest("[data-tip]")) e.preventDefault();
});
document.addEventListener("focusin", (e) => {
  if (keyboardInput && e.target.matches("button[data-tip]")) showTip(e.target);
});
document.addEventListener("focusout", hideTip);
document.addEventListener("keydown", (e) => {
  keyboardInput = true;
  if (e.key === "Escape") hideTip();
});
window.addEventListener("resize", hideTip);
document.addEventListener("scroll", hideTip, true);

function chooseRedactColor(color, feedback = true) {
  if (feedback && color.toLowerCase() !== redactColor.toLowerCase()) editHaptic("tick");
  if (selectedBox !== null && boxes[selectedBox].color !== color) {
    project.updateBox({ ...boxes[selectedBox], color });
    dirty = true;
    syncProject();
  }
  redactColor = color;
  update();
  persist();
}
let wheel = null, pickingImageColor = false, colorTarget = "redact";
function openColorPicker(target) {
  editHaptic("tick");
  colorTarget = target;
  const currentColor = target === "cut" ? cutColor : redactColor;
  pickingImageColor = false;
  stage.classList.remove("picking-color");
  if (!wheel) {
    wheel = new iro.ColorPicker("#colorWheel", { width: 220, color: redactColor, borderWidth: 1, borderColor: "#888" });
    wheel.on("color:change", (color) => {
      $("#colorHex").value = color.hexString;
      document.querySelectorAll("#colorPresets .swatch").forEach((button) => button.setAttribute("aria-pressed", String(button.style.getPropertyValue("--swatch").trim() === color.hexString.toLowerCase())));
    });
  }
  wheel.color.hexString = currentColor;
  $("#colorHex").value = currentColor;
  $("#colorDialog").returnValue = "";
  $("#colorDialog").showModal();
};
$("#customColor").onclick = () => openColorPicker("redact");
$("#cutColor").onclick = () => openColorPicker("cut");
for (const preset of document.querySelectorAll("#redactOptions [data-color]")) {
  const button = preset.cloneNode(true);
  button.type = "button";
  button.removeAttribute("data-color");
  button.removeAttribute("data-tip");
  button.onclick = () => {
    if (wheel.color.hexString.toLowerCase() !== preset.dataset.color.toLowerCase()) editHaptic("tick");
    wheel.color.hexString = preset.dataset.color;
  };
  $("#colorPresets").append(button);
}
$("#colorHex").oninput = (event) => {
  if (/^#[0-9a-f]{6}$/i.test(event.target.value)) wheel.color.hexString = event.target.value;
};
$("#useCustomColor").addEventListener("click", () => editHaptic("tick"));
$("#colorDialog").querySelector('button[value="cancel"]').addEventListener("click", () => editHaptic("tick"));
$("#colorDialog").addEventListener("cancel", () => editHaptic("tick"));
$("#colorDialog").addEventListener("close", () => {
  if ($("#colorDialog").returnValue === "apply") {
    const color = wheel.color.hexString.toLowerCase();
    if (colorTarget === "cut") {
      cutColor = color; update(); persist();
    }
    else chooseRedactColor(color, false);
  }
});
$("#pickImageColor").onclick = () => {
  editHaptic("tick");
  $("#colorDialog").close("sample");
  pickingImageColor = true;
  stage.classList.add("picking-color");
  toast("Tap your image to pick a color. Tap the color wheel to cancel.");
};
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && pickingImageColor) {
    pickingImageColor = false;
    stage.classList.remove("picking-color");
  }
});
$("#textureOptions").onclick = (event) => {
  const button = event.target.closest("[data-texture]");
  if (!button) return;
  if (redactTexture === Number(button.dataset.texture)) return;
  editHaptic("tick");
  redactTexture = Number(button.dataset.texture);
  if (selectedBox !== null) {
    project.updateBox({ ...boxes[selectedBox], texture: redactTexture, ...(redactTexture === 8 && !boxes[selectedBox].textureSeed ? {textureSeed:newTextureSeed()} : {}) });
    dirty = true;
    syncProject();
  }
  update();
  persist();
};
$("#redactOptions").onclick = (e) => {
  const button = e.target.closest("[data-color]");
  if (button) chooseRedactColor(button.dataset.color);
};

function cancelBoxGesture() {
  if (gesture) gesture.finishing = true;
  if (gesture?.kind === "selectionMove") {
    ({ a, b, l, r, t, d } = gesture.selection);
    update();
  }
  if (
    gesture?.changed &&
    (gesture.kind === "boxMove" || gesture.kind === "boxResize")
  ) {
    boxes = structuredClone(gesture.before.boxes);
    renderImage();
    view();
  }
}

$("#deleteBox").onclick = () => {
  if (selectedBox === null) return;
  project.deleteBox(boxes[selectedBox].id);
  editHaptic("delete");
  selectedBox = null;
  dirty = true;
  syncProject();
  persist();
};
document.addEventListener("keydown", (e) => {
  if (mode !== "redact" || $("#notes").open || selectedBox === null) return;
  if (e.key === "Escape") {
    selectedBox = null;
    update();
  } else if (
    (e.key === "Delete" || e.key === "Backspace") &&
    !e.target.matches("input,select,textarea")
  ) {
    e.preventDefault();
    $("#deleteBox").click();
  }
});

labelButton(
  $("#export"),
  "save",
  "Export",
  "Save or share a PNG copy of your edited image.",
);
$("#export").onclick = () => {
  $("#exportName").value = defaultExportName();
  $("#exportNameRow").hidden = platform.native || typeof window.showSaveFilePicker === "function";
  showSheet($("#exportSheet"));
};
$("#closeExport").onclick = () => $("#exportSheet").close();
$("#exportSheet").onclick = (e) => {
  if (e.target === $("#exportSheet")) $("#exportSheet").close();
};

let operationAnimating = false;
let operationAnimation = Promise.resolve();
function captureOperation() {
  if (
    platform.reduceMotion ||
    matchMedia("(prefers-reduced-motion: reduce)").matches
  )
    return null;
  return {
    image: exportCanvas(),
    width: canvas.width,
    height: canvas.height,
    scale,
    x: px,
    y: py,
  };
}
function animateOperation(before, region) {
  if (!before) return;
  const overlay = document.createElement("div");
  overlay.className = "operation-overlay";
  stage.append(overlay);
  const wrap = $("#imageWrap"),
    controls = $("#boxesLayer"),
    app = $(".app");
  operationAnimating = true;
  app.inert = true;
  wrap.style.visibility = "hidden";
  controls.style.visibility = "hidden";
  const animations = [],
    duration = 240,
    exitDuration = 220,
    isCut = region.type === "cut",
    easing = "cubic-bezier(.2,.7,.25,1)";
  function piece(x, y, w, h, destX, destY, remove = false) {
    if (w <= 0 || h <= 0) return;
    const el = document.createElement("div");
    el.className = "operation-piece";
    Object.assign(el.style, {
      left: before.x + x * before.scale + "px",
      top: before.y + y * before.scale + "px",
      width: w * before.scale + "px",
      height: h * before.scale + "px",
    });
    // Animation needs screen-sized pixels, not a synchronous full-image PNG.
    // Keep the flattened snapshot local and copy only each visible piece.
    const image = document.createElement("canvas");
    const density = Math.min(2, window.devicePixelRatio || 1);
    image.width = Math.max(1, Math.min(w, Math.ceil(w * before.scale * density)));
    image.height = Math.max(1, Math.min(h, Math.ceil(h * before.scale * density)));
    image.style.cssText = "display:block;width:100%;height:100%";
    image.getContext("2d").drawImage(before.image, x, y, w, h, 0, 0, image.width, image.height);
    el.append(image);
    overlay.append(el);
    if (isCut && remove) el.style.zIndex = "1";
    // Slide along the strip's long axis until its trailing edge clears the stage.
    const exitTransform = region.vertical
      ? `translateY(${Math.max(0, stage.clientHeight - (before.y + y * before.scale)) + 16}px)`
      : `translateX(${Math.max(0, stage.clientWidth - (before.x + x * before.scale)) + 16}px)`;
    const target = remove
      ? { opacity: isCut ? 1 : 0, transform: isCut ? exitTransform : "scale(1)" }
      : {
          opacity: 1,
          transform: `translate(${px + destX * scale - (before.x + x * before.scale)}px,${py + destY * scale - (before.y + y * before.scale)}px) scale(${scale / before.scale})`,
        };
    animations.push(
      el.animate(
        [{ opacity: 1, transform: "translate(0px,0px) scale(1)" }, target],
        {
          duration: remove ? (isCut ? exitDuration : 160) : duration,
          delay: isCut && !remove ? exitDuration : 0,
          easing,
          fill: "both",
        },
      ).finished,
    );
  }
  const w = before.width,
    h = before.height;
  if (region.type === "cut") {
    const { start, end, vertical } = region;
    if (vertical) {
      piece(start, 0, end - start, h, 0, 0, true);
      piece(0, 0, start, h, 0, 0);
      piece(end, 0, w - end, h, start, 0);
    } else {
      piece(0, start, w, end - start, 0, 0, true);
      piece(0, 0, w, start, 0, 0);
      piece(0, end, w, h - end, 0, start);
    }
  } else {
    const { x, y, w: cw, h: ch } = region;
    piece(0, 0, w, y, 0, 0, true);
    piece(0, y + ch, w, h - y - ch, 0, 0, true);
    piece(0, y, x, ch, 0, 0, true);
    piece(x + cw, y, w - x - cw, ch, 0, 0, true);
    piece(x, y, cw, ch, 0, 0);
  }
  operationAnimation = Promise.allSettled(animations).finally(() => {
    overlay.remove();
    wrap.style.visibility = "";
    controls.style.visibility = "";
    app.inert = false;
    operationAnimating = false;
  });
}

let processingTimer;
const documentOperations = createDocumentOperations((value) => {
  clearTimeout(processingTimer);
  if (value) {
    processingTimer = setTimeout(() => { $("#processingStatus").hidden = false; }, 700);
  } else {
    $("#processingStatus").hidden = true;
  }
  busy = value;
  if (value) {
    cancelEdgeSnap();
    cancelZoomFit();
    cancelBoxGesture();
    pointers.clear();
    gesture = null;
    $("#redaction").style.display = "none";
  }
  update();
});
const startup = documentOperations.run(async () => {
  try {
    await releaseNotesReady;
    const savedPalette = await platform.getPalette();
    palette = Object.hasOwn(palettes, savedPalette) ? savedPalette : "wasabi";
    const savedAppearance = await platform.getAppearance();
    appearance = ["light", "dark", "system"].includes(savedAppearance)
      ? savedAppearance
      : "system";
    const dark = showAppearance();
    if (platform.native) await platform.setAppearance(appearance, dark);
    gestureLearned = await platform.getGestureLearned();
    firstAboutPending = !(await platform.getAboutSeen());
    if (firstAboutPending) {
      showSheet($("#about"));
      await platform.setAboutSeen();
    }
    const restored = await platform.restore();
    if (restored?.descriptor)
      await loadDescriptor(restored.descriptor, restored.descriptor.projectState || restored.session);
  } catch (error) {
    toast(error.message);
  }
});
// The import listener and startup's document ownership are now installed. Drain
// any descriptors Android sent while the editor module was still loading.
platform.startImports?.();
window.Snip = {
  ready: startup,
  flush: () => lastSave,
  state: () => (project ? sessionState() : null),
};
window.addEventListener("pagehide", () => persist());
