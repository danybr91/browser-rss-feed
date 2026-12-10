/*
 * Proceso de fondo: conecta los eventos y las API del navegador con los servicios.
 * La lógica de actualización vive en rss-refresh-service.ts.
 */
import { parseFeedItems } from "../services/feed-parser";
import { dataRepository } from "../services/data-repository";
import { RSSRefreshService } from "../services/rss-refresh-service";
import { i18n } from "../services/localization";
import { computeSimilarGroups, getFeedEntries } from "../services/similar-groups-cache";
import { DEFAULT_SIMILARITY_LEVEL } from "../models/similarity-level";

// Firefox mantiene DOMParser en su contexto de fondo; el service worker de Chrome usa Offscreen.
declare const __FIREFOX_BUILD__: boolean;

const extensionAction = browser.action || browser.browserAction;
const extensionMenus = browser.menus || browser.contextMenus;
let offscreenDocumentReady = null;
let contextFeedSetup: Promise<void> | null = null;
const refreshService = RSSRefreshService.create({
  getFeedsAndPreferences: () => dataRepository.read(["feeds", "preferences"]),
  clearDismissedErrors: () => dataRepository.delete("dismissedFeedErrors"),
  fetchFeedItems: async (feed) => {
    const response = await fetch(feed.url, { credentials: "include", cache: "no-store" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return parseFeedResponse(await response.text(), feed.url);
  },
  // Se guarda junto con la agrupación de similares para que el lector no tenga que calcularla al abrirse.
  saveRefreshResult: async (result) => {
    const { preferences = {} } = await dataRepository.read("preferences");
    if (preferences.groupSimilarEntries === false) return dataRepository.write(result);
    const similarGroupsCache = computeSimilarGroups(getFeedEntries(result.feeds), preferences.similarityLevel || DEFAULT_SIMILARITY_LEVEL, preferences.similarityThresholdPercent, Array.isArray(preferences.similarityExcludedWords) ? preferences.similarityExcludedWords.filter((word) => typeof word === "string") : []);
    return dataRepository.write({ ...result, similarGroupsCache });
  },
  notifyRefreshing: () => browser.runtime.sendMessage({ type: "refreshing" }).catch(() => {}),
  notifyUpdated: () => browser.runtime.sendMessage({ type: "updated" }).catch(() => {}),
  notifyUpdatedCategories,
  notifyRefreshFinished: () => browser.runtime.sendMessage({ type: "refresh-finished" }).catch(() => {}),
  scheduleNextRefresh: scheduleFeedRefresh,
  reportRefreshError: (error) => console.error("No se pudieron actualizar las fuentes RSS.", error)
});

// Eventos del navegador.
// Firefox Android no tiene menús contextuales para extensiones. Crear el menú
// al instalar evita duplicados cada vez que Chrome reactiva el service worker.
browser.runtime.onInstalled.addListener(async () => {
  if (!extensionMenus) return;
  await extensionMenus.removeAll();
  extensionMenus.create({
    id: "rss-add-link-source",
    title: i18n("addLinkContextMenu", "Añadir enlace como fuente RSS"),
    contexts: ["link"]
  });
});

extensionMenus?.onClicked.addListener(async (info) => {
  if (info.menuItemId !== "rss-add-link-source" || typeof info.linkUrl !== "string") return;
  try {
    const url = new URL(info.linkUrl);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || info.linkUrl.length > 2048) return;
    const setup = dataRepository.write({ pendingFeedLink: { url: url.href, title: (info.linkText || "").trim().slice(0, 200) } });
    contextFeedSetup = setup;
    try {
      const popup = extensionAction.openPopup();
      const results = await Promise.allSettled([setup, popup]);
      if (results[0].status === "rejected") throw results[0].reason;
      if (results[1].status === "rejected") throw results[1].reason;
    } finally {
      if (contextFeedSetup === setup) contextFeedSetup = null;
    }
  } catch (error) {
    await dataRepository.delete("pendingFeedLink").catch(() => {});
    console.error("No se pudo abrir el formulario para añadir el enlace RSS.", error);
  }
});

browser.runtime.onInstalled.addListener(async () => {
  await refreshService.refreshAndSchedule();
});
browser.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === "rss-poll") await refreshService.refreshAndSchedule();
});
browser.runtime.onStartup.addListener(async () => {
  await refreshService.refreshAndSchedule();
});

