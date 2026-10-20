const fs = require("node:fs");
const path = require("node:path");
require("../../duplicate-detector.js");

const feeds = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "ejemplo-feeds-agrupamiento.json"), "utf8"));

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
    if (!title || !id || !/^https?:\/\//i.test(link)) return null;
    return { feed: { id: feed.title, title: feed.title }, item: { id, title, url: link, date, unread: true } };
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
  const results = await Promise.all(feeds.map(async (feed) => {
    try {
      return await downloadFeed(feed);
    } catch (error) {
      return { feed, error: error.message };
    }
  }));

  for (const result of results) {
    console.log(`${result.feed.title}: ${result.error || `${result.entries.length} entradas descargadas`}`);
  }

  const entries = results.flatMap((result) => result.entries || []);
  const groups = globalThis.RssDuplicateDetector.groupEntries(entries, { level: "somewhat-similar" });
  const duplicates = groups.filter((group) => group.length > 1);
  console.log(`\nTotal: ${entries.length} entradas de ${results.filter((result) => result.entries).length} feeds.`);
  console.log(`Grupos detectados: ${duplicates.length}.`);
  for (const group of duplicates) {
    console.log(`\n${group.length} versiones:`);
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
        candidates.push({ left: entries[left], right: entries[right], score: globalThis.RssDuplicateDetector.getTitleSimilarity(entries[left].item.title, entries[right].item.title) });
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
