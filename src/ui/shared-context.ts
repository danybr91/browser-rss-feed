/*
 * Mantiene el estado, las utilidades y la navegación que comparten las vistas.
 */
// Utilidades compartidas y navegación de la interfaz.
import { appState } from "./app-state";
import { dataRepository } from "../services/data-repository";
import { getUILanguage, i18n } from "../services/localization";
import { computeSimilarGroups, getSimilarEntryKey, getSimilarGroupsSignature, type SimilarGroupsCache } from "../services/similar-groups-cache";
import type { RSSFeed } from "../models/feed";
import type { RSSFeedItem } from "../models/feed-item";
import type { RSSPreferences } from "../models/preferences";

const $ = (id: string): AppElement => document.getElementById(id) as AppElement;
type ReaderActions = {
  getEntryKey: (entry: { feed?: RSSFeed; item: RSSFeedItem }) => string;
  getEntryTimestamp: (value: unknown) => number;
  getFilteredEntries: (feeds: RSSFeed[]) => Array<{ feed: RSSFeed; item: RSSFeedItem }>;
  render: () => void;
};
let readerActions: ReaderActions = {
  getEntryKey: ({ feed, item }) => `${feed?.id || ""}\u0000${item.id}`,
  getEntryTimestamp: () => NaN,
  getFilteredEntries: () => [],
  render: () => {}
};

function registerReaderActions(actions: ReaderActions): void {
  readerActions = actions;
}

function refreshReader(): void {
  readerActions.render();
}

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

function normalizeEntryDateRange(value: unknown): NonNullable<RSSPreferences["entryDateRange"]> {
  const range = String(value ?? "");
  if (["12h", "1d", "3d", "7d", "all"].includes(range)) return range as NonNullable<RSSPreferences["entryDateRange"]>;
  if (range === "1") return "1d";
  return "all";
}

// Ordenados de menos a más exigente, igual que las posiciones del control deslizante.
const SIMILARITY_LEVELS = [
  { id: "related", label: i18n("related", "Relacionadas") },
  { id: "slightly-similar", label: i18n("somewhatSimilar", "Parecidas") },
  { id: "somewhat-similar", label: i18n("similar", "Similares") },
  { id: "very-similar", label: i18n("equivalent", "Equivalentes") },
  { id: "identical", label: i18n("identical", "Idénticas") }
];
const DEFAULT_SIMILARITY_LEVEL = "somewhat-similar";

function normalizeSimilarityLevel(value: unknown, fallback: NonNullable<RSSPreferences["similarityLevel"]>): NonNullable<RSSPreferences["similarityLevel"]> {
  if (value === "quite-similar") return "very-similar";
  return SIMILARITY_LEVELS.some((level) => level.id === value)
    ? value as NonNullable<RSSPreferences["similarityLevel"]>
    : fallback;
}

function getSimilarityLevelLabel() {
  return SIMILARITY_LEVELS.find((level) => level.id === appState.preferences.similarityLevel)?.label || i18n("similar", "Similares");
}

// Convierte el umbral en porcentaje de versiones anteriores al nivel equivalente.
function getSimilarityLevelFromPercent(value: unknown, fallback: NonNullable<RSSPreferences["similarityLevel"]>): NonNullable<RSSPreferences["similarityLevel"]> {
  const threshold = value === null || value === "" ? NaN : Number(value);
  if (!Number.isFinite(threshold)) return fallback;
  if (threshold >= 42) return "very-similar";
  if (threshold >= 35) return "somewhat-similar";
  return threshold >= 30 ? "slightly-similar" : "related";
}
document.querySelectorAll("[data-icon]").forEach((icon) => setIcon(icon, icon.dataset.icon));
if (appState.standaloneReader) document.body.classList.add("standalone-reader");
// En Android el popup ocupa toda la pantalla, así que usa el diseño de pestaña.
browser.runtime.getPlatformInfo().then(({ os }) => {
  if (os === "android") document.body.classList.add("standalone-reader");
});
const FAVORITES_FEED_ID = "extension-favorites";

