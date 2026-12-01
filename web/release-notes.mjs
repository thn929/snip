import { releaseNotes } from "./release-notes-data.mjs";

const seenKey = "snip.releaseNotes.seen";

export async function setupReleaseNotes(document, platform, showSheet) {
  const button = document.querySelector("#releaseNotesOpen");
  const settings = document.querySelector("#menuOpen");
  const dialog = document.querySelector("#releaseNotes");
  const history = document.querySelector("#releaseNotesHistory");
  const latest = releaseNotes.find(release => release.id)?.id || "";
  let seen = "";
  try { seen = await platform.getNotesSeen() || ""; } catch {}

  function renderDot() {
    const unread = !!latest && (!/^\d{4}-\d{2}-\d{2}-\d{2}$/.test(seen) || latest > seen);
    settings.classList.toggle("has-release-notes", unread);
    settings.setAttribute("aria-label", unread ? "Menu, new updates" : "Menu");
    button.setAttribute("aria-label", unread ? "What’s new, unread updates" : "What’s new");
    document.querySelector("#releaseNotesDot").hidden = !unread;
  }

  if (!releaseNotes.length) {
    const empty = document.createElement("p");
    empty.textContent = "Nothing here yet.";
    history.append(empty);
  }
  for (const release of releaseNotes) {
    const section = document.createElement("section");
    section.className = "release-notes-entry";
    const heading = document.createElement("h3");
    heading.textContent = release.date;
    const list = document.createElement("ul");
    for (const change of release.changes) {
      const item = document.createElement("li");
      item.textContent = change;
      list.append(item);
    }
    section.append(heading, list);
    history.append(section);
  }
  button.onclick = async () => {
    showSheet(dialog);
    if (latest && (!/^\d{4}-\d{2}-\d{2}-\d{2}$/.test(seen) || latest > seen)) {
      seen = latest;
      renderDot();
      try { await platform.setNotesSeen(seen); } catch {}
    }
    renderDot();
  };
  document.querySelector("#releaseNotesClose").onclick = () => dialog.close();
  dialog.addEventListener("click", event => { if (event.target === dialog) dialog.close(); });
  dialog.addEventListener("close", () => settings.focus());
  document.defaultView.addEventListener("storage", event => {
    if (event.key === seenKey || event.key === null) {
      seen = event.newValue || "";
      renderDot();
    }
  });
  renderDot();
}
