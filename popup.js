const $ = (id) => document.getElementById(id);
let feeds = [];
let preferences = { view: "tabs", size: "updates" };
let activeFeed = "";
let currentManagerPage = "source-list";
let selectedEntryId = "";
let contextFeedId = "";

function showFeedContextMenu(event, feed) {
  event.preventDefault();
  const menu = $("feed-context-menu");
  contextFeedId = feed.id;
  menu.hidden = false;
  const rect = menu.getBoundingClientRect();
  menu.style.left = `${Math.max(8, Math.min(event.clientX, innerWidth - rect.width - 8))}px`;
  menu.style.top = `${Math.max(8, Math.min(event.clientY, innerHeight - rect.height - 8))}px`;
}

function closeFeedContextMenu() {
  $("feed-context-menu").hidden = true;
  contextFeedId = "";
}

function showManagerPage(page) {
  currentManagerPage = page;
  document.querySelectorAll(".manager-page").forEach((section) => { section.hidden = true; });
  const pages = { "source-list": "source-list-page", "source-form": "source-form-page" };
  $(pages[page] || pages["source-list"]).hidden = false;
  $("app-title").textContent = page === "source-form"
    ? ($("feed-id").value ? "Editar fuente" : "Añadir fuente")
    : "General";
  $("panel-back").hidden = false;
  $("reader-actions").hidden = true;
}

function updateLayoutPreferenceLabel() {
  $("layout-order-label").textContent = preferences.view === "tabs" ? "Orden de las pestañas" : "Tamaño de las etiquetas";
}

function getFeedWeight(feed) {
  if (preferences.size === "visits") return feed.visits || 0;
  return (feed.items || []).filter((item) => item.unread).length;
}

async function load() {
  const state = await browser.storage.local.get(["feeds", "preferences", "feedDraft"]);
  feeds = state.feeds || [];
  preferences = { ...preferences, ...(state.preferences || {}) };
  $("view-mode").value = preferences.view;
  $("cloud-size").value = preferences.size;
  updateLayoutPreferenceLabel();
  if (state.feedDraft) {
    $("feed-id").value = state.feedDraft.id || "";
    $("feed-title").value = state.feedDraft.title || "";
    $("feed-url").value = state.feedDraft.url || "";
    $("feed-notify").checked = Boolean(state.feedDraft.notify);
    if (state.feedDraft.managerVisible !== false) {
      $("reader").hidden = true;
      $("manager").hidden = false;
      showManagerPage(state.feedDraft.page || "source-form");
      requestAnimationFrame(() => { $("manager").scrollTop = state.feedDraft.scrollTop || 0; });
      renderFeedList();
    }
  }
  render();
}

function render() {
  const nav = $("feed-nav");
  nav.replaceChildren();
  const entries = $("entries");
  entries.replaceChildren();
  const mode = preferences.view;
  nav.hidden = mode === "cloud";
  nav.className = "";
  if (!feeds.length) {
    closeFeedContextMenu();
    $("entry-detail").hidden = true;
    entries.hidden = false;
    entries.textContent = "Añade una fuente desde ⚙ para empezar.";
    return;
  }
  if (!feeds.some((feed) => feed.id === activeFeed)) activeFeed = feeds[0].id;
  if (mode === "cloud") {
    nav.className = "cloud";
    const values = feeds.map(getFeedWeight);
    const max = Math.max(1, ...values);
    feeds.forEach((feed, index) => {
      const pill = document.createElement("button");
      pill.className = `pill size-${Math.min(3, 1 + Math.floor((values[index] / max) * 2))}`;
      const unread = (feed.items || []).filter((item) => item.unread).length;
      pill.textContent = `${feed.title}${feed.notify && unread ? ` (${unread})` : ""}`;
      pill.onclick = () => { activeFeed = feed.id; selectedEntryId = ""; feed.visits = (feed.visits || 0) + 1; save(); render(); };
      pill.addEventListener("contextmenu", (event) => showFeedContextMenu(event, feed));
      nav.append(pill);
    });
  } else {
    const orderedFeeds = [...feeds].sort((a, b) => getFeedWeight(b) - getFeedWeight(a));
    orderedFeeds.forEach((feed) => {
      const tab = document.createElement("button");
      tab.textContent = feed.title;
      tab.className = feed.id === activeFeed ? "active" : "";
      tab.onclick = () => { activeFeed = feed.id; selectedEntryId = ""; feed.visits = (feed.visits || 0) + 1; save(); render(); };
      tab.addEventListener("contextmenu", (event) => showFeedContextMenu(event, feed));
      nav.append(tab);
    });
  }
  renderEntries();
}