// Reutiliza la última agrupación mientras no cambien las entradas ni sus títulos, URLs o fechas: marcar como leída no altera los grupos.
// Se guardan claves y no entradas para devolver siempre los objetos actuales, con su estado de lectura al día.
// El proceso de fondo la calcula tras cada actualización, así que al abrir el lector normalmente ya está lista.
let similarGroupsCache: SimilarGroupsCache | null = null;
function useStoredSimilarGroups(cache?: SimilarGroupsCache) {
  if (cache) similarGroupsCache = cache;
}
function groupSimilarEntries<T extends { feed: RSSFeed; item: RSSFeedItem }>(entries: T[], level: RSSPreferences["similarityLevel"]): T[][] {
  const signature = getSimilarGroupsSignature(entries, level);
  if (similarGroupsCache?.signature !== signature) {
    similarGroupsCache = computeSimilarGroups(entries, level, signature);
    void dataRepository.write({ similarGroupsCache });
  }
  const entriesByKey = new Map<string, T>(entries.map((entry) => [getSimilarEntryKey(entry), entry]));
  return similarGroupsCache.groups.map((group) => group.map((key) => entriesByKey.get(key)));
}
// Parámetro de la dirección del lector con la página de ajustes a la que volver desde el importador en Android.
const RETURN_MANAGER_PAGE_PARAM = "managerPage";
// En pantallas táctiles de Android la pastilla mínima es mayor para que sea fácil de pulsar; se detecta de forma síncrona porque el tamaño se usa al pintar.
const CATEGORY_SIZE_MIN = /Android/.test(navigator.userAgent) ? 13 : 11;
const CATEGORY_SIZE_MAX = 18;
const CATEGORY_SIZE_CURVE = 0.3;
$("entries").after(appState.notificationToast);
function showCategoryContextMenu(event, tag) {
  event.preventDefault();
  closeEntryContextMenu();
  appState.contextCategoryTag = tag;
  const affectedTags = tag ? [tag] : getAvailableTags();
  const enabled = affectedTags.length > 0 && affectedTags.every((affectedTag) => appState.preferences.badgeTags.includes(affectedTag));
  $("toggle-category-badge").checked = enabled;
  const menu = $("category-context-menu");
  menu.hidden = false;
  const rect = menu.getBoundingClientRect();
  menu.style.left = `${Math.max(8, Math.min(event.clientX, innerWidth - rect.width - 8))}px`;
  menu.style.top = `${Math.max(8, Math.min(event.clientY, innerHeight - rect.height - 8))}px`;
}

function closeCategoryContextMenu() {
  $("category-context-menu").hidden = true;
  appState.contextCategoryTag = "";
}

function closeEntryContextMenu() {
  $("entry-context-menu").hidden = true;
  appState.contextEntry?.element?.classList.remove("context-menu-open");
  appState.contextEntry = null;
}

