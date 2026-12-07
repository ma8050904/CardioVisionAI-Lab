import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const appDir = path.resolve(__dirname, "..");
const repoRoot = path.resolve(appDir, "..", "..");
const srcTauriDir = path.join(appDir, "src-tauri");
const binariesDir = path.join(srcTauriDir, "binaries");
const stagedResourcesDir = path.join(srcTauriDir, "staged-resources");
const iconsDir = path.join(srcTauriDir, "icons");

const TARGET_TRIPLE = "aarch64-apple-darwin";

function assertArm64Binary(binaryPath, label) {
  if (!fs.existsSync(binaryPath)) {
    throw new Error(`[prepare-tauri] Missing ${label} at ${binaryPath}`);
  }
  const archs = execFileSync("/usr/bin/lipo", ["-archs", binaryPath], {
    encoding: "utf8",
  }).trim();
  if (!archs.split(/\s+/).includes("arm64")) {
    throw new Error(
      `[prepare-tauri] Expected arm64 architecture for ${label}, got "${archs}"`,
    );
  }
}

function linkOrCopyFile(src, dst) {
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  if (fs.existsSync(dst)) fs.rmSync(dst, { force: true });
  try {
    fs.linkSync(src, dst);
  } catch {
    fs.copyFileSync(src, dst);
  }
}

function stageSidecarBinaries() {
  fs.mkdirSync(binariesDir, { recursive: true });

  const mlBinSrc = path.join(
    repoRoot,
    "artifacts",
    "ml-service-rs",
    "target",
    "release",
    "cardiovision-server",
  );
  assertArm64Binary(mlBinSrc, "cardiovision-server");
  const mlBinDst = path.join(binariesDir, `cardiovision-server-${TARGET_TRIPLE}`);
  fs.copyFileSync(mlBinSrc, mlBinDst);
  fs.chmodSync(mlBinDst, 0o755);

  const nodeBinSrc = fs.realpathSync(process.env.CARDIO_NODE_BIN || process.execPath);
  assertArm64Binary(nodeBinSrc, "node");
  const nodeBinDst = path.join(binariesDir, `cardio-node-${TARGET_TRIPLE}`);
  fs.copyFileSync(nodeBinSrc, nodeBinDst);
  fs.chmodSync(nodeBinDst, 0o755);

  console.log(
    `[prepare-tauri] Staged arm64 sidecars: cardiovision-server (${(fs.statSync(mlBinDst).size / 1048576).toFixed(1)} MiB), cardio-node (${(fs.statSync(nodeBinDst).size / 1048576).toFixed(1)} MiB)`,
  );
}

function stageApiServerResources() {
  const apiSrcDir = path.join(repoRoot, "artifacts", "api-server");
  const apiDistSrc = path.join(apiSrcDir, "dist");
  if (!fs.existsSync(path.join(apiDistSrc, "index.mjs"))) {
    throw new Error(
      `[prepare-tauri] Missing ${path.join(apiDistSrc, "index.mjs")}. Run pnpm --filter @workspace/api-server run build first.`,
    );
  }
  const apiDstDir = path.join(stagedResourcesDir, "artifacts", "api-server");
  const apiDistDst = path.join(apiDstDir, "dist");
  fs.mkdirSync(apiDistDst, { recursive: true });

  fs.copyFileSync(
    path.join(apiSrcDir, "package.json"),
    path.join(apiDstDir, "package.json"),
  );

  let copied = 0;
  for (const entry of fs.readdirSync(apiDistSrc, { withFileTypes: true })) {
    if (
      !entry.isFile() ||
      entry.name.endsWith(".map") ||
      entry.name === ".DS_Store"
    ) {
      continue;
    }
    fs.copyFileSync(
      path.join(apiDistSrc, entry.name),
      path.join(apiDistDst, entry.name),
    );
    copied++;
  }
  console.log(
    `[prepare-tauri] Staged ${copied} api-server/dist runtime files (sourcemaps excluded).`,
  );
}

function stagePinnedModels() {
  const modelsSrc = path.join(repoRoot, "artifacts", "ml-service-rs", "models");
  const manifestPath = path.join(modelsSrc, "exported_manifest.json");
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  const entries = Object.entries(manifest.files || {});
  if (manifest.schema_version !== 1 || entries.length === 0) {
    throw new Error("[prepare-tauri] Invalid exported_manifest.json inventory.");
  }

  const modelsDst = path.join(
    stagedResourcesDir,
    "artifacts",
    "ml-service-rs",
    "models",
  );
  fs.mkdirSync(modelsDst, { recursive: true });
  linkOrCopyFile(manifestPath, path.join(modelsDst, "exported_manifest.json"));

  for (const [relativePath, meta] of entries) {
    const src = path.join(modelsSrc, relativePath);
    if (!fs.existsSync(src)) {
      throw new Error(`[prepare-tauri] Missing model file ${relativePath}`);
    }
    const stat = fs.statSync(src);
    if (stat.size !== meta.size_bytes) {
      throw new Error(
        `[prepare-tauri] Size mismatch for ${relativePath}: expected ${meta.size_bytes}, got ${stat.size}`,
      );
    }
    linkOrCopyFile(src, path.join(modelsDst, relativePath));
  }

  console.log(
    `[prepare-tauri] Staged ${entries.length} pinned Core ML model/metadata files + manifest (zero source modifications).`,
  );
}

function ensureIcons() {
  if (fs.existsSync(path.join(iconsDir, "icon.icns"))) {
    return;
  }
  const sourceIcon = path.join(appDir, "build", "icon.png");
  if (!fs.existsSync(sourceIcon)) {
    throw new Error(`[prepare-tauri] Missing icon source ${sourceIcon}`);
  }
  fs.mkdirSync(iconsDir, { recursive: true });
  execFileSync(
    "pnpm",
    ["exec", "tauri", "icon", sourceIcon, "--output", iconsDir],
    {
      cwd: appDir,
      stdio: "inherit",
    },
  );
  console.log("[prepare-tauri] Generated macOS app icons in src-tauri/icons/.");
}

function main() {
  fs.rmSync(stagedResourcesDir, { recursive: true, force: true });
  stageSidecarBinaries();
  stageApiServerResources();
  stagePinnedModels();
  ensureIcons();
}

main();