function renderEntries() {
  const feed = feeds.find((item) => item.id === activeFeed);
  const box = $("entries");
  const detail = $("entry-detail");
  box.replaceChildren();
  detail.hidden = true;
  box.hidden = false;
  if (!feed) return;
  const selected = (feed.items || []).find((item) => item.id === selectedEntryId);
  if (selected) {
    box.hidden = true;
    detail.hidden = false;
    $("detail-title").textContent = selected.title;
    const description = selected.description || "Esta entrada no tiene descripción.";
    $("detail-description").textContent = new DOMParser().parseFromString(description, "text/html").body.textContent.trim() || "Esta entrada no tiene descripción.";
    $("detail-link").href = selected.url;
    return;
  }
  selectedEntryId = "";
  if (feed.error) { const error = document.createElement("p"); error.className = "hint"; error.textContent = `No se pudo actualizar: ${feed.error}`; box.append(error); }
  for (const item of feed.items || []) {
    const entry = document.createElement("button");
    entry.type = "button";
    entry.className = `entry${item.unread ? " unread" : ""}`;
    entry.addEventListener("click", () => {
      selectedEntryId = item.id;
      item.unread = false;
      save(); render();
    });
    const title = document.createElement("span"); title.textContent = item.title; entry.append(title);
    if (item.date) { const date = document.createElement("span"); date.className = "date"; date.textContent = item.date; entry.append(date); }
    box.append(entry);
  }
  if (!(feed.items || []).length && !feed.error) box.textContent = "Sin entradas. Pulsa ↻ para actualizar.";
}

async function save() { await browser.storage.local.set({ feeds, preferences }); }

async function validateFeed(url) {
  // El permiso global HTTP(S) se solicita al instalar para evitar avisos por dominio y mantener el alta en el popup.
  let response;
  try {
    response = await fetch(url, { credentials: "include", cache: "no-store" });
  } catch {
    throw new Error("No se pudo acceder al feed. Comprueba la URL, la conexión o la autenticación.");
  }
  if (!response.ok) throw new Error(`El servidor respondió con HTTP ${response.status}.`);
  const xml = new DOMParser().parseFromString(await response.text(), "text/xml");
  if (xml.querySelector("parsererror")) throw new Error("La respuesta no contiene XML válido.");
  const root = xml.documentElement?.localName?.toLowerCase();
  if (root === "html") throw new Error("El servidor devolvió una página HTML. Inicia sesión o comprueba la URL del feed.");
  if (!["rss", "feed", "rdf"].includes(root)) throw new Error("La respuesta no parece un feed RSS o Atom.");
  return [...xml.querySelectorAll("item, entry")].map((node) => {
    const text = (selector) => node.querySelector(selector)?.textContent?.trim() || "";
    const link = node.querySelector("link[rel='alternate']")?.getAttribute("href") || node.querySelector("link")?.getAttribute("href") || text("link");
    const id = text("guid") || text("id") || link;
    try {
      if (text("title") && id && ["http:", "https:"].includes(new URL(link).protocol)) {
        return { id, title: text("title"), url: link, date: text("pubDate") || text("published") || text("updated"), description: node.getElementsByTagNameNS("*", "encoded")[0]?.textContent?.trim() || text("description") || text("summary") || text("content"), unread: true };
      }
    } catch {}
    return null;
  }).filter(Boolean).slice(0, 150);
}

