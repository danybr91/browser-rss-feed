/*
 * Construye las versiones de Firefox y Chrome y añade metadatos de compilación.
 */

import { build } from "esbuild";
import { cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

// #region Preparación
const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
process.chdir(projectRoot);

function runNode(script, args = []) {
  const result = spawnSync(process.execPath, [script, ...args], { cwd: projectRoot, stdio: "inherit" });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

runNode("scripts/clean.mjs");
runNode("node_modules/typescript/bin/tsc", ["--noEmit"]);
// #endregion

// Algunos paquetes incluyen copias internas sin package.json; en ese caso cuenta el paquete que las contiene.
function findPackageDirectory(file) {
  const ends = [...file.matchAll(/node_modules\/(?:@[^/]+\/)?[^/]+/g)].map((match) => match.index + match[0].length);
  return ends.reverse().map((end) => file.slice(0, end)).find((directory) => existsSync(`${directory}/package.json`));
}

const MIT_LICENSE_TEXT = `Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.`;

// Reúne las licencias de los paquetes npm que acaban dentro de los bundles.
async function writeThirdPartyLicenses(metafiles, directories) {
  const packages = new Set(metafiles.flatMap((metafile) => Object.values(metafile.outputs))
    .flatMap((output) => Object.entries(output.inputs))
    .filter(([, { bytesInOutput }]) => bytesInOutput > 0)
    .map(([file]) => findPackageDirectory(file))
    .filter(Boolean));
  const sections = await Promise.all([...packages].sort().map(async (directory) => {
    const { name, version, license, author } = JSON.parse(await readFile(`${directory}/package.json`, "utf8"));
    const licenseFile = (await readdir(directory)).find((file) => /^licen[sc]e(\.|$)/i.test(file));
    const authorName = typeof author === "string" ? author : author?.name;
    if (!licenseFile && (license !== "MIT" || !authorName)) throw new Error(`Falta el archivo de licencia de ${name}.`);
    const text = licenseFile
      ? (await readFile(`${directory}/${licenseFile}`, "utf8")).trim()
      : `The package declares the MIT license but ships no license file. Standard text:\n\nCopyright (c) ${authorName}\n\n${MIT_LICENSE_TEXT}`;
    return `${name} ${version} (${license})\n\n${text}\n`;
  }));
  if (!sections.length) throw new Error("No se encontraron licencias de terceros en los bundles.");
  const content = sections.join(`\n${"-".repeat(72)}\n\n`);
  await Promise.all(directories.map((directory) => writeFile(path.join(directory, "THIRD_PARTY_LICENSES.txt"), content)));
}

// #region Firefox
const outputDirectory = "dist/firefox";

// Copia los recursos estáticos; el JavaScript se genera desde TypeScript.
await cp("src", `${outputDirectory}/src`, {
  recursive: true,
  filter: (path) => {
    const normalizedPath = path.replaceAll("\\", "/");
    return !path.endsWith(".ts") && !path.endsWith(".js")
      && !normalizedPath.endsWith("/background/offscreen-parser.html")
      && !normalizedPath.endsWith("/assets/locales")
      && !normalizedPath.includes("/assets/locales/");
  }
});
await cp("manifest.json", `${outputDirectory}/manifest.json`);

// Ensambla las vistas durante el build: el runtime solo carga HTML empaquetado.
const viewFiles = [
  "src/ui/reader/reader.html",
  "src/ui/reader/context-menus.html",
  "src/ui/settings/settings.html",
  "src/ui/settings/sources/list/list.html",
  "src/ui/settings/general/general.html",
  "src/ui/settings/experimental/experimental.html",
  "src/ui/settings/backup/backup.html",
  "src/ui/settings/sources/form/form.html"
];
const [mainHtml, dialogHtml, importer, reader, contextMenus, settingsShell, sourceList, generalSettings, experimentalSettings, backupSettings, sourceForm] = await Promise.all([
  readFile("src/main.html", "utf8"),
  readFile("src/dialog.html", "utf8"),
  readFile("src/ui/importer/importer.html", "utf8"),
  ...viewFiles.map((file) => readFile(file, "utf8"))
]);
if (!settingsShell.includes("<!-- SETTINGS_PAGES -->") || !mainHtml.includes("<!-- APP_VIEWS -->") || !dialogHtml.includes("<!-- DIALOG_IMPORT_VIEW -->")) {
  throw new Error("Falta un marcador necesario para ensamblar las vistas.");
}
const settings = settingsShell.replace("<!-- SETTINGS_PAGES -->", `${sourceList}${generalSettings}${experimentalSettings}${backupSettings}${sourceForm}`);
const assembledMainHtml = mainHtml.replace("<!-- APP_VIEWS -->", `${reader}${contextMenus}${settings}`);
await writeFile(`${outputDirectory}/src/main.html`, assembledMainHtml);
await writeFile(`${outputDirectory}/src/dialog.html`, dialogHtml.replace("<!-- DIALOG_IMPORT_VIEW -->", importer));

// Los catálogos fuente son planos; WebExtensions requiere { message } en el paquete final.
const sourceLocales = "src/assets/locales";
const localeFiles = await readdir(sourceLocales);
for (const file of localeFiles) {
  await rm(`${outputDirectory}/src/assets/locales/${file}`, { force: true });
  if (!file.endsWith(".json")) continue;
  const locale = file.slice(0, -".json".length);
  const translations = JSON.parse(await readFile(`${sourceLocales}/${file}`, "utf8"));
  const messages = Object.fromEntries(Object.entries(translations).map(([key, message]) => [key, { message }]));
  const localeDirectory = `${outputDirectory}/_locales/${locale}`;
  await mkdir(localeDirectory, { recursive: true });
  await writeFile(`${localeDirectory}/messages.json`, `${JSON.stringify(messages, null, 2)}\n`);
}

// Metadata de compilación.
const packageJson = JSON.parse(await readFile("package.json", "utf8"));
const buildInfo = {
  parser: `Feedsmith ${packageJson.dependencies.feedsmith}`,
  bundler: `esbuild ${packageJson.devDependencies.esbuild}`,
  builtAt: new Date().toISOString()
};

const buildInfoPlugin = {
  name: "build-info",
  setup(builder) {
    builder.onResolve({ filter: /^virtual:build-info$/ }, () => ({ path: "build-info", namespace: "generated" }));
    builder.onLoad({ filter: /.*/, namespace: "generated" }, () => ({
      contents: `export const buildInfo = ${JSON.stringify(buildInfo)};`,
      loader: "js"
    }));
  }
};

// La UI carga como módulos después de montar sus vistas; los imports se parten en chunks locales.
const mainBuild = await build({
  entryPoints: ["src/main.ts"],
  metafile: true,
  bundle: true,
  splitting: true,
  platform: "browser",
  target: "es2022",
  format: "esm",
  entryNames: "main",
  chunkNames: "chunks/[name]-[hash]",
  outdir: `${outputDirectory}/src`,
  plugins: [buildInfoPlugin]
});
await build({
  entryPoints: ["src/dialog.ts"],
  bundle: true,
  platform: "browser",
  target: "es2022",
  format: "esm",
  outfile: `${outputDirectory}/src/dialog.js`
});

// Firefox analiza en su contexto de fondo; Chrome delega DOMParser al documento offscreen.
const backgroundBuild = await build({
  entryPoints: ["src/background/background.ts"],
  metafile: true,
  bundle: true,
  platform: "browser",
  target: "es2022",
  format: "iife",
  outbase: "src/background",
  outdir: `${outputDirectory}/src/background`,
  minifySyntax: true,
  define: { __FIREFOX_BUILD__: "true" }
});

// Conserva módulos autónomos para las herramientas de diagnóstico del repositorio.
await mkdir(`${outputDirectory}/src/services`, { recursive: true });
await build({
  entryPoints: ["src/services/entry-grouping.ts"],
  bundle: true,
  platform: "browser",
  target: "es2022",
  format: "esm",
  outfile: `${outputDirectory}/src/services/entry-grouping.mjs`
});
await build({
  entryPoints: ["src/services/feed-parser.ts"],
  bundle: true,
  platform: "browser",
  target: "es2022",
  format: "esm",
  outfile: `${outputDirectory}/src/services/feed-parser.mjs`
});
await build({
  entryPoints: ["src/services/similar-groups-cache.ts"],
  bundle: true,
  platform: "browser",
  target: "es2022",
  format: "esm",
  outfile: `${outputDirectory}/src/services/similar-groups-cache.mjs`
});
// #endregion

// #region Chrome
const chromeDirectory = path.join(projectRoot, "dist", "chrome");
const [chromeManifest, firefoxManifest] = await Promise.all([
  readFile(path.join(projectRoot, "manifest.chrome.json"), "utf8").then(JSON.parse),
  readFile(path.join(projectRoot, "manifest.json"), "utf8").then(JSON.parse)
]);

chromeManifest.version = firefoxManifest.version;
await mkdir(chromeDirectory, { recursive: true });
await cp(path.join(outputDirectory, "src"), path.join(chromeDirectory, "src"), { recursive: true, force: true });
await cp(path.join(outputDirectory, "_locales"), path.join(chromeDirectory, "_locales"), { recursive: true, force: true });
await cp(
  path.join(projectRoot, "src/background/offscreen-parser.html"),
  path.join(chromeDirectory, "src/background/offscreen-parser.html")
);
await cp(path.join(projectRoot, "README.md"), path.join(chromeDirectory, "README.md"));
await writeFile(path.join(chromeDirectory, "manifest.json"), `${JSON.stringify(chromeManifest, null, 2)}\n`);

// Chrome service workers no tienen DOMParser y usan el documento offscreen.
await build({
  entryPoints: [
    path.join(projectRoot, "src/background/background.ts"),
    path.join(projectRoot, "src/background/offscreen-parser.ts")
  ],
  bundle: true,
  platform: "browser",
  target: "es2022",
  format: "iife",
  outbase: path.join(projectRoot, "src/background"),
  outdir: path.join(chromeDirectory, "src/background"),
  define: { __FIREFOX_BUILD__: "false" }
});
await writeThirdPartyLicenses([mainBuild.metafile, backgroundBuild.metafile], [outputDirectory, chromeDirectory]);
// #endregion
