/*
 * Mantiene el estado, las utilidades y la navegación que comparten las vistas.
 */
// Estado compartido, utilidades y navegación de la interfaz.
const $ = (id: string): AppElement => document.getElementById(id) as AppElement;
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

function normalizeEntryDateRange(value: unknown): NonNullable<RSSPreferences["entryDateRange"]> {
  const range = String(value ?? "");
  if (["12h", "1d", "3d", "7d", "all"].includes(range)) return range as NonNullable<RSSPreferences["entryDateRange"]>;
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

function normalizeSimilarityLevel(value: unknown, fallback: NonNullable<RSSPreferences["similarityLevel"]>): NonNullable<RSSPreferences["similarityLevel"]> {
  if (value === "quite-similar") return "very-similar";
  return SIMILARITY_LEVELS.some((level) => level.id === value)
    ? value as NonNullable<RSSPreferences["similarityLevel"]>
    : fallback;
}

function getSimilarityLevelLabel() {
  return SIMILARITY_LEVELS.find((level) => level.id === preferences.similarityLevel)?.label || "Similares";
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
let feeds: RSSFeed[] = [];
let favorites: RSSFeedItem[] = [];
let showingFavorites = pageParameters.get("favorites") === "1";
const FAVORITES_FEED_ID = "extension-favorites";
let preferences: RSSPreferences = {};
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
const dismissedFeedErrors = new Set<string>();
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
  contextEntry?.element?.classList.remove("context-menu-open");
  contextEntry = null;
}

function showEntryContextMenu(event, feed, item) {
  event.preventDefault();
  closeCategoryContextMenu();
  closeEntryContextMenu();
  contextEntry = { feedId: feed.id, itemId: item.id, element: event.currentTarget };
  contextEntry.element.classList.add("context-menu-open");
  const isFavorite = isFavoriteItem(feed, item);
  const favoriteButton = $("toggle-entry-favorite");
  setIconLabel(favoriteButton, "star", isFavorite ? "Quitar de favoritos" : "Guardar en favoritos");
  favoriteButton.disabled = !isSafeFavoriteUrl(item.url);
  $("toggle-entry-read").hidden = feed.id === FAVORITES_FEED_ID;
  setIconLabel($("toggle-entry-read"), item.unread ? "check" : "mail", item.unread ? "Marcar como leída" : "Marcar como no leída");
  const similarReadButton = $("mark-entry-and-similars-read");
  const similarGroup = feed.id === FAVORITES_FEED_ID || !preferences.groupSimilarEntries ? [] : RssEntryGrouping.groupEntries(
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

function getCategorySizes(categories: Array<{ unread: number }>): number[] {
  // Escala por rangos distintos de no leídas para que categorías empatadas conserven el mismo tamaño.
  const unreadLevels = [...new Set(categories.map(({ unread }) => unread))].sort((a, b) => b - a);
  if (unreadLevels.length < 2) return categories.map(() => (CATEGORY_SIZE_MIN + CATEGORY_SIZE_MAX) / 2);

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



// Persistencia y acción compartida de favoritos.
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
