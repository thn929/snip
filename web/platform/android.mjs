// Only the Android shell at this exact local origin supplies a private message port.
export function androidPlatform() {
  let port,
    sourceId,
    sequence = 0;
  const requests = new Map();
  const pendingImports = [];
  let updateAvailable = false;
  let updateListener;
  let importsStarted = false;
  function deliverImport(descriptor) {
    window.dispatchEvent(new CustomEvent("snap-import", { detail: descriptor }));
  }
  const ready = new Promise((resolve, reject) => {
    const timeout = setTimeout(
      () =>
        reject(
          new Error(
            "Could not start the Android editor. Please update Android System WebView and reopen snip.",
          ),
        ),
      15000,
    );
    window.addEventListener("message", (event) => {
      if (event.data !== "snip-native-v1" || !event.ports[0] || port)
        return;
      port = event.ports[0];
      port.onmessage = ({ data }) => {
        const result = JSON.parse(data);
        if (result.event === "import") {
          if (importsStarted) deliverImport(result.payload);
          else pendingImports.push(result.payload);
          return;
        }
        if (result.event === "appUpdate") {
          updateAvailable = result.payload.available;
          updateListener?.(updateAvailable);
          return;
        }
        const request = requests.get(result.id);
        if (!request) return;
        requests.delete(result.id);
        clearTimeout(request.timer);
        if (result.error) request.reject(new Error(result.error));
        else request.resolve(result.payload);
      };
      port.start();
      clearTimeout(timeout);
      resolve();
    });
  });
  async function call(op, payload = {}) {
    await ready;
    return new Promise((resolve, reject) => {
      const id = ++sequence;
      const timer = setTimeout(
        () => {
          requests.delete(id);
          reject(new Error("Android operation timed out. Please try again."));
        },
        op === "open" || op === "finishExport" ? 300000 : 60000,
      );
      requests.set(id, { resolve, reject, timer });
      port.postMessage(JSON.stringify({ id, op, payload }));
    });
  }
  return {
    native: true,
    watchAppUpdate(listener) {
      updateListener = listener;
      listener(updateAvailable);
    },
    async openAppUpdate() { await call("openAppUpdate"); },
    async haptic(kind = "confirm") { await call("haptic", { kind }); },
    startImports() {
      importsStarted = true;
      for (const descriptor of pendingImports.splice(0)) deliverImport(descriptor);
    },
    async getNotesSeen() { return (await call("getNotesSeen")).seen; },
    async setNotesSeen(id) { await call("setNotesSeen", { id }); },
    async getAboutSeen() { return (await call("getAboutSeen")).seen; },
    async setAboutSeen() { await call("setAboutSeen"); },
    async getGestureLearned() { return (await call("getGestureLearned")).learned; },
    async setGestureLearned() { await call("setGestureLearned"); },
    async getPalette() { return (await call("getPalette")).palette; },
    async setPalette(palette) { await call("setPalette", {palette}); },
    async getAppearance() { return (await call("getAppearance")).appearance; },
    async setAppearance(appearance, dark) { await call("setAppearance", { appearance, dark, canvas: getComputedStyle(document.documentElement).getPropertyValue("--canvas").trim() }); },
    async restore() {
      const result = await call("bootstrap");
      this.reduceMotion = result.reduceMotion;
      document.documentElement.dataset.reducedMotion = String(
        !!result.reduceMotion,
      );
      return result;
    },
    async open(kind = "image") {
      return call("open", { kind });
    },
    async sample() { return call("sample"); },
    async sourceBlob(descriptor) {
      // Read native PNG bytes through the local message port, without network access.
      const parts = [];
      let offset = 0, total;
      do {
        const chunk = await call("readSourceChunk", { sourceId: descriptor.sourceId, offset });
        if (!Number.isSafeInteger(chunk.size) || chunk.size <= 0 || (total !== undefined && chunk.size !== total))
          throw new Error("App image storage returned an invalid PNG size.");
        total = chunk.size;
        const bytes = Uint8Array.from(atob(chunk.data), char => char.charCodeAt(0));
        if (bytes.length !== Math.min(65536, total - offset))
          throw new Error("App image storage returned an incomplete PNG.");
        parts.push(bytes); offset += bytes.length;
      } while (offset < total);
      return new Blob(parts, { type: "image/png" });
    },
    async adopt(descriptor) {
      await call("adoptSource", { sourceId: descriptor.sourceId, projectUri: descriptor.projectUri || "" });
      sourceId = descriptor.sourceId;
    },
    async release(descriptor) {
      if (descriptor.sourceId) await call("releaseSource", { sourceId: descriptor.sourceId });
    },
    async clearSession() { await call("clearSession"); sourceId = null; },
    async saveSession(state) {
      if (sourceId) await call("saveSession", { sourceId, state });
    },
    prepareProjectSave(filename, saveAs = false) { return { saveAs }; },
    async saveProject(blob, filename, destination) {
      return this.exportPng(blob, "save", filename, destination?.saveAs);
    },
    async exportPng(blob, action, filename, saveAs = false) {
      const { exportId } = await call("beginExport", { size: blob.size });
      try {
        for (let offset = 0; offset < blob.size; offset += 65536) {
          const bytes = new Uint8Array(
            await blob.slice(offset, offset + 65536).arrayBuffer(),
          );
          let binary = "";
          for (const byte of bytes) binary += String.fromCharCode(byte);
          await call("exportChunk", { exportId, data: btoa(binary) });
        }
        return await call("finishExport", { exportId, action, filename, project: filename.endsWith(".snip"), saveAs });
      } catch (error) {
        call("cancelExport", { exportId }).catch(() => {});
        throw error;
      }
    },
  };
}
