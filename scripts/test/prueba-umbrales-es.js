/*
 * Comprueba el agrupamiento de titulares españoles con umbrales de similitud.
 */

const assert = require("node:assert/strict");
async function main() {
const { RssEntryGrouping: { groupEntries } } = await import("../../dist/firefox/src/services/entry-grouping.mjs");
const entry = (feedId, itemId, title) => ({
  feed: { id: feedId, title: feedId },
  item: { id: itemId, title, url: `https://example.test/${feedId}/${itemId}` }
});

const duplicateA = entry("feed-a", "1", "El Gobierno aprueba ayudas para agricultores afectados por la sequía en Andalucía");
const duplicateB = entry("feed-b", "2", "El Gobierno aprueba ayudas a agricultores afectados por las sequías en Andalucía");
const duplicateC = entry("feed-c", "5", "La sequía afecta a los cultivos de maíz en Castilla-La Mancha");
const duplicateD = entry("feed-d", "6", "Los cultivos de maíz de Castilla La Mancha sufren los efectos de la sequía");

assert.ok(groupEntries([duplicateA, duplicateB], { level: "somewhat-similar" }).some((group) => group.length === 2), "Similares agrupa la misma noticia en titulares españoles con variantes de acentos y palabras.");
assert.ok(groupEntries([duplicateC, duplicateD], { level: "somewhat-similar" }).some((group) => group.length === 2), "Similares agrupa la misma noticia española cuando cambia el orden de las palabras.");
assert.equal(groupEntries([duplicateC, duplicateD], { level: "somewhat-similar", similarityThreshold: 0.82 }).filter((group) => group.length > 1).length, 0, "Un umbral alto no acepta titulares reformulados por compartir palabras completas.");
assert.equal(groupEntries([duplicateA, duplicateB], { level: "somewhat-similar", similarityThreshold: 0.98 }).filter((group) => group.length > 1).length, 0, "El umbral configurado afecta a la agrupación de similares.");

console.log("Casos de agrupación de titulares en español: correctos.");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
