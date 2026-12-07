import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const appDir = path.resolve(__dirname, "..");
const srcTauriDir = path.join(appDir, "src-tauri");

function locateAppBundle() {
  const candidates = [
    path.join(
      srcTauriDir,
      "target",
      "aarch64-apple-darwin",
      "release",
      "bundle",
      "macos",
      "Cardio Vision AI.app",
    ),
    path.join(
      srcTauriDir,
      "target",
      "release",
      "bundle",
      "macos",
      "Cardio Vision AI.app",
    ),
  ];
  const found = candidates.find((p) => fs.existsSync(p));
  if (!found) {
    throw new Error(
      `[verify-tauri] Built .app bundle not found in:\n  ${candidates.join("\n  ")}`,
    );
  }
  return found;
}

async function verifyModelFiles(modelsDir) {
  const manifestPath = path.join(modelsDir, "exported_manifest.json");
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  const files = new Map(Object.entries(manifest.files || {}));
  const fileCount = files.size;
  if (manifest.schema_version !== 1 || fileCount === 0) {
    throw new Error("[verify-tauri] Missing Core ML file inventory.");
  }

  async function walk(directory) {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const filename = path.join(directory, entry.name);
      const relative = path.relative(modelsDir, filename);
      if (entry.isDirectory()) {
        await walk(filename);
      } else if (relative !== "exported_manifest.json") {
        const expected = files.get(relative);
        if (
          !entry.isFile() ||
          !expected ||
          fs.statSync(filename).size !== expected.size_bytes
        ) {
          throw new Error(
            `[verify-tauri] Unverified or size-mismatched Core ML resource: ${relative}`,
          );
        }
        const hash = createHash("sha256");
        for await (const chunk of fs.createReadStream(filename)) {
          hash.update(chunk);
        }
        if (hash.digest("hex") !== expected.sha256) {
          throw new Error(`[verify-tauri] SHA-256 mismatch for ${relative}`);
        }
        files.delete(relative);
      }
    }
  }

  await walk(modelsDir);
  if (files.size > 0) {
    throw new Error(
      `[verify-tauri] Missing Core ML resources: ${[...files.keys()].join(", ")}`,
    );
  }
  return fileCount;
}

function verifyResourceHygiene(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const filename = path.join(directory, entry.name);
    if (
      entry.name.startsWith(".env") ||
      entry.name === ".DS_Store" ||
      [
        ".encryption_key",
        "encryption.key",
        "retinascope-pairing-key",
        ".venv",
        "__pycache__",
      ].includes(entry.name) ||
      /\.(pt|pth|py|pyc|pyo|map)$/.test(entry.name)
    ) {
      throw new Error(
        `[verify-tauri] Unexpected private, legacy, or sourcemap resource: ${filename}`,
      );
    }
    if (entry.isDirectory()) verifyResourceHygiene(filename);
  }
}

function resolveSigningIdentity() {
  const explicit = process.env.CARDIO_CODESIGN_IDENTITY || process.env.CSC_NAME;
  if (explicit && explicit.trim()) {
    return {
      hash: explicit.trim(),
      label: explicit.trim(),
      isAdHoc: explicit.trim() === "-",
    };
  }
  try {
    const out = execFileSync("security", ["find-identity", "-v", "-p", "codesigning"], {
      encoding: "utf8",
    });
    const identities = [];
    for (const line of out.split("\n")) {
      const m = line.match(/^\s*\d+\)\s+([0-9A-F]{40})\s+"([^"]+)"/);
      if (m) identities.push({ hash: m[1], label: m[2] });
    }
    const devId = identities.find((id) =>
      id.label.startsWith("Developer ID Application:"),
    );
    if (devId) return { ...devId, isAdHoc: false };
    const appleDev = identities.find((id) =>
      id.label.startsWith("Apple Development:"),
    );
    if (appleDev) return { ...appleDev, isAdHoc: false };
  } catch (err) {
    console.warn(
      `[verify-tauri] Could not query Keychain identities (${err.message}); using ad-hoc.`,
    );
  }
  return { hash: "-", label: "ad-hoc (-)", isAdHoc: true };
}

function signTarget(targetPath, identity) {
  const args = ["--force", "--sign", identity.hash];
  if (!identity.isAdHoc) args.push("--timestamp=none");
  args.push(targetPath);
  execFileSync("codesign", args, { stdio: "inherit" });
}

async function main() {
  const appPath = locateAppBundle();
  const contentsDir = path.join(appPath, "Contents");
  const macOsDir = path.join(contentsDir, "MacOS");
  const resourcesDir = path.join(contentsDir, "Resources");

  const bundleExe = execFileSync(
    "/usr/libexec/PlistBuddy",
    ["-c", "Print :CFBundleExecutable", path.join(contentsDir, "Info.plist")],
    { encoding: "utf8" },
  ).trim();
  const requiredExecutables = [
    path.join(macOsDir, bundleExe),
    path.join(macOsDir, "cardiovision-server"),
    path.join(macOsDir, "cardio-node"),
  ];
  for (const exe of requiredExecutables) {
    fs.accessSync(exe, fs.constants.X_OK);
    const archs = execFileSync("/usr/bin/lipo", ["-archs", exe], {
      encoding: "utf8",
    }).trim();
    if (!archs.split(/\s+/).includes("arm64")) {
      throw new Error(
        `[verify-tauri] Expected arm64 executable at ${exe}, got "${archs}"`,
      );
    }
  }

  const requiredResources = [
    path.join(resourcesDir, "artifacts", "api-server", "dist", "index.mjs"),
    path.join(resourcesDir, "artifacts", "api-server", "dist", "siri_tts.swift"),
    path.join(resourcesDir, "artifacts", "api-server", "package.json"),
    path.join(resourcesDir, "frontend-build", "index.html"),
    path.join(
      resourcesDir,
      "artifacts",
      "ml-service-rs",
      "models",
      "exported_manifest.json",
    ),
  ];
  for (const file of requiredResources) {
    fs.accessSync(file, fs.constants.R_OK);
  }

  verifyResourceHygiene(resourcesDir);
  const modelFiles = await verifyModelFiles(
    path.join(resourcesDir, "artifacts", "ml-service-rs", "models"),
  );
  console.log(
    `[verify-tauri] Verified arm64 binaries, clean resource hygiene, and ${modelFiles} Core ML SHA-256 hashes.`,
  );

  // Bottom-up codesign: sidecar executables first, then outer .app bundle
  const identity = resolveSigningIdentity();
  console.log(`[verify-tauri] Signing bundle bottom-up with: ${identity.label}`);
  signTarget(path.join(macOsDir, "cardiovision-server"), identity);
  signTarget(path.join(macOsDir, "cardio-node"), identity);
  signTarget(appPath, identity);

  execFileSync(
    "codesign",
    ["--verify", "--deep", "--strict", "--verbose=2", appPath],
    { stdio: "inherit" },
  );

  const duKb = Number(
    execFileSync("/usr/bin/du", ["-sk", appPath], { encoding: "utf8" })
      .trim()
      .split(/\s+/)[0],
  );
  const mib = (duKb / 1024).toFixed(1);
  console.log(
    `[verify-tauri] PASSED — ${appPath} (${mib} MiB unpacked, ${modelFiles} verified model files).`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
