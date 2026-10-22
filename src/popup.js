//#region Configuración y utilidades
const $ = (id) => document.getElementById(id);
let standaloneImport = new URLSearchParams(location.search).get("import") === "1";
const pageParameters = new URLSearchParams(location.search);
const standaloneReader = pageParameters.get("reader") === "1";
function setIcon(element, name) {
  element.style.setProperty("--icon-url", `url("assets/icons/lucide/${name}.svg")`);
}

function createIcon(name) {
  const icon = document.createElement("span");
  icon.className = "icon";
  icon.setAttribute("aria-hidden", "true");
  setIcon(icon, name);
  return icon;
}

function replaceIcon(button, name) {
  button.replaceChildren(createIcon(name));
}

function setIconLabel(button, name, label) {
  const text = document.createElement("span");
  text.textContent = label;
  button.replaceChildren(createIcon(name), text);
}

function normalizeEntryDateRange(value) {
  const range = String(value ?? "");
  if (["12h", "1d", "3d", "7d", "all"].includes(range)) return range;
  if (range === "1") return "1d";
  return "7d";
}

// Ordenados de menos a más exigente, igual que las posiciones del control deslizante.
const SIMILARITY_LEVELS = [
  { id: "related", label: "Relacionadas" },
  { id: "slightly-similar", label: "Parecidas" },
  { id: "somewhat-similar", label: "Similares" },
  { id: "very-similar", label: "Equivalentes" },
  { id: "identical", label: "Idénticas" }
];
const DEFAULT_SIMILARITY_LEVEL = "somewhat-similar";

function normalizeSimilarityLevel(value, fallback) {
  if (value === "quite-similar") return "very-similar";
  return SIMILARITY_LEVELS.some((level) => level.id === value) ? value : fallback;
}

function getSimilarityLevelLabel() {
  return SIMILARITY_LEVELS.find((level) => level.id === preferences.similarityLevel)?.label || "Similares";
}

// Convierte el umbral en porcentaje de versiones anteriores al nivel equivalente.
function getSimilarityLevelFromPercent(value, fallback) {
  const threshold = value === null || value === "" ? NaN : Number(value);
  if (!Number.isFinite(threshold)) return fallback;
  if (threshold >= 42) return "very-similar";
  if (threshold >= 35) return "somewhat-similar";
  return threshold >= 30 ? "slightly-similar" : "related";
}
//#endregion

//#region Inicialización
document.querySelectorAll("[data-icon]").forEach((icon) => setIcon(icon, icon.dataset.icon));
if (standaloneImport) {
  document.body.classList.add("standalone-import");
  document.title = "Importar configuración · Lector RSS";
  $("app-title").textContent = "Importar configuración";
  $("importer").hidden = false;
}
if (standaloneReader) document.body.classList.add("standalone-reader");
// En Android el popup ocupa toda la pantalla, así que usa el diseño de pestaña.
browser.runtime.getPlatformInfo().then(({ os }) => {
  if (os === "android" && !standaloneImport) document.body.classList.add("standalone-reader");
});
//#endregion

//#region Estado y propiedades
let feeds = [];
let favorites = [];
let showingFavorites = pageParameters.get("favorites") === "1";
const FAVORITES_FEED_ID = "extension-favorites";
let preferences = {};
let currentManagerPage = "source-list";
let selectedEntryId = "";
let selectedEntryFeedId = "";
const detailNavigationStack = [];
let pendingDetailRestore = null;
let selectedTags = [];
let categoryClickTimer = null;
let pendingCategoryTag = "";
const CATEGORY_SIZE_MIN = 11;
const CATEGORY_SIZE_MAX = 18;
const CATEGORY_SIZE_CURVE = 0.3;
const dismissedFeedErrors = new Set();
const notificationToast = document.createElement("div");
notificationToast.className = "notification-toast";
notificationToast.setAttribute("role", "status");
notificationToast.setAttribute("aria-live", "polite");
const notificationMessage = document.createElement("span");
const notificationProgress = document.createElement("span");
notificationProgress.className = "notification-progress";
notificationProgress.setAttribute("aria-hidden", "true");
notificationToast.append(notificationMessage, notificationProgress);
notificationToast.hidden = true;
$("entries").after(notificationToast);
let notificationTimer = 0;
let contextCategoryTag = "";
let contextFeedAdd = false;
let contextEntry = null;
//#endregion

//#region Menús contextuales
function showCategoryContextMenu(event, tag) {
  event.preventDefault();
  closeEntryContextMenu();
  contextCategoryTag = tag;
  const enabled = preferences.badgeTags.includes(tag);
  $("toggle-category-badge").checked = enabled;
  const menu = $("category-context-menu");
  menu.hidden = false;
  const rect = menu.getBoundingClientRect();
  menu.style.left = `${Math.max(8, Math.min(event.clientX, innerWidth - rect.width - 8))}px`;
  menu.style.top = `${Math.max(8, Math.min(event.clientY, innerHeight - rect.height - 8))}px`;
}

function closeCategoryContextMenu() {
  $("category-context-menu").hidden = true;
  contextCategoryTag = "";
}

function closeEntryContextMenu() {
  $("entry-context-menu").hidden = true;
  contextEntry = null;
}

function showEntryContextMenu(event, feed, item) {
  event.preventDefault();
  closeCategoryContextMenu();
  contextEntry = { feedId: feed.id, itemId: item.id };
  const isFavorite = isFavoriteItem(feed, item);
  const favoriteButton = $("toggle-entry-favorite");
  setIconLabel(favoriteButton, "star", isFavorite ? "Quitar de favoritos" : "Guardar en favoritos");
  favoriteButton.disabled = !isSafeFavoriteUrl(item.url);
  $("toggle-entry-read").hidden = feed.id === FAVORITES_FEED_ID;
  setIconLabel($("toggle-entry-read"), item.unread ? "check" : "mail", item.unread ? "Marcar como leída" : "Marcar como no leída");
  const similarReadButton = $("mark-entry-and-similars-read");
  const similarGroup = feed.id === FAVORITES_FEED_ID || !preferences.groupSimilarEntries ? [] : RssDuplicateDetector.groupEntries(
    feeds.flatMap((sourceFeed) => (sourceFeed.items || []).map((sourceItem) => ({ feed: sourceFeed, item: sourceItem }))),
    { level: preferences.similarityLevel }
  ).find((group) => group.some((entry) => entry.feed.id === feed.id && entry.item.id === item.id)) || [];
  const allEntries = feeds.flatMap((sourceFeed) => (sourceFeed.items || []).map((sourceItem) => ({ feed: sourceFeed, item: sourceItem })));
  const allEntryOrder = new Map(allEntries.map((entry, index) => [getEntryKey(entry), index]));
  const visibleFeeds = feeds.filter((sourceFeed) => (sourceFeed.tags || []).some((tag) => selectedTags.includes(tag)));
  const visibleEntryKeys = new Set(getFilteredEntries(visibleFeeds).map(getEntryKey));
  const newestFirst = (left, right) => {
    const leftDate = getEntryTimestamp(left.item.date);
    const rightDate = getEntryTimestamp(right.item.date);
    if (Number.isFinite(leftDate) && Number.isFinite(rightDate) && leftDate !== rightDate) return rightDate - leftDate;
    if (Number.isFinite(leftDate) !== Number.isFinite(rightDate)) return Number.isFinite(rightDate) ? 1 : -1;
    return (allEntryOrder.get(getEntryKey(left)) ?? Infinity) - (allEntryOrder.get(getEntryKey(right)) ?? Infinity);
  };
  const mainEntry = similarGroup.filter((entry) => visibleEntryKeys.has(getEntryKey(entry))).sort(newestFirst)[0];
  const isMainEntry = mainEntry?.feed.id === feed.id && mainEntry?.item.id === item.id;
  contextEntry.similarKeys = similarGroup.map((entry) => `${entry.feed.id}:${entry.item.id}`);
  similarReadButton.hidden = similarGroup.length < 2 || !isMainEntry;
  setIconLabel(similarReadButton, "check", `Marcar la entrada y sus «${getSimilarityLevelLabel()}» como leídas`);
  const similarUnreadButton = $("mark-entry-and-similars-unread");
  similarUnreadButton.hidden = similarGroup.length < 2 || !isMainEntry;
  setIconLabel(similarUnreadButton, "mail", `Marcar la entrada y sus «${getSimilarityLevelLabel()}» como no leídas`);
  $("similar-actions-separator").hidden = similarReadButton.hidden && similarUnreadButton.hidden;
  const markOlderButton = $("mark-older-entries-read");
  markOlderButton.hidden = feed.id === FAVORITES_FEED_ID;
  setIconLabel(markOlderButton, "check", "Marcar como leídas esta entrada y las siguientes");
  const markFollowingUnreadButton = $("mark-older-entries-unread");
  markFollowingUnreadButton.hidden = feed.id === FAVORITES_FEED_ID;
  setIconLabel(markFollowingUnreadButton, "mail", "Marcar como no leídas esta entrada y las siguientes");
  const menu = $("entry-context-menu");
  menu.hidden = false;
  const rect = menu.getBoundingClientRect();
  menu.style.left = `${Math.max(8, Math.min(event.clientX, innerWidth - rect.width - 8))}px`;
  menu.style.top = `${Math.max(8, Math.min(event.clientY, innerHeight - rect.height - 8))}px`;
}

