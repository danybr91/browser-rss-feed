/*
 * Gestiona la importación y exportación de fuentes, filtros, ajustes y favoritos.
 */
// Controlador de importación y exportación.
import { appState } from "../app-state";
import { dataRepository } from "../../services/data-repository";
import { i18n } from "../../services/localization";
import {
  $, DEFAULT_SIMILARITY_LEVEL, getAvailableTags, getSimilarityLevelFromPercent,
  isSafeFavoriteUrl, normalizeEntryDateRange, normalizeSimilarityLevel, openImporter, parseFeedTags,
  renderTagSuggestions, save, showNotification
} from "../shared-context";
import { load, render, renderEntryDateRangeFilter, setRefreshing } from "../reader/reader";
import { getSimilarityLevelIndex, updateThresholdDisplay } from "../settings/general/general-settings";
import { renderFeedList } from "../settings/sources/list/list";

$("import-file-button").onclick = openImporter;
$("select-import-file").onclick = () => {
  $("import-error").hidden = true;
  $("import-result").hidden = true;
  $("import-progress").hidden = true;
  $("import-status").textContent = i18n("waitingForFile", "Esperando archivo.");
  $("import-file").value = "";
  $("import-file").click();
};
function download(name, content, type) {
  const link = document.createElement("a"); link.href = URL.createObjectURL(new Blob([content], { type })); link.download = name; link.click(); URL.revokeObjectURL(link.href);
}

