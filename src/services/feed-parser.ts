/*
 * Adapta los resultados de Feedsmith al modelo de entradas y extrae sus metadatos multimedia.
 */
import { parseFeed } from "feedsmith";
import { i18n } from "./localization";
import { getFeedBodyText } from "./feed-text";

//#region Validación de URL
export function isHttpUrl(value: string) {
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
  // Limita el número y tamaño de recursos externos guardados por entrada.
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
    addCandidateMedia(media, candidate, url);
  }
  addEmbeddedMedia(media, description, feedUrl);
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
    descriptionText: getFeedBodyText(description),
    categories,
    media: feedItemMedia(item, feedUrl, description)
  };
}

export function parseFeedItems(xmlText: string, feedUrl: string, fallbackTitle = i18n("untitled", "Sin título")) {
  const source = xmlText.replace(/^\uFEFF/, "");
  let feed;
  try {
    ({ feed } = parseFeed(source));
  } catch {
    if (/<!doctype\s+html\b|<html\b/i.test(source.slice(0, 4096))) {
      throw new Error(i18n("htmlFeedResponse", "El servidor devolvió una página HTML; inicia sesión y comprueba la URL RSS."));
    }
    throw new Error(i18n("invalidRssResponse", "RSS/XML no válido"));
  }
  return (feed.items || feed.entries || [])
    .map((item) => normalizeFeedItem(item, feedUrl, fallbackTitle))
    .filter((item) => item.title && isHttpUrl(item.url));
}
//#endregion

function addEmbeddedMedia(media, description, feedUrl) {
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
}

function addCandidateMedia(media, candidate, url) {
  const type = String(candidate.type || "").split(";")[0].trim().toLowerCase();
  const path = new URL(url).pathname.toLowerCase();
  const kind = type.startsWith("image/") && type !== "image/svg+xml" || candidate.medium === "image" || /\.(avif|bmp|gif|jpe?g|png|webp)$/.test(path)
    ? "image"
    : type.startsWith("video/") || candidate.medium === "video" || /\.(mp4|m4v|ogv|webm)$/.test(path)
      ? "video"
      : "";
  if (kind && !(kind === "image" && /\.svgz?$/i.test(path))) media.push({ url, kind, type });
}