//#endregion

//#region Navegación, avisos y selección

async function applyCategorySelection(tag, selectOnly = false) {
  await clearSelectedEntry();
  selectedTags = selectOnly
    ? [tag]
    : selectedTags.includes(tag)
      ? selectedTags.filter((selectedTag) => selectedTag !== tag)
      : [...selectedTags, tag];
  preferences.selectedTags = selectedTags;
  await save();
  render();
}

function showManagerPage(page) {
  currentManagerPage = page;
  document.querySelectorAll(".manager-page").forEach((section) => { section.hidden = true; });
  const pages = { "source-list": "source-list-page", "general-settings": "general-settings-page", "source-form": "source-form-page" };
  $(pages[page] || pages["source-list"]).hidden = false;
  const isForm = page === "source-form";
  $("settings-tabs").hidden = isForm;
  if (!isForm) {
    document.querySelectorAll("[data-settings-page]").forEach((tab) => {
      const selected = tab.dataset.settingsPage === page;
      tab.setAttribute("aria-selected", String(selected));
      tab.tabIndex = selected ? 0 : -1;
    });
  }
  $("app-title").textContent = isForm
    ? ($("feed-id").value ? "Editar fuente" : "Añadir fuente")
    : page === "general-settings" ? "General" : "Fuentes";
  $("panel-back").hidden = false;
  $("last-updated").hidden = true;
  $("reader-actions").hidden = false;
  updateToolbarState();
}

function getCategorySizes(categories) {
  // Escala por rangos distintos de no leídas para que categorías empatadas conserven el mismo tamaño.
  const unreadLevels = [...new Set(categories.map(({ unread }) => unread))].sort((a, b) => b - a);
  if (unreadLevels.length < 2) return categories.map(() => (CATEGORY_SIZE_MIN + CATEGORY_SIZE_MAX) / 2);

  // La curva depende del puesto relativo, no del número absoluto de entradas sin leer.
  const maxLogRank = Math.log1p(unreadLevels.length - 1);
  const sizesByUnread = new Map(unreadLevels.map((unread, rank) => [
    unread,
    CATEGORY_SIZE_MAX - ((CATEGORY_SIZE_MAX - CATEGORY_SIZE_MIN)
      * ((Math.log1p(rank) / maxLogRank) ** CATEGORY_SIZE_CURVE))
  ]));
  return categories.map(({ unread }) => sizesByUnread.get(unread));
}

function updateToolbarState() {
  const managerVisible = !$("manager").hidden;
  const isSourceForm = managerVisible && currentManagerPage === "source-form";
  $("add-feed").classList.toggle("is-active", isSourceForm);
  $("settings").classList.toggle("is-active", managerVisible && !isSourceForm);
  $("show-favorites").classList.toggle("is-active", !managerVisible && showingFavorites);
  $("show-favorites").setAttribute("aria-pressed", String(!managerVisible && showingFavorites));
}

function updateReaderHeader() {
  if (!$("manager").hidden) return;
  $("last-updated").hidden = feeds.length === 0;
  $("app-title").textContent = showingFavorites ? "Favoritos" : "RSS";
  $("panel-back").hidden = !showingFavorites;
  $("show-favorites").title = showingFavorites ? "Volver a todas las entradas" : "Mostrar favoritos";
  $("show-favorites").setAttribute("aria-label", $("show-favorites").title);
  $("reader-actions").hidden = false;
  updateToolbarState();
}

function updateLastUpdated(timestamp) {
  const label = $("last-updated");
  if (!Number.isFinite(timestamp) || timestamp <= 0) {
    label.textContent = "Sin actualizar";
    label.removeAttribute("datetime");
    label.removeAttribute("title");
    return;
  }
  const date = new Date(timestamp);
  label.dateTime = date.toISOString();
  label.textContent = `Actualizado ${new Intl.DateTimeFormat("es-ES", { dateStyle: "short", timeStyle: "medium" }).format(date)}`;
  label.title = `Última actualización: ${new Intl.DateTimeFormat("es-ES", { dateStyle: "short", timeStyle: "medium" }).format(date)}`;
}

function showEntryUpdateToast(count, updatedAt) {
  const age = Date.now() - updatedAt;
  const duration = 4000;
  if (!feeds.length || !Number.isFinite(count) || count <= 0 || !Number.isFinite(updatedAt) || age < 0 || age >= duration) {
    hideNotification();
    return;
  }
  const message = `Se agreg${count === 1 ? "ó" : "aron"} ${count} ${count === 1 ? "entrada nueva" : "entradas nuevas"}.`;
  showNotification(message, duration - age);
}

function showNotification(message, duration = 4000) {
  clearTimeout(notificationTimer);
  notificationMessage.textContent = message;
  notificationToast.hidden = false;
  notificationProgress.style.animation = "none";
  void notificationProgress.offsetWidth;
  notificationProgress.style.animation = `notification-countdown ${duration}ms linear forwards`;
  notificationTimer = setTimeout(() => { notificationToast.hidden = true; }, duration);
}

function hideNotification() {
  clearTimeout(notificationTimer);
  notificationToast.hidden = true;
}

async function updateCategorySelection(nextSelection) {
  const availableTags = getAvailableTags();
  selectedTags = [...new Set(nextSelection.filter((tag) => availableTags.includes(tag)))];
  preferences.selectedTags = selectedTags;
  await clearSelectedEntry();
  await save();
  render();
}

async function clearSelectedEntry() {
  selectedEntryId = "";
  selectedEntryFeedId = "";
  await browser.storage.local.remove("selectedEntry");
}

async function returnFromFavorites() {
  showingFavorites = false;
  detailNavigationStack.length = 0;
  pendingDetailRestore = null;
  await clearSelectedEntry();
  $("manager").hidden = true;
  $("reader").hidden = false;
  render();
}

function getAvailableTags() {
  return getFeedTags();
}

function getFeedTags() {
  return [...new Set(feeds.flatMap((feed) => feed.tags || []))];
}

function isSafeFavoriteUrl(value) {
  try {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol) && !url.username && !url.password && url.href.length <= 2048;
  } catch {
    return false;
  }
}

function getFavoritesFeed() {
  return { id: FAVORITES_FEED_ID, title: "Favoritos", tags: [], items: favorites };
}

function findDisplayFeed(feedId) {
  return feedId === FAVORITES_FEED_ID ? getFavoritesFeed() : feeds.find((feed) => feed.id === feedId);
}

function favoriteKey(feed, item) { return `${feed.id}:${item.id}`; }

function isFavoriteItem(feed, item) {
  return feed.id === FAVORITES_FEED_ID || favorites.some((favorite) => favorite.id === favoriteKey(feed, item));
}

function parseFeedTags(input) {
  const known = new Map(getFeedTags().map((tag) => [tag.toLocaleLowerCase(), tag]));
  const tags = new Map();
  for (const candidate of input.split(",")) {
    const tag = candidate.trim();
    if (tag && tag.toLocaleLowerCase() !== "favoritos") {
      tags.set(tag.toLocaleLowerCase(), known.get(tag.toLocaleLowerCase()) || tag);
    }
  }
  return [...tags.values()];
}

function renderTagSuggestions(value = $("feed-tags").value, open = false) {
  const suggestions = $("tag-suggestions");
  suggestions.replaceChildren();
  const separator = value.lastIndexOf(",");
  const prefix = separator < 0 ? "" : value.slice(0, separator + 1);
  const query = value.slice(separator + 1).trim().toLocaleLowerCase();
  const existing = separator < 0
    ? []
    : value.slice(0, separator).split(",").map((tag) => tag.trim().toLocaleLowerCase());
  for (const tag of getFeedTags()) {
    if (existing.includes(tag.toLocaleLowerCase()) || (query && !tag.toLocaleLowerCase().startsWith(query))) continue;
    const option = document.createElement("button");
    option.type = "button";
    option.setAttribute("role", "option");
    option.textContent = tag;
    option.onclick = () => {
      $("feed-tags").value = prefix + (prefix ? " " : "") + tag + ", ";
      suggestions.hidden = true;
      resizeTagInput();
      $("feed-tags").focus();
      persistFeedDraft();
    };
    suggestions.append(option);
  }
  suggestions.hidden = !open || !suggestions.childElementCount;
  resizeTagInput();
}

function resizeTagInput() {
  const input = $("feed-tags");
  input.style.height = "auto";
  input.style.height = `${Math.max(input.scrollHeight, 36)}px`;
}
//#endregion