$("settings").onclick = () => {
  $("reader").hidden = true; $("manager").hidden = false; showManagerPage("source-list"); renderFeedList();
  persistFeedDraft({ managerVisible: true, page: "source-list" });
};
$("panel-back").onclick = () => {
  if (currentManagerPage === "source-form") {
    showManagerPage("source-list");
    renderFeedList();
    persistFeedDraft({ managerVisible: true, page: "source-list" });
    return;
  }
  $("manager").hidden = true; $("reader").hidden = false; render();
  $("app-title").textContent = "RSS";
  $("panel-back").hidden = true;
  $("reader-actions").hidden = false;
  persistFeedDraft({ managerVisible: false, page: "source-list" });
};
$("add-feed").onclick = () => {
  $("feed-form").reset(); $("feed-id").value = "";
  showManagerPage("source-form"); persistFeedDraft({ managerVisible: true, page: "source-form" });
};
$("refresh").onclick = async () => { $("refresh").disabled = true; await browser.runtime.sendMessage({ type: "refresh" }); await load(); $("refresh").disabled = false; };
$("detail-back").onclick = () => { selectedEntryId = ""; render(); };
$("mark-feed-read").onclick = async () => {
  const feed = feeds.find((item) => item.id === contextFeedId);
  if (!feed) return;
  feed.items = (feed.items || []).map((item) => ({ ...item, unread: false }));
  closeFeedContextMenu();
  await save();
  render();
};
document.addEventListener("pointerdown", (event) => {
  if (!$("feed-context-menu").hidden && !$("feed-context-menu").contains(event.target)) closeFeedContextMenu();
});
document.addEventListener("keydown", (event) => { if (event.key === "Escape") closeFeedContextMenu(); });
$("feed-form").onsubmit = async (event) => {
  event.preventDefault();
  const submit = event.submitter || event.target.querySelector("button[type='submit']");
  const errorBox = $("feed-error");
  const statusBox = $("feed-status");
  errorBox.hidden = true;
  statusBox.hidden = true;
  const url = $("feed-url").value.trim();
  submit.disabled = true;
  try {
    const parsed = new URL(url);
    if (!["http:", "https:"].includes(parsed.protocol) || parsed.username || parsed.password) throw new Error("Usa una URL HTTP(S) sin credenciales incrustadas.");
    statusBox.textContent = "Comprobando la URL del feed…";
    statusBox.hidden = false;
    const checkedItems = await validateFeed(url);
    const id = $("feed-id").value || crypto.randomUUID();
    const previous = feeds.find((feed) => feed.id === id);
    const sameUrl = previous?.url === url;
    const feed = {
      id, title: $("feed-title").value.trim(), url, notify: $("feed-notify").checked,
      items: sameUrl ? previous.items : checkedItems,
      visits: previous?.visits || 0,
      initialized: sameUrl ? previous.initialized : true,
      error: ""
    };
    feeds = previous ? feeds.map((item) => item.id === id ? feed : item) : [...feeds, feed];
    activeFeed = id;
    await save();
    await browser.storage.local.remove("feedDraft");
    event.target.reset(); $("feed-id").value = "";
    $("manager").hidden = true;
    $("reader").hidden = false;
    $("app-title").textContent = "RSS";
    $("panel-back").hidden = true;
    $("reader-actions").hidden = false;
    render();
  } catch (error) {
    statusBox.hidden = true;
    errorBox.textContent = error.message || "No se pudo validar el feed.";
    errorBox.hidden = false;
  } finally {
    submit.disabled = false;
  }
};
const persistFeedDraft = (extra = {}) => browser.storage.local.set({ feedDraft: {
  id: $("feed-id").value,
  title: $("feed-title").value,
  url: $("feed-url").value,
  notify: $("feed-notify").checked,
  scrollTop: $("manager").scrollTop,
  page: currentManagerPage,
  ...extra
} });
["feed-title", "feed-url", "feed-notify"].forEach((id) => {
  $(id).addEventListener("input", persistFeedDraft);
  $(id).addEventListener("change", persistFeedDraft);
});
$("feed-url").addEventListener("input", () => { $("feed-error").hidden = true; });
$("manager").addEventListener("scroll", () => persistFeedDraft());
$("login").onclick = () => {
  const url = $("feed-url").value.trim();
  if (!url) return alert("Escribe primero la URL del feed.");
  browser.tabs.create({ url });
};
$("view-mode").onchange = async () => { preferences.view = $("view-mode").value; updateLayoutPreferenceLabel(); await save(); render(); };
$("cloud-size").onchange = async () => { preferences.size = $("cloud-size").value; await save(); render(); };

