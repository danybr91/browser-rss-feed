/*
 * Comprueba que se quita la coletilla de la fuente de los titulares antes de compararlos.
 */

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

async function main() {
  const { RssEntryGrouping: { removeSourceSuffixes } } = await import("../../dist/firefox/src/services/entry-grouping.mjs");
  const { entries: urda } = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures/urda.json"), "utf8"));
  const cleaned = Object.fromEntries(removeSourceSuffixes(urda).map((title, index) => [urda[index].item.id, title]));
  assert.equal(cleaned["EFE-urda"], "La CEOE confirma el fallecimiento de la exministra Fátima Báñez en el accidente ferroviario de Urda");
  assert.equal(cleaned["eldiario-urda"], "Muere la exministra Fátima Báñez en el accidente ferroviario de Urda");
  assert.equal(cleaned["20min-urda"], "Bulos, desinformaciones y contexto sobre el accidente ferroviario a la altura de Urda");
  assert.equal(cleaned["eldiario-decoy"], "Explicable - elDiario.es", "No se recorta si el titular quedaría demasiado corto.");

  const entry = (id, title, feed = "Agregador") => ({ feed: { id: feed, title: feed }, item: { id, title } });
  const repeated = removeSourceSuffixes([
    entry("1", "El Gobierno aprueba el presupuesto de 2027 | Portada"),
    entry("2", "Detenido un hombre por el incendio del monte | Portada"),
    entry("3", "La selección gana el partido de clasificación | Portada")
  ]);
  assert.deepEqual(repeated, [
    "El Gobierno aprueba el presupuesto de 2027",
    "Detenido un hombre por el incendio del monte",
    "La selección gana el partido de clasificación"
  ], "Se quita el final que se repite en la mayoría de entradas de la fuente.");

  const [phrase] = removeSourceSuffixes([entry("1", "Sánchez - Feijóo: el cara a cara que decidirá la campaña electoral")]);
  assert.equal(phrase, "Sánchez - Feijóo: el cara a cara que decidirá la campaña electoral", "No recorta frases del propio titular.");

  console.log("Coletillas de fuente: se eliminan sin recortar el titular.");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