//#region Carga y renderizado principal
async function load() {
  const buildInfo = globalThis.RSSBuildInfo;
  $("extension-version").textContent = browser.runtime.getManifest().version;
  $("build-technologies").textContent = buildInfo ? `${buildInfo.parser}, ${buildInfo.bundler}` : "No disponible";
  const buildTime = $("build-time");
  buildTime.textContent = buildInfo ? new Date(buildInfo.builtAt).toLocaleString("es-ES") : "No disponible";
  if (buildInfo) buildTime.dateTime = buildInfo.builtAt;
  const state = await browser.storage.local.get(["feeds", "favorites", "preferences", "feedDraft", "pendingFeedLink", "selectedEntry", "lastUpdated", "lastRefreshNewCount", "dismissedFeedErrors", "importNotice"]);
  favorites = Array.isArray(state.favorites) ? state.favorites.filter((item) => item && item.id && item.title && isSafeFavoriteUrl(item.url)) : [];
  dismissedFeedErrors.clear();
  for (const key of state.dismissedFeedErrors || []) dismissedFeedErrors.add(key);
  updateLastUpdated(state.lastUpdated);
  showEntryUpdateToast(state.lastRefreshNewCount, state.lastUpdated);
  if (state.importNotice && !standaloneImport) {
    await browser.storage.local.remove("importNotice");
    showNotification(state.importNotice);
  }
  const storedFeeds = state.feeds || [];
  const storedPreferences = state.preferences || {};
  const migrateBadgeTags = !Array.isArray(storedPreferences.badgeTags);
  const migrateSelectedTags = !Array.isArray(storedPreferences.selectedTags);
  const migrateSimilarGrouping = typeof storedPreferences.groupSimilarEntries !== "boolean";
  const similarityLevel = normalizeSimilarityLevel(storedPreferences.similarityLevel, getSimilarityLevelFromPercent(storedPreferences.similarityThresholdPercent, DEFAULT_SIMILARITY_LEVEL));
  const migrateSimilarityThreshold = storedPreferences.similarityLevel !== similarityLevel || "similarityThresholdPercent" in storedPreferences || "relatedThresholdPercent" in storedPreferences;
  const hasRefreshInterval = Number.isSafeInteger(storedPreferences.refreshIntervalMinutes) && storedPreferences.refreshIntervalMinutes >= 1;
  feeds = storedFeeds.map((feed) => {
    const source = { ...feed };
    delete source.notify;
    return { ...source, tags: Array.isArray(feed.tags) && feed.tags.length ? feed.tags : ["General"] };
  });
  preferences = {
    ...storedPreferences,
    unreadOnly: storedPreferences.unreadOnly === true,
    similarOnly: storedPreferences.similarOnly === true,
    entryOrder: storedPreferences.entryOrder === "asc" ? "asc" : "desc",
    entrySearch: typeof storedPreferences.entrySearch === "string" ? storedPreferences.entrySearch : "",
    entryDateRange: normalizeEntryDateRange(storedPreferences.entryDateRange),
    mediaDisplay: storedPreferences.mediaDisplay === "text" ? "text" : "media",
    showCategoriesInList: storedPreferences.showCategoriesInList !== false,
    scaleCategoriesByUnread: storedPreferences.scaleCategoriesByUnread !== false,
    groupSimilarEntries: storedPreferences.groupSimilarEntries !== false,
    similarityLevel,
    entryDateFormat: ["short", "long", "iso"].includes(storedPreferences.entryDateFormat) ? storedPreferences.entryDateFormat : "short",
    refreshIntervalMinutes: hasRefreshInterval ? storedPreferences.refreshIntervalMinutes : 60,
    badgeTags: migrateBadgeTags
      ? [...new Set(storedFeeds.filter((feed) => feed.notify).flatMap((feed) => feed.tags?.length ? feed.tags : ["General"]))]
      : storedPreferences.badgeTags.filter((tag) => typeof tag === "string")
  };
  delete preferences.relatedThresholdPercent;
  delete preferences.similarityThresholdPercent;
  selectedTags = migrateSelectedTags
    ? getAvailableTags()
    : [...new Set(storedPreferences.selectedTags.filter((tag) => typeof tag === "string"))];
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
  const savedEntry = state.selectedEntry;
  const savedFeed = findDisplayFeed(savedEntry?.feedId);
  const savedItem = savedFeed?.items?.find((item) => item.id === savedEntry?.itemId);
  const savedFeedMatches = savedFeed?.id === FAVORITES_FEED_ID || (savedFeed?.tags || []).some((tag) => selectedTags.includes(tag));
  const savedFeedVisible = savedFeedMatches;
  if (savedItem && savedFeedVisible) {
    selectedEntryId = savedItem.id;
    selectedEntryFeedId = savedFeed.id;
    showingFavorites = savedFeed.id === FAVORITES_FEED_ID;
  } else {
    selectedEntryId = "";
    selectedEntryFeedId = "";
    if (state.selectedEntry) await browser.storage.local.remove("selectedEntry");
  }
  delete preferences.view;
  delete preferences.size;
  delete preferences.invertCategoryFilter;
  if (migrateBadgeTags || migrateSelectedTags || migrateSimilarGrouping || migrateSimilarityThreshold || !hasRefreshInterval || storedFeeds.some((feed) => !feed.tags?.length || "notify" in feed) || "view" in storedPreferences || "size" in storedPreferences) {
    await browser.storage.local.set({ feeds, preferences });
  }
  renderTagSuggestions();
  const draft = !standaloneImport && (state.pendingFeedLink
    ? { id: "", title: state.pendingFeedLink.title, url: state.pendingFeedLink.url, tags: "", managerVisible: true, page: "source-form" }
    : state.feedDraft?.page === "source-form" ? state.feedDraft : null);
  if (state.feedDraft && !draft) await browser.storage.local.remove("feedDraft");
  if (draft && state.selectedEntry) await clearSelectedEntry();
  contextFeedAdd = Boolean(draft?.contextAdd || state.pendingFeedLink);
  if (draft) {
    $("feed-id").value = draft.id || "";
    $("feed-title").value = draft.title || "";
    $("feed-url").value = draft.url || "";
    $("feed-tags").value = draft.tags || "";
    renderTagSuggestions();
    $("reader").hidden = true;
    $("manager").hidden = false;
    showManagerPage("source-form");
    requestAnimationFrame(() => { $("manager").scrollTop = draft.scrollTop || 0; });
    if (state.pendingFeedLink) {
      await persistFeedDraft({ managerVisible: true, page: "source-form", contextAdd: true });
      await browser.storage.local.remove("pendingFeedLink");
    }
  }
  renderFeedList();
  render();
}

function renderCategoryCloud(availableTags, sourceFeeds) {
  const nav = $("feed-nav");
  const categories = availableTags.map((tag) => {
    const taggedFeeds = sourceFeeds.filter((feed) => (feed.tags || []).includes(tag));
    const unread = taggedFeeds.reduce((sum, feed) => sum + (feed.items || []).filter((item) => item.unread).length, 0);
    return { tag, unread };
  });
  const sizes = preferences.scaleCategoriesByUnread
    ? getCategorySizes(categories)
    : categories.map(() => (CATEGORY_SIZE_MIN + CATEGORY_SIZE_MAX) / 2);

  categories.forEach((category, index) => {
    nav.append(createCategoryPill(category, sizes[index]));
  });
}

function createCategoryPill(category, size) {
  const pill = document.createElement("button");
  const notificationsEnabled = preferences.badgeTags.includes(category.tag);
  pill.type = "button";
  pill.className = `pill${notificationsEnabled ? " pill-notify" : ""}`;
  pill.style.setProperty("--pill-scale", String(size / 13));
  const label = document.createElement("span");
  label.className = "pill-label";
  label.textContent = category.tag;
  pill.append(label);
  if (notificationsEnabled) {
    const notificationIcon = createIcon("bell");
    notificationIcon.classList.add("pill-notification-icon");
    pill.append(notificationIcon);
  }
  if (category.unread) {
    const badge = document.createElement("span");
    badge.className = "pill-badge";
    badge.textContent = String(category.unread);
    pill.append(badge);
  }
  const categorySelected = selectedTags.includes(category.tag);
  pill.setAttribute("aria-pressed", String(categorySelected));
  pill.setAttribute("aria-label", `${category.tag}, ${categorySelected ? "seleccionada" : "no seleccionada"}, ${category.unread} entradas sin leer${notificationsEnabled ? ", notificación activa" : ""}`);
  pill.title = `Clic para ${categorySelected ? "quitar la selección" : "seleccionar"} · clic derecho para opciones${notificationsEnabled ? " · notificaciones activadas" : ""}`;
  pill.onclick = () => {
    if (categoryClickTimer) {
      clearTimeout(categoryClickTimer);
      categoryClickTimer = null;
      if (pendingCategoryTag !== category.tag) {
        void applyCategorySelection(pendingCategoryTag);
      } else {
        pendingCategoryTag = "";
        return;
      }
    }
    pendingCategoryTag = category.tag;
    categoryClickTimer = setTimeout(() => {
      categoryClickTimer = null;
      pendingCategoryTag = "";
      void applyCategorySelection(category.tag);
    }, 250);
  };
  pill.ondblclick = () => {
    if (categoryClickTimer) clearTimeout(categoryClickTimer);
    categoryClickTimer = null;
    pendingCategoryTag = "";
    void applyCategorySelection(category.tag, true);
  };
  pill.addEventListener("contextmenu", (event) => showCategoryContextMenu(event, category.tag));
  return pill;
}

