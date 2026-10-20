const DEFAULT_REFRESH_INTERVAL_MINUTES = 60;

browser.menus.create({
  id: "rss-add-link-source",
  title: "Añadir enlace como fuente RSS",
  contexts: ["link"]
});

browser.menus.onClicked.addListener(async (info) => {
  if (info.menuItemId !== "rss-add-link-source" || typeof info.linkUrl !== "string") return;
  try {
    const url = new URL(info.linkUrl);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || info.linkUrl.length > 2048) return;
    const { feedDraft } = await browser.storage.local.get("feedDraft");
    await browser.storage.local.set({
      pendingFeedLink: { url: url.href, title: (info.linkText || "").trim().slice(0, 200) },
      suspendedFeedDraft: feedDraft || null
    });
    await browser.browserAction.openPopup();
  } catch (error) {
    console.error("No se pudo abrir el formulario para añadir el enlace RSS.", error);
  }
});

browser.runtime.onInstalled.addListener(() => scheduleFeedRefresh());
browser.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === "rss-poll") refreshFeeds();
});
browser.runtime.onStartup.addListener(async () => {
  await scheduleFeedRefresh();
  await refreshFeeds();
});

browser.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== "local") return;
  if (changes.feeds || changes.preferences) updateUnreadBadge();
  if (changes.preferences && changes.preferences.oldValue?.refreshIntervalMinutes !== changes.preferences.newValue?.refreshIntervalMinutes) {
    scheduleFeedRefresh();
  }
});

updateUnreadBadge();

browser.runtime.onMessage.addListener((message) => {
  if (message.type === "refresh") return refreshFeeds();
});

async function scheduleFeedRefresh() {
  const { preferences = {} } = await browser.storage.local.get("preferences");
  const interval = Number.isSafeInteger(preferences.refreshIntervalMinutes) && preferences.refreshIntervalMinutes >= 1
    ? preferences.refreshIntervalMinutes
    : DEFAULT_REFRESH_INTERVAL_MINUTES;
  await browser.alarms.create("rss-poll", { delayInMinutes: interval, periodInMinutes: interval });
}

async function refreshFeeds() {
  const { feeds = [] } = await browser.storage.local.get("feeds");
  await browser.storage.local.remove("dismissedFeedErrors");
  browser.runtime.sendMessage({ type: "refreshing" }).catch(() => {});
  let newEntriesCount = 0;
  for (const feed of feeds) {
    try {
      const response = await fetch(feed.url, { credentials: "include", cache: "no-store" });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const xml = new DOMParser().parseFromString(await response.text(), "text/xml");
      if (xml.querySelector("parsererror")) throw new Error("RSS/XML no válido");
      if (xml.documentElement?.localName?.toLowerCase() === "html") throw new Error("El servidor devolvió una página HTML; inicia sesión y comprueba la URL RSS.");
      const items = [...xml.querySelectorAll("item, entry")]
        .map((item) => parseFeedItem(item, "Sin título", feed.url))
        .filter((item) => item.title && isHttpUrl(item.url));
      const old = feed.items || [];
      const known = new Set(old.map((item) => item.id));
      const added = items.filter((item) => !known.has(item.id)).map((item) => ({ ...item, unread: true }));
      const refreshedItems = new Map(items.map((item) => [item.id, item]));
      const refreshedOld = old.map((item) => {
        const refreshedItem = refreshedItems.get(item.id);
        return {
          ...item,
          date: refreshedItem?.date || item.date || "",
          media: refreshedItem?.media || item.media || []
        };
      });
      feed.items = [...added, ...refreshedOld].slice(0, 150);
      newEntriesCount += feed.items.filter((item) => !known.has(item.id)).length;
      feed.initialized = true;
      feed.error = "";
    } catch (error) {
      feed.error = error.message;
    }
  }
  await browser.storage.local.set({ feeds, lastUpdated: Date.now(), lastRefreshNewCount: newEntriesCount });
  browser.runtime.sendMessage({ type: "updated" }).catch(() => {});
}

async function updateUnreadBadge() {
  const { feeds = [], preferences = {} } = await browser.storage.local.get(["feeds", "preferences"]);
  const badgeTags = new Set(Array.isArray(preferences.badgeTags)
    ? preferences.badgeTags
    : feeds.filter((feed) => feed.notify).flatMap((feed) => feed.tags?.length ? feed.tags : ["General"]));
  const unreadCount = feeds
    .filter((feed) => (feed.tags || []).some((tag) => badgeTags.has(tag)))
    .reduce((total, feed) => total + (feed.items || []).filter((item) => item.unread).length, 0);
  browser.browserAction.setBadgeText({ text: unreadCount ? String(unreadCount) : "" });
  if (unreadCount) browser.browserAction.setBadgeBackgroundColor({ color: "#2673c9" });
}
