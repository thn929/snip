const openStore = () =>
  new Promise((resolve, reject) => {
    const request = indexedDB.open("snip-editor", 1);
    request.onupgradeneeded = () =>
      request.result.createObjectStore("sessions");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(
        new Error(
          "Browser storage is unavailable. You can still edit and export.",
        ),
      );
  });
export function browserPlatform() {
  let source = null,
    db = null;
  async function store() {
    // Share the opening promise so concurrent saves use one connection and its
    // transaction order. A failed open must remain retryable.
    if (!db) db = openStore().catch((error) => { db = null; throw error; });
    return db;
  }
  return {
    native: false,
    haptic(kind = "confirm") { navigator.vibrate?.(kind === "tick" ? 5 : kind === "delete" ? 12 : 8); },
    async getNotesSeen() { try { return localStorage.getItem("snip.releaseNotes.seen") || ""; } catch { return ""; } },
    async setNotesSeen(id) { localStorage.setItem("snip.releaseNotes.seen", id); },
    async getAboutSeen() { try { return localStorage.getItem("snip.about.seen") === "true"; } catch { return false; } },
    async setAboutSeen() { try { localStorage.setItem("snip.about.seen", "true"); } catch {} },
    async getGestureLearned() { try { return localStorage.getItem("snip-gesture-learned") === "true"; } catch { return false; } },
    async setGestureLearned() { try { localStorage.setItem("snip-gesture-learned", "true"); } catch {} },
    async getPalette() { try { return localStorage.getItem("snip-palette") || "wasabi"; } catch { return "wasabi"; } },
    async setPalette(value) { localStorage.setItem("snip-palette", value); },
    async getAppearance() {
      try { return localStorage.getItem("snip-appearance") || "system"; }
      catch { return "system"; }
    },
    async setAppearance(appearance) {
      try { localStorage.setItem("snip-appearance", appearance); } catch {}
    },
    async restore() {
      const database = await store();
      const record = await new Promise((resolve, reject) => {
        const request = database
          .transaction("sessions")
          .objectStore("sessions")
          .get("current");
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      if (!record) return null;
      source = record.blob;
      return {
        descriptor: { blob: source, name: record.name },
        session: record.state,
      };
    },
    async adopt(descriptor, pngBlob) {
      source = pngBlob;
      this.name = descriptor.name || "Screenshot";
    },
    async saveSession(state) {
      if (!source) return;
      const image = source,
        name = this.name || "Screenshot";
      const database = await store();
      await new Promise((resolve, reject) => {
        const tx = database.transaction("sessions", "readwrite");
        tx.objectStore("sessions").put({ blob: image, name, state }, "current");
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      });
    },
    prepareSave(filename) {
      if (typeof window.showSaveFilePicker !== "function") return null;
      return window.showSaveFilePicker({
        suggestedName: filename,
        types: [{ description: "PNG image", accept: { "image/png": [".png"] } }],
        excludeAcceptAllOption: true,
      });
    },
    async exportPng(blob, action, filename, destination) {
      if (action === "share") {
        const file = new File([blob], "snip.png", { type: "image/png" });
        if (!navigator.canShare?.({ files: [file] }))
          throw new Error(
            "File sharing is unavailable in this browser. Choose Save PNG.",
          );
        await navigator.share({ files: [file] });
        return { saved: false };
      }
      if (destination) {
        const writable = await destination.createWritable();
        try {
          await writable.write(blob);
          await writable.close();
        } catch (error) {
          await writable.abort().catch(() => {});
          throw error;
        }
        return { saved: true };
      }
      const url = URL.createObjectURL(blob),
        link = document.createElement("a");
      link.href = url;
      link.download = filename;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
      return { saved: true };
    },
  };
}
