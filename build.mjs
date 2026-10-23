/*
 * Construye el bundle local de Feedsmith y añade metadatos de compilación.
 */

import { build } from "esbuild";
import { cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";

const outputDirectory = "dist/firefox";

// Copia los recursos estáticos; el JavaScript se genera desde TypeScript.
await cp("src", `${outputDirectory}/src`, {
  recursive: true,
  filter: (path) => {
    const normalizedPath = path.replaceAll("\\", "/");
    return !path.endsWith(".ts") && !path.endsWith(".js")
      && !normalizedPath.endsWith("/assets/locales")
      && !normalizedPath.includes("/assets/locales/");
  }
});
await cp("manifest.json", `${outputDirectory}/manifest.json`);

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
await build({
  entryPoints: ["src/main.ts"],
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

// Los service workers y el documento offscreen siguen siendo scripts clásicos en Firefox y Chrome.
await build({
  entryPoints: ["src/background/background.ts", "src/background/offscreen-parser.ts"],
  bundle: true,
  platform: "browser",
  target: "es2022",
  format: "iife",
  outbase: "src/background",
  outdir: `${outputDirectory}/src/background`
});

// Conserva módulos autónomos para las herramientas de diagnóstico del repositorio.
await mkdir(`${outputDirectory}/src/services`, { recursive: true });
await build({
  entryPoints: ["src/services/entry-grouping.ts"],
  bundle: false,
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
