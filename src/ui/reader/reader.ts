/*
 * Gestiona el listado, los filtros, el detalle y las acciones de lectura.
 */
// Controlador de la vista de lectura y detalle.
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
  const currentErrorKeys = new Set<string>(errorFeeds.map((feed) => `${feed.id}:${feed.error}`));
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
  const entryOrder = new Map<string, number>(items.map((entry, index) => [getEntryKey(entry), index]));
  const allEntries = showingFavorites ? items : feeds.flatMap((feed) => (feed.items || []).map((item) => ({ feed, item })));
  const allEntryOrder = new Map<string, number>(allEntries.map((entry, index) => [getEntryKey(entry), index]));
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
    : RssEntryGrouping.groupEntries(allEntries, { level: preferences.similarityLevel });
  const similarGroupByEntry = new Map<string, typeof detectedGroups[number]>();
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
  const rawCategories: unknown[] = Array.isArray(item.categories) ? item.categories : [];
  const categories: string[] = preferences.showCategoriesInList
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
  }).formatToParts(date).reduce<Record<string, string>>((result, part) => ({ ...result, [part.type]: part.value }), {});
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
      (video as HTMLVideoElement & { referrerPolicy: string }).referrerPolicy = "no-referrer";
      video.setAttribute("aria-label", item.title);
      mediaContainer.append(video);
    }
  }
  mediaContainer.hidden = !mediaContainer.childElementCount;
  $("detail-description").textContent = getEntryBodyText(item.description) || "Esta entrada no tiene descripción.";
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
  const detailFeed = findDisplayFeed(selectedEntryFeedId);
  const similarToggle = $("toggle-detail-similar");
  const similarList = $("detail-similar-list");
  similarList.replaceChildren();
  similarList.hidden = true;
  $("detail-back").hidden = detailNavigationStack.length === 0;
  const similarGroup = detailFeed && detailFeed.id !== FAVORITES_FEED_ID && preferences.groupSimilarEntries
    ? RssEntryGrouping.groupEntries(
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



// Controlador de interacción de lectura y detalle.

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

$("entry-search").oninput = () => {
  preferences.entrySearch = $("entry-search").value;
  $("clear-entry-search").hidden = !preferences.entrySearch;
  void save();
  render();
};
$("entry-date-range").onclick = async (event) => {
  const button = (event.target as Element).closest("[data-date-range]") as HTMLElement;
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
