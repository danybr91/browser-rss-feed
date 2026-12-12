/*
 * Comprueba los niveles de similitud con ejemplos de titulares variados.
 */

const assert = require("node:assert/strict");
async function main() {
const { RssEntryGrouping: { groupEntries } } = await import("../../dist/firefox/src/services/entry-grouping.mjs");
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
release137.item.categories = ["Debian"];
release136.item.categories = ["debian"];
assert.ok(!isGrouped([release137, release136], "somewhat-similar", release137, release136), "Las versiones de una serie no se agrupan como la misma noticia.");
assert.ok(isGrouped([release137, release136], "related", release137, release136), "En «Relacionadas» sí se agrupan las entregas de una serie.");

// La misma noticia contada con otras palabras en fuentes distintas.
const jetsA = entry("guardian", "UK to deploy fighter jets to protect Saudi Arabia from Houthi attacks", "2026-10-20T08:00:00Z");
const jetsB = entry("aljazeera", "UK to deploy Typhoon jets to help defend Saudi Arabia from Houthi attacks", "2026-10-20T09:00:00Z");
jetsA.item.categories = ["Defensa"];
jetsB.item.categories = ["Defensa"];
for (const level of ["somewhat-similar", "slightly-similar", "related"]) {
  assert.ok(isGrouped([jetsA, jetsB], level, jetsA, jetsB), `La misma noticia se agrupa en el nivel ${level}.`);
}

const solarA = entry("energy", "Solar energy lowers household bills across rural communities", "2026-01-01");
const solarB = entry("science", "Scientists assess the environmental risks of new solar energy projects", "2026-10-20");
solarA.item.categories = ["Energía solar"];
solarB.item.categories = ["  energia SOLAR  "];
assert.ok(isGrouped([solarA, solarB], "related", solarA, solarB), "Relacionadas reúne noticias distintas sobre energía solar, sin límite temporal.");
assert.ok(!isGrouped([solarA, solarB], "slightly-similar", solarA, solarB), "Poco similares exige más que compartir un tema.");

const starlinkA = entry("dw", "Elon Musk ordered a slowdown of Starlink in Ukraine — report", "2026-10-21T03:00:00Z");
const starlinkB = entry("dw", "How reliant is Ukraine on the US-controlled Starlink internet service?", "2026-10-18T08:58:00Z");
starlinkA.item.categories = ["Starlink"];
starlinkB.item.categories = ["Starlink"];
assert.ok(isGrouped([starlinkA, starlinkB], "related", starlinkA, starlinkB), "Relacionadas admite un análisis y una noticia sobre Starlink en Ucrania.");
assert.ok(!isGrouped([starlinkA, starlinkB], "somewhat-similar", starlinkA, starlinkB), "Similares descarta estas noticias separadas más de 48 horas.");

const gamesA = entry("games", "Un estudio anuncia un nuevo juego de aventuras", "2026-01-01");
const gamesB = entry("reviews", "Análisis de una consola portátil", "2026-10-21");
gamesA.item.categories = ["Videojuegos", "Estrenos"];
gamesB.item.categories = ["videojuegos", "Hardware"];
assert.ok(isGrouped([gamesA, gamesB], "related", gamesA, gamesB), "Relacionadas reúne noticias distintas con una categoría del ítem RSS en común.");
const unrelated = entry("news", "La selección nacional gana el campeonato mundial de balonmano", "2026-10-21");
unrelated.item.categories = ["Ciencia"];
unrelated.feed.tags = ["Videojuegos"];
gamesA.feed.tags = ["Videojuegos"];
assert.ok(!isGrouped([gamesA, unrelated], "related", gamesA, unrelated), "Relacionadas no usa las etiquetas de la aplicación para agrupar titulares distintos.");
const noCategories = entry("empty", gamesA.item.title, "2026-10-21");
assert.ok(isGrouped([gamesA, noCategories], "related", gamesA, noCategories), "Relacionadas incluye la coincidencia de titulares aunque falte la categoría RSS.");
const categoryBridge = entry("bridge", "Un avance científico aplicado a consolas", "2026-10-21");
categoryBridge.item.categories = ["Videojuegos", "Ciencia"];
assert.ok(!isGrouped([gamesA, categoryBridge, unrelated], "related", gamesA, unrelated), "Una entrada con dos categorías no une en cadena dos temas distintos.");

const mileiA = entry("elpais", "Milei llama en Madrid “impresentable dictador” a Sánchez y pide “sacar a patadas a los socialistas”", "2026-10-21T08:48:37Z");
const mileiB = entry("eldiario", 'Milei llama "impresentable dictador" a Pedro Sánchez en su primer acto en España', "2026-10-21T08:27:35Z");
assert.ok(isGrouped([mileiA, mileiB], "somewhat-similar", mileiA, mileiB), "Similares agrupa la misma noticia contada con otro titular dentro de 48 horas.");

const repeatedA = entry("one", "El Gobierno aprueba nuevas ayudas para los agricultores de Andalucía", "2026-10-18T12:00:00Z");
const repeatedB = entry("two", repeatedA.item.title, "2026-10-20T12:00:00Z");
const repeatedC = entry("three", repeatedA.item.title, "2026-10-20T12:00:01Z");
for (const level of ["somewhat-similar"]) {
  assert.ok(isGrouped([repeatedA, repeatedB], level, repeatedA, repeatedB), `${level} admite hasta 48 horas de diferencia.`);
  assert.ok(!isGrouped([repeatedA, repeatedC], level, repeatedA, repeatedC), `${level} respeta las 48 horas incluso con titulares idénticos.`);
}
assert.ok(isGrouped([repeatedA, repeatedC], "slightly-similar", repeatedA, repeatedC), "Poco similares no limita por fecha.");

const chain = [0, 40, 80].map((hours) => entry("series", repeatedA.item.title, new Date(Date.UTC(2026, 9, 1) + hours * 3600000).toISOString()));
for (const group of groupEntries(chain, { level: "somewhat-similar" })) {
  const dates = group.map(({ item }) => Date.parse(item.date));
  assert.ok(Math.max(...dates) - Math.min(...dates) <= 48 * 3600000, "Una cadena de coincidencias no amplía la ventana de 48 horas.");
}

const exactA = entry("one", "Una noticia sobre economía", "2020-01-01");
exactA.item.url = "https://noticias.test/articulo?version=1&utm_source=rss#inicio";
const exactB = entry("two", "Otro titular y otra fecha", "2026-10-20");
exactB.item.url = "http://noticias.test/articulo?version=2#final";
assert.ok(isGrouped([exactA, exactB], "identical", exactA, exactB), "Idénticas compara dominio y ruta, ignorando protocolo, query y fragmento.");
const otherDomain = { ...exactB, item: { ...exactB.item, url: "https://otro.test/articulo" } };
const otherPath = { ...exactB, item: { ...exactB.item, url: "https://noticias.test/otro-articulo" } };
const trailingSlash = { ...exactB, item: { ...exactB.item, url: "https://noticias.test/articulo/" } };
const differentCase = { ...exactB, item: { ...exactB.item, url: "https://noticias.test/Articulo" } };
for (const other of [otherDomain, otherPath, differentCase]) {
  assert.ok(!isGrouped([exactA, other], "identical", exactA, other), "Idénticas distingue dominios y rutas distintos.");
}
assert.ok(isGrouped([exactA, trailingSlash], "identical", exactA, trailingSlash), "La barra final no distingue artículos.");
assert.ok(isGrouped([exactA, exactB], "somewhat-similar", exactA, exactB), "El mismo enlace se agrupa aunque su fecha supere el plazo de comparación de titulares.");
assert.ok(!isGrouped([repeatedA, repeatedB], "identical", repeatedA, repeatedB), "Idénticas no agrupa solo por tener el mismo título.");
const invalidA = { ...exactA, item: { ...exactA.item, url: "sin-url" } };
const invalidB = { ...exactB, item: { ...exactB.item, url: "javascript:alert(1)" } };
assert.ok(!isGrouped([invalidA, invalidB], "identical", invalidA, invalidB), "Las URL no válidas no se consideran idénticas.");

const undated = entry("undated", jetsA.item.title, "");
assert.ok(isGrouped([jetsA, undated], "somewhat-similar", jetsA, undated), "Sin fecha se mantiene la comparación de titulares.");
const exactGroup = groupEntries([exactA, exactB], { level: "identical" })[0];
assert.equal(exactGroup[0], exactB, "La entrada más reciente sigue siendo la principal.");

console.log("Casos de niveles de similitud: correctos.");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
