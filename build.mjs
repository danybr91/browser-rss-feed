/*
 * Construye el bundle local de Feedsmith y añade metadatos de compilación.
 */

import { build } from "esbuild";
import { cp, readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

const outputDirectory = "dist/firefox";

// Copia los recursos estáticos; los JavaScript solo existen en la carpeta de compilación.
await cp("src", `${outputDirectory}/src`, {
  recursive: true,
  filter: (path) => !path.endsWith(".ts") && !path.endsWith(".js")
});
await cp("manifest.json", `${outputDirectory}/manifest.json`);

// Transpila las fuentes TypeScript a scripts clásicos conservando las rutas del manifiesto.
async function getTypeScriptFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = await Promise.all(entries.map((entry) => {
    const path = join(directory, entry.name);
    return entry.isDirectory()
      ? getTypeScriptFiles(path)
      : entry.name.endsWith(".ts") && !entry.name.endsWith(".d.ts") ? [path] : [];
  }));
  return files.flat();
}

await build({
  entryPoints: await getTypeScriptFiles("src"),
  bundle: false,
  platform: "browser",
  target: "es2022",
  outbase: "src",
  outdir: `${outputDirectory}/src`
});

// Metadata de compilación.
const packageJson = JSON.parse(await readFile("package.json", "utf8"));
const buildInfo = {
  parser: `Feedsmith ${packageJson.dependencies.feedsmith}`,
  bundler: `esbuild ${packageJson.devDependencies.esbuild}`,
  builtAt: new Date().toISOString()
};

// Generación del bundle del parser.
await build({
  stdin: {
    contents: `import { parseFeed } from "feedsmith"; globalThis.RSSFeedParser = parseFeed; globalThis.RSSBuildInfo = ${JSON.stringify(buildInfo)};`,
    resolveDir: process.cwd(),
    sourcefile: "feedsmith-browser.js"
  },
  bundle: true,
  minify: true,
  legalComments: "inline",
  platform: "browser",
  target: "es2022",
  format: "iife",
  outfile: `${outputDirectory}/src/services/feedsmith-bundle.js`
});
