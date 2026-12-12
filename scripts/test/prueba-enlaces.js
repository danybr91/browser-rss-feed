/*
 * Comprueba la normalización de enlaces que usa «Idénticas».
 */

const assert = require("node:assert/strict");

async function main() {
  const { RssEntryGrouping: { normalizeUrl } } = await import("../../dist/firefox/src/services/entry-grouping.mjs");
  const equivalent = [
    ["https://www.diario.test/politica/noticia-1", "http://diario.test/politica/noticia-1/"],
    ["https://m.diario.test/politica/noticia-1", "https://amp.diario.test/politica/noticia-1/amp"],
    ["https://diario.test/politica/noticia-1/index.html", "https://diario.test/politica/noticia-1?utm_source=rss#comentarios"],
    ["https://diario.test/pol%C3%ADtica/noticia", "https://diario.test/política/noticia"],
    ["https://DIARIO.test/index.php?id=42&utm_medium=feed", "https://diario.test/index.php?id=42"],
    ["https://diario.test/blog?p=7&ref=home", "https://www.diario.test/blog/?p=7"]
  ];
  const distinct = [
    ["https://diario.test/index.php?id=42", "https://diario.test/index.php?id=43"],
    ["https://diario.test/noticia?story=a", "https://diario.test/noticia?story=b"],
    ["https://diario.test/politica/noticia-1", "https://diario.test/politica/noticia-2"],
    ["https://diario.test/Articulo", "https://diario.test/articulo"],
    ["https://diario.test/noticia", "https://otro.test/noticia"]
  ];
  for (const [left, right] of equivalent) assert.equal(normalizeUrl(left), normalizeUrl(right), `${left} ≡ ${right}`);
  for (const [left, right] of distinct) assert.notEqual(normalizeUrl(left), normalizeUrl(right), `${left} ≠ ${right}`);

  const google = "https://news.google.com/rss/articles/CBMiAbc?oc=5";
  assert.equal(normalizeUrl(google, "https://diario.test/noticia-1"), normalizeUrl("https://www.diario.test/noticia-1"), "Un redirector usa el guid si es un enlace real.");
  assert.equal(normalizeUrl(google, "CBMiAbc"), normalizeUrl(google), "Sin enlace alternativo, el redirector se deja tal cual.");
  assert.notEqual(normalizeUrl(google, "CBMiAbc"), normalizeUrl("https://news.google.com/rss/articles/CBMiXyz?oc=5"), "Dos redirectores distintos no coinciden.");
  assert.equal(normalizeUrl("javascript:alert(1)"), "");
  console.log("Normalización de enlaces: correcta.");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
