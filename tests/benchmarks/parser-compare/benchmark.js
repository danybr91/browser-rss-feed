/*
 * Compara tamaño y rendimiento de varios parsers con feeds reales y sintéticos.
 */

import { gzipSync } from "node:zlib";
import { performance } from "node:perf_hooks";
import { build } from "esbuild";
import { XMLParser } from "fast-xml-parser";
import RSSParser from "rss-parser";
import { parseAtomFeed, parseFeed, parseRdfFeed, parseRssFeed } from "feedsmith";

const sources = [
  { name: "BBC RSS", format: "rss", url: "https://feeds.bbci.co.uk/news/rss.xml" },
  { name: "NASA RSS con medios", format: "rss", url: "https://www.nasa.gov/feeds/iotd-feed/" },
  { name: "GitHub Atom", format: "atom", url: "https://github.com/macieklamberski/feedsmith/releases.atom" }
];
const syntheticFeeds = [
  {
    name: "RSS con categorías y multimedia",
    format: "rss",
    url: "https://example.org/rss.xml",
    xml: `<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:media="http://search.yahoo.com/mrss/"><channel><title>Test RSS</title><item><guid>urn:test:1</guid><title>Noticia con etiquetas</title><link>https://example.org/news/1</link><pubDate>Tue, 21 Oct 2025 10:00:00 GMT</pubDate><category>Science</category><category>Space</category><content:encoded><![CDATA[<p>Texto de prueba</p>]]></content:encoded><media:content url="https://example.org/image.jpg" type="image/jpeg" medium="image"/><media:thumbnail url="https://example.org/thumb.jpg"/></item></channel></rss>`
  },
  {
    name: "Atom con categorías y multimedia",
    format: "atom",
    url: "https://example.org/atom.xml",
    xml: `<feed xmlns="http://www.w3.org/2005/Atom" xmlns:media="http://search.yahoo.com/mrss/"><title>Test Atom</title><entry><id>https://example.org/news/1</id><title type="text">Noticia con etiquetas</title><link rel="alternate" href="https://example.org/news/1"/><updated>2025-10-21T10:00:00Z</updated><category term="Science"/><content type="html">&lt;p&gt;Texto de prueba&lt;/p&gt;</content><media:thumbnail url="https://example.org/thumb.jpg"/></entry></feed>`
  }
];
const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  textNodeName: "#text",
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: true,
  removeNSPrefix: false,
  htmlEntities: true
});
const rssParser = new RSSParser({
  customFields: { item: ["media:content", "media:thumbnail"] }
});

function list(value) {
  return value == null ? [] : Array.isArray(value) ? value : [value];
}

function text(value) {
  if (typeof value === "string" || typeof value === "number") return String(value).trim();
  if (value && typeof value === "object") return String(value["#text"] ?? value.value ?? "").trim();
  return "";
}

function getLink(value) {
  const links = list(value);
  const link = links.find((entry) => entry?.["@_rel"] === "alternate" || entry?.rel === "alternate") || links[0];
  return typeof link === "object" ? link["@_href"] || link.href || text(link) : text(link);
}

function validUrl(value, baseUrl) {
  try {
    const url = new URL(value, baseUrl);
    return ["http:", "https:"].includes(url.protocol) && !url.username && !url.password ? url.href : "";
  } catch {
    return "";
  }
}

function normalizeMedia(entries, baseUrl) {
  const media = [];
  const add = (rawUrl, type = "", medium = "") => {
    if (!rawUrl || media.length >= 8) return;
    const url = validUrl(rawUrl, baseUrl);
    if (!url) return;
    const mime = String(type).split(";")[0].trim().toLowerCase();
    const path = new URL(url).pathname.toLowerCase();
    const kind = mime.startsWith("image/") && mime !== "image/svg+xml" || medium === "image" || /\.(avif|bmp|gif|jpe?g|png|webp)$/.test(path)
      ? "image"
      : mime.startsWith("video/") || medium === "video" || /\.(mp4|m4v|ogv|webm)$/.test(path) ? "video" : "";
    if (kind && !media.some((entry) => entry.url === url)) media.push({ url, kind, type: mime });
  };
  for (const entry of entries) {
    for (const enclosure of list(entry.enclosures || entry.enclosure)) add(enclosure.url || enclosure["@_url"], enclosure.type || enclosure["@_type"]);
    for (const source of list(entry["media:content"])) add(source.url || source["@_url"], source.type || source["@_type"], source.medium || source["@_medium"]);
    for (const source of list(entry["media:thumbnail"])) add(source.url || source["@_url"], source.type || source["@_type"], "image");
    for (const source of list(entry.media?.contents)) add(source.url, source.type, source.medium);
    for (const source of list(entry.media?.thumbnails)) add(source.url, source.type, "image");
  }
  return media;
}

