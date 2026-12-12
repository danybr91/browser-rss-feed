/*
 * Comprueba que los niveles están anidados: cada grupo de un nivel estricto cabe dentro de un grupo del nivel más amplio.
 * Orden: Idénticas ⊆ Similares ⊆ Parecidas ⊆ Relacionadas.
 */

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ORDER = ["identical", "somewhat-similar", "slightly-similar", "related"];

async function main() {
  const { RssEntryGrouping: { groupEntries } } = await import("../../dist/firefox/src/services/entry-grouping.mjs");
  const fixturesDirectory = path.join(__dirname, "fixtures");
  for (const file of fs.readdirSync(fixturesDirectory).filter((name) => name.endsWith(".json"))) {
    const { entries } = JSON.parse(fs.readFileSync(path.join(fixturesDirectory, file), "utf8"));
    const groupsByLevel = Object.fromEntries(ORDER.map((level) => [level, groupEntries(entries, { level })]));
    for (let index = 0; index < ORDER.length - 1; index += 1) {
      const [strict, broad] = [ORDER[index], ORDER[index + 1]];
      const broadGroupOf = new Map();
      groupsByLevel[broad].forEach((group, groupIndex) => group.forEach((entry) => broadGroupOf.set(entry, groupIndex)));
      for (const group of groupsByLevel[strict]) {
        const containers = new Set(group.map((entry) => broadGroupOf.get(entry)));
        assert.equal(containers.size, 1, `${file}: el grupo de «${strict}» [${group.map(({ item }) => item.id).join(", ")}] no cabe en un grupo de «${broad}».`);
      }
    }
  }
  console.log("Anidamiento de niveles: cada nivel estricto cabe en el siguiente más amplio.");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
