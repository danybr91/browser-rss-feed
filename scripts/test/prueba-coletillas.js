/*
 * Comprueba que se quitan del final de los titulares las coletillas configuradas por el usuario, y solo esas.
 */

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

async function main() {
  const { RssEntryGrouping: { removeTitleSuffixes } } = await import("../../dist/firefox/src/services/entry-grouping.mjs");
  const { getSimilarGroupsSignature } = await import("../../dist/firefox/src/services/similar-groups-cache.mjs");
  const { entries: urda } = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures/urda.json"), "utf8"));
  const titles = urda.map(({ item }) => item.title);

  assert.deepEqual(removeTitleSuffixes(titles, []), titles, "Sin coletillas configuradas no se recorta nada.");

  const cleaned = removeTitleSuffixes(titles, ["EFE", "agencia de noticias", "elDiario.es", "20Minutos"]);
  assert.equal(cleaned[0], "La CEOE confirma el fallecimiento de la exministra Fátima Báñez en el accidente ferroviario de Urda", "Las coletillas encadenadas se quitan una tras otra, sin distinguir mayúsculas.");
  assert.equal(cleaned[1], "Muere la exministra Fátima Báñez en el accidente ferroviario de Urda");
  assert.equal(cleaned[2], "Explicable - elDiario.es", "No se recorta si el titular quedaría demasiado corto.");
  assert.equal(cleaned[3], "Bulos, desinformaciones y contexto sobre el accidente ferroviario a la altura de Urda");

  const [whole] = removeTitleSuffixes([titles[0]], ["EFE - Agencia de noticias"]);
  assert.equal(whole, cleaned[0], "También se puede escribir la coletilla completa.");

  const [middle] = removeTitleSuffixes(["EFE - La exministra Fátima Báñez muere en el accidente de Urda"], ["EFE"]);
  assert.equal(middle, "EFE - La exministra Fátima Báñez muere en el accidente de Urda", "Solo se quita al final del titular.");
  const [unseparated] = removeTitleSuffixes(["Tres detenidos en la operación contra la red de la agencia EFE"], ["EFE"]);
  assert.equal(unseparated, "Tres detenidos en la operación contra la red de la agencia EFE", "Sin separador no es una coletilla.");

  const signature = (titleSuffixes) => getSimilarGroupsSignature(urda, { level: "slightly-similar", excludedWords: [], titleSuffixes });
  assert.notEqual(signature([]), signature(["EFE"]), "Cambiar las coletillas invalida la agrupación guardada.");

  console.log("Coletillas configuradas: se quitan solo al final y detrás de un separador.");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