function normalizeFastXml(xmlText, feedUrl) {
  const document = parser.parse(xmlText);
  const root = document.rss?.channel || document.feed || document["rdf:RDF"] || document.RDF || {};
  const entries = list(root.item || root.entry);
  return entries.map((entry) => {
    const url = validUrl(getLink(entry.links || entry.link), feedUrl);
    const title = text(entry.title);
    const id = text(entry.guid) || text(entry.id) || url;
    const description = text(entry["content:encoded"] || entry.description || entry.summary || entry.content);
    const categories = [...new Set([...list(entry.category), ...list(entry.subject)].map((value) => text(value?.["@_term"] ?? value?.["@_label"] ?? value)).filter(Boolean))];
    const media = normalizeMedia([entry], feedUrl);
    return { id, title, url, date: text(entry.pubDate || entry.published || entry.updated || entry["dc:date"]), description, categories, media };
  }).filter((entry) => entry.title && entry.url);
}

function normalizeFeedSmithResult(feed, feedUrl) {
  const entries = feed.items || feed.entries || [];
  return entries.map((entry) => {
    const url = validUrl(entry.link || getLink(entry.links), feedUrl);
    const title = text(entry.title);
    const id = text(entry.guid) || text(entry.id) || url;
    const description = text(entry["content:encoded"] || entry.content?.encoded || entry.description || entry.summary || entry.content);
    const categories = [...new Set(list(entry.categories || entry.category).map((category) => text(category?.name ?? category?.term ?? category)).filter(Boolean))];
    const media = normalizeMedia([entry], feedUrl);
    return { id, title, url, date: text(entry.pubDate || entry.published || entry.updated || entry["dc:date"]), description, categories, media };
  }).filter((entry) => entry.title && entry.url);
}

function normalizeFeedsmith(xmlText, feedUrl) {
  return normalizeFeedSmithResult(parseFeed(xmlText).feed, feedUrl);
}

function normalizeFeedsmithSpecific(xmlText, feedUrl) {
  const root = xmlText.match(/<(?![!?])(?:[\w.-]+:)?([\w.-]+)\b/)?.[1]?.toLowerCase();
  const feed = root === "feed" ? parseAtomFeed(xmlText) : root === "rdf" ? parseRdfFeed(xmlText) : parseRssFeed(xmlText);
  return normalizeFeedSmithResult(feed, feedUrl);
}

async function normalizeRssParser(xmlText, feedUrl) {
  const feed = await rssParser.parseString(xmlText);
  return list(feed.items).map((entry) => {
    const url = validUrl(entry.link || entry.guid || entry.id, feedUrl);
    const title = text(entry.title);
    const id = text(entry.guid || entry.id) || url;
    const description = text(entry["content:encoded"] || entry.content || entry.description || entry.summary);
    const categories = [...new Set(list(entry.categories || entry.category).map(text).filter(Boolean))];
    const media = normalizeMedia([entry], feedUrl);
    return { id, title, url, date: text(entry.isoDate || entry.pubDate), description, categories, media };
  }).filter((entry) => entry.title && entry.url);
}

function multiplyEntries(xmlText, format, copies = 10) {
  const tag = format === "atom" ? "entry" : "item";
  const chunks = [...xmlText.matchAll(new RegExp(`<${tag}\\b[\\s\\S]*?<\\/${tag}>`, "gi"))].map((match) => match[0]);
  if (!chunks.length) return xmlText;
  const withoutEntries = xmlText.replace(new RegExp(`<${tag}\\b[\\s\\S]*?<\\/${tag}>`, "gi"), "");
  const closingTag = format === "atom" ? "</feed>" : "</channel>";
  const insertionPoint = withoutEntries.toLowerCase().lastIndexOf(closingTag);
  return insertionPoint < 0 ? xmlText : withoutEntries.slice(0, insertionPoint) + Array(copies).fill(chunks).flat().join("") + withoutEntries.slice(insertionPoint);
}

async function measure(fn, sample, iterations = 60) {
  for (let i = 0; i < 8; i++) await fn(sample.xml, sample.url);
  const batches = [];
  for (let i = 0; i < iterations; i++) {
    const start = performance.now();
    const result = await fn(sample.xml, sample.url);
    batches.push({ ms: performance.now() - start, result });
  }
  const times = batches.map(({ ms }) => ms).sort((a, b) => a - b);
  const result = batches.at(-1).result;
  return {
    medianMs: Number(times[Math.floor(times.length * 0.5)].toFixed(3)),
    p95Ms: Number(times[Math.floor(times.length * 0.95)].toFixed(3)),
    items: result.length,
    dated: result.filter((item) => item.date).length,
    described: result.filter((item) => item.description).length,
    categorized: result.filter((item) => item.categories.length).length,
    withMedia: result.filter((item) => item.media.length).length
  };
}