function render() {
  const nav = $("feed-nav");
  const categoryArea = document.querySelector(".category-area");
  nav.replaceChildren();
  nav.hidden = false;
  nav.className = "cloud";
  const entries = $("entries");
  const expandedSimilarRoots = new Set(Array.from(entries.querySelectorAll(".entry-duplicate-group"))
    .filter((group) => !group.querySelector(".entry-duplicate-members")?.hidden)
    .map((group) => group.dataset.similarRootKey)
    .filter(Boolean));
  entries.replaceChildren();
  const errorArea = $("feed-errors");
  errorArea.replaceChildren();
  const errorFeeds = feeds.filter((item) => item.error);
  const currentErrorKeys = new Set(errorFeeds.map((feed) => `${feed.id}:${feed.error}`));
  let dismissedErrorsChanged = false;
  for (const key of dismissedFeedErrors) {
    if (!currentErrorKeys.has(key)) {
      dismissedFeedErrors.delete(key);
      dismissedErrorsChanged = true;
    }
  }
  if (dismissedErrorsChanged) browser.storage.local.set({ dismissedFeedErrors: [...dismissedFeedErrors] });
  for (const feed of errorFeeds) {
    const key = `${feed.id}:${feed.error}`;
    if (dismissedFeedErrors.has(key)) continue;
    const error = document.createElement("div");
    error.className = "feed-error";
    const message = document.createElement("span");
    message.className = "feed-error-message";
    message.textContent = `No se pudo actualizar ${feed.title}: ${feed.error}`;
    const dismiss = document.createElement("button");
    dismiss.type = "button";
    dismiss.className = "feed-error-dismiss";
    dismiss.setAttribute("aria-label", "Cerrar aviso; Mayús y clic para cerrar todos los avisos");
    dismiss.title = "Cerrar aviso · Mayús + clic para cerrar todos";
    dismiss.append(createIcon("x"));
    dismiss.onclick = async (event) => {
      if (event.shiftKey) {
        for (const activeFeed of errorFeeds) dismissedFeedErrors.add(`${activeFeed.id}:${activeFeed.error}`);
        errorArea.replaceChildren();
      } else {
        dismissedFeedErrors.add(key);
        error.remove();
      }
      errorArea.hidden = !errorArea.childElementCount;
      await browser.storage.local.set({ dismissedFeedErrors: [...dismissedFeedErrors] });
    };
    error.append(message, dismiss);
    errorArea.append(error);
  }
  errorArea.hidden = !errorArea.childElementCount;
  $("toggle-unread-only").setAttribute("aria-pressed", String(preferences.unreadOnly));
  replaceIcon($("toggle-unread-only"), preferences.unreadOnly ? "inbox" : "funnel");
  $("toggle-unread-only").title = preferences.unreadOnly ? "Mostrar todas las entradas" : "Filtrar solo entradas sin leer";
  $("toggle-unread-only").setAttribute("aria-label", $("toggle-unread-only").title);
  $("toggle-similar-only").setAttribute("aria-pressed", String(preferences.similarOnly));
  $("toggle-similar-only").title = preferences.similarOnly ? "Mostrar todas las entradas" : `Filtrar «${getSimilarityLevelLabel()}»`;
  $("toggle-similar-only").setAttribute("aria-label", $("toggle-similar-only").title);
  const descending = preferences.entryOrder !== "asc";
  replaceIcon($("toggle-entry-order"), descending ? "arrow-down-wide-narrow" : "arrow-up-wide-narrow");
  $("toggle-entry-order").title = `Ordenar por fecha ${descending ? "descendente" : "ascendente"}`;
  $("toggle-entry-order").setAttribute("aria-label", $("toggle-entry-order").title);
  $("select-all-categories").title = "Seleccionar todas las categorías";
  $("select-all-categories").setAttribute("aria-label", "Seleccionar todas las categorías");
  $("clear-categories").title = "Quitar selección de categorías";
  $("clear-categories").setAttribute("aria-label", "Quitar selección de categorías");
  $("toggle-unread-only").hidden = showingFavorites;
  $("toggle-similar-only").hidden = showingFavorites || !preferences.groupSimilarEntries;
  const displayFeeds = showingFavorites ? [getFavoritesFeed()] : feeds;
  const hasEntriesSource = showingFavorites ? favorites.length > 0 : feeds.length > 0;
  if (!hasEntriesSource) {
    void clearSelectedEntry();
    closeCategoryContextMenu();
    if (!showingFavorites && selectedTags.length) {
      selectedTags = [];
      preferences.selectedTags = [];
      void browser.storage.local.set({ preferences });
    }
    categoryArea.hidden = true;
    updateReaderHeader();
    $("entry-detail").hidden = true;
    entries.hidden = false;
    const empty = document.createElement("div");
    empty.className = "empty-state";
    const title = document.createElement("h2");
    title.textContent = showingFavorites ? "Aún no hay favoritos" : "Empieza con una fuente";
    const message = document.createElement("p");
    message.textContent = showingFavorites ? "Guarda entradas desde su menú contextual o desde el detalle." : "Añade un feed RSS para ver aquí sus nuevas entradas.";
    const add = document.createElement("button");
    add.type = "button";
    add.className = "primary-button";
    add.textContent = showingFavorites ? "Volver a las entradas" : "Añadir fuente";
    add.onclick = () => showingFavorites ? $("show-favorites").click() : $("add-feed").click();
    const actions = document.createElement("div");
    actions.className = "empty-actions";
    actions.append(add);
    if (!showingFavorites) {
      const importButton = document.createElement("button");
      importButton.textContent = "Importar datos";
      importButton.onclick = openImporter;
      actions.append(importButton);
    }
    empty.append(title, message, actions);
    entries.append(empty);
    return;
  }
  categoryArea.hidden = showingFavorites;
  if (showingFavorites) {
    updateReaderHeader();
    renderAllEntries(displayFeeds);
    restoreExpandedSimilarGroups(expandedSimilarRoots);
    return;
  }
  const availableTags = getAvailableTags();
  const previousSelection = selectedTags;
  selectedTags = selectedTags.filter((tag) => availableTags.includes(tag));
  if (selectedTags.length !== previousSelection.length) {
    preferences.selectedTags = selectedTags;
    void browser.storage.local.set({ preferences });
  }
  renderCategoryCloud(availableTags, displayFeeds);
  updateReaderHeader();
  const visibleFeeds = feeds.filter((feed) => {
    const matchesSelection = (feed.tags || []).some((tag) => selectedTags.includes(tag));
    return matchesSelection;
  });
  renderAllEntries(visibleFeeds);
  restoreExpandedSimilarGroups(expandedSimilarRoots);
}

//#endregion

//#region Renderizado de entradas y detalle
function restoreExpandedSimilarGroups(rootKeys) {
  if (!rootKeys.size) return;
  for (const group of $("entries").querySelectorAll(".entry-duplicate-group")) {
    if (rootKeys.has(group.dataset.similarRootKey)) group.querySelector(".entry-duplicate-toggle")?.click();
  }
}

