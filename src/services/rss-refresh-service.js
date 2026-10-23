/*
 * Actualiza las fuentes, conserva las entradas conocidas y calcula notificaciones y estado de actualización.
 */

globalThis.RSSRefreshService = (() => {
  const DEFAULT_REFRESH_INTERVAL_MINUTES = 60;

  //#region Categorías de notificación
  function getBadgeTags(feeds, preferences) {
    return new Set(Array.isArray(preferences.badgeTags)
      ? preferences.badgeTags
      : feeds.filter((feed) => feed.notify).flatMap((feed) => feed.tags?.length ? feed.tags : ["General"]));
  }

  function getUnreadCount(feeds, preferences) {
    const badgeTags = getBadgeTags(feeds, preferences);
    return feeds
      .filter((feed) => (feed.tags || []).some((tag) => badgeTags.has(tag)))
      .reduce((total, feed) => total + (feed.items || []).filter((item) => item.unread).length, 0);
  }

  function getRefreshIntervalMinutes(preferences) {
    const interval = preferences.refreshIntervalMinutes;
    return Number.isSafeInteger(interval) && interval >= 1 ? interval : DEFAULT_REFRESH_INTERVAL_MINUTES;
  }
  //#endregion

  //#region Servicio de actualización
  function create({ getFeedsAndPreferences, clearDismissedErrors, fetchFeedItems, saveRefreshResult, notifyRefreshing, notifyUpdated, notifyUpdatedCategories, notifyRefreshFinished, scheduleNextRefresh, reportRefreshError }) {
    let activeRefreshCount = 0;

    async function refresh() {
      activeRefreshCount += 1;
      try {
        return await refreshFeeds();
      } finally {
        activeRefreshCount -= 1;
        if (!activeRefreshCount) notifyRefreshFinished();
      }
    }

    async function refreshAndSchedule() {
      try {
        await refresh();
      } catch (error) {
        reportRefreshError(error);
      } finally {
        await scheduleNextRefresh();
      }
    }

    function isRefreshing() {
      return activeRefreshCount > 0;
    }

    async function refreshFeeds() {
      const { feeds = [], preferences = {} } = await getFeedsAndPreferences();
      await clearDismissedErrors();
      notifyRefreshing();
      let newEntriesCount = 0;
      const badgeTags = getBadgeTags(feeds, preferences);
      const updatedBadgeTags = new Set();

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
          feed.error = error.message;
        }
      }

      await saveRefreshResult({ feeds, lastUpdated: Date.now(), lastRefreshNewCount: newEntriesCount });
      notifyUpdated();
      notifyUpdatedCategories([...updatedBadgeTags]);
    }

    return { isRefreshing, refresh, refreshAndSchedule };
  }
  //#endregion

  return { create, getBadgeTags, getRefreshIntervalMinutes, getUnreadCount };
})();
