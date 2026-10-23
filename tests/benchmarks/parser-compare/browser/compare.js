/*
 * Adapta las salidas de los parsers y muestra los resultados de la comparación en el navegador.
 */

function asList(value) {
  return value == null ? [] : Array.isArray(value) ? value : [value];
}

function valueText(value) {
  if (typeof value === "string" || typeof value === "number") return String(value).trim();
  if (value && typeof value === "object") return String(value["#text"] ?? value.value ?? "").trim();
  return "";
}

function itemLink(value) {
  const links = asList(value);
  const link = links.find((entry) => entry?.["@_rel"] === "alternate" || entry?.rel === "alternate") || links[0];
  return typeof link === "object" ? link["@_href"] || link.href || valueText(link) : valueText(link);
}

function absoluteHttpUrl(value, baseUrl) {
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
    const url = absoluteHttpUrl(rawUrl, baseUrl);
    if (!url) return;
    const mime = String(type).split(";")[0].trim().toLowerCase();
    const path = new URL(url).pathname.toLowerCase();
    const kind = mime.startsWith("image/") && mime !== "image/svg+xml" || medium === "image" || /\.(avif|bmp|gif|jpe?g|png|webp)$/.test(path)
      ? "image"
      : mime.startsWith("video/") || medium === "video" || /\.(mp4|m4v|ogv|webm)$/.test(path) ? "video" : "";
    if (kind && !media.some((entry) => entry.url === url)) media.push({ url, kind, type: mime });
  };
  for (const entry of entries) {
    for (const enclosure of asList(entry.enclosures || entry.enclosure)) add(enclosure.url || enclosure["@_url"], enclosure.type || enclosure["@_type"]);
    for (const source of asList(entry["media:content"])) add(source.url || source["@_url"], source.type || source["@_type"], source.medium || source["@_medium"]);
    for (const source of asList(entry["media:thumbnail"])) add(source.url || source["@_url"], source.type || source["@_type"], "image");
    for (const source of asList(entry.media?.contents)) add(source.url, source.type, source.medium);
    for (const source of asList(entry.media?.thumbnails)) add(source.url, source.type, "image");
  }
  return media;
}

function normalizeFastXml(xmlText, feedUrl) {
  const document = fastXmlParse(xmlText);
  const root = document.rss?.channel || document.feed || document["rdf:RDF"] || document.RDF || {};
  return asList(root.item || root.entry).map((entry) => {
    const url = absoluteHttpUrl(itemLink(entry.links || entry.link), feedUrl);
    const categories = [...new Set([...asList(entry.category), ...asList(entry.subject)].map((item) => valueText(item?.["@_term"] ?? item?.["@_label"] ?? item)).filter(Boolean))];
    return {
      id: valueText(entry.guid) || valueText(entry.id) || url,
      title: valueText(entry.title),
      url,
      date: valueText(entry.pubDate || entry.published || entry.updated || entry["dc:date"]),
      description: valueText(entry["content:encoded"] || entry.description || entry.summary || entry.content),
      categories,
      media: normalizeMedia([entry], feedUrl)
    };
  }).filter((entry) => entry.title && entry.url);
}

function normalizeFeedsmith(xmlText, feedUrl, parse = feedSmithParse) {
  const { feed } = parse(xmlText);
  const entries = feed.items || feed.entries || [];
  return entries.map((entry) => {
    const url = absoluteHttpUrl(entry.link || itemLink(entry.links), feedUrl);
    const categories = [...new Set(asList(entry.categories || entry.category).map((item) => valueText(item?.name ?? item?.term ?? item)).filter(Boolean))];
    return {
      id: valueText(entry.guid) || valueText(entry.id) || url,
      title: valueText(entry.title),
      url,
      date: valueText(entry.pubDate || entry.published || entry.updated || entry["dc:date"]),
      description: valueText(entry["content:encoded"] || entry.content?.encoded || entry.description || entry.summary || entry.content),
      categories,
      media: normalizeMedia([entry], feedUrl)
    };
  }).filter((entry) => entry.title && entry.url);
}

async function measure(fn, sample, iterations = 60) {
  for (let i = 0; i < 8; i++) await fn(sample.xml, sample.url);
  const times = [];
  let result;
  for (let i = 0; i < iterations; i++) {
    const start = performance.now();
    result = await fn(sample.xml, sample.url);
    times.push(performance.now() - start);
  }
  times.sort((a, b) => a - b);
  return {
    medianMs: Number(times[Math.floor(times.length * 0.5)].toFixed(3)),
    p95Ms: Number(times[Math.floor(times.length * 0.95)].toFixed(3)),
    entries: result.length,
    dated: result.filter((item) => item.date).length,
    described: result.filter((item) => item.description).length,
    categorized: result.filter((item) => item.categories.length).length,
    withMedia: result.filter((item) => item.media.length).length
  };
}

function parity(reference, candidate) {
  const fields = ["id", "title", "url", "date", "description", "categories", "media"];
  const mismatches = Object.fromEntries(fields.map((field) => [field, 0]));
  const examples = Object.fromEntries(fields.map((field) => [field, []]));
  const lengthMismatch = reference.length !== candidate.length;
  for (let index = 0; index < Math.min(reference.length, candidate.length); index++) {
    for (const field of fields) {
      if (JSON.stringify(reference[index][field]) !== JSON.stringify(candidate[index][field])) {
        mismatches[field]++;
        if (examples[field].length < 2) examples[field].push({ index, native: reference[index][field], library: candidate[index][field] });
      }
    }
  }
  return { entryCountMismatch: lengthMismatch, mismatches, examples };
}

(async () => {
  const feeds = await (await fetch("/tests/benchmarks/parser-compare/browser/fixtures.json")).json();
  const results = [];
  for (const feed of feeds) {
    const reference = parseFeedItems(feed.xml, feed.url);
    const fastXml = normalizeFastXml(feed.xml, feed.url);
    const feedsmith = normalizeFeedsmith(feed.xml, feed.url);
    const feedsmithSpecific = normalizeFeedsmith(feed.xml, feed.url, feedSmithSpecificParse);
    results.push({
      feed: feed.name,
      bytes: new TextEncoder().encode(feed.xml).length,
      nativeDomParser: await measure(parseFeedItems, feed),
      fastXmlParser: { ...await measure(normalizeFastXml, feed), parityWithNative: parity(reference, fastXml) },
      feedsmith: { ...await measure(normalizeFeedsmith, feed), parityWithNative: parity(reference, feedsmith) },
      feedsmithSpecific: { ...await measure((xml, url) => normalizeFeedsmith(xml, url, feedSmithSpecificParse), feed), parityWithNative: parity(reference, feedsmithSpecific) }
    });
  }
  document.querySelector("#results").textContent = JSON.stringify({ userAgent: navigator.userAgent, warmup: 8, iterations: 60, results }, null, 2);
})().catch((error) => {
  document.querySelector("#results").textContent = error.stack || error.message;
});