function renderAllEntries(visibleFeeds = feeds) {
  const box = $("entries");
  const detail = $("entry-detail");
  box.replaceChildren();
  box.classList.remove("empty-list");
  detail.hidden = true;
  box.hidden = false;
  const searchQuery = $("entry-search").value.trim();
  const selectedFeed = visibleFeeds.find((feed) => feed.id === selectedEntryFeedId) ||
    ((detailNavigationStack.length || pendingDetailRestore) ? feeds.find((feed) => feed.id === selectedEntryFeedId) : null);
  const selected = selectedFeed?.items?.find((item) => item.id === selectedEntryId);
  const detailOpen = Boolean(selected);
  document.querySelector(".category-area").hidden = showingFavorites || detailOpen;
  document.querySelector(".entry-filter-area").hidden = detailOpen;
  if (selected) {
    renderEntryDetail(selected);
    return;
  }
  if (selectedEntryId) void browser.storage.local.remove("selectedEntry");
  selectedEntryId = "";
  selectedEntryFeedId = "";
  const items = getFilteredEntries(visibleFeeds);
  const visibleEntryKeys = new Set(items.map(getEntryKey));
  const entryOrder = new Map(items.map((entry, index) => [getEntryKey(entry), index]));
  const allEntries = showingFavorites ? items : feeds.flatMap((feed) => (feed.items || []).map((item) => ({ feed, item })));
  const allEntryOrder = new Map(allEntries.map((entry, index) => [getEntryKey(entry), index]));
  const newestFirst = (left, right) => {
    const leftDate = getEntryTimestamp(left.item.date);
    const rightDate = getEntryTimestamp(right.item.date);
    if (Number.isFinite(leftDate) && Number.isFinite(rightDate) && leftDate !== rightDate) return rightDate - leftDate;
    if (Number.isFinite(leftDate) !== Number.isFinite(rightDate)) return Number.isFinite(rightDate) ? 1 : -1;
    return (allEntryOrder.get(getEntryKey(left)) ?? Infinity) - (allEntryOrder.get(getEntryKey(right)) ?? Infinity);
  };
  const filterSimilarOnly = preferences.similarOnly && preferences.groupSimilarEntries && !showingFavorites;
  const detectedGroups = showingFavorites || !preferences.groupSimilarEntries
    ? []
    : RssDuplicateDetector.groupEntries(allEntries, { level: preferences.similarityLevel });
  const similarGroupByEntry = new Map();
  for (const group of detectedGroups) {
    for (const entry of group) similarGroupByEntry.set(getEntryKey(entry), group);
  }
  const allGroups = (preferences.groupSimilarEntries && !showingFavorites
    ? detectedGroups
    : items.map((entry) => [entry]))
    .filter((group) => !filterSimilarOnly || group.length > 1);
  const visibleGroups = allGroups
    .map((group) => group.filter((entry) => visibleEntryKeys.has(getEntryKey(entry))).sort(newestFirst))
    .filter((group) => group.length)
    .sort((left, right) => (entryOrder.get(getEntryKey(left[0])) ?? Infinity) - (entryOrder.get(getEntryKey(right[0])) ?? Infinity));
  const groups = preferences.groupSimilarEntries && !showingFavorites
    ? visibleGroups
    : visibleGroups.flatMap((group) => group.map((entry) => [entry]));
  for (const group of groups) {
    const { feed, item } = group[0];
    const detectedGroup = similarGroupByEntry.get(getEntryKey(group[0])) || group;
    const similarEntries = detectedGroup.filter((entry) => getEntryKey(entry) !== getEntryKey(group[0])).sort(newestFirst);
    if (group.length === 1) {
      const entryButton = createEntryButton(feed, item);
      if (similarEntries.length) {
        const groupElement = document.createElement("div");
        groupElement.className = "entry-duplicate-group";
        groupElement.dataset.similarRootKey = JSON.stringify([feed.id, item.id]);
        const duplicateEntries = createSimilarEntriesList(similarEntries, similarEntries.filter(({ item: similarItem }) => similarItem.unread).length);
        groupElement.append(entryButton, duplicateEntries.toggle, duplicateEntries.list);
        box.append(groupElement);
      } else {
        box.append(entryButton);
      }
      continue;
    }

    const groupElement = document.createElement("div");
    groupElement.className = "entry-duplicate-group";
    groupElement.dataset.similarRootKey = JSON.stringify([feed.id, item.id]);
    const unreadSimilarCount = similarEntries.filter(({ item: similarItem }) => similarItem.unread).length;
    const primaryEntry = createEntryButton(feed, item);
    const unreadCount = group.filter(({ item: groupedItem }) => groupedItem.unread).length;
    primaryEntry.setAttribute("aria-label", `${item.title} · ${group.length} entradas agrupadas${unreadCount ? `, ${unreadCount} sin leer` : ""}`);

    const duplicateEntries = createSimilarEntriesList(similarEntries, unreadSimilarCount);
    groupElement.append(primaryEntry, duplicateEntries.toggle, duplicateEntries.list);
    box.append(groupElement);
  }
  if (!groups.length) {
    const message = document.createElement("p");
    message.className = "empty-message";
    if (showingFavorites) {
      message.textContent = searchQuery ? "No hay favoritos que coincidan con la búsqueda." : "Aún no hay favoritos.";
    } else if (!selectedTags.length) {
      message.textContent = "No hay categorías seleccionadas.";
    } else if (searchQuery) {
      message.textContent = "No hay entradas que coincidan con la búsqueda.";
    } else if (filterSimilarOnly) {
      message.textContent = `No hay entradas «${getSimilarityLevelLabel()}» que coincidan con los filtros.`;
    } else {
      message.textContent = preferences.unreadOnly ? "No hay entradas sin leer." : "No hay entradas.";
    }
    box.classList.add("empty-list");
    box.append(message);
  }
}

function createSimilarEntriesList(entries, unreadCount) {
  const list = document.createElement("div");
  list.className = "entry-duplicate-members";
  list.hidden = true;
  for (const entry of entries) list.append(createEntryButton(entry.feed, entry.item));

  const toggle = document.createElement("button");
  toggle.type = "button";
  toggle.className = "entry-duplicate-toggle";
  toggle.append(createIcon("repeat-2"));
  const label = document.createElement("span");
  toggle.append(label);
  toggle.setAttribute("aria-expanded", "false");
  const toggleText = (expanded) => `${expanded ? "Ocultar" : "Mostrar"} ${entries.length} «${getSimilarityLevelLabel()}»${unreadCount ? ` · ${unreadCount} sin leer` : ""}`;
  label.textContent = toggleText(false);
  toggle.onclick = () => {
    list.hidden = !list.hidden;
    const expanded = !list.hidden;
    toggle.setAttribute("aria-expanded", String(expanded));
    label.textContent = toggleText(expanded);
  };
  return { toggle, list };
}

function getEntryKey({ feed, item }) {
  return `${feed.id}\u0000${item.id}`;
}

function getEntryTimestamp(value) {
  if (typeof value === "number") return value < 1e12 ? value * 1000 : value;
  const text = String(value || "").trim();
  if (/^\d{10,13}$/.test(text)) {
    const numericDate = Number(text);
    return text.length === 10 ? numericDate * 1000 : numericDate;
  }
  const timestamp = Date.parse(text);
  return Number.isFinite(timestamp) ? timestamp : NaN;
}

function createEntryButton(feed, item, onNavigate = null) {
  const entry = document.createElement("button");
  entry.type = "button";
  entry.className = `entry${item.unread ? " unread" : ""}`;
  entry.setAttribute("aria-label", `${item.title}${item.unread ? ", sin leer" : ""} · ${feed.title}`);
  entry.addEventListener("contextmenu", (event) => showEntryContextMenu(event, feed, item));
  entry.addEventListener("click", async () => {
    if (onNavigate) onNavigate();
    else detailNavigationStack.length = 0;
    selectedEntryId = item.id;
    selectedEntryFeedId = feed.id;
    await browser.storage.local.set({ selectedEntry: { feedId: feed.id, itemId: item.id } });
    if (feed.id !== FAVORITES_FEED_ID) {
      item.unread = false;
      await save();
    }
    render();
  });
  const image = preferences.mediaDisplay === "media"
    ? (item.media || []).find((media) => media.kind === "image" && isHttpUrl(media.url))
    : null;
  if (image) {
    const thumbnail = document.createElement("img");
    thumbnail.className = "entry-thumbnail";
    thumbnail.src = image.url;
    thumbnail.alt = "";
    thumbnail.loading = "lazy";
    thumbnail.decoding = "async";
    thumbnail.referrerPolicy = "no-referrer";
    entry.append(thumbnail);
  }
  const content = document.createElement("span");
  content.className = "entry-content";
  const title = document.createElement("span");
  title.className = "entry-title";
  title.textContent = item.title;
  content.append(title);
  const categories = preferences.showCategoriesInList
    ? [...new Set((Array.isArray(item.categories) ? item.categories : []).filter((category) => typeof category === "string" && category.trim()))]
    : [];
  if (categories.length) {
    const categoryList = document.createElement("span");
    categoryList.className = "entry-categories";
    for (const category of categories) {
      const badge = document.createElement("span");
      badge.className = "entry-category";
      badge.textContent = category;
      categoryList.append(badge);
    }
    content.append(categoryList);
  }
  const source = document.createElement("span");
  source.className = "entry-source";
  source.textContent = item.sourceTitle || feed.title;
  content.append(source);
  if (item.date) {
    const date = document.createElement("span");
    date.className = "date";
    date.textContent = formatEntryDate(item.date);
    content.append(date);
  }
  entry.append(content);
  return entry;
}

function getFilteredEntries(visibleFeeds) {
  let items = visibleFeeds.flatMap((feed) => (feed.items || []).map((item) => ({ feed, item })));
  if (preferences.entryDateRange === "12h") {
    const cutoff = Date.now() - 12 * 60 * 60 * 1000;
    items = items.filter(({ item }) => {
      const timestamp = getEntryTimestamp(item.date);
      return Number.isFinite(timestamp) && timestamp >= cutoff;
    });
  } else if (preferences.entryDateRange !== "all") {
    const days = Number(preferences.entryDateRange.slice(0, -1));
    const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
    items = items.filter(({ item }) => {
      const timestamp = getEntryTimestamp(item.date);
      return Number.isFinite(timestamp) && timestamp >= cutoff;
    });
  }
  if (preferences.unreadOnly && !showingFavorites) items = items.filter(({ item }) => item.unread);
  const searchQuery = $("entry-search").value.trim().toLocaleLowerCase();
  if (searchQuery) {
    items = items.filter(({ feed, item }) => {
      const searchableText = `${item.title || ""} ${getEntryBodyText(item.description)} ${item.sourceTitle || feed.title || ""}`;
      return searchableText.toLocaleLowerCase().includes(searchQuery);
    });
  }
  const order = preferences.entryOrder === "asc" ? 1 : -1;
  items.sort((a, b) => order * ((getEntryTimestamp(a.item.date) || 0) - (getEntryTimestamp(b.item.date) || 0)));
  return items;
}

