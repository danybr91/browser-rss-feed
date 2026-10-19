const POLL_MINUTES = 15;

browser.runtime.onInstalled.addListener(() => browser.alarms.create("rss-poll", { periodInMinutes: POLL_MINUTES }));
browser.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === "rss-poll") refreshFeeds();
});
browser.runtime.onStartup.addListener(() => {
  browser.alarms.create("rss-poll", { periodInMinutes: POLL_MINUTES });
  refreshFeeds();
});

browser.runtime.onMessage.addListener((message) => {
  if (message.type === "refresh") return refreshFeeds();
});

async function refreshFeeds() {
  const { feeds = [] } = await browser.storage.local.get("feeds");
  for (const feed of feeds) {
    try {
      const response = await fetch(feed.url, { credentials: "include", cache: "no-store" });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const xml = new DOMParser().parseFromString(await response.text(), "text/xml");
      if (xml.querySelector("parsererror")) throw new Error("RSS/XML no válido");
      if (xml.documentElement?.localName?.toLowerCase() === "html") throw new Error("El servidor devolvió una página HTML; inicia sesión y comprueba la URL RSS.");
      const items = [...xml.querySelectorAll("item, entry")].map((item) => parseItem(item)).filter((item) => {
        try { return item.title && ["http:", "https:"].includes(new URL(item.url).protocol); } catch { return false; }
      });
      const old = feed.items || [];
      const firstFetch = !feed.initialized;
      const known = new Set(old.map((item) => item.id));
      const added = items.filter((item) => !known.has(item.id)).map((item) => ({ ...item, unread: true }));
      feed.items = [...added, ...old].slice(0, 150);
      feed.initialized = true;
      feed.error = "";
      if (!firstFetch && added.length && feed.notify) {
        browser.notifications.create(`feed-${feed.id}`, {
          type: "basic", iconUrl: "icons/rss.svg", title: feed.title,
          message: `${added.length} entrada${added.length === 1 ? " nueva" : "s nuevas"}`
        });
      }
    } catch (error) {
      feed.error = error.message;
    }
  }
  await browser.storage.local.set({ feeds });
  browser.runtime.sendMessage({ type: "updated" }).catch(() => {});
}

function parseItem(node) {
  const text = (selector) => node.querySelector(selector)?.textContent?.trim() || "";
  const link = node.querySelector("link[rel='alternate']")?.getAttribute("href") ||
    node.querySelector("link")?.getAttribute("href") || text("link");
  const id = text("guid") || text("id") || link;
  const description = node.getElementsByTagNameNS("*", "encoded")[0]?.textContent?.trim() ||
    text("description") || text("summary") || text("content");
  return { id, title: text("title") || "Sin título", url: link, date: text("pubDate") || text("published") || text("updated"), description };
}
