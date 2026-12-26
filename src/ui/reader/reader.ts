/*
 * Gestiona el listado, los filtros, el detalle y las acciones de lectura.
 */
// Controlador de la vista de lectura y detalle.
import { appState } from "../app-state";
import { dataRepository } from "../../services/data-repository";
import { getUILanguage, i18n } from "../../services/localization";
import { normalizeActionShortcut, type ActionShortcut } from "../../services/action-shortcut";
import { isHttpUrl } from "../../services/feed-parser";
import {
  $, applyCategorySelection, CATEGORY_SIZE_MAX, CATEGORY_SIZE_MIN, closeCategoryContextMenu,
  clearSelectedEntry, closeEntryContextMenu, createIcon, DEFAULT_SIMILARITY_LEVEL, FAVORITES_FEED_ID, findDisplayFeed, getAvailableTags,
  getCategorySizes, getFavoritesFeed, getSimilarityLevelFromPercent, getSimilarityLevelLabel,
  isFavoriteItem, isSafeFavoriteUrl, normalizeEntryDateRange, normalizeSimilarityLevel,
  groupSimilarEntries, useStoredSimilarGroups, matchesCategorySelection, navigateBack, openImporter, parseFeedTags, RETURN_MANAGER_PAGE_PARAM, pushCurrentView, renderTagSuggestions, replaceIcon, save, setIconLabel,
  registerReaderActions,
  showCategoryContextMenu, showEntryContextMenu, showManagerPage, showNotification,
  toggleFavorite, updateCategorySelection, updateLastUpdated, updateReaderHeader, updateToolbarState,
  showEntryUpdateToast
} from "../shared-context";
import { normalizeSimilarityWindowHours } from "../../models/similarity-level";
import { getSimilarityLevelIndex, updateThresholdDisplay } from "../settings/experimental/experimental-settings";
import { renderActionShortcut } from "../settings/general/action-shortcut";
import { renderFeedList } from "../settings/sources/list/list";
import { buildInfo } from "virtual:build-info";
import type { RSSFeed } from "../../models/feed";
import type { RSSFeedItem } from "../../models/feed-item";
import { getVisibleFeedItems } from "../../services/feed-exclusions";
import { getFeedBodyText } from "../../services/feed-text";
import { setExclusionRows } from "../settings/sources/form/exclusions";

let suppressCategoryClickUntil = 0;
let suppressSpecialClickUntil = 0;
let refreshingInProgress = false;
const ENTRY_ACTION_BUTTONS = {
  "open-tab": "open-entry-tab",
  "toggle-favorite": "toggle-entry-favorite",
  "toggle-read": "toggle-entry-read",
  "mark-following-read": "mark-older-entries-read",
  "mark-following-unread": "mark-older-entries-unread",
  "mark-similars-read": "mark-entry-and-similars-read",
  "mark-similars-unread": "mark-entry-and-similars-unread"
};

function shortcutMatchesModifiers(event: KeyboardEvent | MouseEvent, expected: string[]): boolean {
  const ctrl = expected.includes("ctrlOrMeta");
  return (event.ctrlKey || event.metaKey) === ctrl
    && event.shiftKey === expected.includes("shift")
    && event.altKey === expected.includes("alt");
}

function isSpecialMouseTrigger(event: MouseEvent, shortcut: ActionShortcut): boolean {
  return shortcut.type === "mouse" && event.button === shortcut.button && shortcutMatchesModifiers(event, shortcut.modifiers);
}

function isSpecialKeyboardTrigger(event: KeyboardEvent, shortcut: ActionShortcut): boolean {
  return shortcut.type === "key" && event.key.toLocaleLowerCase() === shortcut.key.toLocaleLowerCase()
    && shortcutMatchesModifiers(event, shortcut.modifiers);
}

function preventConfiguredAuxMouseDefault(event: MouseEvent, shortcut: ActionShortcut): void {
  if (event.button !== 0 && isSpecialMouseTrigger(event, shortcut)) event.preventDefault();
}

