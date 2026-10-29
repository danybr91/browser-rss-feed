/*
 * Valida, crea y edita fuentes, y conserva el borrador del formulario.
 */
// Validación, alta, edición y borrador del formulario de fuentes.
import { appState } from "../../../app-state";
import { dataRepository } from "../../../../services/data-repository";
import { getUILanguage, i18n } from "../../../../services/localization";
import { $, getAvailableTags, parseFeedTags, persistFeedDraft, renderTagSuggestions, resizeTagInput, save, showManagerPage } from "../../../shared-context";
import { isHttpUrl, parseFeedItems } from "../../../../services/feed-parser";
import { renderFeedList } from "../list/list";


async function validateFeed(url) {
  // El permiso global HTTP(S) se solicita al instalar para evitar avisos por dominio y mantener el alta en el popup.
  let response;
  try {
    response = await fetch(url, { credentials: "include", cache: "no-store" });
  } catch {
    throw new Error(i18n("feedAccessError", "No se pudo acceder al feed. Comprueba la URL, la conexión o la autenticación."));
  }
  if (!response.ok) throw new Error(i18n("httpStatusError", "El servidor respondió con HTTP {0}.", String(response.status)));
  return parseFeedItems(await response.text(), url, "")
    .filter((item) => item.title && item.id && isHttpUrl(item.url))
    .map((item) => ({ ...item, unread: true }))
    .slice(0, 150);
}

function normalizeFeedUrl(value: string): string {
  try {
    const url = new URL(value);
    url.hash = "";
    return url.href;
  } catch {
    return value.trim();
  }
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
    if (!tags.length) throw new Error(i18n("categoryRequired", "Añade al menos una categoría."));
    const parsed = new URL(url);
    if (!["http:", "https:"].includes(parsed.protocol) || parsed.username || parsed.password) throw new Error(i18n("httpUrlRequired", "Usa una URL HTTP(S) sin credenciales incrustadas."));
    const currentId = $("feed-id").value;
    const duplicate = appState.feeds.some((feed) => feed.id !== currentId && normalizeFeedUrl(feed.url) === normalizeFeedUrl(url));
    if (duplicate) throw new Error(i18n("duplicateFeedUrl", "Ya existe una fuente con esa URL."));
    statusBox.textContent = i18n("checkingFeed", "Comprobando la URL del feed…");
    statusBox.hidden = false;
    const checkedItems = await validateFeed(url);
    const id = currentId || crypto.randomUUID();
    const previous = appState.feeds.find((feed) => feed.id === id);
    const sameUrl = previous?.url === url;
    const feed = {
      id, title: $("feed-title").value.trim(), url, tags,
      items: sameUrl ? previous.items : checkedItems,
      visits: previous?.visits || 0,
      initialized: sameUrl ? previous.initialized : true,
      error: ""
    };
    const existingTags = new Set(getAvailableTags());
    appState.feeds = previous ? appState.feeds.map((item) => item.id === id ? feed : item) : [...appState.feeds, feed];
    const availableTags = new Set(getAvailableTags());
    const newTags = [...availableTags].filter((tag) => !existingTags.has(tag));
    const currentSelection = [...new Set([...appState.selectedTags.filter((tag) => availableTags.has(tag)), ...newTags])];
    appState.selectedTags = appState.preferences.allowMultipleCategories === false
      ? newTags.length ? [newTags[0]] : currentSelection.slice(0, 1)
      : currentSelection;
    appState.preferences.selectedTags = appState.selectedTags;
    appState.preferences.badgeTags = appState.preferences.badgeTags.filter((tag) => availableTags.has(tag));
    renderTagSuggestions();
    await save();
    if (appState.contextFeedAdd) {
      const { suspendedFeedDraft } = await dataRepository.read("suspendedFeedDraft");
      if (suspendedFeedDraft) await dataRepository.write({ feedDraft: suspendedFeedDraft });
      else await dataRepository.delete("feedDraft");
      await dataRepository.delete(["pendingFeedLink", "suspendedFeedDraft"]);
      appState.contextFeedAdd = false;
    } else {
      await dataRepository.delete("feedDraft");
    }
    await dataRepository.write({ lastSettingsPage: "source-list" });
    appState.viewNavigationStack.length = 0;
    form.reset(); $("feed-id").value = ""; resizeTagInput();
    $("reader").hidden = true;
    $("manager").hidden = false;
    showManagerPage("source-list");
    renderFeedList();
  } catch (error) {
    statusBox.hidden = true;
    errorBox.textContent = error instanceof Error ? error.message : i18n("feedValidationError", "No se pudo validar el feed.");
    errorBox.hidden = false;
  } finally {
    submit.disabled = false;
  }
};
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
  sessionHelp.href = `https://support.mozilla.org/${getUILanguage()}/kb/limpiar-el-historial-de-navegacion-busquedas-y-des`;
  sessionHelp.textContent = i18n("helpFirefox", "ayuda de Firefox para conservar datos de sitios");
} else if (/Edg\//.test(userAgent)) {
  sessionHelp.href = "https://support.microsoft.com/es-es/edge/manage-cookies-in-microsoft-edge-view-allow-block-delete-and-use";
  sessionHelp.textContent = i18n("helpEdge", "ayuda de Edge para administrar cookies");
} else if (/Chrome\//.test(userAgent)) {
  sessionHelp.href = `https://support.google.com/chrome/answer/14114868?hl=${getUILanguage()}`;
  sessionHelp.textContent = i18n("helpChrome", "ayuda de Chrome para administrar datos de sitios");
} else if (/Safari\//.test(userAgent)) {
  sessionHelp.href = "https://support.apple.com/es-es/guide/safari/sfri11471/mac";
  sessionHelp.textContent = i18n("helpSafari", "ayuda de Safari para administrar cookies");
} else {
  sessionHelp.href = "https://support.mozilla.org/es/kb/limpiar-el-historial-de-navegacion-busquedas-y-des";
  sessionHelp.textContent = i18n("helpBrowser", "ayuda del navegador para administrar cookies");
}
$("login").onclick = () => {
  let feedUrl;
  try {
    feedUrl = new URL($("feed-url").value.trim());
  } catch {
    return alert(i18n("enterFeedUrl", "Escribe primero una URL de feed válida."));
  }
  if (!["http:", "https:"].includes(feedUrl.protocol)) return alert(i18n("httpUrlProtocol", "La URL debe empezar por http:// o https://."));
  browser.tabs.create({ url: feedUrl.origin });
};
