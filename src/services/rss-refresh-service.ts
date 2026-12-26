/*
 * Actualiza las fuentes, conserva las entradas conocidas y calcula notificaciones y estado de actualización.
 */
import type { RSSPreferences } from "../models/preferences";
import type { RSSFeed } from "../models/feed";
import type { RSSFeedItem } from "../models/feed-item";
import { getVisibleFeedItems, isExcluded } from "./feed-exclusions";
import type {
  RSSRefreshDependencies,
  RSSRefreshServiceContract,
  RSSRefreshServiceApi
} from "../models/refresh-service";

const DEFAULT_REFRESH_INTERVAL_MINUTES = 30;
const DEBUG_REFRESH_LOGS = false;
type StoredFeedEntry = { feedId: string; feedTitle: string; item: RSSFeedItem };

//#region Categorías de notificación
function getBadgeTags(feeds: RSSFeed[], preferences: RSSPreferences): Set<string> {
  return new Set(Array.isArray(preferences.badgeTags)
    ? preferences.badgeTags
    : feeds.filter((feed) => feed.notify).flatMap((feed) => feed.tags?.length ? feed.tags : ["General"]));
}

function getUnreadCount(feeds: RSSFeed[], preferences: RSSPreferences): number {
  const badgeTags = getBadgeTags(feeds, preferences);
  return feeds
    .filter((feed) => (feed.tags || []).some((tag) => badgeTags.has(tag)))
    .reduce((total, feed) => total + getVisibleFeedItems(feed).filter((item) => item.unread).length, 0);
}

function getRefreshIntervalMinutes(preferences: RSSPreferences): number {
  const interval = preferences.refreshIntervalMinutes;
  return typeof interval === "number" && Number.isSafeInteger(interval) && interval >= 1
    ? interval
    : DEFAULT_REFRESH_INTERVAL_MINUTES;
}

function getEntryUrl(item: RSSFeedItem): string {
  return item.url || item.link || "";
}

function findStoredEntry(item: RSSFeedItem, entries: StoredFeedEntry[]): StoredFeedEntry | undefined {
  return entries.find((entry) => entry.item.id === item.id)
    || (getEntryUrl(item) ? entries.find((entry) => getEntryUrl(entry.item) === getEntryUrl(item)) : undefined);
}
//#endregion

//#region Servicio de actualización
class RSSRefreshServiceImpl implements RSSRefreshServiceContract {
  private activeRefresh: Promise<void> | null = null;

  constructor(private readonly dependencies: RSSRefreshDependencies) { }

  isRefreshing(): boolean {
    return this.activeRefresh !== null;
  }

  async refresh(): Promise<void> {
    // Startup, alarmas y actualización manual pueden coincidir; comparten la misma descarga para no guardar snapshots obsoletos.
    if (!this.activeRefresh) {
      this.activeRefresh = this.refreshFeeds().finally(() => {
        this.activeRefresh = null;
        this.dependencies.notifyRefreshFinished();
      });
    }
    await this.activeRefresh;
  }

  async refreshAndSchedule(): Promise<void> {
    try {
      await this.refresh();
    } catch (error) {
      this.dependencies.reportRefreshError(error);
    } finally {
      await this.dependencies.scheduleNextRefresh();
    }
  }

