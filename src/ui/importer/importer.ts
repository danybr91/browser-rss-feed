/*
 * Gestiona la importación y exportación de fuentes, filtros, ajustes y favoritos.
 */
// Controlador de importación y exportación.
function openImporter() {
  const url = `${browser.runtime.getURL("src/main.html")}?import=1`;
  // Firefox Android no permite crear ventanas emergentes.
  const opening = browser.windows ? browser.windows.create({ type: "popup", url, width: 460, height: 470 }) : browser.tabs.create({ url });
  opening.catch((error) => showNotification(`No se pudo abrir el importador: ${error instanceof Error ? error.message : String(error)}`));
}
$("import-file-button").onclick = openImporter;
$("select-import-file").onclick = () => {
  $("import-error").hidden = true;
  $("import-result").hidden = true;
  $("import-progress").hidden = true;
  $("import-status").textContent = "Esperando archivo.";
  $("import-file").value = "";
  $("import-file").click();
};
function download(name, content, type) {
  const link = document.createElement("a"); link.href = URL.createObjectURL(new Blob([content], { type })); link.download = name; link.click(); URL.revokeObjectURL(link.href);
}
$("export-json").onclick = () => {
  const feedSettings = feeds.map(({ id, title, url, tags }) => ({ id, title, url, tags }));
  const preferenceSettings = {
    ...preferences,
    badgeTags: Array.isArray(preferences.badgeTags) ? [...preferences.badgeTags] : [],
    entryDateFormat: ["short", "long", "iso"].includes(preferences.entryDateFormat) ? preferences.entryDateFormat : "short",
    similarityLevel: normalizeSimilarityLevel(preferences.similarityLevel, DEFAULT_SIMILARITY_LEVEL),
  };
  const filters = {};
  for (const key of ["selectedTags", "unreadOnly", "similarOnly", "entryOrder", "entrySearch", "entryDateRange"]) {
    if (key in preferenceSettings) {
      filters[key] = preferenceSettings[key];
      delete preferenceSettings[key];
    }
  }
  download("feeds.json", JSON.stringify({ version: 1, feeds: feedSettings, preferences: preferenceSettings, filters, favorites }, null, 2), "application/json");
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
  status.textContent = `Leyendo ${file.name}…`;
  try {
    const data = JSON.parse(await file.text());
    status.textContent = "Validando el archivo…";
    if (!Array.isArray(data) && (!data || typeof data !== "object")) throw new Error("El archivo debe contener un objeto JSON o una lista de fuentes.");
    const incoming = Array.isArray(data) ? data : data.feeds;
    if (!Array.isArray(incoming) && !(incoming == null && Array.isArray(data.favorites))) throw new Error("El JSON no contiene una lista de fuentes válida.");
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
    feeds = restoresBackup ? normalized : [...feeds, ...normalized];
    favorites = restoresBackup && Array.isArray(data.favorites)
      ? normalizedFavorites
      : [...new Map([...favorites, ...normalizedFavorites].map((item) => [item.id, item])).values()];
    const availableTags = new Set(getAvailableTags());
    const newTags = [...availableTags].filter((tag) => !existingTags.has(tag));
    if (incomingPreferences) {
      const currentGroupingPreference = preferences.groupSimilarEntries;
      preferences = { ...preferences, ...incomingPreferences };
      delete preferences.relatedThresholdPercent;
      preferences.mediaDisplay = incomingPreferences.mediaDisplay === "text" ? "text" : "media";
      preferences.showCategoriesInList = incomingPreferences.showCategoriesInList !== false;
      preferences.scaleCategoriesByUnread = incomingPreferences.scaleCategoriesByUnread !== false;
      preferences.groupSimilarEntries = typeof incomingPreferences.groupSimilarEntries === "boolean"
        ? incomingPreferences.groupSimilarEntries
        : currentGroupingPreference !== false;
      preferences.similarityLevel = normalizeSimilarityLevel(
        incomingPreferences.similarityLevel,
        getSimilarityLevelFromPercent(incomingPreferences.similarityThresholdPercent, preferences.similarityLevel)
      );
      delete preferences.similarityThresholdPercent;
      preferences.entryDateFormat = ["short", "long", "iso"].includes(incomingPreferences.entryDateFormat)
        ? incomingPreferences.entryDateFormat
        : preferences.entryDateFormat;
      preferences.refreshIntervalMinutes = Number.isSafeInteger(incomingPreferences.refreshIntervalMinutes) && incomingPreferences.refreshIntervalMinutes >= 1
        ? incomingPreferences.refreshIntervalMinutes
        : preferences.refreshIntervalMinutes;
      preferences.badgeTags = Array.isArray(incomingPreferences.badgeTags)
        ? [...new Set<string>(incomingPreferences.badgeTags.filter((tag): tag is string => typeof tag === "string" && availableTags.has(tag)))]
        : preferences.badgeTags.filter((tag) => availableTags.has(tag));
    }
    if (incomingFilters) {
      preferences.unreadOnly = incomingFilters.unreadOnly === true;
      preferences.similarOnly = incomingFilters.similarOnly === true;
      preferences.entryOrder = incomingFilters.entryOrder === "asc" ? "asc" : "desc";
      preferences.entrySearch = typeof incomingFilters.entrySearch === "string" ? incomingFilters.entrySearch : "";
      preferences.entryDateRange = normalizeEntryDateRange(incomingFilters.entryDateRange);
      selectedTags = Array.isArray(incomingFilters.selectedTags)
        ? [...new Set(incomingFilters.selectedTags.filter((tag) => typeof tag === "string" && availableTags.has(tag)))]
        : [...new Set([...selectedTags.filter((tag) => availableTags.has(tag)), ...newTags])];
    } else {
      selectedTags = [...new Set([...selectedTags.filter((tag) => availableTags.has(tag)), ...newTags])];
    }
    preferences.selectedTags = selectedTags;
    $("entry-search").value = preferences.entrySearch;
    $("clear-entry-search").hidden = !preferences.entrySearch;
    renderEntryDateRangeFilter();
    $("refresh-interval").value = String(preferences.refreshIntervalMinutes);
    $("media-display").value = preferences.mediaDisplay;
    $("show-categories-in-list").checked = preferences.showCategoriesInList;
    $("scale-categories-by-unread").checked = preferences.scaleCategoriesByUnread;
    $("entry-date-format").value = preferences.entryDateFormat;
    $("group-similar-entries").checked = preferences.groupSimilarEntries;
    $("similar-threshold").value = String(getSimilarityLevelIndex());
    updateThresholdDisplay();
    renderTagSuggestions();
    status.textContent = "Guardando la configuración…";
    await save();
    const importNotice = `Importación completada: ${normalized.length} fuentes y ${normalizedFavorites.length} favoritos.`;
    await browser.storage.local.set({ importNotice });
    renderFeedList(); render(); input.value = "";
    $("import-feed-count").textContent = String(normalized.length);
    $("import-favorite-count").textContent = String(normalizedFavorites.length);
    progress.hidden = true;
    status.textContent = "La configuración se importó correctamente.";
    result.hidden = false;
    try { await browser.runtime.sendMessage({ type: "imported" }); } catch {}
    try { await browser.runtime.sendMessage({ type: "refresh" }); } catch {}
  } catch (error) {
    progress.hidden = true;
    status.textContent = "No se pudo completar la importación.";
    errorMessage.textContent = error instanceof Error ? error.message : "El archivo no es válido.";
    errorMessage.hidden = false;
    selectFile.disabled = false;
  }
};

browser.runtime.onMessage.addListener((message) => {
  if (message.type === "refreshing") {
    setRefreshing(true);
    dismissedFeedErrors.clear();
    render();
  } else if (message.type === "updated" || message.type === "imported") load();
  else if (message.type === "refresh-finished") setRefreshing(false);
});
