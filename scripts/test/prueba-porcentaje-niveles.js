/*
 * Comprueba que el porcentaje del usuario solo afecta a «Parecidas» y «Similares», y que la caché lo tiene en cuenta.
 */

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

async function main() {
  const { computeSimilarGroups, getSimilarGroupsSignature } = await import("../../dist/firefox/src/services/similar-groups-cache.mjs");
  const { entries } = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures/portadas-es.json"), "utf8"));
  const groupsWith = (level, percent) => JSON.stringify(computeSimilarGroups(entries, { level, percent, excludedWords: [] }).groups);

  for (const level of ["related", "identical"]) {
    assert.equal(groupsWith(level, 20), groupsWith(level, 90), `«${level}» no depende del porcentaje.`);
    assert.equal(getSimilarGroupsSignature(entries, { level, percent: 20, excludedWords: [] }), getSimilarGroupsSignature(entries, { level, percent: 90, excludedWords: [] }), `La huella de «${level}» no cambia con el porcentaje.`);
  }
  for (const level of ["slightly-similar", "somewhat-similar"]) {
    assert.notEqual(groupsWith(level, 20), groupsWith(level, 90), `«${level}» cambia con el porcentaje.`);
    assert.notEqual(getSimilarGroupsSignature(entries, { level, percent: 20, excludedWords: [] }), getSimilarGroupsSignature(entries, { level, percent: 90, excludedWords: [] }), `La huella de «${level}» cambia con el porcentaje.`);
  }
  const withWindow = (level, windowHours) => JSON.stringify(computeSimilarGroups(entries, { level, windowHours, excludedWords: [] }).groups);
  const signatureWithWindow = (level, windowHours) => getSimilarGroupsSignature(entries, { level, windowHours, excludedWords: [] });
  assert.notEqual(withWindow("somewhat-similar", 1), withWindow("somewhat-similar", 168), "«Similares» cambia con la ventana.");
  assert.notEqual(signatureWithWindow("somewhat-similar", 1), signatureWithWindow("somewhat-similar", 168), "La huella de «Similares» cambia con la ventana.");
  assert.equal(signatureWithWindow("slightly-similar", 1), signatureWithWindow("slightly-similar", 168), "La ventana solo afecta a «Similares».");
  assert.equal(signatureWithWindow("somewhat-similar", undefined), signatureWithWindow("somewhat-similar", 48), "Sin ventana guardada se usan 48 horas.");
  console.log("Porcentaje y ventana: solo afectan a los niveles que los usan.");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