$("export-json").onclick = () => {
  const feedSettings = appState.feeds.map(({ id, title, url, tags }) => ({ id, title, url, tags }));
  const preferenceSettings = {
    ...appState.preferences,
    badgeTags: Array.isArray(appState.preferences.badgeTags) ? [...appState.preferences.badgeTags] : [],
    entryDateFormat: ["short", "long", "iso"].includes(appState.preferences.entryDateFormat) ? appState.preferences.entryDateFormat : "short",
    similarityLevel: normalizeSimilarityLevel(appState.preferences.similarityLevel, DEFAULT_SIMILARITY_LEVEL),
  };
  const filters = {};
  for (const key of ["selectedTags", "unreadOnly", "similarOnly", "entryOrder", "entrySearch", "entryDateRange"]) {
    if (key in preferenceSettings) {
      filters[key] = preferenceSettings[key];
      delete preferenceSettings[key];
    }
  }
  download("feeds.json", JSON.stringify({ version: 1, feeds: feedSettings, preferences: preferenceSettings, filters, favorites: appState.favorites }, null, 2), "application/json");
};
$("import-file").onchange = async (event) => {
  const input = event.currentTarget as HTMLInputElement;
  const file = input.files?.[0]; if (!file) return;
  const selectFile = $("select-import-file");
  const progress = $("import-progress");
  const status = $("import-status");
  const errorMessage = $("import-error");
  const result = $("import-result");
  selectFile.disabled = true;
  errorMessage.hidden = true;
  result.hidden = true;
  progress.hidden = false;
  status.textContent = i18n("readFile", "Leyendo {0}…", file.name);
  try {
    const data = JSON.parse(await file.text());
    status.textContent = i18n("validateFile", "Validando el archivo…");
    if (!Array.isArray(data) && (!data || typeof data !== "object")) throw new Error(i18n("invalidJsonRoot", "El archivo debe contener un objeto JSON o una lista de fuentes."));
    const incoming = Array.isArray(data) ? data : data.feeds;
    if (!Array.isArray(incoming) && !(incoming == null && Array.isArray(data.favorites))) throw new Error(i18n("invalidFeedList", "El JSON no contiene una lista de fuentes válida."));
    const incomingFavorites = Array.isArray(data?.favorites) ? data.favorites : [];
    const incomingPreferences = !Array.isArray(data) && data?.preferences && typeof data.preferences === "object"
      ? data.preferences
      : null;
    const restoresBackup = !Array.isArray(data) && Array.isArray(data.feeds);
    const incomingFilters = !Array.isArray(data) && data?.filters && typeof data.filters === "object"
      ? data.filters
      : incomingPreferences;
    const normalized = (incoming || []).filter((feed) => feed?.title && feed?.url).map((feed) => {
      const tags = parseFeedTags(Array.isArray(feed.tags) ? feed.tags.join(",") : String(feed.tags || ""));
      return { id: restoresBackup && typeof feed.id === "string" ? feed.id : crypto.randomUUID(), title: feed.title, url: feed.url, tags: tags.length ? tags : ["General"], items: [], visits: 0, initialized: false };
    });
    const normalizedFavorites = incomingFavorites.filter((item) => item?.title && isSafeFavoriteUrl(item.url))
      .map((item) => ({ ...item, id: item.id || crypto.randomUUID(), unread: false }));
    const existingTags = new Set(getAvailableTags());
    appState.feeds = restoresBackup ? normalized : [...appState.feeds, ...normalized];
    appState.favorites = restoresBackup && Array.isArray(data.favorites)
      ? normalizedFavorites
      : [...new Map([...appState.favorites, ...normalizedFavorites].map((item) => [item.id, item])).values()];
    const availableTags = new Set(getAvailableTags());
    const newTags = [...availableTags].filter((tag) => !existingTags.has(tag));
    if (incomingPreferences) {
      const currentGroupingPreference = appState.preferences.groupSimilarEntries;
      appState.preferences = { ...appState.preferences, ...incomingPreferences };
      delete appState.preferences.relatedThresholdPercent;
      appState.preferences.mediaDisplay = incomingPreferences.mediaDisplay === "text" ? "text" : "media";
      appState.preferences.showCategoriesInList = incomingPreferences.showCategoriesInList !== false;
      appState.preferences.scaleCategoriesByUnread = incomingPreferences.scaleCategoriesByUnread !== false;
      appState.preferences.groupSimilarEntries = typeof incomingPreferences.groupSimilarEntries === "boolean"
        ? incomingPreferences.groupSimilarEntries
        : currentGroupingPreference !== false;
      appState.preferences.similarityLevel = normalizeSimilarityLevel(
        incomingPreferences.similarityLevel,
        getSimilarityLevelFromPercent(incomingPreferences.similarityThresholdPercent, appState.preferences.similarityLevel)
      );
      delete appState.preferences.similarityThresholdPercent;
      appState.preferences.entryDateFormat = ["short", "long", "iso"].includes(incomingPreferences.entryDateFormat)
        ? incomingPreferences.entryDateFormat
        : appState.preferences.entryDateFormat;
      appState.preferences.refreshIntervalMinutes = Number.isSafeInteger(incomingPreferences.refreshIntervalMinutes) && incomingPreferences.refreshIntervalMinutes >= 1
        ? incomingPreferences.refreshIntervalMinutes
        : appState.preferences.refreshIntervalMinutes;
      appState.preferences.badgeTags = Array.isArray(incomingPreferences.badgeTags)
        ? [...new Set<string>(incomingPreferences.badgeTags.filter((tag): tag is string => typeof tag === "string" && availableTags.has(tag)))]
        : appState.preferences.badgeTags.filter((tag) => availableTags.has(tag));
    }
    if (incomingFilters) {
      appState.preferences.unreadOnly = incomingFilters.unreadOnly === true;
      appState.preferences.similarOnly = incomingFilters.similarOnly === true;
      appState.preferences.entryOrder = incomingFilters.entryOrder === "asc" ? "asc" : "desc";
      appState.preferences.entrySearch = typeof incomingFilters.entrySearch === "string" ? incomingFilters.entrySearch : "";
      appState.preferences.entryDateRange = normalizeEntryDateRange(incomingFilters.entryDateRange);
      appState.selectedTags = Array.isArray(incomingFilters.selectedTags)
        ? [...new Set<string>(incomingFilters.selectedTags.filter((tag): tag is string => typeof tag === "string" && availableTags.has(tag)))]
        : [...new Set([...appState.selectedTags.filter((tag) => availableTags.has(tag)), ...newTags])];
    } else {
      appState.selectedTags = [...new Set([...appState.selectedTags.filter((tag) => availableTags.has(tag)), ...newTags])];
    }
    appState.preferences.selectedTags = appState.selectedTags;
    $("entry-search").value = appState.preferences.entrySearch;
    $("clear-entry-search").hidden = !appState.preferences.entrySearch;
    renderEntryDateRangeFilter();
    $("refresh-interval").value = String(appState.preferences.refreshIntervalMinutes);
    $("media-display").value = appState.preferences.mediaDisplay;
    $("show-categories-in-list").checked = appState.preferences.showCategoriesInList;
    $("scale-categories-by-unread").checked = appState.preferences.scaleCategoriesByUnread;
    $("entry-date-format").value = appState.preferences.entryDateFormat;
    $("group-similar-entries").checked = appState.preferences.groupSimilarEntries;
    $("similar-threshold").value = String(getSimilarityLevelIndex());
    updateThresholdDisplay();
    renderTagSuggestions();
    status.textContent = i18n("saveConfiguration", "Guardando la configuración…");
    await save();
    const importNotice = `${i18n("importSummary", "Importación completada:")} ${normalized.length} ${i18n("feedsAnd", "fuentes y")} ${normalizedFavorites.length} ${i18n("favoritesCount", "favoritos.")}`;
    await dataRepository.write({ importNotice });
    renderFeedList(); render(); input.value = "";
    $("import-feed-count").textContent = String(normalized.length);
    $("import-favorite-count").textContent = String(normalizedFavorites.length);
    progress.hidden = true;
    status.textContent = i18n("importSuccess", "La configuración se importó correctamente.");
    result.hidden = false;
    try { await browser.runtime.sendMessage({ type: "imported" }); } catch {}
    try { await browser.runtime.sendMessage({ type: "refresh" }); } catch {}
  } catch (error) {
    progress.hidden = true;
    status.textContent = i18n("importFailure", "No se pudo completar la importación.");
    errorMessage.textContent = error instanceof Error ? error.message : i18n("invalidImportFile", "El archivo no es válido.");
    errorMessage.hidden = false;
    selectFile.disabled = false;
  }
};

browser.runtime.onMessage.addListener((message) => {
  if (message.type === "refreshing") {
    setRefreshing(true);
    appState.dismissedFeedErrors.clear();
    render();
  } else if (message.type === "updated" || message.type === "imported") load();
  else if (message.type === "refresh-finished") setRefreshing(false);
});
