//#region Lectura de nodos RSS y Atom
function parseFeedItem(node, fallbackTitle = "", baseUrl = "") {
  const children = Array.from(node.children);
  const child = (localName) => children.find((element) => element.localName === localName);
  const text = (localName) => child(localName)?.textContent?.trim() || "";
  const links = children.filter((element) => element.localName === "link");
  const alternateLink = links.find((element) => element.getAttribute("rel") === "alternate") || links[0];
  const link = alternateLink?.getAttribute("href") || alternateLink?.textContent?.trim() || text("link");
  const id = text("guid") || text("id") || link;
  const description = node.getElementsByTagNameNS("*", "encoded")[0]?.textContent?.trim() ||
    text("description") || text("summary") || text("content");
  const categories = [...new Set(children
    .filter((element) => ["category", "subject"].includes(element.localName) && element.namespaceURI !== "http://search.yahoo.com/mrss/")
    .map((element) => (element.getAttribute("label") || element.getAttribute("term") || element.textContent || "").trim())
    .filter(Boolean))];
  const media = [];
  const addMedia = (rawUrl, type = "", medium = "", forcedKind = "") => {
    // Limita el número y tamaño de recursos externos guardados por entrada.
    if (!rawUrl || media.length >= 8) return;
    let url;
    try {
      url = new URL(rawUrl, baseUrl || undefined);
    } catch {
      return;
    }
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.href.length > 2048) return;
    const mime = (typeof type === "string" ? type : "").split(";")[0].trim().toLowerCase();
    const mediaKind = typeof medium === "string" ? medium.toLowerCase() : "";
    let kind = forcedKind;
    if (!kind && mime.startsWith("image/") && mime !== "image/svg+xml") kind = "image";
    if (!kind && mime.startsWith("video/")) kind = "video";
    if (!kind && mediaKind === "image") kind = "image";
    if (!kind && mediaKind === "video") kind = "video";
    if (!kind) {
      const path = url.pathname.toLowerCase();
      if (/\.(avif|bmp|gif|jpe?g|png|webp)$/.test(path)) kind = "image";
      if (/\.(mp4|m4v|ogv|webm)$/.test(path)) kind = "video";
    }
    // No se admiten SVG como imagen: pueden incluir contenido activo al mostrarse.
    if (!kind || (kind === "image" && (mime === "image/svg+xml" || /\.svgz?$/i.test(url.pathname))) || media.some((item) => item.url === url.href)) return;
    media.push({ url: url.href, kind, type: mime });
  };

  for (const enclosure of node.getElementsByTagNameNS("*", "enclosure")) {
    addMedia(enclosure.getAttribute("url"), enclosure.getAttribute("type"));
  }
  for (const linkNode of links.filter((element) => element.getAttribute("rel") === "enclosure")) {
    addMedia(linkNode.getAttribute("href"), linkNode.getAttribute("type"));
  }
  for (const content of node.getElementsByTagNameNS("*", "content")) {
    addMedia(content.getAttribute("url") || content.getAttribute("src"), content.getAttribute("type"), content.getAttribute("medium"));
  }
  for (const thumbnail of node.getElementsByTagNameNS("*", "thumbnail")) {
    addMedia(thumbnail.getAttribute("url") || thumbnail.getAttribute("src"), thumbnail.getAttribute("type"), "image");
  }
  const embeddedMedia = new DOMParser().parseFromString(description, "text/html");
  for (const element of embeddedMedia.querySelectorAll("img[src], video[src], video source[src]")) {
    const isImage = element.localName === "img";
    addMedia(element.getAttribute("src"), element.getAttribute("type"), "", isImage ? "image" : "video");
  }
  return {
    id,
    title: text("title") || fallbackTitle,
    url: link,
    date: text("pubDate") || text("published") || text("updated") ||
      node.getElementsByTagNameNS("*", "date")[0]?.textContent?.trim() || "",
    description,
    categories,
    media
  };
}

function isHttpUrl(value) {
  try {
    return ["http:", "https:"].includes(new URL(value).protocol);
  } catch {
    return false;
  }
}
//#endregion

//#region Normalización de enlaces y multimedia
function feedValues(value) {
  return value == null ? [] : Array.isArray(value) ? value : [value];
}

