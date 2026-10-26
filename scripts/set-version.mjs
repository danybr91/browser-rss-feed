/*
 * Incrementa o establece la versión en los manifiestos de Firefox y Chrome.
 */
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const manifestPaths = ["manifest.json", "manifest.chrome.json"];
const manifests = await Promise.all(manifestPaths.map(async (file) => ({
  file,
  data: JSON.parse(await readFile(path.join(projectRoot, file), "utf8"))
})));
const [firefoxManifest, chromeManifest] = manifests.map(({ data }) => data);

if (firefoxManifest.version !== chromeManifest.version) {
  throw new Error("Los manifiestos tienen versiones distintas. Sincronízalas antes de continuar.");
}

const currentVersion = firefoxManifest.version;

// #region Consulta o cambio
const nextVersion = process.argv[2];
if (!nextVersion) {
  console.log(`Versión actual: ${currentVersion}`);
  console.log("Para cambiarla: npm run set-version -- X.Y.Z");
  process.exit(0);
}
if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(nextVersion)) {
  throw new Error(`Versión no válida: ${nextVersion}. Usa npm run set-version -- X.Y.Z.`);
}

for (const { file, data } of manifests) {
  data.version = nextVersion;
  await writeFile(path.join(projectRoot, file), `${JSON.stringify(data, null, 2)}\n`);
}

console.log(`Versión actualizada: ${currentVersion} → ${nextVersion}`);
// #endregion