browser.storage.onChanged.addListener(async (changes, areaName) => {
  if (areaName === "local") {
    if (changes.feeds) updateUnreadBadge();
    return;
  }
  if (areaName !== "sync" || !changes.preferences) return;
  updateUnreadBadge();
  if (changes.preferences.oldValue?.refreshIntervalMinutes !== changes.preferences.newValue?.refreshIntervalMinutes) {
    await scheduleFeedRefresh();
  }
});

updateUnreadBadge();

browser.runtime.onMessage.addListener((message) => {
  if (message.type === "refresh") return refreshService.refresh();
  if (message.type === "wait-context-feed-setup") {
    return contextFeedSetup?.then(() => true, () => false) || Promise.resolve(true);
  }
  // Firefox solo envía la respuesta si el listener devuelve una promesa; un objeto normal llega como undefined.
  if (message.type === "refresh-status") return Promise.resolve({ refreshing: refreshService.isRefreshing() });
});

// Programación y actualización de fuentes.
async function scheduleFeedRefresh() {
  const { preferences = {} } = await dataRepository.read("preferences");
  const interval = RSSRefreshService.getRefreshIntervalMinutes(preferences);
  await browser.alarms.clear("rss-poll");
  // Las alarmas son de una sola ejecución: cada refresco programa la siguiente aunque falle.
  await browser.alarms.create("rss-poll", { delayInMinutes: interval });
}

async function parseFeedResponse(xmlText, feedUrl) {
  if (typeof DOMParser !== "undefined") return parseFeedItems(xmlText, feedUrl);
  if (!__FIREFOX_BUILD__) {
    await ensureOffscreenParser();
    const result = await browser.runtime.sendMessage({ type: "parse-rss-feed", xmlText, feedUrl });
    if (result?.error) throw new Error(result.error);
    return result?.items || [];
  }
  throw new Error(i18n("noOffscreenSupport", "Este navegador no permite analizar feeds desde el proceso de fondo."));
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

// Notificaciones e insignia.
// En Android el contador del icono no se ve, así que las categorías marcadas para notificar avisan con una única notificación por actualización.
async function notifyUpdatedCategories(tags) {
  if (!tags.length || !browser.notifications) return;
  const { os } = await browser.runtime.getPlatformInfo();
  if (os !== "android") return;
  browser.notifications.create("rss-new-entries", {
    type: "basic",
    iconUrl: browser.runtime.getURL("src/assets/icons/rss-128.png"),
    title: tags.length === 1 ? i18n("newInOneCategory", "Novedades en 1 categoría") : i18n("newInCategories", "Novedades en {0} categorías", String(tags.length)),
    message: tags.join(", ")
  });
}

browser.notifications?.onClicked.addListener(async (notificationId) => {
  if (notificationId !== "rss-new-entries") return;
  browser.notifications.clear(notificationId);
  // Abre la lista de categorías y entradas, no la última entrada consultada.
  await dataRepository.delete("selectedEntry");
  browser.tabs.create({ url: browser.runtime.getURL("src/main.html") + "?reader=1" });
});

async function updateUnreadBadge() {
  const { feeds = [], preferences = {} } = await dataRepository.read(["feeds", "preferences"]);
  const unreadCount = RSSRefreshService.getUnreadCount(feeds, preferences);
  await extensionAction.setBadgeText({ text: unreadCount ? String(unreadCount) : "" });
  if (unreadCount) await extensionAction.setBadgeBackgroundColor({ color: "#2673c9" });
}
