/*
 * Actualiza las fuentes, conserva las entradas conocidas y calcula notificaciones y estado de actualización.
 */
import type { RSSPreferences } from "../models/preferences";
import type { RSSFeed } from "../models/feed";
import type {
  RSSRefreshDependencies,
  RSSRefreshServiceContract,
  RSSRefreshServiceApi
} from "../models/refresh-service";

const DEFAULT_REFRESH_INTERVAL_MINUTES = 60;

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
    .reduce((total, feed) => total + (feed.items || []).filter((item) => item.unread).length, 0);
}

function getRefreshIntervalMinutes(preferences: RSSPreferences): number {
  const interval = preferences.refreshIntervalMinutes;
  return typeof interval === "number" && Number.isSafeInteger(interval) && interval >= 1
    ? interval
    : DEFAULT_REFRESH_INTERVAL_MINUTES;
}
//#endregion

//#region Servicio de actualización
class RSSRefreshServiceImpl implements RSSRefreshServiceContract {
  private activeRefreshCount = 0;

  constructor(private readonly dependencies: RSSRefreshDependencies) { }

  isRefreshing(): boolean {
    return this.activeRefreshCount > 0;
  }

  async refresh(): Promise<void> {
    this.activeRefreshCount += 1;
    try {
      await this.refreshFeeds();
    } finally {
      this.activeRefreshCount -= 1;
      if (!this.activeRefreshCount) this.dependencies.notifyRefreshFinished();
    }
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
        const added = items.filter((item) => !known.has(item.id)).map((item) => ({ ...item, unread: true }));
        const refreshedItems = new Map(items.map((item) => [item.id, item]));
        const refreshedOld = old.map((item) => {
          const refreshedItem = refreshedItems.get(item.id);
          return {
            ...item,
            date: refreshedItem?.date || item.date || "",
            categories: refreshedItem?.categories || item.categories || [],
            media: refreshedItem?.media || item.media || []
          };
        });
        feed.items = [...added, ...refreshedOld].slice(0, 150);
        newEntriesCount += feed.items.filter((item) => !known.has(item.id)).length;
        // La primera descarga de una fuente no son novedades, solo su contenido inicial.
        if (wasInitialized && added.length) {
          (feed.tags || []).filter((tag) => badgeTags.has(tag)).forEach((tag) => updatedBadgeTags.add(tag));
        }
        feed.initialized = true;
        feed.error = "";
      } catch (error) {
        feed.error = error instanceof Error ? error.message : String(error);
      }
    }

    await saveRefreshResult({ feeds, lastUpdated: Date.now(), lastRefreshNewCount: newEntriesCount });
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
