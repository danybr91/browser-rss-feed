/*
 * Descarga feeds de ejemplo y permite observar el agrupamiento con noticias actuales.
 */

const fs = require("node:fs");
const path = require("node:path");

const feedFile = path.join(__dirname, "..", "..", "docs", "ejemplo-feeds-agrupamiento.json");
const feeds = fs.existsSync(feedFile) ? JSON.parse(fs.readFileSync(feedFile, "utf8")) : [
  { title: "BBC News - Mundo", url: "https://feeds.bbci.co.uk/news/world/rss.xml" },
  { title: "The Guardian - Mundo", url: "https://www.theguardian.com/world/rss" },
  { title: "Al Jazeera - Noticias", url: "https://www.aljazeera.com/xml/rss/all.xml" },
  { title: "DW - Noticias en inglés", url: "https://rss.dw.com/xml/rss-en-all" },
  { title: "El País", url: "https://feeds.elpais.com/mrss-s/pages/ep/site/elpais.com/portada" },
  { title: "elDiario.es", url: "https://www.eldiario.es/rss/" },
  { title: "El Mundo", url: "https://e00-elmundo.uecdn.es/elmundo/rss/portada.xml" },
  { title: "BBC Mundo - Español", url: "https://feeds.bbci.co.uk/mundo/rss.xml" }
];

function decodeXml(value) {
  return value
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&#x([\da-f]+);/gi, (_, code) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&(amp|lt|gt|quot|apos);/g, (_, name) => ({ amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" })[name])
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function getTag(xml, name) {
  const escapedName = name.replace(":", "\\:");
  const match = xml.match(new RegExp(`<${escapedName}\\b[^>]*>([\\s\\S]*?)<\\/${escapedName}\\s*>`, "i"));
  return match ? decodeXml(match[1]) : "";
}

function parseItems(xml, feed) {
  const blocks = [...xml.matchAll(/<(item|entry)\b[^>]*>[\s\S]*?<\/\1\s*>/gi)];
  return blocks.map(([block]) => {
    const atomLink = block.match(/<link\b[^>]*\bhref=["']([^"']+)["'][^>]*\/?\s*>/i)?.[1];
    const link = atomLink ? decodeXml(atomLink) : getTag(block, "link");
    const title = getTag(block, "title");
    const date = getTag(block, "pubDate") || getTag(block, "published") || getTag(block, "updated") || getTag(block, "dc:date");
    const id = getTag(block, "guid") || getTag(block, "id") || link;
    const categories = [...new Set([...block.matchAll(/<((?:[\w.-]+:)?(?:category|subject))\b([^>]*?)(?:\/>|>([\s\S]*?)<\/\1\s*>)/gi)]
      .filter(([, name]) => !name.startsWith("media:"))
      .map(([, , attributes, content]) => decodeXml(attributes.match(/\blabel=["']([^"']*)["']/i)?.[1] || attributes.match(/\bterm=["']([^"']*)["']/i)?.[1] || content || ""))
      .filter(Boolean))];
    if (!title || !id || !/^https?:\/\//i.test(link)) return null;
    return { feed: { id: feed.title, title: feed.title }, item: { id, title, url: link, date, categories, unread: true } };
  }).filter(Boolean);
}

async function downloadFeed(feed) {
  const response = await fetch(feed.url, {
    headers: { accept: "application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.8" },
    signal: AbortSignal.timeout(20000)
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const entries = parseItems(await response.text(), feed);
  return { feed, entries };
}

async function main() {
  const { RssEntryGrouping } = await import("../../dist/firefox/src/services/entry-grouping.mjs");
  const results = await Promise.all(feeds.map(async (feed) => {
    try {
      return await downloadFeed(feed);
    } catch (error) {
      return { feed, error: error.message };
    }
  }));

  for (const result of results) {
    console.log(`${result.feed.title}: ${result.error || `${result.entries.length} entradas descargadas (${result.entries.filter(({ item }) => item.categories.length).length} con categorías RSS)`}`);
  }

  const entries = results.flatMap((result) => result.entries || []);
  console.log(`\nTotal: ${entries.length} entradas de ${results.filter((result) => result.entries).length} feeds.`);
  for (const [level, label] of [["related", "Relacionadas"], ["slightly-similar", "Parecidas"], ["somewhat-similar", "Similares"], ["very-similar", "Equivalentes"], ["identical", "Idénticas"]]) {
    const start = performance.now();
    const duplicates = RssEntryGrouping.groupEntries(entries, { level }).filter((group) => group.length > 1);
    console.log(`${label}: ${duplicates.length} grupos, ${duplicates.reduce((sum, group) => sum + group.length, 0)} entradas agrupadas, ${Math.round(performance.now() - start)} ms.`);
  }
  const level = process.argv[2] || "somewhat-similar";
  if (!RssEntryGrouping.SIMILARITY_LEVELS[level]) throw new Error(`Nivel desconocido: ${level}`);
  const groups = RssEntryGrouping.groupEntries(entries, { level });
  const duplicates = groups.filter((group) => group.length > 1);
  console.log(`\nDetalle del nivel ${level}: ${duplicates.length} grupos.`);
  for (const group of duplicates) {
    console.log(`\n${group.length} entradas:`);
    for (const { feed, item } of group) {
      console.log(`- ${item.title} (${feed.title}; ${item.date || "sin fecha"})`);
    }
  }
  if (!duplicates.length) {
    console.log("No se encontraron títulos con similitud suficiente para agrupar.");
    const candidates = [];
    for (let left = 0; left < entries.length; left += 1) {
      for (let right = left + 1; right < entries.length; right += 1) {
        if (entries[left].feed.id === entries[right].feed.id) continue;
        candidates.push({ left: entries[left], right: entries[right], score: RssEntryGrouping.getTitleSimilarity(entries[left].item.title, entries[right].item.title) });
      }
    }
    candidates.sort((left, right) => right.score - left.score);
    console.log("Pares más parecidos (similitud de títulos sin ponderar):");
    for (const candidate of candidates.slice(0, 8)) {
      console.log(`- ${Math.round(candidate.score * 100)} % | ${candidate.left.feed.title}: ${candidate.left.item.title} ↔ ${candidate.right.feed.title}: ${candidate.right.item.title}`);
    }
  }
  if (results.every((result) => result.error)) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
