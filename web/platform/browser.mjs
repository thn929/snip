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
  let projectHandle = null;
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
    async sample() {
      // Read the cacheable bundled PNG once and use it for both decoding and saving.
      const response = await fetch(new URL("../assets/sample-feed.25afb6cd3091.png", import.meta.url));
      if (!response.ok) throw new Error("Could not load the sample image. Please try again.");
      return { blob: await response.blob(), name: "Sample feed" };
    },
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
        descriptor: { blob: source, name: record.name, projectHandle: record.projectHandle },
        session: record.state,
      };
    },
    async adopt(descriptor, pngBlob) {
      source = pngBlob;
      projectHandle = descriptor.projectHandle || null;
      this.name = descriptor.name || "Screenshot";
    },
    async saveSession(state) {
      if (!source) return;
      const image = source,
        name = this.name || "Screenshot",
        handle = projectHandle;
      const database = await store();
      await new Promise((resolve, reject) => {
        const tx = database.transaction("sessions", "readwrite");
        tx.objectStore("sessions").put({ blob: image, name, state, projectHandle: handle }, "current");
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      });
    },
    async clearSession() {
      const database = await store();
      await new Promise((resolve, reject) => {
        const tx = database.transaction("sessions", "readwrite");
        tx.objectStore("sessions").delete("current");
        tx.oncomplete = resolve;
        tx.onabort = tx.onerror = () => reject(tx.error);
      });
      source = null; projectHandle = null;
    },
    async openFile(kind = "image") {
      const [handle] = await window.showOpenFilePicker({
        types: kind === "project"
          ? [{ description: "snip project", accept: { "application/x-snip": [".snip"] } }]
          : [{ description: "Image", accept: { "image/*": [".png", ".jpg", ".jpeg", ".webp", ".gif", ".bmp", ".avif", ".heic"] } }],
        excludeAcceptAllOption: true,
        multiple: false,
      });
      return { file: await handle.getFile(), handle };
    },
    async prepareProjectSave(filename, saveAs = false) {
      if (projectHandle && !saveAs) {
        // Request permission from the Save tap, including after session restore.
        if (await projectHandle.requestPermission({ mode: "readwrite" }) !== "granted")
          throw new DOMException("Permission to update this project was denied.", "NotAllowedError");
        return projectHandle;
      }
      return this.prepareSave(projectHandle?.name || filename);
    },
    async saveProject(blob, filename, destination) {
      const result = await this.exportPng(blob, "save", filename, destination);
      // Remember only after writing succeeds. PNG exports never replace this handle.
      if (result.saved && destination) projectHandle = destination;
      return result;
    },
    prepareSave(filename) {
      if (typeof window.showSaveFilePicker !== "function") return null;
      return window.showSaveFilePicker({
        suggestedName: filename,
        types: filename.endsWith(".snip")
          ? [{ description: "snip project", accept: { "application/x-snip": [".snip"] } }]
          : [{ description: "PNG image", accept: { "image/png": [".png"] } }],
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
