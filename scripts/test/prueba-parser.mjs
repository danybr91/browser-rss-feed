/* Verifica el parseo de categorías RSS y Atom sin navegador. */
import assert from "node:assert/strict";
import { parseFeedItems } from "../../dist/firefox/src/services/feed-parser.mjs";

function parse(xml) {
  return parseFeedItems(xml, "https://example.test/feed")[0];
}

assert.deepEqual(
  parse('<rss xmlns:media="http://search.yahoo.com/mrss/"><channel><item><title>Estreno</title><link>https://games.test/estreno</link><category>Videojuegos</category><category>Estrenos</category><category>Videojuegos</category><category> </category><media:category>Medios</media:category><media:group><media:category>Vídeos</media:category></media:group></item></channel></rss>').categories,
  ["Videojuegos", "Estrenos"]
);
assert.deepEqual(
  parse('<feed xmlns="http://www.w3.org/2005/Atom"><entry><title>Análisis</title><link href="https://games.test/analisis"/><category term="urn:gaming" label="Videojuegos"/><category term="PC"/></entry></feed>').categories,
  ["urn:gaming", "PC"]
);
assert.deepEqual(
  parse('<rss><channel><category>Videojuegos</category><item><title>Vacío</title><link>https://news.test/vacio</link></item></channel></rss>').categories,
  []
);

console.log("Pruebas de categorías RSS y Atom: correctas.");
