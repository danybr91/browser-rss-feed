/*
 * Mide precisión, recall y F1 por nivel de agrupación sobre fixtures etiquetados.
 * Cada fixture declara en `expected` los grupos esperados por nivel (listas de item.id) y, opcionalmente,
 * en `minimums` los valores mínimos por nivel; la prueba falla si alguno baja de su mínimo.
 * Se comparan pares: dos entradas agrupadas juntas cuentan como un par predicho.
 */

const fs = require("node:fs");
const path = require("node:path");

const LEVELS = ["identical", "somewhat-similar", "slightly-similar", "related"];
const fixturesDirectory = path.join(__dirname, "fixtures");

function pairsOf(groups) {
  const pairs = new Set();
  for (const group of groups) {
    const ids = [...group].sort();
    for (let left = 0; left < ids.length; left += 1) {
      for (let right = left + 1; right < ids.length; right += 1) pairs.add(`${ids[left]}\u0000${ids[right]}`);
    }
  }
  return pairs;
}

function measure(predictedGroups, expectedGroups) {
  const predicted = pairsOf(predictedGroups);
  const expected = pairsOf(expectedGroups);
  const truePositives = [...predicted].filter((pair) => expected.has(pair)).length;
  // Sin pares predichos no hay falsos positivos; sin pares esperados no hay nada que recuperar.
  const precision = predicted.size ? truePositives / predicted.size : 1;
  const recall = expected.size ? truePositives / expected.size : 1;
  const f1 = precision + recall ? (2 * precision * recall) / (precision + recall) : 0;
  return { precision, recall, f1, predicted, expected };
}

const format = (value) => value.toFixed(2).padStart(9);

async function main() {
  const { RssEntryGrouping } = await import("../../dist/firefox/src/services/entry-grouping.mjs");
  const verbose = process.argv.includes("--verbose");
  const failures = [];
  const fixtureFiles = fs.readdirSync(fixturesDirectory).filter((file) => file.endsWith(".json")).sort();

  console.log(`${"fixture".padEnd(22)}${"nivel".padEnd(18)}${"precisión".padStart(9)}${"recall".padStart(9)}${"F1".padStart(9)}`);
  for (const file of fixtureFiles) {
    const fixture = JSON.parse(fs.readFileSync(path.join(fixturesDirectory, file), "utf8"));
    if (!fixture.expected) continue;
    const titles = new Map(fixture.entries.map(({ item }) => [item.id, item.title]));
    for (const level of LEVELS) {
      if (!fixture.expected[level]) continue;
      const predictedGroups = RssEntryGrouping.groupEntries(fixture.entries, { level })
        .map((group) => group.map(({ item }) => item.id));
      const result = measure(predictedGroups, fixture.expected[level]);
      console.log(`${file.replace(/\.json$/, "").padEnd(22)}${level.padEnd(18)}${format(result.precision)}${format(result.recall)}${format(result.f1)}`);
      if (verbose) {
        const describe = (pair) => pair.split("\u0000").map((id) => `${id} «${titles.get(id)?.slice(0, 60)}»`).join(" ↔ ");
        for (const pair of result.predicted) if (!result.expected.has(pair)) console.log(`    sobra: ${describe(pair)}`);
        for (const pair of result.expected) if (!result.predicted.has(pair)) console.log(`    falta: ${describe(pair)}`);
      }
      const minimum = fixture.minimums?.[level];
      if (minimum?.precision !== undefined && result.precision < minimum.precision) {
        failures.push(`${file} ${level}: precisión ${result.precision.toFixed(2)} < ${minimum.precision}`);
      }
      if (minimum?.recall !== undefined && result.recall < minimum.recall) {
        failures.push(`${file} ${level}: recall ${result.recall.toFixed(2)} < ${minimum.recall}`);
      }
    }
  }

  if (failures.length) {
    console.error(`\nMétricas por debajo del mínimo:\n- ${failures.join("\n- ")}`);
    process.exitCode = 1;
    return;
  }
  console.log("Métricas de agrupación: dentro de los mínimos de cada fixture.");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
