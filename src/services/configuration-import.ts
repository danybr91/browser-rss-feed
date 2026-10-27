/* Importa copias de configuración y guarda el resultado en el repositorio central. */
import { dataRepository } from "./data-repository";
import { i18n } from "./localization";
import type { RSSFeed } from "../models/feed";
import type { RSSFeedItem } from "../models/feed-item";
import type { RSSPreferences } from "../models/preferences";

type SimilarityLevel = NonNullable<RSSPreferences["similarityLevel"]>;
const DEFAULT_SIMILARITY_LEVEL: SimilarityLevel = "somewhat-similar";

function normalizeActionShortcut(value: unknown, legacyTrigger: unknown): RSSPreferences["entryActionShortcut"] {
  if (value && typeof value === "object") {
    const shortcut = value as Record<string, unknown>;
    const modifiers = Array.isArray(shortcut.modifiers)
      ? [...new Set(shortcut.modifiers.filter((modifier): modifier is string => ["ctrlOrMeta", "shift", "alt"].includes(String(modifier))))]
      : [];
    if (shortcut.type === "none") return { type: "none" };
    if (shortcut.type === "key" && typeof shortcut.key === "string" && shortcut.key.length > 0 && shortcut.key.length <= 32) {
      return { type: "key", key: shortcut.key, modifiers };
    }
    if (shortcut.type === "mouse" && Number.isInteger(shortcut.button) && Number(shortcut.button) >= 0 && Number(shortcut.button) <= 4) {
      return { type: "mouse", button: Number(shortcut.button), modifiers };
    }
  }
  const legacy: Record<string, NonNullable<RSSPreferences["entryActionShortcut"]>> = {
    none: { type: "none" },
    middle: { type: "mouse", button: 1, modifiers: [] },
    extra: { type: "mouse", button: 3, modifiers: [] },
    "ctrl-click": { type: "mouse", button: 0, modifiers: ["ctrlOrMeta"] },
    "shift-click": { type: "mouse", button: 0, modifiers: ["shift"] },
    "alt-click": { type: "mouse", button: 0, modifiers: ["alt"] }
  };
  return legacy[String(legacyTrigger)] || { type: "mouse", button: 0, modifiers: ["ctrlOrMeta"] };
}

function parseTags(value: unknown, knownTags: Map<string, string>): string[] {
  const candidates = Array.isArray(value) ? value : String(value || "").split(",");
  return [...new Map(candidates
    .map((candidate) => String(candidate).trim())
    .filter((tag) => tag && tag.toLocaleLowerCase() !== "favoritos")
    .map((tag) => [tag.toLocaleLowerCase(), knownTags.get(tag.toLocaleLowerCase()) || tag])).values()];
}

function isSafeFavoriteUrl(value: unknown): boolean {
  try {
    const url = new URL(String(value));
    return ["http:", "https:"].includes(url.protocol) && !url.username && !url.password && url.href.length <= 2048;
  } catch {
    return false;
  }
}

function normalizeSimilarityLevel(value: unknown, fallback: SimilarityLevel): SimilarityLevel {
  if (value === "quite-similar") return "very-similar";
  return ["related", "slightly-similar", "somewhat-similar", "very-similar", "identical"].includes(String(value))
    ? String(value) as SimilarityLevel
    : fallback;
}

function similarityLevelFromPercent(value: unknown, fallback: SimilarityLevel): SimilarityLevel {
  const threshold = value === null || value === "" ? NaN : Number(value);
  if (!Number.isFinite(threshold)) return fallback;
  if (threshold >= 42) return "very-similar";
  if (threshold >= 35) return "somewhat-similar";
  return threshold >= 30 ? "slightly-similar" : "related";
}

function normalizeDateRange(value: unknown): RSSPreferences["entryDateRange"] {
  const range = String(value ?? "");
  if (["12h", "1d", "3d", "7d", "all"].includes(range)) return range as RSSPreferences["entryDateRange"];
  if (range === "1") return "1d";
  return "all";
}