function registerSpecialActionTriggers(element: HTMLElement, shortcut: ActionShortcut, action: (event: MouseEvent) => void): void {
  element.addEventListener("mousedown", (event) => preventConfiguredAuxMouseDefault(event, shortcut), true);
  element.addEventListener("click", (event) => {
    if (Date.now() < suppressSpecialClickUntil) {
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    if (event.detail === 0 || !isSpecialMouseTrigger(event, shortcut)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    action(event);
  }, true);
  element.addEventListener("auxclick", (event) => {
    if (!isSpecialMouseTrigger(event, shortcut)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    action(event);
  }, true);
  element.addEventListener("contextmenu", (event) => {
    if (!isSpecialMouseTrigger(event, shortcut)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    suppressSpecialClickUntil = Date.now() + 250;
    action(event);
  }, true);
  element.addEventListener("keydown", (event) => {
    if (event.repeat || !isSpecialKeyboardTrigger(event, shortcut)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const bounds = element.getBoundingClientRect();
    action(new MouseEvent("click", { bubbles: true, cancelable: true, clientX: bounds.left + bounds.width / 2, clientY: bounds.top + bounds.height / 2 }));
  }, true);
}

const SWIPE_DISTANCE = 60;

function isHorizontalSwipe(deltaX: number, deltaY: number): boolean {
  return Math.abs(deltaX) >= Math.abs(deltaY) * 1.25;
}

// Con animate, el elemento sigue al dedo, se resalta al superar el umbral y vuelve a su sitio antes de ejecutar la acción.
function registerSwipeAction(element: HTMLElement, action: (event: PointerEvent) => void, animate = false): void {
  let start: { id: number; x: number; y: number; dragging: boolean } | null = null;
  const resetPosition = () => {
    element.classList.remove("is-swiping", "swipe-armed");
    element.style.transform = "";
  };
  element.addEventListener("pointerdown", (event) => {
    if (event.pointerType === "touch" && event.isPrimary) start = { id: event.pointerId, x: event.clientX, y: event.clientY, dragging: false };
  });
  element.addEventListener("pointermove", (event) => {
    if (!animate || !start || start.id !== event.pointerId || start.x < 24 || start.x > innerWidth - 24) return;
    const deltaX = event.clientX - start.x;
    const deltaY = event.clientY - start.y;
    if (!start.dragging) {
      if (Math.abs(deltaX) < 10 && Math.abs(deltaY) < 10) return;
      // Un gesto que empieza en vertical es desplazamiento de la lista y no se anima.
      if (!isHorizontalSwipe(deltaX, deltaY)) {
        start = null;
        return;
      }
      start.dragging = true;
      element.classList.add("is-swiping");
    }
    element.style.transform = `translateX(${deltaX}px)`;
    element.classList.toggle("swipe-armed", Math.abs(deltaX) >= SWIPE_DISTANCE);
  });
  element.addEventListener("pointerup", (event) => {
    if (!start || start.id !== event.pointerId) return;
    const origin = start;
    start = null;
    const deltaX = event.clientX - origin.x;
    const deltaY = event.clientY - origin.y;
    const accepted = Math.abs(deltaX) >= SWIPE_DISTANCE && isHorizontalSwipe(deltaX, deltaY)
      && origin.x >= 24 && origin.x <= innerWidth - 24;
    if (!origin.dragging) {
      if (!accepted) return;
      event.preventDefault();
      suppressSpecialClickUntil = Date.now() + 600;
      action(event);
      return;
    }
    if (accepted) {
      event.preventDefault();
      suppressSpecialClickUntil = Date.now() + 600;
    }
    // La acción puede volver a pintar la lista, así que se ejecuta cuando la entrada ya ha vuelto a su sitio.
    element.classList.remove("is-swiping");
    element.style.transform = "";
    if (accepted) setTimeout(() => {
      element.classList.remove("swipe-armed");
      action(event);
    }, 160);
  });
  element.addEventListener("pointercancel", () => {
    start = null;
    resetPosition();
  });
}

async function load() {
  $("extension-version").textContent = browser.runtime.getManifest().version;
  $("build-technologies").textContent = buildInfo ? `${buildInfo.parser}, ${buildInfo.bundler}` : i18n("noAvailableInfo", "No disponible");
  const buildTime = $("build-time");
  buildTime.textContent = buildInfo ? new Date(buildInfo.builtAt).toLocaleString(getUILanguage()) : i18n("noAvailableInfo", "No disponible");
  if (buildInfo) buildTime.dateTime = buildInfo.builtAt;
  await browser.runtime.sendMessage({ type: "wait-context-feed-setup" }).catch(() => {});
  const state = await dataRepository.read(["feeds", "favorites", "preferences", "pendingFeedLink", "feedDraft", "selectedEntry", "lastUpdated", "lastRefreshNewCount", "dismissedFeedErrors", "importNotice", "similarGroupsCache"]);
  useStoredSimilarGroups(state.similarGroupsCache);
  appState.favorites = Array.isArray(state.favorites) ? state.favorites.filter((item) => item && item.id && item.title && isSafeFavoriteUrl(item.url)) : [];
  appState.dismissedFeedErrors.clear();
  for (const key of state.dismissedFeedErrors || []) appState.dismissedFeedErrors.add(key);
  updateLastUpdated(state.lastUpdated);
  showEntryUpdateToast(state.lastRefreshNewCount, state.lastUpdated);
  if (state.importNotice) {
    await dataRepository.delete("importNotice");
    showNotification(state.importNotice);
  }
  await restoreReaderState(state);
  renderTagSuggestions();
  await restoreReaderPage(state);
  renderFeedList();
  render();
}

function renderCategoryCloud(availableTags, sourceFeeds) {
  const nav = $("feed-nav");
  const allowMultiple = appState.preferences.allowMultipleCategories !== false;
  nav.toggleAttribute("role", !allowMultiple);
  if (!allowMultiple) {
    nav.setAttribute("role", "tablist");
    nav.setAttribute("aria-orientation", "horizontal");
    nav.onkeydown = (event) => {
      if (!(event instanceof KeyboardEvent) || !["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
      const tabs = [...nav.querySelectorAll<HTMLButtonElement>("[role='tab']")];
      const index = tabs.indexOf(document.activeElement as HTMLButtonElement);
      if (index < 0 || !tabs.length) return;
      event.preventDefault();
      const next = event.key === "Home" ? 0
        : event.key === "End" ? tabs.length - 1
          : (index + (event.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length;
      tabs[next].focus();
    };
  } else {
    nav.removeAttribute("role");
    nav.removeAttribute("aria-orientation");
    nav.onkeydown = null;
  }
  document.querySelector<HTMLElement>(".category-controls")!.hidden = !allowMultiple;
  const savedOrder = Array.isArray(appState.preferences.categoryOrder)
    ? appState.preferences.categoryOrder.filter((tag) => availableTags.includes(tag))
    : [];
  const orderedTags = [...savedOrder, ...availableTags.filter((tag) => !savedOrder.includes(tag))];
  const categories = orderedTags.map((tag) => {
    const taggedFeeds = sourceFeeds.filter((feed) => (feed.tags || []).includes(tag));
    const unread = taggedFeeds.reduce((sum, feed) => sum + getVisibleFeedItems(feed).filter((item) => item.unread).length, 0);
    return { tag, unread };
  });
  const sizes = appState.preferences.scaleCategoriesByUnread
    ? getCategorySizes(categories)
    : categories.map(() => CATEGORY_SIZE_MIN);

  if (!allowMultiple) {
    const unreadCount = sourceFeeds.reduce((count, feed) => count + getVisibleFeedItems(feed).filter((item) => item.unread).length, 0);
    nav.append(createCategoryPill({ tag: "", unread: unreadCount }, 1, true));
  }
  categories.forEach((category, index) => {
    nav.append(createCategoryPill(category, sizes[index]));
  });
}

function createCategoryPill(category, size, isAll = false) {
  const pill = document.createElement("button");
  const allowMultiple = appState.preferences.allowMultipleCategories !== false;
  const tabMode = !allowMultiple;
  const notificationsEnabled = !isAll && appState.preferences.badgeTags.includes(category.tag);
  pill.type = "button";
  pill.className = `pill${notificationsEnabled ? " pill-notify" : ""}${isAll ? " pill-all" : ""}`;
  pill.style.setProperty("--pill-scale", String(isAll ? CATEGORY_SIZE_MIN / 13 : size / 13));
  if (!isAll) registerCategoryDrag(pill, category);
  renderCategoryPillContent(pill, category, isAll, notificationsEnabled, tabMode);
  registerCategoryActions(pill, category, isAll, allowMultiple, tabMode);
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
  renderFeedErrors();
  $("toggle-unread-only").setAttribute("aria-pressed", String(appState.preferences.unreadOnly));
  replaceIcon($("toggle-unread-only"), appState.preferences.unreadOnly ? "inbox" : "funnel");
  $("toggle-unread-only").title = i18n(appState.preferences.unreadOnly ? "showAllEntries" : "filterUnreadOnly", appState.preferences.unreadOnly ? "Mostrar todas las entradas" : "Filtrar solo entradas sin leer");
  $("toggle-unread-only").setAttribute("aria-label", $("toggle-unread-only").title);
  $("toggle-similar-only").setAttribute("aria-pressed", String(appState.preferences.similarOnly));
  $("toggle-similar-only").title = appState.preferences.similarOnly ? i18n("showAllEntries", "Mostrar todas las entradas") : i18n("filterSimilar", "Filtrar «{0}»", getSimilarityLevelLabel());
  $("toggle-similar-only").setAttribute("aria-label", $("toggle-similar-only").title);
  const descending = appState.preferences.entryOrder !== "asc";
  replaceIcon($("toggle-entry-order"), descending ? "arrow-down-wide-narrow" : "arrow-up-wide-narrow");
  $("toggle-entry-order").title = i18n(descending ? "sortDateDescending" : "sortDateAscending", descending ? "Ordenar por fecha descendente" : "Ordenar por fecha ascendente");
  $("toggle-entry-order").setAttribute("aria-label", $("toggle-entry-order").title);
  $("select-all-categories").title = i18n("selectAllCategories", "Seleccionar todas las categorías");
  $("select-all-categories").setAttribute("aria-label", i18n("selectAllCategories", "Seleccionar todas las categorías"));
  $("clear-categories").title = i18n("clearCategories", "Quitar selección de categorías");
  $("clear-categories").setAttribute("aria-label", i18n("clearCategories", "Quitar selección de categorías"));
  $("toggle-unread-only").hidden = appState.showingFavorites;
  $("toggle-similar-only").hidden = appState.showingFavorites || !appState.preferences.groupSimilarEntries;
  const displayFeeds = appState.showingFavorites ? [getFavoritesFeed()] : appState.feeds;
  const hasEntriesSource = appState.showingFavorites ? appState.favorites.length > 0 : appState.feeds.length > 0;
  if (!hasEntriesSource) {
    renderEmptyEntries(categoryArea, entries);
    return;
  }
  categoryArea.hidden = appState.showingFavorites;
  if (appState.showingFavorites) {
    updateReaderHeader();
    renderAllEntries(displayFeeds);
    restoreExpandedSimilarGroups(expandedSimilarRoots);
    return;
  }
  const availableTags = getAvailableTags();
  const previousSelection = appState.selectedTags;
  appState.selectedTags = appState.selectedTags.filter((tag) => availableTags.includes(tag));
  if (appState.selectedTags.length !== previousSelection.length) {
    appState.preferences.selectedTags = appState.selectedTags;
    void dataRepository.write({ preferences: appState.preferences });
  }
  renderCategoryCloud(availableTags, displayFeeds);
  updateReaderHeader();
  const visibleFeeds = appState.feeds.filter(matchesCategorySelection);
  renderAllEntries(visibleFeeds);
  restoreExpandedSimilarGroups(expandedSimilarRoots);
}
function restoreExpandedSimilarGroups(rootKeys) {
  if (!rootKeys.size) return;
  for (const group of $("entries").querySelectorAll(".entry-duplicate-group")) {
    if (rootKeys.has(group.dataset.similarRootKey)) group.querySelector(".entry-duplicate-toggle")?.click();
  }
}

// La lista se pinta por tandas: crear cientos de entradas de golpe es lento en móviles.
// Al repintar se conservan al menos las tandas ya pintadas para no perder la posición de desplazamiento.
const ENTRY_BATCH_SIZE = 60;
let renderedGroupLimit = ENTRY_BATCH_SIZE;
let entryBatchObserver: IntersectionObserver | null = null;

function renderAllEntries(visibleFeeds = appState.feeds) {
  const box = $("entries");
  entryBatchObserver?.disconnect();
  const detail = $("entry-detail");
  box.replaceChildren();
  box.classList.remove("empty-list");
  detail.hidden = true;
  box.hidden = false;
  const searchQuery = $("entry-search").value.trim();
  const selectedFeed = visibleFeeds.find((feed) => feed.id === appState.selectedEntryFeedId) ||
    ((appState.detailNavigationStack.length || appState.pendingDetailRestore) ? appState.feeds.find((feed) => feed.id === appState.selectedEntryFeedId) : null);
  const selected = selectedFeed?.items?.find((item) => item.id === appState.selectedEntryId);
  const detailOpen = Boolean(selected);
  document.querySelector(".category-area").hidden = appState.showingFavorites || detailOpen;
  document.querySelector(".entry-filter-area").hidden = detailOpen;
  if (selected) {
    renderEntryDetail(selected);
    return;
  }
  if (appState.selectedEntryId) void dataRepository.delete("selectedEntry");
  appState.selectedEntryId = "";
  appState.selectedEntryFeedId = "";
  const items = getFilteredEntries(visibleFeeds);
  const visibleEntryKeys = new Set(items.map(getEntryKey));
  const entryOrder = new Map<string, number>(items.map((entry, index) => [getEntryKey(entry), index]));
  const allEntries = appState.showingFavorites ? items : appState.feeds.flatMap((feed) => getVisibleFeedItems(feed).map((item) => ({ feed, item })));
  const allEntryOrder = new Map<string, number>(allEntries.map((entry, index) => [getEntryKey(entry), index]));
  const newestFirst = (left, right) => {
    const leftDate = getEntryTimestamp(left.item.date);
    const rightDate = getEntryTimestamp(right.item.date);
    if (Number.isFinite(leftDate) && Number.isFinite(rightDate) && leftDate !== rightDate) return rightDate - leftDate;
    if (Number.isFinite(leftDate) !== Number.isFinite(rightDate)) return Number.isFinite(rightDate) ? 1 : -1;
    return (allEntryOrder.get(getEntryKey(left)) ?? Infinity) - (allEntryOrder.get(getEntryKey(right)) ?? Infinity);
  };
  const filterSimilarOnly = appState.preferences.similarOnly && appState.preferences.groupSimilarEntries && !appState.showingFavorites;
  const detectedGroups = appState.showingFavorites || !appState.preferences.groupSimilarEntries
    ? []
    : groupSimilarEntries(allEntries, appState.preferences.similarityLevel);
  const similarGroupByEntry = new Map<string, typeof detectedGroups[number]>();
  for (const group of detectedGroups) {
    for (const entry of group) similarGroupByEntry.set(getEntryKey(entry), group);
  }
  const allGroups = (appState.preferences.groupSimilarEntries && !appState.showingFavorites
    ? detectedGroups
    : items.map((entry) => [entry]))
    .filter((group) => !filterSimilarOnly || group.length > 1);
  const visibleGroups = allGroups
    .map((group) => group.filter((entry) => visibleEntryKeys.has(getEntryKey(entry))).sort(newestFirst))
    .filter((group) => group.length)
    .sort((left, right) => (entryOrder.get(getEntryKey(left[0])) ?? Infinity) - (entryOrder.get(getEntryKey(right[0])) ?? Infinity));
  const entriesHiddenByDate = appState.preferences.entryDateRange === "all"
    ? []
    : getFilteredEntries(visibleFeeds, true).filter(({ feed, item }) => {
      const key = getEntryKey({ feed, item });
      return !visibleEntryKeys.has(key) && (!filterSimilarOnly || (similarGroupByEntry.get(key)?.length || 0) > 1);
    });
  const groups = appState.preferences.groupSimilarEntries && !appState.showingFavorites
    ? visibleGroups
    : visibleGroups.flatMap((group) => group.map((entry) => [entry]));
  const appendGroup = (group) => {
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
      return;
    }

    const groupElement = document.createElement("div");
    groupElement.className = "entry-duplicate-group";
    groupElement.dataset.similarRootKey = JSON.stringify([feed.id, item.id]);
    const unreadSimilarCount = similarEntries.filter(({ item: similarItem }) => similarItem.unread).length;
    const primaryEntry = createEntryButton(feed, item);
    const unreadCount = group.filter(({ item: groupedItem }) => groupedItem.unread).length;
    primaryEntry.setAttribute("aria-label", `${item.title} · ${group.length} ${i18n("groupedEntries", "entradas agrupadas")}${unreadCount ? `, ${i18n("unreadCount", "{0} entradas sin leer", String(unreadCount))}` : ""}`);

    const duplicateEntries = createSimilarEntriesList(similarEntries, unreadSimilarCount);
    groupElement.append(primaryEntry, duplicateEntries.toggle, duplicateEntries.list);
    box.append(groupElement);
  };
  const appendEndNotice = () => {
    if (entriesHiddenByDate.length) box.append(createDateFilterNotice(entriesHiddenByDate.length));
  };
  let renderedCount = Math.min(groups.length, renderedGroupLimit);
  groups.slice(0, renderedCount).forEach(appendGroup);
  if (renderedCount < groups.length) {
    const sentinel = document.createElement("div");
    sentinel.className = "entries-sentinel";
    sentinel.setAttribute("aria-hidden", "true");
    box.append(sentinel);
    entryBatchObserver = new IntersectionObserver((observed) => {
      if (!observed.some((entry) => entry.isIntersecting)) return;
      const nextCount = Math.min(groups.length, renderedCount + ENTRY_BATCH_SIZE);
      sentinel.remove();
      groups.slice(renderedCount, nextCount).forEach(appendGroup);
      renderedCount = nextCount;
      renderedGroupLimit = Math.max(renderedGroupLimit, renderedCount);
      if (renderedCount < groups.length) box.append(sentinel);
      else {
        entryBatchObserver?.disconnect();
        appendEndNotice();
      }
    }, { root: box, rootMargin: "800px 0px" });
    entryBatchObserver.observe(sentinel);
  }
  if (!groups.length) {
    const message = document.createElement("p");
    message.className = "empty-message";
    if (appState.showingFavorites) {
      message.textContent = searchQuery ? i18n("noMatchingFavorites", "No hay favoritos que coincidan con la búsqueda.") : i18n("emptyFavoritesTitle", "Aún no hay favoritos");
    } else if (appState.preferences.allowMultipleCategories !== false && !appState.selectedTags.length) {
      message.textContent = i18n("noCategoriesSelected", "No hay categorías seleccionadas.");
    } else if (appState.preferences.entryDateRange !== "all" && entriesHiddenByDate.length) {
      message.textContent = i18n("noEntriesInDateRange", "No hay entradas dentro del periodo seleccionado.");
    } else if (searchQuery) {
      message.textContent = i18n("noMatchingEntries", "No hay entradas que coincidan con la búsqueda.");
    } else if (filterSimilarOnly) {
      message.textContent = i18n("noSimilarMatches", "No hay entradas de nivel «{0}» que coincidan con los filtros.", getSimilarityLevelLabel());
    } else if (appState.preferences.entryDateRange !== "all") {
      message.textContent = i18n("noEntriesInDateRange", "No hay entradas dentro del periodo seleccionado.");
    } else {
      message.textContent = i18n(appState.preferences.unreadOnly ? "noUnreadEntries" : "noEntries", appState.preferences.unreadOnly ? "No hay entradas sin leer." : "No hay entradas.");
    }
    box.classList.add("empty-list");
    box.append(message);
  }
  if (renderedCount >= groups.length) appendEndNotice();
}

function createDateFilterNotice(hiddenCount: number): HTMLElement {
  const notice = document.createElement("div");
  notice.className = "date-filter-notice";
  const message = document.createElement("span");
  message.textContent = i18n("olderEntriesAvailable", "Hay {0} entradas ocultas por el filtro actual.", String(hiddenCount));
  const showAll = document.createElement("button");
  showAll.type = "button";
  showAll.className = "empty-filter-link";
  showAll.textContent = i18n("showWithoutDateFilter", "Verlas quitando el filtro de fecha");
  showAll.onclick = async () => {
    appState.preferences.entryDateRange = "all";
    renderEntryDateRangeFilter();
    await save();
    render();
  };
  notice.append(message, showAll);
  return notice;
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
  const toggleText = (expanded) => `${i18n(expanded ? "hideSimilar" : "showSimilar", expanded ? "Ocultar {0} «{1}»" : "Mostrar {0} «{1}»", [String(entries.length), getSimilarityLevelLabel()])}${unreadCount ? ` · ${i18n("unreadCount", "{0} entradas sin leer", String(unreadCount))}` : ""}`;
  label.textContent = toggleText(false);
  toggle.onclick = () => {
    list.hidden = !list.hidden;
    const expanded = !list.hidden;
    toggle.setAttribute("aria-expanded", String(expanded));
    label.textContent = toggleText(expanded);
  };
  return { toggle, list };
}

function getEntryKey({ feed, item }: { feed?: RSSFeed; item: RSSFeedItem }): string {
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
  entry.setAttribute("aria-label", `${item.title}${item.unread ? `, ${i18n("unread", "sin leer")}` : ""} · ${feed.title}`);
  entry.addEventListener("contextmenu", (event) => showEntryContextMenu(event, feed, item));
  const performSpecialAction = (event: MouseEvent) => {
    event.preventDefault();
    const action = appState.preferences.entrySpecialAction || "mark-similars-read";
    showEntryContextMenu(event, feed, item, entry);
    const menu = $("entry-context-menu");
    menu.hidden = true;
    const actionButton = $(ENTRY_ACTION_BUTTONS[action] || ENTRY_ACTION_BUTTONS["open-tab"]);
    if (actionButton.hidden || actionButton.disabled) {
      if ((action === "mark-similars-read" || action === "mark-similars-unread")
        && feed.id !== FAVORITES_FEED_ID
        && (appState.contextEntry?.similarKeys?.length || 0) === 1) {
        void setSimilarGroupReadState(action === "mark-similars-unread");
        return;
      }
      closeEntryContextMenu();
      showNotification(i18n("middleClickUnavailable", "Esta acción no está disponible para esta entrada."));
      return;
    }
    actionButton.click();
  };
  registerSpecialActionTriggers(entry, appState.preferences.entryActionShortcut || { type: "mouse", button: 0, modifiers: ["ctrlOrMeta"] }, performSpecialAction);
  registerSwipeAction(entry, performSpecialAction, true);
  entry.addEventListener("click", async () => {
    if (onNavigate) onNavigate();
    else appState.detailNavigationStack.length = 0;
    appState.selectedEntryId = item.id;
    appState.selectedEntryFeedId = feed.id;
    await dataRepository.write({ selectedEntry: { feedId: feed.id, itemId: item.id } });
    if (feed.id !== FAVORITES_FEED_ID) {
      item.unread = false;
      await save();
    }
    render();
  });
  const image = appState.preferences.mediaDisplay === "media"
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
  const rawCategories: unknown[] = Array.isArray(item.categories) ? item.categories : [];
  const categories: string[] = appState.preferences.showCategoriesInList
    ? [...new Set(rawCategories.reduce<string[]>((valid, category) => {
      if (typeof category === "string" && category.trim()) valid.push(category);
      return valid;
    }, []))]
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

function getFilteredEntries(visibleFeeds, ignoreDateRange = false) {
  let items = visibleFeeds.flatMap((feed) => (appState.showingFavorites ? feed.items || [] : getVisibleFeedItems(feed)).map((item) => ({ feed, item })));
  if (!ignoreDateRange && appState.preferences.entryDateRange === "12h") {
    const cutoff = Date.now() - 12 * 60 * 60 * 1000;
    items = items.filter(({ item }) => {
      const timestamp = getEntryTimestamp(item.date);
      return Number.isFinite(timestamp) && timestamp >= cutoff;
    });
  } else if (!ignoreDateRange && appState.preferences.entryDateRange !== "all") {
    const days = Number(appState.preferences.entryDateRange.slice(0, -1));
    const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
    items = items.filter(({ item }) => {
      const timestamp = getEntryTimestamp(item.date);
      return Number.isFinite(timestamp) && timestamp >= cutoff;
    });
  }
  if (appState.preferences.unreadOnly && !appState.showingFavorites) items = items.filter(({ item }) => item.unread);
  const searchQuery = $("entry-search").value.trim().toLocaleLowerCase();
  if (searchQuery) {
    items = items.filter(({ feed, item }) => {
      const searchableText = `${item.title || ""} ${getEntryBodyText(item.description)} ${item.sourceTitle || feed.title || ""}`;
      return searchableText.toLocaleLowerCase().includes(searchQuery);
    });
  }
  const order = appState.preferences.entryOrder === "asc" ? 1 : -1;
  items.sort((a, b) => order * ((getEntryTimestamp(a.item.date) || 0) - (getEntryTimestamp(b.item.date) || 0)));
  return items;
}

function formatEntryDate(value) {
  const date = new Date(value);
  if (!value || !Number.isFinite(date.getTime())) return value;
  if (appState.preferences.entryDateFormat === "long") {
    return new Intl.DateTimeFormat(getUILanguage(), { dateStyle: "medium", timeStyle: "short" }).format(date);
  }
  const parts = new Intl.DateTimeFormat(getUILanguage(), {
    day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23"
  }).formatToParts(date).reduce<Record<string, string>>((result, part) => ({ ...result, [part.type]: part.value }), {});
  return appState.preferences.entryDateFormat === "iso"
    ? `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`
    : `${parts.day}/${parts.month}/${parts.year} ${parts.hour}:${parts.minute}`;
}

function renderEntryDateRangeFilter() {
  $("entry-date-range").querySelectorAll("[data-date-range]").forEach((button) => {
    button.setAttribute("aria-pressed", String(button.dataset.dateRange === appState.preferences.entryDateRange));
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
    if (appState.preferences.mediaDisplay === "text") {
      const link = document.createElement("a");
      link.href = media.url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = i18n(media.kind === "video" ? "viewVideo" : "viewImage", media.kind === "video" ? "Ver vídeo" : "Ver imagen");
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
      (video as HTMLVideoElement & { referrerPolicy: string }).referrerPolicy = "no-referrer";
      video.setAttribute("aria-label", item.title);
      mediaContainer.append(video);
    }
  }
  mediaContainer.hidden = !mediaContainer.childElementCount;
  $("detail-description").textContent = getEntryBodyText(item.description) || i18n("noDescription", "Esta entrada no tiene descripción.");
  const rawCategories: unknown[] = Array.isArray(item.categories) ? item.categories : [];
  const categories: string[] = [...new Set(rawCategories.reduce<string[]>((valid, category) => {
    if (typeof category === "string" && category.trim()) valid.push(category);
    return valid;
  }, []))];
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
  const detailFeed = findDisplayFeed(appState.selectedEntryFeedId);
  const similarToggle = $("toggle-detail-similar");
  const similarList = $("detail-similar-list");
  similarList.replaceChildren();
  similarList.hidden = true;
  $("detail-back").hidden = appState.detailNavigationStack.length === 0;
  const similarGroup = detailFeed && detailFeed.id !== FAVORITES_FEED_ID && appState.preferences.groupSimilarEntries
    ? groupSimilarEntries(
      appState.feeds.flatMap((feed) => getVisibleFeedItems(feed).map((entry) => ({ feed, item: entry }))),
      appState.preferences.similarityLevel
    )
      .find((group) => group.some((entry) => entry.feed.id === detailFeed.id && entry.item.id === item.id))
      || []
    : [];
  const similarEntries = similarGroup.filter((entry) => entry.feed.id !== detailFeed.id || entry.item.id !== item.id);
  similarToggle.hidden = !similarEntries.length;
  if (similarEntries.length) {
    setIconLabel(similarToggle, "repeat-2", i18n("showSimilar", "Mostrar {0} «{1}»", [String(similarEntries.length), getSimilarityLevelLabel()]));
    for (const entry of similarEntries) {
      const listItem = document.createElement("li");
      listItem.append(createEntryButton(entry.feed, entry.item, () => {
        appState.detailNavigationStack.push({
          feedId: appState.selectedEntryFeedId,
          itemId: appState.selectedEntryId,
          scrollTop: $("entry-detail").scrollTop,
          similarExpanded: !similarList.hidden
        });
      }));
      similarList.append(listItem);
    }
  }
  $("detail-link").href = item.url;
  const favoriteButton = $("toggle-detail-favorite");
  const sourceFeed = findDisplayFeed(appState.selectedEntryFeedId);
  const isFavorite = sourceFeed && isFavoriteItem(sourceFeed, item);
  favoriteButton.setAttribute("aria-pressed", String(isFavorite));
  favoriteButton.setAttribute("aria-label", i18n(isFavorite ? "removeFavorite" : "saveFavorite", isFavorite ? "Quitar de favoritos" : "Guardar en favoritos"));
  favoriteButton.title = i18n(isFavorite ? "removeFavorite" : "saveFavorite", isFavorite ? "Quitar de favoritos" : "Guardar en favoritos");
  favoriteButton.disabled = !isSafeFavoriteUrl(item.url);
  if (appState.pendingDetailRestore?.feedId === appState.selectedEntryFeedId && appState.pendingDetailRestore.itemId === item.id) {
    const restore = appState.pendingDetailRestore;
    appState.pendingDetailRestore = null;
    similarList.hidden = !restore.similarExpanded || !similarList.childElementCount;
    if (!similarList.hidden) {
      const count = similarList.childElementCount;
      setIconLabel(similarToggle, "repeat-2", i18n("hideSimilar", "Ocultar {0} «{1}»", [String(count), getSimilarityLevelLabel()]));
    }
    requestAnimationFrame(() => { $("entry-detail").scrollTop = restore.scrollTop; });
  }
}

function getEntryBodyText(description = "") {
  return getFeedBodyText(description);
}



// Controlador de interacción de lectura y detalle.

function setRefreshing(isRefreshing) {
  const wasRefreshing = refreshingInProgress;
  refreshingInProgress = isRefreshing;
  const button = $("refresh");
  button.disabled = isRefreshing;
  button.classList.toggle("is-refreshing", isRefreshing);
  button.setAttribute("aria-busy", String(isRefreshing));
  const label = i18n(isRefreshing ? "refreshing" : "refreshFeeds", isRefreshing ? "Actualizando fuentes" : "Actualizar fuentes");
  button.setAttribute("aria-label", label);
  button.title = label;
  if (wasRefreshing !== isRefreshing) render();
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
  if (appState.showingFavorites) {
    await navigateBack();
    return;
  }
  pushCurrentView();
  appState.showingFavorites = true;
  appState.detailNavigationStack.length = 0;
  appState.pendingDetailRestore = null;
  await clearSelectedEntry();
  $("manager").hidden = true;
  $("reader").hidden = false;
  render();
};
$("detail-back").onclick = async () => {
  const previous = appState.detailNavigationStack.pop();
  if (!previous) return;
  appState.pendingDetailRestore = previous;
  appState.selectedEntryFeedId = previous.feedId;
  appState.selectedEntryId = previous.itemId;
  await dataRepository.write({ selectedEntry: { feedId: previous.feedId, itemId: previous.itemId } });
  render();
};
$("detail-root").onclick = async () => {
  appState.detailNavigationStack.length = 0;
  appState.pendingDetailRestore = null;
  await clearSelectedEntry();
  render();
};
$("toggle-detail-favorite").onclick = async () => {
  const feed = findDisplayFeed(appState.selectedEntryFeedId);
  const item = feed?.items?.find((entry) => entry.id === appState.selectedEntryId);
  try {
    await toggleFavorite(feed, item);
  } catch {
    showNotification(i18n("favoritesUpdateFailed", "No se pudo actualizar favoritos."));
  }
};
$("select-all-categories").onclick = () => updateCategorySelection(getAvailableTags());
$("clear-categories").onclick = () => updateCategorySelection([]);
$("toggle-unread-only").onclick = async () => {
  appState.preferences.unreadOnly = !appState.preferences.unreadOnly;
  await clearSelectedEntry();
  await save();
  render();
};
$("toggle-similar-only").onclick = async () => {
  appState.preferences.similarOnly = !appState.preferences.similarOnly;
  await clearSelectedEntry();
  await save();
  render();
};
$("toggle-entry-order").onclick = async () => {
  appState.preferences.entryOrder = appState.preferences.entryOrder === "asc" ? "desc" : "asc";
  await save();
  render();
};

$("entry-search").oninput = () => {
  appState.preferences.entrySearch = $("entry-search").value;
  $("clear-entry-search").hidden = !appState.preferences.entrySearch;
  void save();
  render();
};
$("entry-date-range").onclick = async (event) => {
  const button = (event.target as Element).closest("[data-date-range]") as HTMLElement;
  if (!button) return;
  appState.preferences.entryDateRange = normalizeEntryDateRange(button.dataset.dateRange);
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
  const affectedTags = appState.contextCategoryTag ? [appState.contextCategoryTag] : getAvailableTags();
  appState.preferences.badgeTags = enabled
    ? [...new Set([...appState.preferences.badgeTags, ...affectedTags])]
    : appState.preferences.badgeTags.filter((tag) => !affectedTags.includes(tag));
  closeCategoryContextMenu();
  await save();
  render();
};
$("mark-category-read").onclick = async () => {
  const tag = appState.contextCategoryTag;
  appState.feeds = appState.feeds.map((feed) => (!tag || (feed.tags || []).includes(tag))
    ? { ...feed, items: (feed.items || []).map((item) => ({ ...item, unread: false })) }
    : feed);
  closeCategoryContextMenu();
  // Se pinta antes de guardar: el estado ya está en memoria y guardar todas las entradas es lento en móviles.
  render();
  await save();
};
async function markUnshownEntriesRead(tag = "") {
  const visibleFeeds = appState.feeds.filter(matchesCategorySelection);
  const shownItems = new Set(getFilteredEntries(visibleFeeds).map(({ feed, item }) => `${feed.id}:${item.id}`));
  let markedCount = 0;
  appState.feeds = appState.feeds.map((feed) => {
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
  showNotification(markedCount
    ? i18n("unshownMarkedRead", "Se marcaron {0} entradas no mostradas como leídas.", String(markedCount))
    : i18n("noUnshownUnread", "No hay entradas sin leer fuera de los filtros activos."));
  render();
  await save();
}
$("mark-category-unshown-read").onclick = async () => {
  const tag = appState.contextCategoryTag;
  closeCategoryContextMenu();
  await markUnshownEntriesRead(tag);
};
$("mark-all-unshown-read").onclick = () => markUnshownEntriesRead();
$("toggle-entry-read").onclick = async () => {
  if (!appState.contextEntry) return;
  const { feedId, itemId } = appState.contextEntry;
  const selectedFeed = findDisplayFeed(feedId);
  const selectedItem = selectedFeed?.items?.find((item) => item.id === itemId);
  if (feedId === FAVORITES_FEED_ID) return closeEntryContextMenu();
  if (!selectedItem) return closeEntryContextMenu();
  const unread = !selectedItem.unread;
  appState.feeds = appState.feeds.map((feed) => feed.id === feedId
    ? { ...feed, items: (feed.items || []).map((item) => item.id === itemId ? { ...item, unread } : item) }
    : feed);
  closeEntryContextMenu();
  render();
  await save();
};
async function setSimilarGroupReadState(unread) {
  if (!appState.contextEntry) return;
  const similarKeys = new Set(appState.contextEntry.similarKeys || []);
  closeEntryContextMenu();
  if (!similarKeys.size) return;
  appState.feeds = appState.feeds.map((feed) => ({
    ...feed,
    items: (feed.items || []).map((item) => {
      if (!similarKeys.has(`${feed.id}:${item.id}`) || item.unread === unread) return item;
      return { ...item, unread };
    })
  }));
  showNotification(i18n("groupMarkedRead", "La entrada y sus «{0}» están marcadas como {1}.", [getSimilarityLevelLabel(), i18n(unread ? "unreadState" : "readState", unread ? "no leídas" : "leídas")]));
  render();
  await save();
}
$("mark-entry-and-similars-read").onclick = () => setSimilarGroupReadState(false);
$("mark-entry-and-similars-unread").onclick = () => setSimilarGroupReadState(true);
$("toggle-detail-similar").onclick = () => {
  const list = $("detail-similar-list");
  list.hidden = !list.hidden;
  const count = list.childElementCount;
  setIconLabel($("toggle-detail-similar"), "repeat-2", i18n(list.hidden ? "showSimilar" : "hideSimilar", list.hidden ? "Mostrar {0} «{1}»" : "Ocultar {0} «{1}»", [String(count), getSimilarityLevelLabel()]));
};
async function setFollowingEntriesReadState(unread) {
  if (!appState.contextEntry || appState.contextEntry.feedId === FAVORITES_FEED_ID) return closeEntryContextMenu();
  const selectedFeed = appState.feeds.find((feed) => feed.id === appState.contextEntry.feedId);
  const selectedItem = selectedFeed?.items?.find((item) => item.id === appState.contextEntry.itemId);
  closeEntryContextMenu();
  if (!selectedFeed || !selectedItem) {
    showNotification(i18n("entryUnavailable", "La entrada ya no está disponible."));
    return;
  }
  const visibleFeeds = appState.feeds.filter(matchesCategorySelection);
  const visibleItems = getFilteredEntries(visibleFeeds);
  const selectedIndex = visibleItems.findIndex(({ feed, item }) => feed.id === selectedFeed.id && item.id === selectedItem.id);
  if (selectedIndex < 0) {
    showNotification(i18n("entryFilteredOut", "La entrada ya no está en la lista filtrada."));
    return;
  }
  const matchingItems = new Set(visibleItems.slice(selectedIndex)
    .filter(({ item }) => item.unread !== unread)
    .map(({ feed, item }) => `${feed.id}:${item.id}`));
  if (!matchingItems.size) {
    showNotification(i18n(unread ? "selectedReadNone" : "selectedUnreadNone", unread ? "No hay entradas leídas en esta selección que coincidan con los filtros." : "No hay entradas sin leer en esta selección que coincidan con los filtros."));
    return;
  }
  appState.feeds = appState.feeds.map((feed) => ({
    ...feed,
    items: (feed.items || []).map((item) => matchingItems.has(`${feed.id}:${item.id}`) ? { ...item, unread } : item)
  }));
  await save();
  showNotification(matchingItems.size === 1
    ? i18n("markedEntry", "Se marcó 1 entrada como {0}.", i18n(unread ? "unreadState" : "readState", unread ? "no leídas" : "leídas"))
    : i18n("markedEntries", "Se marcaron {0} entradas como {1}.", [String(matchingItems.size), i18n(unread ? "unreadState" : "readState", unread ? "no leídas" : "leídas")]));
  render();
}

export {
  getEntryKey,
  getEntryTimestamp,
  getFilteredEntries,
  load,
  render,
  renderEntryDateRangeFilter,
  setRefreshing,
  syncRefreshState
};

registerReaderActions({ getEntryKey, getEntryTimestamp, getFilteredEntries, render });
$("mark-older-entries-read").onclick = () => setFollowingEntriesReadState(false);
$("mark-older-entries-unread").onclick = () => setFollowingEntriesReadState(true);
$("toggle-entry-favorite").onclick = async () => {
  if (!appState.contextEntry) return;
  const { feedId, itemId } = appState.contextEntry;
  const feed = findDisplayFeed(feedId);
  const item = feed?.items?.find((entry) => entry.id === itemId);
  closeEntryContextMenu();
  try {
    await toggleFavorite(feed, item);
  } catch {
    showNotification(i18n("favoritesUpdateFailed", "No se pudo actualizar favoritos."));
  }
};
$("open-entry-tab").onclick = async () => {
  if (!appState.contextEntry) return;
  const { feedId, itemId } = appState.contextEntry;
  const item = findDisplayFeed(feedId)?.items?.find((entry) => entry.id === itemId);
  closeEntryContextMenu();
  try {
    const url = new URL(item?.url);
    if (["http:", "https:"].includes(url.protocol)) await browser.tabs.create({ url: url.href });
  } catch {}
};

document.addEventListener("pointerdown", (event) => {
  const categoryMenu = $("category-context-menu");
  const entryMenu = $("entry-context-menu");
  if (!categoryMenu.hidden && !categoryMenu.contains(event.target as Node)) closeCategoryContextMenu();
  if (!entryMenu.hidden && !entryMenu.contains(event.target as Node)) closeEntryContextMenu();
});

document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape") return;
  closeCategoryContextMenu();
  closeEntryContextMenu();
});

function registerCategoryDrag(pill: HTMLButtonElement, category) {
  pill.draggable = true;
  pill.dataset.categoryTag = category.tag;
  pill.addEventListener("dragstart", (event) => {
    const nav = pill.parentElement!;
    const categoryPills = [...nav.querySelectorAll<HTMLButtonElement>(".pill[data-category-tag]")];
    const rowHeights = new Map<number, number>();
    for (const categoryPill of categoryPills) {
      rowHeights.set(categoryPill.offsetTop, Math.max(rowHeights.get(categoryPill.offsetTop) || 0, categoryPill.offsetHeight));
    }
    for (const categoryPill of categoryPills) {
      const extraHeight = (rowHeights.get(categoryPill.offsetTop)! - categoryPill.offsetHeight) / 2;
      categoryPill.style.setProperty("--drop-area-extra", `${extraHeight}px`);
      categoryPill.classList.add("is-drop-zone");
    }
    event.dataTransfer?.setData("text/plain", category.tag);
    if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
    pill.classList.add("is-dragging");
  });
  pill.addEventListener("dragover", (event) => {
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
    pill.classList.toggle("drop-before", event.clientX < pill.getBoundingClientRect().left + pill.offsetWidth / 2);
    pill.classList.toggle("drop-after", !pill.classList.contains("drop-before"));
  });
  pill.addEventListener("dragleave", () => pill.classList.remove("drop-before", "drop-after"));
  pill.addEventListener("drop", async (event) => {
    event.preventDefault();
    const draggedTag = event.dataTransfer?.getData("text/plain");
    const nav = pill.parentElement!;
    const tags = [...nav.querySelectorAll<HTMLButtonElement>(".pill[data-category-tag]")].map((button) => button.dataset.categoryTag!);
    const fromIndex = tags.indexOf(draggedTag || "");
    const targetIndex = tags.indexOf(category.tag);
    if (fromIndex < 0 || fromIndex === targetIndex) return;
    const insertAfter = event.clientX >= pill.getBoundingClientRect().left + pill.offsetWidth / 2;
    tags.splice(fromIndex, 1);
    const insertIndex = fromIndex < targetIndex
      ? targetIndex - (insertAfter ? 0 : 1)
      : targetIndex + (insertAfter ? 1 : 0);
    tags.splice(insertIndex, 0, draggedTag!);
    appState.preferences.categoryOrder = tags;
    suppressCategoryClickUntil = Date.now() + 500;
    const scrollTop = nav.scrollTop;
    await save();
    render();
    nav.scrollTop = scrollTop;
  });
  pill.addEventListener("dragend", () => {
    pill.classList.remove("is-dragging", "drop-before", "drop-after");
    pill.parentElement?.querySelectorAll(".is-drop-zone, .drop-before, .drop-after").forEach((target) => {
      target.classList.remove("is-drop-zone", "drop-before", "drop-after");
      (target as HTMLElement).style.removeProperty("--drop-area-extra");
    });
  });
}

function registerCategoryActions(pill, category, isAll, allowMultiple, tabMode) {
  pill.onclick = () => {
    if (Date.now() < suppressCategoryClickUntil || Date.now() < suppressSpecialClickUntil) return;
    if (isAll) {
      void updateCategorySelection([]);
      return;
    }
    if (tabMode) {
      void applyCategorySelection(category.tag, true);
      return;
    }
    if (appState.categoryClickTimer) {
      clearTimeout(appState.categoryClickTimer);
      appState.categoryClickTimer = null;
      if (appState.pendingCategoryTag !== category.tag) {
        void applyCategorySelection(appState.pendingCategoryTag);
      } else {
        appState.pendingCategoryTag = "";
        return;
      }
    }
    appState.pendingCategoryTag = category.tag;
    appState.categoryClickTimer = setTimeout(() => {
      appState.categoryClickTimer = null;
      appState.pendingCategoryTag = "";
      void applyCategorySelection(category.tag);
    }, 250);
  };
  const selectOnly = () => {
    if (appState.categoryClickTimer) clearTimeout(appState.categoryClickTimer);
    appState.categoryClickTimer = null;
    appState.pendingCategoryTag = "";
    void applyCategorySelection(category.tag, true);
  };
  const performSpecialAction = (event: MouseEvent) => {
    event.preventDefault();
    const action = appState.preferences.categorySpecialAction || "mark-read";
    if (action === "select-only") {
      if (isAll) void updateCategorySelection([]);
      else selectOnly();
      return;
    }
    showCategoryContextMenu(event, isAll ? "" : category.tag);
    $("category-context-menu").hidden = true;
    if (action === "toggle-notifications") {
      const toggle = $("toggle-category-badge");
      toggle.checked = !toggle.checked;
      toggle.dispatchEvent(new Event("change", { bubbles: true }));
    } else if (action === "mark-read") {
      $("mark-category-read").click();
    } else if (action === "mark-unshown-read") {
      $("mark-category-unshown-read").click();
    }
  };
  if (!isAll && allowMultiple) pill.ondblclick = selectOnly;
  registerSpecialActionTriggers(pill, appState.preferences.categoryActionShortcut || { type: "mouse", button: 0, modifiers: ["ctrlOrMeta"] }, performSpecialAction);
  registerSwipeAction(pill, performSpecialAction);
  pill.addEventListener("contextmenu", (event) => showCategoryContextMenu(event, category.tag));
}

function renderFeedErrors() {
  const errorArea = $("feed-errors");
  errorArea.replaceChildren();
  const errorFeeds = refreshingInProgress ? [] : appState.feeds.filter((item) => item.error);
  const currentErrorKeys = new Set<string>(errorFeeds.map((feed) => `${feed.id}:${feed.error}`));
  let dismissedErrorsChanged = false;
  for (const key of appState.dismissedFeedErrors) {
    if (!currentErrorKeys.has(key)) {
      appState.dismissedFeedErrors.delete(key);
      dismissedErrorsChanged = true;
    }
  }
  if (dismissedErrorsChanged) dataRepository.write({ dismissedFeedErrors: [...appState.dismissedFeedErrors] });
  for (const feed of errorFeeds) {
    const key = `${feed.id}:${feed.error}`;
    if (appState.dismissedFeedErrors.has(key)) continue;
    const error = document.createElement("div");
    error.className = "feed-error";
    const message = document.createElement("span");
    message.className = "feed-error-message";
    message.textContent = `${i18n("updateFailed", "No se pudo actualizar")} ${feed.title}: ${feed.error}`;
    if (feed.url) {
      const verifyLink = document.createElement("button");
      verifyLink.type = "button";
      verifyLink.className = "feed-error-verify";
      verifyLink.textContent = i18n("verifyLink", "Verificar enlace");
      verifyLink.onclick = () => {
        try {
          const url = new URL(feed.url);
          if (["http:", "https:"].includes(url.protocol)) {
            void browser.tabs.create({ url: url.href }).catch((error) => {
              showNotification(`${i18n("browserTabOpenError", "No se pudo abrir la pestaña:")} ${error instanceof Error ? error.message : String(error)}`);
            });
          }
        } catch { }
      };
      error.append(message, verifyLink);
    } else error.append(message);
    const dismiss = document.createElement("button");
    dismiss.type = "button";
    dismiss.className = "feed-error-dismiss";
    dismiss.setAttribute("aria-label", i18n("closeNotice", "Cerrar aviso; Mayús y clic para cerrar todos los avisos"));
    dismiss.title = i18n("closeAllNotices", "Cerrar aviso · Mayús + clic para cerrar todos");
    dismiss.append(createIcon("x"));
    dismiss.onclick = async (event) => {
      if (event.shiftKey) {
        for (const activeFeed of errorFeeds) appState.dismissedFeedErrors.add(`${activeFeed.id}:${activeFeed.error}`);
        errorArea.replaceChildren();
      } else {
        appState.dismissedFeedErrors.add(key);
        error.remove();
      }
      errorArea.hidden = !errorArea.childElementCount;
      await dataRepository.write({ dismissedFeedErrors: [...appState.dismissedFeedErrors] });
    };
    error.append(dismiss);
    errorArea.append(error);
  }
  errorArea.hidden = !errorArea.childElementCount;
}

function renderEmptyEntries(categoryArea, entries) {
  void clearSelectedEntry();
  closeCategoryContextMenu();
  if (!appState.showingFavorites && appState.preferences.allowMultipleCategories !== false && appState.selectedTags.length) {
    appState.selectedTags = [];
    appState.preferences.selectedTags = [];
    void dataRepository.write({ preferences: appState.preferences });
  }
  categoryArea.hidden = true;
  updateReaderHeader();
  $("entry-detail").hidden = true;
  entries.hidden = false;
  const empty = document.createElement("div");
  empty.className = "empty-state";
  const title = document.createElement("h2");
  title.textContent = i18n(appState.showingFavorites ? "emptyFavoritesTitle" : "emptyFeedsTitle", appState.showingFavorites ? "Aún no hay favoritos" : "Empieza con una fuente");
  const message = document.createElement("p");
  message.textContent = i18n(appState.showingFavorites ? "emptyFavoritesMessage" : "emptyFeedsMessage", appState.showingFavorites ? "Guarda entradas desde su menú contextual o desde el detalle." : "Añade un feed RSS para ver aquí sus nuevas entradas.");
  const add = document.createElement("button");
  add.type = "button";
  add.className = "primary-button";
  add.textContent = i18n(appState.showingFavorites ? "returnToEntries" : "addFeed", appState.showingFavorites ? "Volver a las entradas" : "Añadir fuente");
  add.onclick = () => appState.showingFavorites ? $("show-favorites").click() : $("add-feed").click();
  const actions = document.createElement("div");
  actions.className = "empty-actions";
  actions.append(add);
  if (!appState.showingFavorites) {
    const importButton = document.createElement("button");
    importButton.textContent = i18n("importData", "Importar datos");
    importButton.onclick = openImporter;
    actions.append(importButton);
  }
  empty.append(title, message, actions);
  entries.append(empty);
}

async function restoreReaderState(state) {
  const storedFeeds = state.feeds || [];
  const storedPreferences = state.preferences || {};
  const migrateBadgeTags = !Array.isArray(storedPreferences.badgeTags);
  const migrateSelectedTags = !Array.isArray(storedPreferences.selectedTags);
  const migrateCategorySelection = typeof storedPreferences.allowMultipleCategories !== "boolean";
  const migrateCategorySize = typeof storedPreferences.scaleCategoriesByUnread !== "boolean";
  const migrateCategoryDisplay = typeof storedPreferences.showCategoriesInList !== "boolean";
  const categorySpecialAction = ["select-only", "toggle-notifications", "mark-read", "mark-unshown-read"].includes(storedPreferences.categorySpecialAction)
    ? storedPreferences.categorySpecialAction
    : "mark-read";
  const entrySpecialAction = ["open-tab", "toggle-favorite", "toggle-read", "mark-following-read", "mark-following-unread", "mark-similars-read", "mark-similars-unread"].includes(storedPreferences.entrySpecialAction)
    ? storedPreferences.entrySpecialAction
    : "mark-similars-read";
  const categoryActionShortcut = normalizeActionShortcut(storedPreferences.categoryActionShortcut, storedPreferences.desktopActionTrigger);
  const entryActionShortcut = normalizeActionShortcut(storedPreferences.entryActionShortcut, storedPreferences.desktopActionTrigger);
  const migrateSpecialActions = needsSpecialActionMigration(storedPreferences, categorySpecialAction, entrySpecialAction, categoryActionShortcut, entryActionShortcut);
  const migrateSimilarGrouping = typeof storedPreferences.groupSimilarEntries !== "boolean";
  const similarityLevel = normalizeSimilarityLevel(storedPreferences.similarityLevel, getSimilarityLevelFromPercent(storedPreferences.similarityThresholdPercent, DEFAULT_SIMILARITY_LEVEL));
  const migrateSimilaritySettings = storedPreferences.similarityLevel !== similarityLevel || "similarityThresholdPercent" in storedPreferences || "relatedThresholdPercent" in storedPreferences;
  const hasRefreshInterval = Number.isSafeInteger(storedPreferences.refreshIntervalMinutes) && storedPreferences.refreshIntervalMinutes >= 1;
  appState.feeds = storedFeeds.map((feed) => {
    const source = { ...feed };
    delete source.notify;
    return { ...source, tags: Array.isArray(feed.tags) && feed.tags.length ? feed.tags : ["General"] };
  });
  restorePreferences(storedPreferences, storedFeeds, { categorySpecialAction, entrySpecialAction, categoryActionShortcut, entryActionShortcut, similarityLevel, hasRefreshInterval, migrateBadgeTags });
  delete appState.preferences.desktopActionTrigger;
  delete appState.preferences.relatedThresholdPercent;
  delete appState.preferences.similarityThresholdPercent;
  appState.selectedTags = migrateSelectedTags
    ? getAvailableTags()
    : [...new Set<string>(storedPreferences.selectedTags.filter((tag): tag is string => typeof tag === "string"))];
  if (!appState.preferences.allowMultipleCategories) {
    const availableTags = getAvailableTags();
    appState.selectedTags = appState.selectedTags.length === availableTags.length
      ? []
      : appState.selectedTags.slice(0, 1);
  }
  appState.preferences.selectedTags = appState.selectedTags;
  $("entry-search").value = appState.preferences.entrySearch;
  $("clear-entry-search").hidden = !appState.preferences.entrySearch;
  renderEntryDateRangeFilter();
  $("refresh-interval").value = String(appState.preferences.refreshIntervalMinutes);
  $("media-display").value = appState.preferences.mediaDisplay;
  $("show-categories-in-list").checked = appState.preferences.showCategoriesInList;
  $("category-special-action").value = appState.preferences.categorySpecialAction;
  $("entry-special-action").value = appState.preferences.entrySpecialAction;
  renderActionShortcut("categoryActionShortcut", categoryActionShortcut);
  renderActionShortcut("entryActionShortcut", entryActionShortcut);
  $("scale-categories-by-unread").checked = appState.preferences.scaleCategoriesByUnread;
  $("allow-multiple-categories").checked = appState.preferences.allowMultipleCategories;
  $("entry-date-format").value = appState.preferences.entryDateFormat;
  $("group-similar-entries").checked = appState.preferences.groupSimilarEntries;
  $("similar-threshold").value = String(getSimilarityLevelIndex());
  $("similarity-excluded-words").value = appState.preferences.similarityExcludedWords.join(", ");
  $("similarity-title-suffixes").value = appState.preferences.similarityTitleSuffixes.join("\n");
  updateThresholdDisplay();
  await restoreSelectedEntry(state);
  delete appState.preferences.view;
  delete appState.preferences.size;
  delete appState.preferences.invertCategoryFilter;
  if ([migrateBadgeTags, migrateSelectedTags, migrateCategorySelection, migrateCategorySize, migrateCategoryDisplay, migrateSpecialActions, migrateSimilarGrouping, migrateSimilaritySettings, !hasRefreshInterval].some(Boolean) || storedFeeds.some((feed) => !feed.tags?.length || "notify" in feed) || "view" in storedPreferences || "size" in storedPreferences) {
    await dataRepository.write({ feeds: appState.feeds, preferences: appState.preferences });
  }
}

async function restoreReaderPage(state) {
  const draft = state.feedDraft;
  if ((draft || state.pendingFeedLink) && state.selectedEntry) await clearSelectedEntry();
  if (draft || state.pendingFeedLink) {
    $("feed-id").value = draft?.id || "";
    $("feed-title").value = draft?.title || state.pendingFeedLink?.title || "";
    $("feed-url").value = draft?.url || state.pendingFeedLink?.url || "";
    $("feed-tags").value = draft?.tags || "";
    setExclusionRows(draft?.exclusions);
    renderTagSuggestions();
    $("reader").hidden = true;
    $("manager").hidden = false;
    showManagerPage("source-form");
    requestAnimationFrame(() => {
      $("manager").scrollTop = draft?.scrollTop || 0;
      if (!draft && state.pendingFeedLink) $("feed-tags").focus();
    });
    await dataRepository.delete("pendingFeedLink");
  } else {
    const readerUrl = new URL(location.href);
    const returnPage = readerUrl.searchParams.get(RETURN_MANAGER_PAGE_PARAM);
    if (returnPage) {
      readerUrl.searchParams.delete(RETURN_MANAGER_PAGE_PARAM);
      history.replaceState(null, "", readerUrl);
    }
    if (returnPage && returnPage !== "source-form") {
      pushCurrentView();
      appState.showingFavorites = false;
      $("reader").hidden = true;
      $("manager").hidden = false;
      showManagerPage(returnPage);
    }
  }
}

async function restoreSelectedEntry(state) {
  const savedEntry = state.selectedEntry;
  const savedFeed = findDisplayFeed(savedEntry?.feedId);
  const savedItem = savedFeed?.items?.find((item) => item.id === savedEntry?.itemId);
  const savedFeedMatches = savedFeed?.id === FAVORITES_FEED_ID || Boolean(savedFeed && matchesCategorySelection(savedFeed));
  const savedFeedVisible = savedFeedMatches;
  if (savedItem && savedFeedVisible) {
    appState.selectedEntryId = savedItem.id;
    appState.selectedEntryFeedId = savedFeed.id;
    appState.showingFavorites = savedFeed.id === FAVORITES_FEED_ID;
  } else {
    appState.selectedEntryId = "";
    appState.selectedEntryFeedId = "";
    if (state.selectedEntry) await dataRepository.delete("selectedEntry");
  }
}

function renderCategoryPillContent(pill: HTMLButtonElement, category, isAll, notificationsEnabled, tabMode) {
  const label = document.createElement("span");
  label.className = "pill-label";
  label.textContent = isAll ? i18n("allCategories", "Todos") : category.tag;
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
  const categorySelected = isAll ? !appState.selectedTags.length : appState.selectedTags.includes(category.tag);
  if (tabMode) {
    pill.setAttribute("role", "tab");
    pill.setAttribute("aria-selected", String(categorySelected));
    pill.tabIndex = categorySelected ? 0 : -1;
  } else pill.setAttribute("aria-pressed", String(categorySelected));
  const categoryName = isAll ? i18n("allCategories", "Todos") : category.tag;
  pill.setAttribute("aria-label", `${categoryName}, ${i18n(categorySelected ? "selectedCategory" : "unselectedCategory", categorySelected ? "seleccionada" : "no seleccionada")}, ${i18n("unreadCount", "{0} entradas sin leer", String(category.unread))}${notificationsEnabled ? `, ${i18n("notificationActive", "notificación activa")}` : ""}`);
  pill.title = isAll
    ? i18n("showAllCategories", "Mostrar todas las categorías")
    : tabMode
      ? i18n("showCategoryTab", "Mostrar esta categoría")
      : i18n(categorySelected ? "deselectingCategory" : "selectingCategory", categorySelected ? "Clic para quitar la selección · clic derecho para opciones" : "Clic para seleccionar · clic derecho para opciones");
  if (notificationsEnabled) pill.title += ` · ${i18n("notificationsEnabled", "notificaciones activadas")}`;
}

function restorePreferences(storedPreferences, storedFeeds, { categorySpecialAction, entrySpecialAction, categoryActionShortcut, entryActionShortcut, similarityLevel, hasRefreshInterval, migrateBadgeTags }) {
  appState.preferences = {
    ...storedPreferences,
    // Por defecto se ocultan las entradas leídas; solo se muestran si se desactiva explícitamente.
    unreadOnly: storedPreferences.unreadOnly !== false,
    similarOnly: storedPreferences.similarOnly === true,
    entryOrder: storedPreferences.entryOrder === "asc" ? "asc" : "desc",
    entrySearch: typeof storedPreferences.entrySearch === "string" ? storedPreferences.entrySearch : "",
    entryDateRange: normalizeEntryDateRange(storedPreferences.entryDateRange),
    mediaDisplay: storedPreferences.mediaDisplay === "text" ? "text" : "media",
    showCategoriesInList: storedPreferences.showCategoriesInList === true,
    categorySpecialAction,
    entrySpecialAction,
    categoryActionShortcut,
    entryActionShortcut,
    scaleCategoriesByUnread: storedPreferences.scaleCategoriesByUnread === true,
    allowMultipleCategories: storedPreferences.allowMultipleCategories === true,
    groupSimilarEntries: storedPreferences.groupSimilarEntries !== false,
    similarityLevel,
    similarityWindowHours: normalizeSimilarityWindowHours(storedPreferences.similarityWindowHours),
    similarityTitleSuffixes: Array.isArray(storedPreferences.similarityTitleSuffixes) ? storedPreferences.similarityTitleSuffixes.filter((suffix) => typeof suffix === "string") : [],
    similarityExcludedWords: Array.isArray(storedPreferences.similarityExcludedWords) ? storedPreferences.similarityExcludedWords.filter((word) => typeof word === "string") : [],
    entryDateFormat: ["short", "long", "iso"].includes(storedPreferences.entryDateFormat) ? storedPreferences.entryDateFormat : "short",
    refreshIntervalMinutes: hasRefreshInterval ? storedPreferences.refreshIntervalMinutes : 30,
    badgeTags: migrateBadgeTags
      ? [...new Set(storedFeeds.filter((feed) => feed.notify).flatMap((feed) => feed.tags?.length ? feed.tags : ["General"]))]
      : storedPreferences.badgeTags.filter((tag) => typeof tag === "string")
  };
}

function needsSpecialActionMigration(storedPreferences, categorySpecialAction, entrySpecialAction, categoryActionShortcut, entryActionShortcut) {
  return storedPreferences.categorySpecialAction !== categorySpecialAction
    || storedPreferences.entrySpecialAction !== entrySpecialAction
    || JSON.stringify(storedPreferences.categoryActionShortcut) !== JSON.stringify(categoryActionShortcut)
    || JSON.stringify(storedPreferences.entryActionShortcut) !== JSON.stringify(entryActionShortcut)
    || "desktopActionTrigger" in storedPreferences;
}
