const assert = require("node:assert/strict");
require("../../duplicate-detector.js");

const { groupEntries } = globalThis.RssDuplicateDetector;
let nextId = 0;
const entry = (feedId, title, date) => ({
  feed: { id: feedId, title: feedId },
  item: { id: String(nextId += 1), title, url: `https://example.test/${feedId}/${nextId}`, date }
});
const isGrouped = (entries, level, left, right) => groupEntries(entries, { level })
  .some((group) => group.includes(left) && group.includes(right));

// Muchos títulos con el mismo prefijo, como en Show HN, no deben agruparse solo por compartirlo.
const showHn = [
  "PDFkind – a PDF editor that edits the existing text, in the browser",
  "Simulate 3D Plants in the Browser with Nodes",
  "Ripscope, a faster cscope for C that keeps its index current",
  "Twig – An Android file manager for NAS, S3, restic and Git under 10 MB",
  "Pug – open-source product analytics",
  "Another Blog Search Engine"
].map((title) => entry("show-hn", `Show HN: ${title}`, "2026-10-20T10:00:00Z"));
assert.ok(!isGrouped(showHn, "somewhat-similar", showHn[0], showHn[1]), "Un prefijo común no basta para agrupar.");

// Entregas de una serie separadas por meses son noticias distintas.
const release137 = entry("debian", "Updated Debian 13: 13.7 released", "2026-09-12");
const release136 = entry("debian", "Updated Debian 13: 13.6 released", "2026-07-11");
assert.ok(!isGrouped([release137, release136], "somewhat-similar", release137, release136), "Las versiones de una serie no se agrupan como la misma noticia.");
assert.ok(isGrouped([release137, release136], "related", release137, release136), "En «Relacionadas» sí se agrupan las entregas de una serie.");

// La misma noticia contada con otras palabras en fuentes distintas.
const jetsA = entry("guardian", "UK to deploy fighter jets to protect Saudi Arabia from Houthi attacks", "2026-10-20T08:00:00Z");
const jetsB = entry("aljazeera", "UK to deploy Typhoon jets to help defend Saudi Arabia from Houthi attacks", "2026-10-20T09:00:00Z");
for (const level of ["very-similar", "quite-similar", "somewhat-similar", "slightly-similar", "related"]) {
  assert.ok(isGrouped([jetsA, jetsB], level, jetsA, jetsB), `La misma noticia se agrupa en el nivel ${level}.`);
}

console.log("Casos de niveles de similitud: correctos.");