function feedText(value) {
  if (typeof value === "string" || typeof value === "number") return String(value).trim();
  if (value && typeof value === "object") {
    return String(value.value ?? value.encoded ?? value.name ?? value.term ?? "").trim();
  }
  return "";
}

function feedItemUrl(value, feedUrl) {
  if (typeof value !== "string" || !value) return "";
  try {
    const url = new URL(value, feedUrl);
    return ["http:", "https:"].includes(url.protocol) && !url.username && !url.password && url.href.length <= 2048
      ? url.href
      : "";
  } catch {
    return "";
  }
}

function feedItemLink(item) {
  const links = feedValues(item.links);
  const alternate = links.find((link) => link.rel === "alternate") || links[0];
  return item.link || alternate?.href || "";
}

function feedItemMedia(item, feedUrl, description) {
  const candidates = [
    ...feedValues(item.enclosures),
    ...feedValues(item.media?.contents),
    ...feedValues(item.media?.thumbnails).map((media) => ({ ...media, medium: "image" }))
  ];
  const media = [];
  for (const candidate of candidates) {
    if (media.length >= 8) break;
    const url = feedItemUrl(candidate.url, feedUrl);
    if (!url || media.some((entry) => entry.url === url)) continue;
    const type = String(candidate.type || "").split(";")[0].trim().toLowerCase();
    const path = new URL(url).pathname.toLowerCase();
    const kind = type.startsWith("image/") && type !== "image/svg+xml" || candidate.medium === "image" || /\.(avif|bmp|gif|jpe?g|png|webp)$/.test(path)
      ? "image"
      : type.startsWith("video/") || candidate.medium === "video" || /\.(mp4|m4v|ogv|webm)$/.test(path)
        ? "video"
        : "";
    if (kind && !(kind === "image" && /\.svgz?$/i.test(path))) media.push({ url, kind, type });
  }
  if (typeof DOMParser !== "undefined") {
    const embeddedMedia = new DOMParser().parseFromString(description, "text/html");
    for (const element of embeddedMedia.querySelectorAll("img[src], video[src], video source[src]")) {
      if (media.length >= 8) break;
      const url = feedItemUrl(element.getAttribute("src"), feedUrl);
      const kind = element.localName === "img" ? "image" : "video";
      const path = url ? new URL(url).pathname.toLowerCase() : "";
      if (url && !(kind === "image" && /\.svgz?$/i.test(path)) && !media.some((item) => item.url === url)) {
        media.push({ url, kind, type: element.getAttribute("type") || "" });
      }
    }
  }
  return media;
}
//#endregion

//#region Normalización de entradas y análisis del feed
function normalizeFeedItem(item, feedUrl, fallbackTitle) {
  const url = feedItemUrl(feedItemLink(item), feedUrl);
  const categories = [...new Set([
    ...feedValues(item.categories),
    ...feedValues(item.category),
    ...feedValues(item.subject)
  ].map(feedText).filter(Boolean))];
  const description = [
    item["content:encoded"], item.content?.encoded, item.content?.value,
    item.content, item.description, item.summary
  ].map(feedText).find(Boolean) || "";
  return {
    id: feedText(item.guid) || feedText(item.id) || url,
    title: feedText(item.title) || fallbackTitle,
    url,
    date: feedText(item.pubDate || item.published || item.updated || item.date),
    description,
    categories,
    media: feedItemMedia(item, feedUrl, description)
  };
}

function parseFeedItems(xmlText, feedUrl, fallbackTitle = "Sin título") {
  const source = xmlText.replace(/^\uFEFF/, "");
  let feed;
  try {
    ({ feed } = RSSFeedParser(source));
  } catch {
    if (/<!doctype\s+html\b|<html\b/i.test(source.slice(0, 4096))) {
      throw new Error("El servidor devolvió una página HTML; inicia sesión y comprueba la URL RSS.");
    }
    throw new Error("RSS/XML no válido");
  }
  return (feed.items || feed.entries || [])
    .map((item) => normalizeFeedItem(item, feedUrl, fallbackTitle))
    .filter((item) => item.title && isHttpUrl(item.url));
}
//#endregion
