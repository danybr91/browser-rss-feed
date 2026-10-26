/* Ejecuta el benchmark comparativo de parsers ubicado en tests/benchmarks. */
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

// #region Ejecución
const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const benchmarkDirectory = path.join(projectRoot, "tests/benchmarks/parser-compare");
const result = spawnSync(process.execPath, ["benchmark.js"], {
  cwd: benchmarkDirectory,
  stdio: "inherit"
});

if (result.error) throw result.error;
if (result.status !== 0) process.exit(result.status ?? 1);
// #endregion
