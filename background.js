if (typeof importScripts === "function") importScripts("feedsmith-bundle.js", "feed-parser.js");

const DEFAULT_REFRESH_INTERVAL_MINUTES = 60;
const extensionAction = browser.action || browser.browserAction;
const extensionMenus = browser.menus || browser.contextMenus;
let offscreenDocumentReady = null;

// Firefox Android no tiene menús contextuales para extensiones. Crear el menú
// al instalar evita duplicados cada vez que Chrome reactiva el service worker.
browser.runtime.onInstalled.addListener(async () => {
  if (!extensionMenus) return;
  await extensionMenus.removeAll();
  extensionMenus.create({
    id: "rss-add-link-source",
    title: "Añadir enlace como fuente RSS",
    contexts: ["link"]
  });
});

extensionMenus?.onClicked.addListener(async (info) => {
  if (info.menuItemId !== "rss-add-link-source" || typeof info.linkUrl !== "string") return;
  try {
    const url = new URL(info.linkUrl);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || info.linkUrl.length > 2048) return;
    const { feedDraft } = await browser.storage.local.get("feedDraft");
    await browser.storage.local.set({
      pendingFeedLink: { url: url.href, title: (info.linkText || "").trim().slice(0, 200) },
      suspendedFeedDraft: feedDraft || null
    });
    await extensionAction.openPopup();
  } catch (error) {
    console.error("No se pudo abrir el formulario para añadir el enlace RSS.", error);
  }
});

browser.runtime.onInstalled.addListener(async () => {
  await refreshAndSchedule();
});
browser.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === "rss-poll") await refreshAndSchedule();
});
browser.runtime.onStartup.addListener(async () => {
  await refreshAndSchedule();
});

browser.storage.onChanged.addListener(async (changes, areaName) => {
  if (areaName !== "local") return;
  if (changes.feeds || changes.preferences) updateUnreadBadge();
  if (changes.preferences && changes.preferences.oldValue?.refreshIntervalMinutes !== changes.preferences.newValue?.refreshIntervalMinutes) {
    await scheduleFeedRefresh();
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
  await browser.alarms.clear("rss-poll");
  await browser.alarms.create("rss-poll", { delayInMinutes: interval });
}

async function parseFeedResponse(xmlText, feedUrl) {
  if (typeof DOMParser !== "undefined") return parseFeedItems(xmlText, feedUrl);
  if (!browser.offscreen) throw new Error("Este navegador no permite analizar feeds desde el proceso de fondo.");
  await ensureOffscreenParser();
  const result = await browser.runtime.sendMessage({ type: "parse-rss-feed", xmlText, feedUrl });
  if (result?.error) throw new Error(result.error);
  return result?.items || [];
}

async function ensureOffscreenParser() {
  if (offscreenDocumentReady) return offscreenDocumentReady;
  offscreenDocumentReady = (async () => {
    const documentUrl = browser.runtime.getURL("offscreen-parser.html");
    const contexts = await browser.runtime.getContexts({
      contextTypes: ["OFFSCREEN_DOCUMENT"],
      documentUrls: [documentUrl]
    });
    if (contexts.length) return;
    await browser.offscreen.createDocument({
      url: "offscreen-parser.html",
      reasons: ["DOM_PARSER"],
      justification: "Analizar el XML de las fuentes RSS y extraer sus entradas y medios."
    });
  })();
  try {
    await offscreenDocumentReady;
  } catch (error) {
    offscreenDocumentReady = null;
    throw error;
  }
}

async function refreshAndSchedule() {
  try {
    await refreshFeeds();
  } catch (error) {
    console.error("No se pudieron actualizar las fuentes RSS.", error);
  } finally {
    await scheduleFeedRefresh();
  }
}

async function refreshFeeds() {
  const { feeds = [] } = await browser.storage.local.get("feeds");
  await browser.storage.local.remove("dismissedFeedErrors");
  browser.runtime.sendMessage({ type: "refreshing" }).catch(() => {});
  let newEntriesCount = 0;
  const { preferences = {} } = await browser.storage.local.get("preferences");
  const badgeTags = getBadgeTags(feeds, preferences);
  const updatedBadgeTags = new Set();
  for (const feed of feeds) {
    const wasInitialized = feed.initialized;
    try {
      const response = await fetch(feed.url, { credentials: "include", cache: "no-store" });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const items = await parseFeedResponse(await response.text(), feed.url);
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
  await browser.storage.local.set({ feeds, lastUpdated: Date.now(), lastRefreshNewCount: newEntriesCount });
  browser.runtime.sendMessage({ type: "updated" }).catch(() => {});
  notifyUpdatedCategories([...updatedBadgeTags]);
}

// En Android el contador del icono no se ve, así que las categorías marcadas para notificar avisan con una única notificación por actualización.
async function notifyUpdatedCategories(tags) {
  if (!tags.length || !browser.notifications) return;
  const { os } = await browser.runtime.getPlatformInfo();
  if (os !== "android") return;
  browser.notifications.create("rss-new-entries", {
    type: "basic",
    iconUrl: browser.runtime.getURL("icons/rss-128.png"),
    title: tags.length === 1 ? "Novedades en 1 categoría" : `Novedades en ${tags.length} categorías`,
    message: tags.join(", ")
  });
}

browser.notifications?.onClicked.addListener(async (notificationId) => {
  if (notificationId !== "rss-new-entries") return;
  browser.notifications.clear(notificationId);
  // Abre la lista de categorías y entradas, no la última entrada consultada.
  await browser.storage.local.remove("selectedEntry");
  browser.tabs.create({ url: browser.runtime.getURL("popup.html") + "?reader=1" });
});

function getBadgeTags(feeds, preferences) {
  return new Set(Array.isArray(preferences.badgeTags)
    ? preferences.badgeTags
    : feeds.filter((feed) => feed.notify).flatMap((feed) => feed.tags?.length ? feed.tags : ["General"]));
}

async function updateUnreadBadge() {
  const { feeds = [], preferences = {} } = await browser.storage.local.get(["feeds", "preferences"]);
  const badgeTags = getBadgeTags(feeds, preferences);
  const unreadCount = feeds
    .filter((feed) => (feed.tags || []).some((tag) => badgeTags.has(tag)))
    .reduce((total, feed) => total + (feed.items || []).filter((item) => item.unread).length, 0);
  await extensionAction.setBadgeText({ text: unreadCount ? String(unreadCount) : "" });
  if (unreadCount) await extensionAction.setBadgeBackgroundColor({ color: "#2673c9" });
}