function formatEntryDate(value) {
  const date = new Date(value);
  if (!value || !Number.isFinite(date.getTime())) return value;
  if (preferences.entryDateFormat === "long") {
    return new Intl.DateTimeFormat("es-ES", { dateStyle: "medium", timeStyle: "short" }).format(date);
  }
  const parts = new Intl.DateTimeFormat("es-ES", {
    day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23"
  }).formatToParts(date).reduce((result, part) => ({ ...result, [part.type]: part.value }), {});
  return preferences.entryDateFormat === "iso"
    ? `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`
    : `${parts.day}/${parts.month}/${parts.year} ${parts.hour}:${parts.minute}`;
}

function renderEntryDateRangeFilter() {
  $("entry-date-range").querySelectorAll("[data-date-range]").forEach((button) => {
    button.setAttribute("aria-pressed", String(button.dataset.dateRange === preferences.entryDateRange));
  });
}

function renderEntryDetail(item) {
  $("entries").hidden = true;
  $("entry-detail").hidden = false;
  $("detail-title-link").textContent = item.title;
  if (isHttpUrl(item.url)) $("detail-title-link").href = item.url;
  else $("detail-title-link").removeAttribute("href");
  const detailDate = $("detail-date");
  detailDate.hidden = !item.date;
  if (item.date) {
    detailDate.textContent = formatEntryDate(item.date);
    const timestamp = getEntryTimestamp(item.date);
    if (Number.isFinite(timestamp)) detailDate.dateTime = new Date(timestamp).toISOString();
    else detailDate.removeAttribute("datetime");
  } else {
    detailDate.textContent = "";
    detailDate.removeAttribute("datetime");
  }
  const mediaContainer = $("detail-media");
  mediaContainer.replaceChildren();
  for (const media of (item.media || []).slice(0, 8)) {
    if (!isHttpUrl(media.url)) continue;
    if (preferences.mediaDisplay === "text") {
      const link = document.createElement("a");
      link.href = media.url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = media.kind === "video" ? "Ver vídeo" : "Ver imagen";
      mediaContainer.append(link);
    } else if (media.kind === "image") {
      const image = document.createElement("img");
      image.src = media.url;
      image.alt = item.title;
      image.loading = "lazy";
      image.decoding = "async";
      image.referrerPolicy = "no-referrer";
      mediaContainer.append(image);
    } else if (media.kind === "video") {
      const video = document.createElement("video");
      video.src = media.url;
      video.controls = true;
      video.preload = "metadata";
      video.playsInline = true;
      video.referrerPolicy = "no-referrer";
      video.setAttribute("aria-label", item.title);
      mediaContainer.append(video);
    }
  }
  mediaContainer.hidden = !mediaContainer.childElementCount;
  $("detail-description").textContent = getEntryBodyText(item.description) || "Esta entrada no tiene descripción.";
  const categories = [...new Set((Array.isArray(item.categories) ? item.categories : []).filter((category) => typeof category === "string" && category.trim()))];
  const categoryList = $("detail-categories");
  categoryList.replaceChildren();
  for (const category of categories) {
    const badge = document.createElement("span");
    badge.className = "entry-category";
    badge.textContent = category;
    categoryList.append(badge);
  }
  categoryList.hidden = !categories.length;
  $("detail-categories-divider").hidden = !categories.length;
  const detailFeed = findDisplayFeed(selectedEntryFeedId);
  const similarToggle = $("toggle-detail-similar");
  const similarList = $("detail-similar-list");
  similarList.replaceChildren();
  similarList.hidden = true;
  $("detail-back").hidden = detailNavigationStack.length === 0;
  const similarGroup = detailFeed && detailFeed.id !== FAVORITES_FEED_ID && preferences.groupSimilarEntries
    ? RssDuplicateDetector.groupEntries(
      feeds.flatMap((feed) => (feed.items || []).map((entry) => ({ feed, item: entry }))),
      { level: preferences.similarityLevel }
    )
      .find((group) => group.some((entry) => entry.feed.id === detailFeed.id && entry.item.id === item.id))
      || []
    : [];
  const similarEntries = similarGroup.filter((entry) => entry.feed.id !== detailFeed.id || entry.item.id !== item.id);
  similarToggle.hidden = !similarEntries.length;
  if (similarEntries.length) {
    setIconLabel(similarToggle, "repeat-2", `Mostrar ${similarEntries.length} «${getSimilarityLevelLabel()}»`);
    for (const entry of similarEntries) {
      const listItem = document.createElement("li");
      listItem.append(createEntryButton(entry.feed, entry.item, () => {
        detailNavigationStack.push({
          feedId: selectedEntryFeedId,
          itemId: selectedEntryId,
          scrollTop: $("entry-detail").scrollTop,
          similarExpanded: !similarList.hidden
        });
      }));
      similarList.append(listItem);
    }
  }
  $("detail-link").href = item.url;
  const favoriteButton = $("toggle-detail-favorite");
  const sourceFeed = findDisplayFeed(selectedEntryFeedId);
  const isFavorite = sourceFeed && isFavoriteItem(sourceFeed, item);
  favoriteButton.setAttribute("aria-pressed", String(isFavorite));
  favoriteButton.setAttribute("aria-label", isFavorite ? "Quitar de favoritos" : "Guardar en favoritos");
  favoriteButton.title = isFavorite ? "Quitar de favoritos" : "Guardar en favoritos";
  favoriteButton.disabled = !isSafeFavoriteUrl(item.url);
  if (pendingDetailRestore?.feedId === selectedEntryFeedId && pendingDetailRestore.itemId === item.id) {
    const restore = pendingDetailRestore;
    pendingDetailRestore = null;
    similarList.hidden = !restore.similarExpanded || !similarList.childElementCount;
    if (!similarList.hidden) {
      const count = similarList.childElementCount;
      setIconLabel(similarToggle, "repeat-2", `Ocultar ${count} «${getSimilarityLevelLabel()}»`);
    }
    requestAnimationFrame(() => { $("entry-detail").scrollTop = restore.scrollTop; });
  }
}

function getEntryBodyText(description = "") {
  return new DOMParser().parseFromString(description, "text/html").body.textContent.trim();
}

//#endregion

//#region Persistencia y validación de fuentes
function save() { return browser.storage.local.set({ feeds, favorites, preferences }); }

async function toggleFavorite(feed, item) {
  if (!feed || !item || !isSafeFavoriteUrl(item.url)) return;
  if (feed.id === FAVORITES_FEED_ID) {
    favorites = favorites.filter((favorite) => favorite.id !== item.id);
  } else {
    const id = favoriteKey(feed, item);
    const existing = favorites.some((favorite) => favorite.id === id);
    favorites = existing ? favorites.filter((favorite) => favorite.id !== id) : [
      ...favorites,
      { ...item, id, sourceFeedId: feed.id, sourceTitle: feed.title, unread: false }
    ];
  }
  await browser.storage.local.set({ favorites });
  render();
}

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

//#endregion

//#region Barra de herramientas y opciones
$("settings").onclick = async () => {
  await browser.storage.local.remove("feedDraft");
  showingFavorites = false;
  $("reader").hidden = true; $("manager").hidden = false; showManagerPage("source-list"); renderFeedList();
};
$("open-reader-tab").onclick = async () => {
  const favoritesParameter = showingFavorites ? "&favorites=1" : "";
  try {
    await browser.tabs.create({ url: browser.runtime.getURL("src/popup.html") + "?reader=1" + favoritesParameter });
  } catch (error) {
    showNotification(`No se pudo abrir el lector en una pestaña: ${error.message}`);
  }
};
document.querySelectorAll("[data-settings-page]").forEach((tab) => {
  tab.onclick = () => showManagerPage(tab.dataset.settingsPage);
  tab.onkeydown = (event) => {
    if (!["ArrowLeft", "ArrowRight"].includes(event.key)) return;
    event.preventDefault();
    const tabs = [...document.querySelectorAll("[data-settings-page]")];
    const direction = event.key === "ArrowRight" ? 1 : -1;
    const next = tabs[(tabs.indexOf(tab) + direction + tabs.length) % tabs.length];
    next.focus();
    next.click();
  };
});
$("panel-back").onclick = async () => {
  if (showingFavorites) {
    await returnFromFavorites();
    return;
  }
  if (currentManagerPage === "source-form") {
    if (contextFeedAdd) {
      const { suspendedFeedDraft } = await browser.storage.local.get("suspendedFeedDraft");
      if (suspendedFeedDraft) await browser.storage.local.set({ feedDraft: suspendedFeedDraft });
      else await browser.storage.local.remove("feedDraft");
      await browser.storage.local.remove(["pendingFeedLink", "suspendedFeedDraft"]);
      contextFeedAdd = false;
      await load();
      return;
    }
    await browser.storage.local.remove("feedDraft");
    if ($("feed-id").value) {
      showManagerPage("source-list");
      renderFeedList();
    } else {
      $("manager").hidden = true;
      $("reader").hidden = false;
      render();
      updateReaderHeader();
    }
    return;
  }
  await browser.storage.local.remove("feedDraft");
  $("manager").hidden = true; $("reader").hidden = false; render();
  updateReaderHeader();
};
$("add-feed").onclick = async () => {
  showingFavorites = false;
  await clearSelectedEntry();
  $("reader").hidden = true;
  $("manager").hidden = false;
  $("feed-form").reset(); $("feed-id").value = "";
  showManagerPage("source-form");
  renderTagSuggestions();
  persistFeedDraft({ managerVisible: true, page: "source-form" });
};
function setRefreshing(isRefreshing) {
  const button = $("refresh");
  button.disabled = isRefreshing;
  button.classList.toggle("is-refreshing", isRefreshing);
  button.setAttribute("aria-busy", String(isRefreshing));
  const label = isRefreshing ? "Actualizando fuentes" : "Actualizar fuentes";
  button.setAttribute("aria-label", label);
  button.title = label;
}