  private async refreshFeeds(): Promise<void> {
    const { getFeedsAndPreferences, clearDismissedErrors, fetchFeedItems, saveRefreshResult,
      notifyRefreshing, notifyUpdated, notifyUpdatedCategories } = this.dependencies;
    const { feeds = [], preferences = {} } = await getFeedsAndPreferences();
    const previouslyStoredEntries: StoredFeedEntry[] = feeds.flatMap((storedFeed) => (storedFeed.items || []).map((item) => ({
      feedId: storedFeed.id,
      feedTitle: storedFeed.title,
      item
    })));
    await clearDismissedErrors();
    notifyRefreshing();
    let newEntriesCount = 0;
    const badgeTags = getBadgeTags(feeds, preferences);
    const updatedBadgeTags = new Set<string>();

    for (const feed of feeds) {
      const wasInitialized = feed.initialized;
      try {
        const items = await fetchFeedItems(feed);
        const old = feed.items || [];
        const known = new Set(old.map((item) => item.id));
        const added = items.filter((item) => !known.has(item.id)).map((item) => {
          const previous = findStoredEntry(item, previouslyStoredEntries);
          // Solo ID o URL exactos: coincidencias de título pueden unir noticias distintas.
          return { ...item, unread: previous ? previous.item.unread === true : true };
        });
        if (DEBUG_REFRESH_LOGS && wasInitialized && added.length) {
          const diagnostics = added.map((item) => {
            const normalizedTitle = item.title?.trim().toLocaleLowerCase();
            const previousById = previouslyStoredEntries.find((entry) => entry.item.id === item.id);
            const itemUrl = getEntryUrl(item);
            const previousByUrl = itemUrl
              ? previouslyStoredEntries.find((entry) => getEntryUrl(entry.item) === itemUrl)
              : undefined;
            const previousByTitle = normalizedTitle
              ? previouslyStoredEntries.find((entry) => entry.item.title?.trim().toLocaleLowerCase() === normalizedTitle)
              : undefined;
            const previous = previousById || previousByUrl || previousByTitle;
            return {
              title: item.title,
              id: item.id,
              url: getEntryUrl(item),
              date: item.date,
              previousMatch: previous ? {
                feed: previous.feedTitle,
                id: previous.item.id,
                unread: previous.item.unread,
                matchedBy: previousById ? "id" : previousByUrl ? "url" : "title"
              } : undefined
            };
          });
          console.debug("[RSS Reader] Entradas nuevas detectadas al actualizar", {
            feed: feed.title,
            storedIds: [...known],
            storedUrls: old.map(getEntryUrl),
            entries: diagnostics
          });
        }
        const refreshedItems = new Map(items.map((item) => [item.id, item]));
        const refreshedOld = old.map((item) => {
          const refreshedItem = refreshedItems.get(item.id);
          return {
            ...item,
            date: refreshedItem?.date || item.date || "",
            description: refreshedItem?.description ?? item.description,
            descriptionText: refreshedItem?.descriptionText ?? item.descriptionText,
            categories: refreshedItem?.categories || item.categories || [],
            media: refreshedItem?.media || item.media || []
          };
        });
        feed.items = [...added, ...refreshedOld].slice(0, 150);
        const unreadAddedCount = added.filter((item) => item.unread && !isExcluded(item, feed.exclusions)).length;
        newEntriesCount += unreadAddedCount;
        // La primera descarga de una fuente no son novedades, solo su contenido inicial.
        if (wasInitialized && unreadAddedCount) {
          (feed.tags || []).filter((tag) => badgeTags.has(tag)).forEach((tag) => updatedBadgeTags.add(tag));
        }
        feed.initialized = true;
        feed.error = "";
      } catch (error) {
        feed.error = error instanceof Error ? error.message : String(error);
      }
    }

    // Durante la descarga el usuario puede cambiar el estado de lectura o las fuentes desde la vista.
    const { feeds: latestFeeds = [] } = await getFeedsAndPreferences();
    const refreshedFeeds = new Map(feeds.map((feed) => [feed.id, feed]));
    const latestStoredEntries: StoredFeedEntry[] = latestFeeds.flatMap((storedFeed) => (storedFeed.items || []).map((item) => ({
      feedId: storedFeed.id,
      feedTitle: storedFeed.title,
      item
    })));
    const savedFeeds = latestFeeds.map((latestFeed) => {
      const refreshedFeed = refreshedFeeds.get(latestFeed.id);
      if (!refreshedFeed || latestFeed.url !== refreshedFeed.url) return latestFeed;

      const refreshedIds = new Set(refreshedFeed.items.map((item) => item.id));
      const addedDuringRefresh = (latestFeed.items || []).filter((item) => !refreshedIds.has(item.id));
      const sameFeedEntries = latestStoredEntries.filter((entry) => entry.feedId === latestFeed.id);
      const otherFeedEntries = latestStoredEntries.filter((entry) => entry.feedId !== latestFeed.id);
      return {
        ...refreshedFeed,
        ...latestFeed,
        error: refreshedFeed.error,
        initialized: refreshedFeed.initialized,
        items: [...addedDuringRefresh, ...refreshedFeed.items].slice(0, 150).map((item) => {
          const previous = findStoredEntry(item, sameFeedEntries) || findStoredEntry(item, otherFeedEntries);
          return previous ? { ...item, unread: previous.item.unread === true } : item;
        })
      };
    });

    await saveRefreshResult({ feeds: savedFeeds, lastUpdated: Date.now(), lastRefreshNewCount: newEntriesCount });
    notifyUpdated();
    notifyUpdatedCategories([...updatedBadgeTags]);
  }
}
//#endregion

export const RSSRefreshService: RSSRefreshServiceApi = {
  create: (dependencies) => new RSSRefreshServiceImpl(dependencies),
  getBadgeTags,
  getRefreshIntervalMinutes,
  getUnreadCount
};