// element permite abrirlo desde eventos sintéticos o diferidos (teclado, deslizamiento), cuyo currentTarget es null.
function showEntryContextMenu(event, feed, item, element = event.currentTarget) {
  event.preventDefault();
  closeCategoryContextMenu();
  closeEntryContextMenu();
  appState.contextEntry = { feedId: feed.id, itemId: item.id, element };
  appState.contextEntry.element.classList.add("context-menu-open");
  const isFavorite = isFavoriteItem(feed, item);
  const favoriteButton = $("toggle-entry-favorite");
  setIconLabel(favoriteButton, "star", i18n(isFavorite ? "removeFavorite" : "saveFavorite", isFavorite ? "Quitar de favoritos" : "Guardar en favoritos"));
  favoriteButton.disabled = !isSafeFavoriteUrl(item.url);
  $("toggle-entry-read").hidden = feed.id === FAVORITES_FEED_ID;
  setIconLabel($("toggle-entry-read"), item.unread ? "check" : "mail", i18n(item.unread ? "markRead" : "markUnread", item.unread ? "Marcar como leída" : "Marcar como no leída"));
  const similarReadButton = $("mark-entry-and-similars-read");
  const similarGroup = feed.id === FAVORITES_FEED_ID || !appState.preferences.groupSimilarEntries ? [] : groupSimilarEntries(
    appState.feeds.flatMap((sourceFeed) => (sourceFeed.items || []).map((sourceItem) => ({ feed: sourceFeed, item: sourceItem }))),
    appState.preferences.similarityLevel
  ).find((group) => group.some((entry) => entry.feed.id === feed.id && entry.item.id === item.id)) || [];
  const allEntries = appState.feeds.flatMap((sourceFeed) => (sourceFeed.items || []).map((sourceItem) => ({ feed: sourceFeed, item: sourceItem })));
  const allEntryOrder = new Map(allEntries.map((entry, index) => [readerActions.getEntryKey(entry), index]));
  const visibleFeeds = appState.feeds.filter(matchesCategorySelection);
  const visibleEntryKeys = new Set(readerActions.getFilteredEntries(visibleFeeds).map(readerActions.getEntryKey));
  const newestFirst = (left, right) => {
    const leftDate = readerActions.getEntryTimestamp(left.item.date);
    const rightDate = readerActions.getEntryTimestamp(right.item.date);
    if (Number.isFinite(leftDate) && Number.isFinite(rightDate) && leftDate !== rightDate) return rightDate - leftDate;
    if (Number.isFinite(leftDate) !== Number.isFinite(rightDate)) return Number.isFinite(rightDate) ? 1 : -1;
    return (allEntryOrder.get(readerActions.getEntryKey(left)) ?? Infinity) - (allEntryOrder.get(readerActions.getEntryKey(right)) ?? Infinity);
  };
  const mainEntry = similarGroup.filter((entry) => visibleEntryKeys.has(readerActions.getEntryKey(entry))).sort(newestFirst)[0];
  const isMainEntry = mainEntry?.feed.id === feed.id && mainEntry?.item.id === item.id;
  appState.contextEntry.similarKeys = similarGroup.length
    ? similarGroup.map((entry) => `${entry.feed.id}:${entry.item.id}`)
    : feed.id === FAVORITES_FEED_ID ? [] : [`${feed.id}:${item.id}`];
  similarReadButton.hidden = similarGroup.length < 2 || !isMainEntry;
  setIconLabel(similarReadButton, "check", i18n("markEntryAndSimilarRead", "Marcar la entrada y sus «{0}» como leídas", getSimilarityLevelLabel()));
  const similarUnreadButton = $("mark-entry-and-similars-unread");
  similarUnreadButton.hidden = similarGroup.length < 2 || !isMainEntry;
  setIconLabel(similarUnreadButton, "mail", i18n("markEntryAndSimilarUnread", "Marcar la entrada y sus «{0}» como no leídas", getSimilarityLevelLabel()));
  $("similar-actions-separator").hidden = similarReadButton.hidden && similarUnreadButton.hidden;
  const markOlderButton = $("mark-older-entries-read");
  markOlderButton.hidden = feed.id === FAVORITES_FEED_ID;
  setIconLabel(markOlderButton, "check", i18n("markThisAndFollowingRead", "Marcar como leídas esta entrada y las siguientes"));
  const markFollowingUnreadButton = $("mark-older-entries-unread");
  markFollowingUnreadButton.hidden = feed.id === FAVORITES_FEED_ID;
  setIconLabel(markFollowingUnreadButton, "mail", i18n("markThisAndFollowingUnread", "Marcar como no leídas esta entrada y las siguientes"));
  const menu = $("entry-context-menu");
  menu.hidden = false;
  const rect = menu.getBoundingClientRect();
  menu.style.left = `${Math.max(8, Math.min(event.clientX, innerWidth - rect.width - 8))}px`;
  menu.style.top = `${Math.max(8, Math.min(event.clientY, innerHeight - rect.height - 8))}px`;
}

async function applyCategorySelection(tag, selectOnly = false) {
  await clearSelectedEntry();
  appState.selectedTags = appState.preferences.allowMultipleCategories === false || selectOnly
    ? [tag]
    : appState.selectedTags.includes(tag)
      ? appState.selectedTags.filter((selectedTag) => selectedTag !== tag)
      : [...appState.selectedTags, tag];
  appState.preferences.selectedTags = appState.selectedTags;
  await save();
  readerActions.render();
}

function matchesCategorySelection(feed: RSSFeed): boolean {
  if (appState.preferences.allowMultipleCategories === false && !appState.selectedTags.length) return true;
  return (feed.tags || []).some((tag) => appState.selectedTags.includes(tag));
}