async function syncRefreshState() {
  try {
    const { refreshing } = await browser.runtime.sendMessage({ type: "refresh-status" });
    setRefreshing(Boolean(refreshing));
  } catch {}
}

$("refresh").onclick = async () => {
  setRefreshing(true);
  try {
    await browser.runtime.sendMessage({ type: "refresh" });
    await load();
  } finally {
    await syncRefreshState();
  }
};
$("show-favorites").onclick = async () => {
  if (showingFavorites) {
    await returnFromFavorites();
    return;
  }
  showingFavorites = true;
  detailNavigationStack.length = 0;
  pendingDetailRestore = null;
  await clearSelectedEntry();
  $("manager").hidden = true;
  $("reader").hidden = false;
  render();
};
$("detail-back").onclick = async () => {
  const previous = detailNavigationStack.pop();
  if (!previous) return;
  pendingDetailRestore = previous;
  selectedEntryFeedId = previous.feedId;
  selectedEntryId = previous.itemId;
  await browser.storage.local.set({ selectedEntry: { feedId: previous.feedId, itemId: previous.itemId } });
  render();
};
$("detail-root").onclick = async () => {
  detailNavigationStack.length = 0;
  pendingDetailRestore = null;
  await clearSelectedEntry();
  render();
};
$("toggle-detail-favorite").onclick = async () => {
  const feed = findDisplayFeed(selectedEntryFeedId);
  const item = feed?.items?.find((entry) => entry.id === selectedEntryId);
  try {
    await toggleFavorite(feed, item);
  } catch {
    showNotification("No se pudo actualizar favoritos.");
  }
};
$("select-all-categories").onclick = () => updateCategorySelection(getAvailableTags());
$("clear-categories").onclick = () => updateCategorySelection([]);
$("toggle-unread-only").onclick = async () => {
  preferences.unreadOnly = !preferences.unreadOnly;
  await clearSelectedEntry();
  await save();
  render();
};
$("toggle-similar-only").onclick = async () => {
  preferences.similarOnly = !preferences.similarOnly;
  await clearSelectedEntry();
  await save();
  render();
};
$("toggle-entry-order").onclick = async () => {
  preferences.entryOrder = preferences.entryOrder === "asc" ? "desc" : "asc";
  await save();
  render();
};
$("refresh-interval").onchange = async () => {
  const input = $("refresh-interval");
  const interval = Number(input.value);
  if (!Number.isSafeInteger(interval) || interval < 1) {
    input.value = String(preferences.refreshIntervalMinutes);
    return;
  }
  preferences.refreshIntervalMinutes = interval;
  await save();
};
$("media-display").onchange = async () => {
  preferences.mediaDisplay = $("media-display").value === "text" ? "text" : "media";
  await save();
  render();
};
$("show-categories-in-list").onchange = async () => {
  preferences.showCategoriesInList = $("show-categories-in-list").checked;
  await save();
  render();
};
$("scale-categories-by-unread").onchange = async () => {
  preferences.scaleCategoriesByUnread = $("scale-categories-by-unread").checked;
  await save();
  render();
};
$("entry-date-format").onchange = async () => {
  preferences.entryDateFormat = ["short", "long", "iso"].includes($("entry-date-format").value)
    ? $("entry-date-format").value
    : "short";
  await save();
  render();
};
$("group-similar-entries").onchange = async () => {
  preferences.groupSimilarEntries = $("group-similar-entries").checked;
  updateThresholdDisplay();
  await save();
  render();
};
//#endregion

//#region Ajustes y acciones sobre entradas
function getSimilarityLevelIndex() {
  return Math.max(0, SIMILARITY_LEVELS.findIndex((level) => level.id === preferences.similarityLevel));
}

function updateThresholdDisplay() {
  const similarInput = $("similar-threshold");
  const index = Number(similarInput.value);
  const level = SIMILARITY_LEVELS[index] || SIMILARITY_LEVELS[getSimilarityLevelIndex()];
  const criteria = RssDuplicateDetector.SIMILARITY_LEVELS[level.id];
  $("similar-threshold-value").value = level.label;
  similarInput.disabled = !preferences.groupSimilarEntries;
  $("similarity-threshold-label").classList.toggle("is-disabled", !preferences.groupSimilarEntries);
  $("similarity-threshold-control").classList.toggle("is-disabled", !preferences.groupSimilarEntries);
  $("similarity-options-hint").textContent = preferences.groupSimilarEntries
    ? `La más reciente aparece primero; las demás se muestran como «${level.label}».`
    : "Las entradas se mostrarán por separado.";
  similarInput.setAttribute("aria-valuetext", level.label);
  $("similarity-threshold-fill").style.width = `${(index / (SIMILARITY_LEVELS.length - 1)) * 100}%`;
  const similarityRule = {
    related: "Agrupa noticias que comparten una categoría del propio RSS. Si una entrada no trae categorías, solo se agrupa por enlace idéntico.",
    "slightly-similar": "Busca versiones de una misma noticia con un criterio amplio; puede incluir coincidencias dudosas.",
    "somewhat-similar": "Busca versiones de la misma noticia con un criterio intermedio. No agrupa dos enlaces de una fuente salvo que sean idénticos.",
    "very-similar": "Agrupa versiones con titulares muy parecidos. No agrupa dos enlaces de una fuente salvo que sean idénticos.",
    identical: "Agrupa únicamente enlaces con el mismo dominio y ruta, aunque cambien los parámetros de la URL o la fecha."
  }[level.id];
  const timeRule = criteria.urlOnly ? "" : criteria.maxTimeDifferenceHours
    ? `Hasta ${criteria.maxTimeDifferenceHours} horas entre publicaciones; si falta una fecha, se compara sin límite temporal. Los enlaces con el mismo dominio y ruta siempre se agrupan.`
    : "Sin límite de tiempo entre publicaciones.";
  $("similarity-level-help").textContent = `${similarityRule} ${timeRule}`.trim();
}

async function saveThresholdSettings() {
  preferences.similarityLevel = SIMILARITY_LEVELS[Number($("similar-threshold").value)]?.id || DEFAULT_SIMILARITY_LEVEL;
  await save();
  render();
}

