/*
 * Prepara el directorio de Chrome usando el build común de Firefox como base.
 */
import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const outputDirectory = path.join(projectRoot, "dist", "chrome");
const sourceDirectory = path.join(projectRoot, "dist", "firefox");
const [chromeManifest, firefoxManifest] = await Promise.all([
  readFile(path.join(projectRoot, "manifest.chrome.json"), "utf8").then(JSON.parse),
  readFile(path.join(projectRoot, "manifest.json"), "utf8").then(JSON.parse)
]);

chromeManifest.version = firefoxManifest.version;
await mkdir(outputDirectory, { recursive: true });
await cp(path.join(sourceDirectory, "src"), path.join(outputDirectory, "src"), { recursive: true, force: true });
await cp(path.join(sourceDirectory, "_locales"), path.join(outputDirectory, "_locales"), { recursive: true, force: true });
await cp(path.join(projectRoot, "README.md"), path.join(outputDirectory, "README.md"));
await writeFile(path.join(outputDirectory, "manifest.json"), `${JSON.stringify(chromeManifest, null, 2)}\n`);