const feeds = [];
for (const source of sources) {
  const response = await fetch(source.url, { headers: { "user-agent": "RSS Reader parser comparison" } });
  if (!response.ok) throw new Error(`${source.name}: HTTP ${response.status}`);
  const xml = await response.text();
  feeds.push({ ...source, xml, bytes: Buffer.byteLength(xml) });
  const stressXml = multiplyEntries(xml, source.format);
  feeds.push({ ...source, name: `${source.name} (×10)`, xml: stressXml, bytes: Buffer.byteLength(stressXml) });
}
for (const feed of syntheticFeeds) {
  feeds.push({ ...feed, bytes: Buffer.byteLength(feed.xml) });
  const stressXml = multiplyEntries(feed.xml, feed.format, 500);
  feeds.push({ ...feed, name: `${feed.name} (×500)`, xml: stressXml, bytes: Buffer.byteLength(stressXml) });
}

const results = [];
for (const sample of feeds) {
  results.push({
    feed: sample.name,
    inputBytes: sample.bytes,
    fastXmlParser: await measure(normalizeFastXml, sample),
    feedsmith: await measure(normalizeFeedsmith, sample),
    feedsmithSpecific: await measure(normalizeFeedsmithSpecific, sample),
    rssParser: await measure(normalizeRssParser, sample)
  });
}

const bundleResults = [];
for (const [name, source] of Object.entries({
  feedsmith: `import { parseFeed } from "feedsmith"; globalThis.parse = parseFeed;`,
  "feedsmith-specific": `import { parseAtomFeed, parseRdfFeed, parseRssFeed } from "feedsmith"; globalThis.parse = (xml) => { const root = xml.match(/<(?![!?])(?:[\\w.-]+:)?([\\w.-]+)\\b/)?.[1]?.toLowerCase(); return root === "feed" ? parseAtomFeed(xml) : root === "rdf" ? parseRdfFeed(xml) : parseRssFeed(xml); };`,
  "fast-xml-parser": `import { XMLParser } from "fast-xml-parser"; globalThis.parse = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "@_", parseTagValue: false, parseAttributeValue: false, htmlEntities: true }).parse;`,
  "rss-parser": `import Parser from "rss-parser"; globalThis.rssParser = new Parser({customFields:{item:["media:content","media:thumbnail"]}}); globalThis.parse = (xml) => globalThis.rssParser.parseString(xml);`
})) {
  const result = await build({
    stdin: { contents: source, resolveDir: process.cwd(), sourcefile: `${name}.js` },
    bundle: true,
    minify: true,
    platform: "browser",
    target: "chrome148",
    format: "iife",
    plugins: name === "rss-parser" ? [{
      name: "browser-parseString-only",
      setup(build) {
        build.onResolve({ filter: /^(http|https|url|events|timers)$/ }, (args) => ({ path: args.path, namespace: "unused-node-api" }));
        build.onLoad({ filter: /.*/, namespace: "unused-node-api" }, (args) => ({
          contents: args.path === "events" ? `function EventEmitter(){this._events={}}; EventEmitter.prototype.on=function(type,listener){(this._events[type] ||= []).push(listener);return this}; EventEmitter.prototype.emit=function(type,...args){const listeners=this._events[type]||[];for(const listener of listeners.slice())listener(...args);return listeners.length>0}; EventEmitter.prototype.removeAllListeners=function(type){if(type)delete this._events[type];else this._events={};return this}; exports.EventEmitter=EventEmitter;` : `exports.setImmediate=(callback,...args)=>setTimeout(callback,0,...args);`,
          loader: "js"
        }));
      }
    }] : [],
    write: false
  });
  const contents = result.outputFiles[0].contents;
  bundleResults.push({ parser: name, bundleBytes: contents.length, gzipBytes: gzipSync(contents).length });
}

console.log(JSON.stringify({
  generatedAt: new Date().toISOString(),
  runtime: process.version,
  methodology: "Downloaded feeds measured in memory; network excluded. Warmup 8, 60 parses per feed. Output extraction included. rss-parser uses its async parseString API. Specific Feedsmith APIs dispatch by XML root. Bundle sizes are minified browser bundles.",
  results,
  bundleResults
}, null, 2));
