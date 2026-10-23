/*
 * Construye el bundle local de Feedsmith y añade metadatos de compilación.
 */

import { build } from "esbuild";
import { readFile } from "node:fs/promises";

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
  outfile: "src/services/feedsmith-bundle.js"
});