function showManagerPage(page) {
  appState.currentManagerPage = page;
  document.querySelectorAll(".manager-page").forEach((section) => { section.hidden = true; });
  const pages = { "source-list": "source-list-page", "general-settings": "general-settings-page", "backup-settings": "backup-settings-page", "source-form": "source-form-page" };
  $(pages[page] || pages["source-list"]).hidden = false;
  const isForm = page === "source-form";
  document.body.classList.toggle("source-form-visible", isForm);
  $("settings-tabs").hidden = isForm;
  if (!isForm) {
    document.querySelectorAll("[data-settings-page]").forEach((tab) => {
      const selected = tab.dataset.settingsPage === page;
      tab.setAttribute("aria-selected", String(selected));
      tab.tabIndex = selected ? 0 : -1;
    });
  }
  $("app-title").textContent = isForm
    ? i18n($("feed-id").value ? "editFeed" : "addFeedTitle", $("feed-id").value ? "Editar fuente" : "Añadir fuente")
    : page === "general-settings" ? i18n("general", "General")
      : page === "backup-settings" ? i18n("backup", "Backup")
        : i18n("sources", "Fuentes");
  $("panel-back").hidden = false;
  $("last-updated").hidden = true;
  $("reader-actions").hidden = false;
  updateToolbarState();
}

function getCategorySizes(categories: Array<{ unread: number }>): number[] {
  // Escala por rangos distintos de no leídas para que categorías empatadas conserven el mismo tamaño.
  const unreadLevels = [...new Set(categories.map(({ unread }) => unread))].sort((a, b) => b - a);
  if (unreadLevels.length < 2) return categories.map(() => CATEGORY_SIZE_MIN);

  // La curva depende del puesto relativo, no del número absoluto de entradas sin leer.
  const maxLogRank = Math.log1p(unreadLevels.length - 1);
  const sizesByUnread = new Map<number, number>(unreadLevels.map((unread, rank) => [
    unread,
    CATEGORY_SIZE_MAX - ((CATEGORY_SIZE_MAX - CATEGORY_SIZE_MIN)
      * ((Math.log1p(rank) / maxLogRank) ** CATEGORY_SIZE_CURVE))
  ]));
  return categories.map(({ unread }) => sizesByUnread.get(unread));
}

function updateToolbarState() {
  const managerVisible = !$("manager").hidden;
  const isSourceForm = managerVisible && appState.currentManagerPage === "source-form";
  $("add-feed").classList.toggle("is-active", isSourceForm);
  $("settings").classList.toggle("is-active", managerVisible && !isSourceForm);
  $("show-favorites").classList.toggle("is-active", !managerVisible && appState.showingFavorites);
  $("show-favorites").setAttribute("aria-pressed", String(!managerVisible && appState.showingFavorites));
}

function updateReaderHeader() {
  if (!$("manager").hidden) return;
  $("last-updated").hidden = appState.feeds.length === 0;
  $("app-title").textContent = appState.showingFavorites ? i18n("favorites", "Favoritos") : i18n("rss", "RSS");
  $("panel-back").hidden = !appState.showingFavorites;
  $("show-favorites").title = i18n(appState.showingFavorites ? "returnEntries" : "showFavorites", appState.showingFavorites ? "Volver a todas las entradas" : "Mostrar favoritos");
  $("show-favorites").setAttribute("aria-label", $("show-favorites").title);
  $("reader-actions").hidden = false;
  updateToolbarState();
}

function updateLastUpdated(timestamp) {
  const label = $("last-updated");
  if (!Number.isFinite(timestamp) || timestamp <= 0) {
    label.textContent = i18n("updatedNever", "Sin actualizar");
    label.removeAttribute("datetime");
    label.removeAttribute("title");
    return;
  }
  const date = new Date(timestamp);
  label.dateTime = date.toISOString();
  const formattedDate = new Intl.DateTimeFormat(getUILanguage(), { dateStyle: "short", timeStyle: "medium" }).format(date);
  label.textContent = i18n("updatedAt", "Actualizado {0}", formattedDate);
  label.title = i18n("lastUpdated", "Última actualización: {0}", formattedDate);
}

function showEntryUpdateToast(count, updatedAt) {
  const age = Date.now() - updatedAt;
  const duration = 4000;
  if (!appState.feeds.length || !Number.isFinite(count) || count <= 0 || !Number.isFinite(updatedAt) || age < 0 || age >= duration) {
    hideNotification();
    return;
  }
  const message = count === 1 ? i18n("newItemToast", "Se agregó 1 entrada nueva.") : i18n("newItemsToast", "Se agregaron {0} entradas nuevas.", String(count));
  showNotification(message, duration - age);
}