$("similar-threshold").oninput = updateThresholdDisplay;
$("similar-threshold").onchange = saveThresholdSettings;
$("entry-search").oninput = () => {
  preferences.entrySearch = $("entry-search").value;
  $("clear-entry-search").hidden = !preferences.entrySearch;
  void save();
  render();
};
$("entry-date-range").onclick = async (event) => {
  const button = event.target.closest("[data-date-range]");
  if (!button) return;
  preferences.entryDateRange = normalizeEntryDateRange(button.dataset.dateRange);
  renderEntryDateRangeFilter();
  await save();
  render();
};
$("clear-entry-search").onclick = () => {
  $("entry-search").value = "";
  $("entry-search").dispatchEvent(new Event("input", { bubbles: true }));
  $("entry-search").focus();
};
$("toggle-category-badge").onchange = async () => {
  const enabled = $("toggle-category-badge").checked;
  preferences.badgeTags = enabled
    ? [...new Set([...preferences.badgeTags, contextCategoryTag])]
    : preferences.badgeTags.filter((tag) => tag !== contextCategoryTag);
  closeCategoryContextMenu();
  await save();
  render();
};
$("mark-category-read").onclick = async () => {
  const tag = contextCategoryTag;
  feeds = feeds.map((feed) => (feed.tags || []).includes(tag)
    ? { ...feed, items: (feed.items || []).map((item) => ({ ...item, unread: false })) }
    : feed);
  closeCategoryContextMenu();
  await save();
  render();
};
async function markUnshownEntriesRead(tag = "") {
  const visibleFeeds = feeds.filter((feed) => (feed.tags || []).some((feedTag) => selectedTags.includes(feedTag)));
  const shownItems = new Set(getFilteredEntries(visibleFeeds).map(({ feed, item }) => `${feed.id}:${item.id}`));
  let markedCount = 0;
  feeds = feeds.map((feed) => {
    if (tag && !(feed.tags || []).includes(tag)) return feed;
    return {
      ...feed,
      items: (feed.items || []).map((item) => {
        if (!item.unread || shownItems.has(`${feed.id}:${item.id}`)) return item;
        markedCount += 1;
        return { ...item, unread: false };
      })
    };
  });
  await save();
  showNotification(markedCount
    ? `Se marcaron ${markedCount} ${markedCount === 1 ? "entrada" : "entradas"} no mostradas como leídas.`
    : "No hay entradas sin leer fuera de los filtros activos.");
  render();
}
$("mark-category-unshown-read").onclick = async () => {
  const tag = contextCategoryTag;
  closeCategoryContextMenu();
  await markUnshownEntriesRead(tag);
};
$("mark-all-unshown-read").onclick = () => markUnshownEntriesRead();
$("toggle-entry-read").onclick = async () => {
  if (!contextEntry) return;
  const { feedId, itemId } = contextEntry;
  const selectedFeed = findDisplayFeed(feedId);
  const selectedItem = selectedFeed?.items?.find((item) => item.id === itemId);
  if (feedId === FAVORITES_FEED_ID) return closeEntryContextMenu();
  if (!selectedItem) return closeEntryContextMenu();
  const unread = !selectedItem.unread;
  feeds = feeds.map((feed) => feed.id === feedId
    ? { ...feed, items: (feed.items || []).map((item) => item.id === itemId ? { ...item, unread } : item) }
    : feed);
  closeEntryContextMenu();
  await save();
  render();
};
async function setSimilarGroupReadState(unread) {
  if (!contextEntry) return;
  const similarKeys = new Set(contextEntry.similarKeys || []);
  closeEntryContextMenu();
  if (!similarKeys.size) return;
  feeds = feeds.map((feed) => ({
    ...feed,
    items: (feed.items || []).map((item) => {
      if (!similarKeys.has(`${feed.id}:${item.id}`) || item.unread === unread) return item;
      return { ...item, unread };
    })
  }));
  await save();
  showNotification(`La entrada y sus «${getSimilarityLevelLabel()}» están marcadas como ${unread ? "no leídas" : "leídas"}.`);
  render();
}
$("mark-entry-and-similars-read").onclick = () => setSimilarGroupReadState(false);
$("mark-entry-and-similars-unread").onclick = () => setSimilarGroupReadState(true);
$("toggle-detail-similar").onclick = () => {
  const list = $("detail-similar-list");
  list.hidden = !list.hidden;
  const count = list.childElementCount;
  setIconLabel($("toggle-detail-similar"), "repeat-2", `${list.hidden ? "Mostrar" : "Ocultar"} ${count} «${getSimilarityLevelLabel()}»`);
};
async function setFollowingEntriesReadState(unread) {
  if (!contextEntry || contextEntry.feedId === FAVORITES_FEED_ID) return closeEntryContextMenu();
  const selectedFeed = feeds.find((feed) => feed.id === contextEntry.feedId);
  const selectedItem = selectedFeed?.items?.find((item) => item.id === contextEntry.itemId);
  closeEntryContextMenu();
  if (!selectedFeed || !selectedItem) {
    showNotification("La entrada ya no está disponible.");
    return;
  }
  const visibleFeeds = feeds.filter((feed) => (feed.tags || []).some((tag) => selectedTags.includes(tag)));
  const visibleItems = getFilteredEntries(visibleFeeds);
  const selectedIndex = visibleItems.findIndex(({ feed, item }) => feed.id === selectedFeed.id && item.id === selectedItem.id);
  if (selectedIndex < 0) {
    showNotification("La entrada ya no está en la lista filtrada.");
    return;
  }
  const matchingItems = new Set(visibleItems.slice(selectedIndex)
    .filter(({ item }) => item.unread !== unread)
    .map(({ feed, item }) => `${feed.id}:${item.id}`));
  if (!matchingItems.size) {
    showNotification(unread
      ? "No hay entradas leídas en esta selección que coincidan con los filtros."
      : "No hay entradas sin leer en esta selección que coincidan con los filtros.");
    return;
  }
  feeds = feeds.map((feed) => ({
    ...feed,
    items: (feed.items || []).map((item) => matchingItems.has(`${feed.id}:${item.id}`) ? { ...item, unread } : item)
  }));
  await save();
  showNotification(`Se marcaron ${matchingItems.size} ${matchingItems.size === 1 ? "entrada" : "entradas"} como ${unread ? "no leídas" : "leídas"}.`);
  render();
}
$("mark-older-entries-read").onclick = () => setFollowingEntriesReadState(false);
$("mark-older-entries-unread").onclick = () => setFollowingEntriesReadState(true);
$("toggle-entry-favorite").onclick = async () => {
  if (!contextEntry) return;
  const { feedId, itemId } = contextEntry;
  const feed = findDisplayFeed(feedId);
  const item = feed?.items?.find((entry) => entry.id === itemId);
  closeEntryContextMenu();
  try {
    await toggleFavorite(feed, item);
  } catch {
    showNotification("No se pudo actualizar favoritos.");
  }
};
$("open-entry-tab").onclick = async () => {
  if (!contextEntry) return;
  const { feedId, itemId } = contextEntry;
  const item = findDisplayFeed(feedId)?.items?.find((entry) => entry.id === itemId);
  closeEntryContextMenu();
  try {
    const url = new URL(item?.url);
    if (["http:", "https:"].includes(url.protocol)) await browser.tabs.create({ url: url.href });
  } catch {}
};
//#endregion

//#region Formularios, etiquetas y login
document.addEventListener("pointerdown", (event) => {
  if (!$("category-context-menu").hidden && !$("category-context-menu").contains(event.target)) closeCategoryContextMenu();
  if (!$("entry-context-menu").hidden && !$("entry-context-menu").contains(event.target)) closeEntryContextMenu();
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    closeCategoryContextMenu();
    closeEntryContextMenu();
  }
});
$("feed-form").onsubmit = async (event) => {
  event.preventDefault();
  const submit = event.submitter || event.target.querySelector("button[type='submit']");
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
    event.target.reset(); $("feed-id").value = ""; resizeTagInput();
    $("manager").hidden = true;
    $("reader").hidden = false;
    updateReaderHeader();
    render();
  } catch (error) {
    statusBox.hidden = true;
    errorBox.textContent = error.message || "No se pudo validar el feed.";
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
  if (!$("tag-suggestions").contains(event.target) && event.target !== $("feed-tags")) $("tag-suggestions").hidden = true;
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
//#endregion

//#region Gestión de fuentes
function appendButtonIcon(button, iconName, label) {
  button.append(createIcon(iconName), document.createTextNode(label));
}

function renderFeedList() {
  const list = $("feed-list");
  list.replaceChildren();
  for (const feed of feeds) {
    const row = document.createElement("li");
    row.className = "feed-row";

    const name = document.createElement("span");
    name.className = "feed-name";
    name.textContent = feed.title;
    row.append(name);

    const edit = document.createElement("button");
    appendButtonIcon(edit, "pencil", "Editar");
    edit.onclick = () => editFeed(feed.id);
    row.append(edit);

    const remove = document.createElement("button");
    appendButtonIcon(remove, "trash", "Borrar");
    remove.onclick = () => deleteFeed(feed.id);
    row.append(remove);
    list.append(row);
  }
}

async function editFeed(feedId) {
  await clearSelectedEntry();
  const feed = feeds.find((item) => item.id === feedId);
  if (!feed) return;
  $("feed-id").value = feed.id;
  $("feed-title").value = feed.title;
  $("feed-url").value = feed.url;
  $("feed-tags").value = (feed.tags || []).join(", ");
  renderTagSuggestions();
  $("reader").hidden = true;
  $("manager").hidden = false;
  showManagerPage("source-form");
  persistFeedDraft({ managerVisible: true, page: "source-form" });
  window.scrollTo(0, 0);
}

async function deleteFeed(feedId) {
  if (!feeds.some((feed) => feed.id === feedId)) return;
  feeds = feeds.filter((feed) => feed.id !== feedId);
  const availableTags = new Set(getAvailableTags());
  selectedTags = selectedTags.filter((tag) => availableTags.has(tag));
  preferences.selectedTags = selectedTags;
  preferences.badgeTags = preferences.badgeTags.filter((tag) => availableTags.has(tag));
  renderTagSuggestions();
  await save();
  renderFeedList();
  render();
}

function openImporter() {
  const url = `${browser.runtime.getURL("src/popup.html")}?import=1`;
  // Firefox Android no permite crear ventanas emergentes.
  const opening = browser.windows ? browser.windows.create({ type: "popup", url, width: 460, height: 470 }) : browser.tabs.create({ url });
  opening.catch((error) => showNotification(`No se pudo abrir el importador: ${error.message}`));
}
//#endregion

//#region Importación, exportación e inicio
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
  const file = event.target.files[0]; if (!file) return;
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
        ? [...new Set(incomingPreferences.badgeTags.filter((tag) => typeof tag === "string" && availableTags.has(tag)))]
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
    renderFeedList(); render(); event.target.value = "";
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
    errorMessage.textContent = error.message || "El archivo no es válido.";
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
syncRefreshState();
load();
//#endregion
