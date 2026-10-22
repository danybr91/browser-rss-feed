globalThis.RSSRefreshService = (() => {
  //#region Categorías de notificación
  function getBadgeTags(feeds, preferences) {
    return new Set(Array.isArray(preferences.badgeTags)
      ? preferences.badgeTags
      : feeds.filter((feed) => feed.notify).flatMap((feed) => feed.tags?.length ? feed.tags : ["General"]));
  }
  //#endregion

  //#region Servicio de actualización
  function create({ getFeedsAndPreferences, clearDismissedErrors, fetchFeedItems, saveRefreshResult, notifyRefreshing, notifyUpdated, notifyUpdatedCategories }) {
    async function refresh() {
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

    return { refresh };
  }
  //#endregion

  return { create, getBadgeTags };
})();
