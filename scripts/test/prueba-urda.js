/* Comprueba los niveles de agrupación con una muestra breve de titulares RSS descargados sobre Urda. */

const assert = require("node:assert/strict");
const fs = require("node:fs");

async function main() {
const { RssEntryGrouping } = await import("../../dist/firefox/src/services/entry-grouping.mjs");
const fixture = JSON.parse(fs.readFileSync(require("node:path").join(__dirname, "fixtures/urda.json"), "utf8"));
const levels = ["related", "slightly-similar", "somewhat-similar", "identical"];
const results = Object.fromEntries(levels.map((level) => [level, RssEntryGrouping.groupEntries(fixture.entries, { level })]));
const groupWith = (groups, ids) => groups.find((group) => ids.every((id) => group.some((entry) => entry.item.id === id)));

assert.equal(fixture.entries.filter(({ item }) => /urda/i.test(item.title)).length, 3);
assert.ok(groupWith(results.related, ["EFE-urda", "eldiario-urda", "20min-urda"]));
assert.ok(!groupWith(results.related, ["EFE-urda", "eldiario-decoy"]), "Relacionadas no debe incorporar el titular ajeno a Urda.");

assert.ok(groupWith(results["slightly-similar"], ["EFE-urda", "eldiario-urda"]));
assert.ok(!groupWith(results["slightly-similar"], ["EFE-urda", "20min-urda"]));
assert.ok(!groupWith(results["slightly-similar"], ["eldiario-urda", "eldiario-decoy"]));

assert.ok(groupWith(results["somewhat-similar"], ["EFE-urda", "eldiario-urda"]));
assert.ok(!groupWith(results["somewhat-similar"], ["eldiario-urda", "20min-urda"]));
assert.ok(!results.identical.some((group) => group.length > 1));

console.log("Urda (RSS descargados): los niveles conservan la noticia principal y reducen falsos positivos al ser más estrictos.");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
