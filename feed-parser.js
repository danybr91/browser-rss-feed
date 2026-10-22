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

function parseFeedItems(xmlText, feedUrl) {
  const xml = new DOMParser().parseFromString(xmlText, "text/xml");
  if (xml.getElementsByTagName("parsererror").length || xml.getElementsByTagNameNS("*", "parsererror").length) {
    throw new Error("RSS/XML no válido");
  }
  if (xml.documentElement?.localName?.toLowerCase() === "html") {
    throw new Error("El servidor devolvió una página HTML; inicia sesión y comprueba la URL RSS.");
  }
  return Array.from(xml.getElementsByTagName("*"))
    .filter((element) => element.localName === "item" || element.localName === "entry")
    .map((item) => parseFeedItem(item, "Sin título", feedUrl))
    .filter((item) => item.title && isHttpUrl(item.url));
}