function renderFeedList() {
  const list = $("feed-list"); list.replaceChildren();
  for (const feed of feeds) {
    const row = document.createElement("li"); row.className = "feed-row";
    const name = document.createElement("span"); name.className = "feed-name"; name.textContent = feed.title; row.append(name);
    const edit = document.createElement("button"); edit.textContent = "Editar"; edit.onclick = () => {
      $("feed-id").value = feed.id; $("feed-title").value = feed.title; $("feed-url").value = feed.url; $("feed-notify").checked = feed.notify;
      showManagerPage("source-form"); persistFeedDraft({ managerVisible: true, page: "source-form" });
      window.scrollTo(0, 0);
    }; row.append(edit);
    const remove = document.createElement("button"); remove.textContent = "Borrar"; remove.onclick = async () => {
      feeds = feeds.filter((item) => item.id !== feed.id); await save(); renderFeedList(); render();
    }; row.append(remove); list.append(row);
  }
}

function download(name, content, type) {
  const link = document.createElement("a"); link.href = URL.createObjectURL(new Blob([content], { type })); link.download = name; link.click(); URL.revokeObjectURL(link.href);
}
$("export-json").onclick = () => download("feeds.json", JSON.stringify({ version: 1, feeds, preferences }, null, 2), "application/json");
$("export-csv").onclick = () => {
  const csv = ["title,url,notify", ...feeds.map((feed) => [feed.title, feed.url, String(feed.notify)].map((value) => `"${String(value).replaceAll('"', '""')}"`).join(","))].join("\r\n");
  download("feeds.csv", csv, "text/csv");
};
$("import-file").onchange = async (event) => {
  const file = event.target.files[0]; if (!file) return;
  let incoming;
  if (file.name.toLowerCase().endsWith(".json")) {
    const data = JSON.parse(await file.text()); incoming = Array.isArray(data) ? data : data.feeds;
  } else {
    const rows = (await file.text()).split(/\r?\n/).filter(Boolean).slice(1);
    incoming = rows.map((row) => { const values = []; let value = "", quoted = false; for (let i = 0; i < row.length; i++) { const char = row[i]; if (char === '"' && row[i + 1] === '"' && quoted) { value += '"'; i++; } else if (char === '"') quoted = !quoted; else if (char === "," && !quoted) { values.push(value); value = ""; } else value += char; } values.push(value); return { title: values[0], url: values[1], notify: values[2] === "true" }; });
  }
  const normalized = (incoming || []).filter((feed) => feed.title && feed.url).map((feed) => ({ id: crypto.randomUUID(), title: feed.title, url: feed.url, notify: Boolean(feed.notify), items: [], visits: 0, initialized: false }));
  feeds = [...feeds, ...normalized]; await save(); renderFeedList(); event.target.value = "";
  await browser.runtime.sendMessage({ type: "refresh" });
};

browser.runtime.onMessage.addListener((message) => { if (message.type === "updated") load(); });
load();
