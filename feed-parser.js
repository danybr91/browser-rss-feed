function parseFeedItem(node, fallbackTitle = "", baseUrl = "") {
  const text = (selector) => node.querySelector(selector)?.textContent?.trim() || "";
  const link = node.querySelector("link[rel='alternate']")?.getAttribute("href") ||
    node.querySelector("link")?.getAttribute("href") || text("link");
  const id = text("guid") || text("id") || link;
  const description = node.getElementsByTagNameNS("*", "encoded")[0]?.textContent?.trim() ||
    text("description") || text("summary") || text("content");
  const categories = [...new Set(Array.from(node.children)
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
  for (const linkNode of node.querySelectorAll("link[rel='enclosure']")) {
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
