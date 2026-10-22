// Dependencias, estado y servicio.
if (typeof importScripts === "function") importScripts("../services/feedsmith-bundle.js", "../services/feed-parser.js", "../services/rss-refresh-service.js");

const DEFAULT_REFRESH_INTERVAL_MINUTES = 60;
const extensionAction = browser.action || browser.browserAction;
const extensionMenus = browser.menus || browser.contextMenus;
let offscreenDocumentReady = null;
let activeRefreshCount = 0;
const refreshService = RSSRefreshService.create({
  getFeedsAndPreferences: () => browser.storage.local.get(["feeds", "preferences"]),
  clearDismissedErrors: () => browser.storage.local.remove("dismissedFeedErrors"),
  fetchFeedItems: async (feed) => {
    const response = await fetch(feed.url, { credentials: "include", cache: "no-store" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return parseFeedResponse(await response.text(), feed.url);
  },
  saveRefreshResult: (result) => browser.storage.local.set(result),
  notifyRefreshing: () => browser.runtime.sendMessage({ type: "refreshing" }).catch(() => {}),
  notifyUpdated: () => browser.runtime.sendMessage({ type: "updated" }).catch(() => {}),
  notifyUpdatedCategories
});

// Eventos del navegador.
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
  if (message.type === "refresh-status") return { refreshing: activeRefreshCount > 0 };
});

// Programación y actualización de fuentes.
async function scheduleFeedRefresh() {
  const { preferences = {} } = await browser.storage.local.get("preferences");
  const interval = Number.isSafeInteger(preferences.refreshIntervalMinutes) && preferences.refreshIntervalMinutes >= 1
    ? preferences.refreshIntervalMinutes
    : DEFAULT_REFRESH_INTERVAL_MINUTES;
  await browser.alarms.clear("rss-poll");
  // Las alarmas son de una sola ejecución: cada refresco programa la siguiente aunque falle.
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
    const documentUrl = browser.runtime.getURL("src/background/offscreen-parser.html");
    const contexts = await browser.runtime.getContexts({
      contextTypes: ["OFFSCREEN_DOCUMENT"],
      documentUrls: [documentUrl]
    });
    if (contexts.length) return;
    await browser.offscreen.createDocument({
      url: "src/background/offscreen-parser.html",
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
  activeRefreshCount++;
  try {
    return await refreshService.refresh();
  } finally {
    activeRefreshCount--;
    if (!activeRefreshCount) browser.runtime.sendMessage({ type: "refresh-finished" }).catch(() => {});
  }
}

// Notificaciones e insignia.
// En Android el contador del icono no se ve, así que las categorías marcadas para notificar avisan con una única notificación por actualización.
async function notifyUpdatedCategories(tags) {
  if (!tags.length || !browser.notifications) return;
  const { os } = await browser.runtime.getPlatformInfo();
  if (os !== "android") return;
  browser.notifications.create("rss-new-entries", {
    type: "basic",
    iconUrl: browser.runtime.getURL("src/assets/icons/rss-128.png"),
    title: tags.length === 1 ? "Novedades en 1 categoría" : `Novedades en ${tags.length} categorías`,
    message: tags.join(", ")
  });
}

browser.notifications?.onClicked.addListener(async (notificationId) => {
  if (notificationId !== "rss-new-entries") return;
  browser.notifications.clear(notificationId);
  // Abre la lista de categorías y entradas, no la última entrada consultada.
  await browser.storage.local.remove("selectedEntry");
  browser.tabs.create({ url: browser.runtime.getURL("src/popup.html") + "?reader=1" });
});

async function updateUnreadBadge() {
  const { feeds = [], preferences = {} } = await browser.storage.local.get(["feeds", "preferences"]);
  const badgeTags = RSSRefreshService.getBadgeTags(feeds, preferences);
  const unreadCount = feeds
    .filter((feed) => (feed.tags || []).some((tag) => badgeTags.has(tag)))
    .reduce((total, feed) => total + (feed.items || []).filter((item) => item.unread).length, 0);
  await extensionAction.setBadgeText({ text: unreadCount ? String(unreadCount) : "" });
  if (unreadCount) await extensionAction.setBadgeBackgroundColor({ color: "#2673c9" });
}
