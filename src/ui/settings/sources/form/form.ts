/*
 * Valida, crea y edita fuentes, y conserva el borrador del formulario.
 */
// Validación, alta, edición y borrador del formulario de fuentes.

async function validateFeed(url) {
  // El permiso global HTTP(S) se solicita al instalar para evitar avisos por dominio y mantener el alta en el popup.
  let response;
  try {
    response = await fetch(url, { credentials: "include", cache: "no-store" });
  } catch {
    throw new Error("No se pudo acceder al feed. Comprueba la URL, la conexión o la autenticación.");
  }
  if (!response.ok) throw new Error(`El servidor respondió con HTTP ${response.status}.`);
  return parseFeedItems(await response.text(), url, "")
    .filter((item) => item.title && item.id && isHttpUrl(item.url))
    .map((item) => ({ ...item, unread: true }))
    .slice(0, 150);
}

$("feed-form").onsubmit = async (event) => {
  event.preventDefault();
  const form = event.currentTarget as HTMLFormElement;
  const submit = (event as SubmitEvent).submitter as HTMLButtonElement | null || form.querySelector<HTMLButtonElement>("button[type='submit']");
  const errorBox = $("feed-error");
  const statusBox = $("feed-status");
  errorBox.hidden = true;
  statusBox.hidden = true;
  const url = $("feed-url").value.trim();
  const tags = parseFeedTags($("feed-tags").value);
  submit.disabled = true;
  try {
    if (!tags.length) throw new Error("Añade al menos una categoría.");
    const parsed = new URL(url);
    if (!["http:", "https:"].includes(parsed.protocol) || parsed.username || parsed.password) throw new Error("Usa una URL HTTP(S) sin credenciales incrustadas.");
    statusBox.textContent = "Comprobando la URL del feed…";
    statusBox.hidden = false;
    const checkedItems = await validateFeed(url);
    const id = $("feed-id").value || crypto.randomUUID();
    const previous = feeds.find((feed) => feed.id === id);
    const sameUrl = previous?.url === url;
    const feed = {
      id, title: $("feed-title").value.trim(), url, tags,
      items: sameUrl ? previous.items : checkedItems,
      visits: previous?.visits || 0,
      initialized: sameUrl ? previous.initialized : true,
      error: ""
    };
    const existingTags = new Set(getAvailableTags());
    feeds = previous ? feeds.map((item) => item.id === id ? feed : item) : [...feeds, feed];
    const availableTags = new Set(getAvailableTags());
    const newTags = [...availableTags].filter((tag) => !existingTags.has(tag));
    selectedTags = [...new Set([...selectedTags.filter((tag) => availableTags.has(tag)), ...newTags])];
    preferences.selectedTags = selectedTags;
    preferences.badgeTags = preferences.badgeTags.filter((tag) => availableTags.has(tag));
    renderTagSuggestions();
    await save();
    if (contextFeedAdd) {
      const { suspendedFeedDraft } = await browser.storage.local.get("suspendedFeedDraft");
      if (suspendedFeedDraft) await browser.storage.local.set({ feedDraft: suspendedFeedDraft });
      else await browser.storage.local.remove("feedDraft");
      await browser.storage.local.remove(["pendingFeedLink", "suspendedFeedDraft"]);
      contextFeedAdd = false;
    } else {
      await browser.storage.local.remove("feedDraft");
    }
    form.reset(); $("feed-id").value = ""; resizeTagInput();
    $("manager").hidden = true;
    $("reader").hidden = false;
    updateReaderHeader();
    render();
  } catch (error) {
    statusBox.hidden = true;
    errorBox.textContent = error instanceof Error ? error.message : "No se pudo validar el feed.";
    errorBox.hidden = false;
  } finally {
    submit.disabled = false;
  }
};
const persistFeedDraft = (extra = {}) => currentManagerPage !== "source-form"
  ? browser.storage.local.remove("feedDraft")
  : browser.storage.local.set({ feedDraft: {
  id: $("feed-id").value,
  title: $("feed-title").value,
  url: $("feed-url").value,
  tags: $("feed-tags").value,
  scrollTop: $("manager").scrollTop,
  page: currentManagerPage,
  contextAdd: contextFeedAdd,
  ...extra
} });
["feed-title", "feed-url"].forEach((id) => {
  $(id).addEventListener("input", persistFeedDraft);
  $(id).addEventListener("change", persistFeedDraft);
});
$("feed-tags").addEventListener("input", () => { renderTagSuggestions(undefined, true); persistFeedDraft(); });
$("feed-tags").addEventListener("click", () => renderTagSuggestions(undefined, true));
$("feed-tags").addEventListener("change", persistFeedDraft);
document.addEventListener("pointerdown", (event) => {
  if (!$("tag-suggestions").contains(event.target as Node) && event.target !== $("feed-tags")) $("tag-suggestions").hidden = true;
});
$("feed-url").addEventListener("input", () => { $("feed-error").hidden = true; });
$("manager").addEventListener("scroll", () => persistFeedDraft());
const sessionHelp = $("session-help");
const userAgent = navigator.userAgent;
if (/Firefox\//.test(userAgent)) {
  sessionHelp.href = "https://support.mozilla.org/es/kb/limpiar-el-historial-de-navegacion-busquedas-y-des";
  sessionHelp.textContent = "ayuda de Firefox para conservar datos de sitios";
} else if (/Edg\//.test(userAgent)) {
  sessionHelp.href = "https://support.microsoft.com/es-es/edge/manage-cookies-in-microsoft-edge-view-allow-block-delete-and-use";
  sessionHelp.textContent = "ayuda de Edge para administrar cookies";
} else if (/Chrome\//.test(userAgent)) {
  sessionHelp.href = "https://support.google.com/chrome/answer/14114868?hl=es";
  sessionHelp.textContent = "ayuda de Chrome para administrar datos de sitios";
} else if (/Safari\//.test(userAgent)) {
  sessionHelp.href = "https://support.apple.com/es-es/guide/safari/sfri11471/mac";
  sessionHelp.textContent = "ayuda de Safari para administrar cookies";
} else {
  sessionHelp.href = "https://support.mozilla.org/es/kb/limpiar-el-historial-de-navegacion-busquedas-y-des";
}
$("login").onclick = () => {
  let feedUrl;
  try {
    feedUrl = new URL($("feed-url").value.trim());
  } catch {
    return alert("Escribe primero una URL de feed válida.");
  }
  if (!["http:", "https:"].includes(feedUrl.protocol)) return alert("La URL debe empezar por http:// o https://.");
  browser.tabs.create({ url: feedUrl.origin });
};
