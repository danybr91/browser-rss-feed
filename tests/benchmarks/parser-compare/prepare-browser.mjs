/*
 * Prepara bundles locales para comparar los parsers en un navegador.
 */

import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { build } from "esbuild";

const output = join(process.cwd(), "browser");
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

function multiplyEntries(xmlText, format, copies = 500) {
  const tag = format === "atom" ? "entry" : "item";
  const pattern = new RegExp(`<${tag}\\b[\\s\\S]*?<\\/${tag}>`, "gi");
  const entries = [...xmlText.matchAll(pattern)].map((match) => match[0]);
  const withoutEntries = xmlText.replace(pattern, "");
  const closingTag = format === "atom" ? "</feed>" : "</channel>";
  const insertionPoint = withoutEntries.toLowerCase().lastIndexOf(closingTag);
  return insertionPoint < 0 ? xmlText : withoutEntries.slice(0, insertionPoint) + Array(copies).fill(entries).flat().join("") + withoutEntries.slice(insertionPoint);
}

const feeds = [];
for (const source of sources) {
  const response = await fetch(source.url, { headers: { "user-agent": "RSS Reader parser comparison" } });
  if (!response.ok) throw new Error(`${source.name}: HTTP ${response.status}`);
  const xml = await response.text();
  feeds.push({ ...source, xml });
  const stress = multiplyEntries(xml, source.format, 10);
  feeds.push({ ...source, name: `${source.name} (×10)`, xml: stress });
}
for (const feed of syntheticFeeds) {
  feeds.push(feed, { ...feed, name: `${feed.name} (×500)`, xml: multiplyEntries(feed.xml, feed.format) });
}
await writeFile(join(output, "fixtures.json"), JSON.stringify(feeds));

await build({
  stdin: { contents: `import { parseFeed } from "feedsmith"; globalThis.feedSmithParse = parseFeed;`, resolveDir: process.cwd(), sourcefile: "feedsmith-browser.js" },
  bundle: true, minify: true, platform: "browser", target: "chrome148", format: "iife", outfile: join(output, "feedsmith-bundle.js")
});
await build({
  stdin: { contents: `import { parseAtomFeed, parseRdfFeed, parseRssFeed } from "feedsmith"; globalThis.feedSmithSpecificParse = (xml) => { const root = xml.match(/<(?![!?])(?:[\\w.-]+:)?([\\w.-]+)\\b/)?.[1]?.toLowerCase(); return { feed: root === "feed" ? parseAtomFeed(xml) : root === "rdf" ? parseRdfFeed(xml) : parseRssFeed(xml) }; };`, resolveDir: process.cwd(), sourcefile: "feedsmith-specific-browser.js" },
  bundle: true, minify: true, platform: "browser", target: "chrome148", format: "iife", outfile: join(output, "feedsmith-specific-bundle.js")
});
await build({
  stdin: { contents: `import { XMLParser } from "fast-xml-parser"; const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "@_", textNodeName: "#text", parseTagValue: false, parseAttributeValue: false, trimValues: true, htmlEntities: true }); globalThis.fastXmlParse = (xml) => parser.parse(xml);`, resolveDir: process.cwd(), sourcefile: "fast-xml-parser-browser.js" },
  bundle: true, minify: true, platform: "browser", target: "chrome148", format: "iife", outfile: join(output, "fast-xml-parser-bundle.js")
});
console.log(`Fixtures: ${feeds.length}; bundles generated in ${output}`);