export async function importConfiguration(data: unknown): Promise<{ feeds: number; favorites: number }> {
  if (!Array.isArray(data) && (!data || typeof data !== "object")) {
    throw new Error(i18n("invalidJsonRoot", "El archivo debe contener un objeto JSON o una lista de fuentes."));
  }

  const backup = Array.isArray(data) ? null : data as Record<string, any>;
  const incomingFeeds = Array.isArray(data) ? data : backup?.feeds;
  const incomingFavorites = Array.isArray(backup?.favorites) ? backup.favorites : [];
  if (!Array.isArray(incomingFeeds) && !(incomingFeeds == null && Array.isArray(backup?.favorites))) {
    throw new Error(i18n("invalidFeedList", "El JSON no contiene una lista de fuentes válida."));
  }

  const { feeds: currentFeeds = [], favorites: currentFavorites = [], preferences: currentPreferences = {} } = await dataRepository.read(["feeds", "favorites", "preferences"]);
  const preferences: RSSPreferences = {
    entryOrder: "desc",
    entryDateRange: "all",
    unreadOnly: true,
    mediaDisplay: "media",
    showCategoriesInList: false,
    categorySpecialAction: "mark-read",
    entrySpecialAction: "mark-similars-read",
    categoryActionShortcut: { type: "mouse", button: 0, modifiers: ["ctrlOrMeta"] },
    entryActionShortcut: { type: "mouse", button: 0, modifiers: ["ctrlOrMeta"] },
    scaleCategoriesByUnread: false,
    allowMultipleCategories: false,
    groupSimilarEntries: true,
    similarityLevel: DEFAULT_SIMILARITY_LEVEL,
    entryDateFormat: "short",
    refreshIntervalMinutes: 30,
    ...currentPreferences
  };
  const existingTags = new Map(currentFeeds.flatMap((feed) => feed.tags || []).map((tag) => [tag.toLocaleLowerCase(), tag]));
  const importedFeeds: RSSFeed[] = (incomingFeeds || [])
    .filter((feed) => feed?.title && feed?.url)
    .map((feed) => {
      const tags = parseTags(feed.tags, existingTags);
      return {
        id: backup && typeof feed.id === "string" ? feed.id : crypto.randomUUID(),
        title: feed.title,
        url: feed.url,
        tags: tags.length ? tags : ["General"],
        items: [],
        visits: 0,
        initialized: false
      };
    });
  const importedFavorites: RSSFeedItem[] = incomingFavorites
    .filter((item) => item?.title && isSafeFavoriteUrl(item.url))
    .map((item) => ({ ...item, id: item.id || crypto.randomUUID(), unread: false }));
  const restoresBackup = Boolean(backup && Array.isArray(backup.feeds));
  const feeds = restoresBackup ? importedFeeds : [...currentFeeds, ...importedFeeds];
  const favorites = restoresBackup
    ? importedFavorites
    : [...new Map([...currentFavorites, ...importedFavorites].map((item) => [item.id, item])).values()];
  const availableTags = new Set(feeds.flatMap((feed) => feed.tags || []));
  const newTags = [...availableTags].filter((tag) => !existingTags.has(tag.toLocaleLowerCase()));

  const incomingPreferences = backup?.preferences && typeof backup.preferences === "object" ? backup.preferences : null;
  const incomingFilters = backup?.filters && typeof backup.filters === "object" ? backup.filters : incomingPreferences;
  if (incomingPreferences) {
    const currentGrouping = preferences.groupSimilarEntries;
    Object.assign(preferences, incomingPreferences);
    delete preferences.relatedThresholdPercent;
    preferences.mediaDisplay = incomingPreferences.mediaDisplay === "text" ? "text" : "media";
    preferences.showCategoriesInList = incomingPreferences.showCategoriesInList === true;
    preferences.categorySpecialAction = ["select-only", "toggle-notifications", "mark-read", "mark-unshown-read"].includes(incomingPreferences.categorySpecialAction)
      ? incomingPreferences.categorySpecialAction
      : "mark-read";
    preferences.entrySpecialAction = ["open-tab", "toggle-favorite", "toggle-read", "mark-following-read", "mark-following-unread", "mark-similars-read", "mark-similars-unread"].includes(incomingPreferences.entrySpecialAction)
      ? incomingPreferences.entrySpecialAction
      : "mark-similars-read";
    preferences.categoryActionShortcut = normalizeActionShortcut(incomingPreferences.categoryActionShortcut, incomingPreferences.desktopActionTrigger);
    preferences.entryActionShortcut = normalizeActionShortcut(incomingPreferences.entryActionShortcut, incomingPreferences.desktopActionTrigger);
    delete preferences.desktopActionTrigger;
    preferences.scaleCategoriesByUnread = incomingPreferences.scaleCategoriesByUnread === true;
    preferences.allowMultipleCategories = incomingPreferences.allowMultipleCategories === true;
    preferences.groupSimilarEntries = typeof incomingPreferences.groupSimilarEntries === "boolean" ? incomingPreferences.groupSimilarEntries : currentGrouping !== false;
    preferences.similarityLevel = normalizeSimilarityLevel(incomingPreferences.similarityLevel, similarityLevelFromPercent(incomingPreferences.similarityThresholdPercent, preferences.similarityLevel || DEFAULT_SIMILARITY_LEVEL));
    delete preferences.similarityThresholdPercent;
    preferences.entryDateFormat = ["short", "long", "iso"].includes(incomingPreferences.entryDateFormat) ? incomingPreferences.entryDateFormat : preferences.entryDateFormat;
    preferences.refreshIntervalMinutes = Number.isSafeInteger(incomingPreferences.refreshIntervalMinutes) && incomingPreferences.refreshIntervalMinutes >= 1
      ? incomingPreferences.refreshIntervalMinutes
      : 30;
    preferences.badgeTags = Array.isArray(incomingPreferences.badgeTags)
      ? [...new Set<string>(incomingPreferences.badgeTags.filter((tag): tag is string => typeof tag === "string" && availableTags.has(tag)))]
      : (preferences.badgeTags || []).filter((tag) => availableTags.has(tag));
  }
  delete preferences.desktopActionTrigger;
  if (Array.isArray(backup?.categories)) {
    const categoryOrder = [...new Set<string>(backup.categories.filter((tag): tag is string => typeof tag === "string" && availableTags.has(tag)))];
    preferences.categoryOrder = [...categoryOrder, ...[...availableTags].filter((tag) => !categoryOrder.includes(tag))];
  }

  let selectedTags: string[];
  if (incomingFilters) {
    preferences.unreadOnly = incomingFilters.unreadOnly !== false;
    preferences.similarOnly = incomingFilters.similarOnly === true;
    preferences.entryOrder = incomingFilters.entryOrder === "asc" ? "asc" : "desc";
    preferences.entrySearch = typeof incomingFilters.entrySearch === "string" ? incomingFilters.entrySearch : "";
    preferences.entryDateRange = normalizeDateRange(incomingFilters.entryDateRange);
    selectedTags = Array.isArray(incomingFilters.selectedTags)
      ? [...new Set<string>(incomingFilters.selectedTags.filter((tag): tag is string => typeof tag === "string" && availableTags.has(tag)))]
      : [...new Set([...(preferences.selectedTags || []).filter((tag) => availableTags.has(tag)), ...newTags])];
  } else {
    selectedTags = [...new Set([...(preferences.selectedTags || []).filter((tag) => availableTags.has(tag)), ...newTags])];
  }
  if (preferences.allowMultipleCategories === false) {
    selectedTags = selectedTags.length === availableTags.size ? [] : selectedTags.slice(0, 1);
  }
  preferences.selectedTags = selectedTags;

  await dataRepository.write({
    feeds,
    favorites,
    preferences,
    importNotice: `${i18n("importSummary", "Importación completada:")} ${importedFeeds.length} ${i18n("feedsAnd", "fuentes y")} ${importedFavorites.length} ${i18n("favoritesCount", "favoritos.")}`
  });
  return { feeds: importedFeeds.length, favorites: importedFavorites.length };
}