function showNotification(message, duration = 4000) {
  clearTimeout(appState.notificationTimer);
  appState.notificationMessage.textContent = message;
  appState.notificationToast.hidden = false;
  appState.notificationProgress.style.animation = "none";
  void appState.notificationProgress.offsetWidth;
  appState.notificationProgress.style.animation = `notification-countdown ${duration}ms linear forwards`;
  appState.notificationTimer = setTimeout(() => { appState.notificationToast.hidden = true; }, duration);
}

function hideNotification() {
  clearTimeout(appState.notificationTimer);
  appState.notificationToast.hidden = true;
}

async function updateCategorySelection(nextSelection: string[]) {
  const availableTags = getAvailableTags();
  const selected = [...new Set(nextSelection.filter((tag) => availableTags.includes(tag)))];
  appState.selectedTags = appState.preferences.allowMultipleCategories === false
    ? selected.length === availableTags.length ? [] : selected.slice(0, 1)
    : selected;
  appState.preferences.selectedTags = appState.selectedTags;
  await clearSelectedEntry();
  await save();
  readerActions.render();
}

async function clearSelectedEntry() {
  appState.selectedEntryId = "";
  appState.selectedEntryFeedId = "";
  await dataRepository.delete("selectedEntry");
}

function pushCurrentView() {
  appState.viewNavigationStack.push({
    managerVisible: !$("manager").hidden,
    managerPage: appState.currentManagerPage,
    showingFavorites: appState.showingFavorites,
    contextFeedAdd: appState.contextFeedAdd,
    selectedEntryId: appState.selectedEntryId,
    selectedEntryFeedId: appState.selectedEntryFeedId,
    detailNavigationStack: appState.detailNavigationStack.map((entry) => ({ ...entry })),
    pendingDetailRestore: appState.pendingDetailRestore ? { ...appState.pendingDetailRestore } : null,
    entriesScrollTop: $("entries").scrollTop,
    detailScrollTop: $("entry-detail").scrollTop,
    managerScrollTop: $("manager").scrollTop
  });
}

async function navigateBack() {
  const previous = appState.viewNavigationStack.pop();
  if (!previous) {
    appState.showingFavorites = false;
    appState.detailNavigationStack.length = 0;
    appState.pendingDetailRestore = null;
    await clearSelectedEntry();
    $("manager").hidden = true;
    $("reader").hidden = false;
    readerActions.render();
    updateReaderHeader();
    return;
  }

  if (appState.currentManagerPage === "source-form" && previous.managerPage !== "source-form") {
    await dataRepository.delete("feedDraft");
  }
  appState.showingFavorites = previous.showingFavorites;
  appState.contextFeedAdd = previous.contextFeedAdd;
  appState.selectedEntryId = previous.selectedEntryId;
  appState.selectedEntryFeedId = previous.selectedEntryFeedId;
  appState.detailNavigationStack.splice(0, appState.detailNavigationStack.length, ...previous.detailNavigationStack);
  appState.pendingDetailRestore = previous.pendingDetailRestore;
  if (previous.selectedEntryId) {
    await dataRepository.write({ selectedEntry: { feedId: previous.selectedEntryFeedId, itemId: previous.selectedEntryId } });
  } else {
    await dataRepository.delete("selectedEntry");
  }

  $("manager").hidden = !previous.managerVisible;
  $("reader").hidden = previous.managerVisible;
  if (previous.managerVisible) showManagerPage(previous.managerPage);
  else updateReaderHeader();
  readerActions.render();
  requestAnimationFrame(() => {
    $("entries").scrollTop = previous.entriesScrollTop;
    $("entry-detail").scrollTop = previous.detailScrollTop;
    $("manager").scrollTop = previous.managerScrollTop;
  });
}

function getAvailableTags() {
  return getFeedTags();
}

function getFeedTags() {
  return [...new Set(appState.feeds.flatMap((feed) => feed.tags || []))];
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
  return { id: FAVORITES_FEED_ID, title: i18n("favorites", "Favoritos"), tags: [], items: appState.favorites };
}

function findDisplayFeed(feedId) {
  return feedId === FAVORITES_FEED_ID ? getFavoritesFeed() : appState.feeds.find((feed) => feed.id === feedId);
}

