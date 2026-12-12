/* Ejecuta el build de diagnóstico y agrupa las comprobaciones automatizadas. */
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
// #region Comprobaciones
const commands = [
  "scripts/build.mjs",
  "scripts/test/prueba-parser.mjs",
  "scripts/test/prueba-niveles-similitud.js",
  "scripts/test/prueba-umbrales-es.js",
  "scripts/test/prueba-urda.js",
  "scripts/test/prueba-porcentaje-niveles.js",
  "scripts/test/prueba-coletillas.js",
  "scripts/test/prueba-anidamiento-niveles.js",
  "scripts/test/prueba-enlaces.js",
  "scripts/test/prueba-metricas-agrupacion.js"
];

for (const script of commands) {
  const result = spawnSync(process.execPath, [script], { cwd: projectRoot, stdio: "inherit" });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

console.log("Todas las comprobaciones han terminado correctamente.");
// #endregion
