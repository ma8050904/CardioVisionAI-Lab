import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build as esbuild } from "esbuild";
import esbuildPluginPino from "esbuild-plugin-pino";
import { rm, readdir, readFile, writeFile, copyFile } from "node:fs/promises";
import { existsSync } from "node:fs";

// Plugins (e.g. 'esbuild-plugin-pino') may use `require` to resolve dependencies
globalThis.require = createRequire(import.meta.url);

const artifactDir = path.dirname(fileURLToPath(import.meta.url));

async function buildAll() {
  const distDir = path.resolve(artifactDir, "dist");
  await rm(distDir, { recursive: true, force: true });

  await esbuild({
    entryPoints: [path.resolve(artifactDir, "src/index.ts")],
    platform: "node",
    bundle: true,
    format: "esm",
    outdir: distDir,
    outExtension: { ".js": ".mjs" },
    logLevel: "info",
    external: [
      "*.node",
      "fsevents"
    ],
    sourcemap: "linked",
    plugins: [
      // pino relies on workers to handle logging, instead of externalizing it we use a plugin to handle it
      esbuildPluginPino({ transports: ["pino-pretty"] })
    ],
    // Make sure packages that are cjs only (e.g. express) but are bundled continue to work in our esm output file
    banner: {
      js: `import { createRequire as __bannerCrReq } from 'node:module';
import __bannerPath from 'node:path';
import __bannerUrl from 'node:url';

globalThis.require = __bannerCrReq(import.meta.url);
globalThis.__filename = __bannerUrl.fileURLToPath(import.meta.url);
globalThis.__dirname = __bannerPath.dirname(globalThis.__filename);
    `,
    },
  });

  // Make esbuild-plugin-pino worker paths portable across machines by replacing
  // the build-time absolute distDir string with runtime globalThis.__dirname.
  const entries = await readdir(distDir);
  const bakedDirLiteral = `const outputDir = ${JSON.stringify(distDir)};`;
  for (const name of entries) {
    if (!name.endsWith(".mjs")) continue;
    const filePath = path.join(distDir, name);
    const content = await readFile(filePath, "utf8");
    if (content.includes(bakedDirLiteral)) {
      await writeFile(
        filePath,
        content.split(bakedDirLiteral).join("const outputDir = globalThis.__dirname;"),
        "utf8"
      );
    }
  }

  const siriSrcCandidates = [
    path.resolve(artifactDir, "src/assets/siri_tts.swift"),
    path.resolve(artifactDir, "../ml-service/siri_tts.swift"),
  ];
  const siriSrc = siriSrcCandidates.find((p) => existsSync(p));
  if (!siriSrc) {
    throw new Error(`siri_tts.swift not found in ${siriSrcCandidates.join(", ")}`);
  }
  await copyFile(siriSrc, path.join(distDir, "siri_tts.swift"));
}

buildAll().catch((err) => {
  console.error(err);
  process.exit(1);
});