function favoriteKey(feed, item) { return `${feed.id}:${item.id}`; }

function isFavoriteItem(feed, item) {
  return feed.id === FAVORITES_FEED_ID || appState.favorites.some((favorite) => favorite.id === favoriteKey(feed, item));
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

function persistFeedDraft(extra = {}) {
  if (appState.currentManagerPage !== "source-form") return dataRepository.delete("feedDraft");
  return dataRepository.write({ feedDraft: {
    id: $("feed-id").value,
    title: $("feed-title").value,
    url: $("feed-url").value,
    tags: $("feed-tags").value,
    scrollTop: $("manager").scrollTop,
    page: appState.currentManagerPage,
    contextAdd: appState.contextFeedAdd,
    ...extra
  } });
}

function openImporter() {
  const url = `${browser.runtime.getURL("src/dialog.html")}?view=import`;
  // Firefox Android no permite ventanas emergentes: allí se navega al importador en la misma vista y se vuelve con el historial.
  const opening = browser.runtime.getPlatformInfo().then(({ os }) => {
    if (os === "android") {
      // La ruta de vuelta queda en la entrada del historial del lector, así que sirve tanto para el botón Volver como para el Atrás del sistema.
      const readerUrl = new URL(location.href);
      if ($("manager").hidden) readerUrl.searchParams.delete(RETURN_MANAGER_PAGE_PARAM);
      else readerUrl.searchParams.set(RETURN_MANAGER_PAGE_PARAM, appState.currentManagerPage);
      history.replaceState(null, "", readerUrl);
      return location.assign(url);
    }
    return browser.windows
      ? browser.windows.create({ type: "popup", url, width: 460, height: 470 })
      : browser.tabs.create({ url });
  });
  opening.catch((error) => showNotification(`${i18n("openImporterFailed", "No se pudo abrir el importador:")} ${error instanceof Error ? error.message : String(error)}`));
}



// Persistencia y acción compartida de favoritos.
function save() { return dataRepository.write({ feeds: appState.feeds, favorites: appState.favorites, preferences: appState.preferences }); }

async function toggleFavorite(feed, item) {
  if (!feed || !item || !isSafeFavoriteUrl(item.url)) return;
  if (feed.id === FAVORITES_FEED_ID) {
    appState.favorites = appState.favorites.filter((favorite) => favorite.id !== item.id);
  } else {
    const id = favoriteKey(feed, item);
    const existing = appState.favorites.some((favorite) => favorite.id === id);
    appState.favorites = existing ? appState.favorites.filter((favorite) => favorite.id !== id) : [
      ...appState.favorites,
      { ...item, id, sourceFeedId: feed.id, sourceTitle: feed.title, unread: false }
    ];
  }
  await dataRepository.write({ favorites: appState.favorites });
  readerActions.render();
}

export {
  $,
  applyCategorySelection,
  CATEGORY_SIZE_MAX,
  CATEGORY_SIZE_MIN,
  clearSelectedEntry,
  closeCategoryContextMenu,
  closeEntryContextMenu,
  createIcon,
  DEFAULT_SIMILARITY_LEVEL,
  FAVORITES_FEED_ID,
  findDisplayFeed,
  getAvailableTags,
  getCategorySizes,
  getFeedTags,
  getFavoritesFeed,
  getSimilarityLevelFromPercent,
  getSimilarityLevelLabel,
  hideNotification,
  isFavoriteItem,
  isSafeFavoriteUrl,
  matchesCategorySelection,
  normalizeEntryDateRange,
  normalizeSimilarityLevel,
  groupSimilarEntries,
  useStoredSimilarGroups,
  openImporter,
  RETURN_MANAGER_PAGE_PARAM,
  parseFeedTags,
  persistFeedDraft,
  pushCurrentView,
  registerReaderActions,
  refreshReader,
  renderTagSuggestions,
  replaceIcon,
  resizeTagInput,
  navigateBack,
  save,
  setIconLabel,
  showCategoryContextMenu,
  showEntryContextMenu,
  showManagerPage,
  showNotification,
  SIMILARITY_LEVELS,
  toggleFavorite,
  updateCategorySelection,
  updateLastUpdated,
  updateReaderHeader,
  updateToolbarState,
  showEntryUpdateToast
};
