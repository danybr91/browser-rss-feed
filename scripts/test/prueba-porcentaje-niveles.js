/*
 * Comprueba que el porcentaje del usuario solo afecta a «Parecidas» y «Similares», y que la caché lo tiene en cuenta.
 */

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

async function main() {
  const { computeSimilarGroups, getSimilarGroupsSignature } = await import("../../dist/firefox/src/services/similar-groups-cache.mjs");
  const { entries } = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures/portadas-es.json"), "utf8"));
  const groupsWith = (level, percent) => JSON.stringify(computeSimilarGroups(entries, level, percent).groups);

  for (const level of ["related", "identical"]) {
    assert.equal(groupsWith(level, 20), groupsWith(level, 90), `«${level}» no depende del porcentaje.`);
    assert.equal(getSimilarGroupsSignature(entries, level, 20), getSimilarGroupsSignature(entries, level, 90), `La huella de «${level}» no cambia con el porcentaje.`);
  }
  for (const level of ["slightly-similar", "somewhat-similar"]) {
    assert.notEqual(groupsWith(level, 20), groupsWith(level, 90), `«${level}» cambia con el porcentaje.`);
    assert.notEqual(getSimilarGroupsSignature(entries, level, 20), getSimilarGroupsSignature(entries, level, 90), `La huella de «${level}» cambia con el porcentaje.`);
  }
  console.log("Porcentaje de coincidencia: solo afecta a «Parecidas» y «Similares».");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
