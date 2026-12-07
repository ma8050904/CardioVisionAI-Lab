const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');

async function verifyModelFiles(modelsDir) {
  const manifestPath = path.join(modelsDir, 'exported_manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const files = new Map(Object.entries(manifest.files));
  const fileCount = files.size;
  if (manifest.schema_version !== 1 || fileCount === 0) {
    throw new Error('afterPack: Missing Core ML file inventory.');
  }

  async function walk(directory) {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const filename = path.join(directory, entry.name);
      const relative = path.relative(modelsDir, filename);
      if (entry.isDirectory()) {
        await walk(filename);
      } else if (relative !== 'exported_manifest.json') {
        const expected = files.get(relative);
        if (!entry.isFile() || !expected || fs.statSync(filename).size !== expected.size_bytes) {
          throw new Error(`afterPack: Unverified Core ML resource ${relative}`);
        }
        const hash = createHash('sha256');
        for await (const chunk of fs.createReadStream(filename)) hash.update(chunk);
        if (hash.digest('hex') !== expected.sha256) {
          throw new Error(`afterPack: SHA-256 mismatch for ${relative}`);
        }
        files.delete(relative);
      }
    }
  }
  await walk(modelsDir);
  if (files.size > 0) {
    throw new Error(`afterPack: Missing Core ML resources: ${[...files.keys()].join(', ')}`);
  }
  return fileCount;
}

function verifyResourceHygiene(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const filename = path.join(directory, entry.name);
    if (entry.name.startsWith('.env') ||
        ['.encryption_key', 'encryption.key', 'retinascope-pairing-key', '.venv', '__pycache__'].includes(entry.name) ||
        /\.(pt|pth|py|pyc|pyo)$/.test(entry.name)) {
      throw new Error(`afterPack: Unexpected legacy or private resource ${filename}`);
    }
    if (entry.isDirectory()) verifyResourceHygiene(filename);
  }
}

module.exports = async function afterPack(context) {
  if (context.electronPlatformName !== 'darwin') throw new Error('CardioVisionAI requires Apple Silicon macOS.');

  const product = context.packager.appInfo.productFilename;
  const bundle = path.join(context.appOutDir, `${product}.app`, 'Contents');
  const resourcesDir = path.join(bundle, 'Resources');
  const apiDir = path.join(resourcesDir, 'artifacts', 'api-server', 'dist');
  const mlDir = path.join(resourcesDir, 'artifacts', 'ml-service-rs');
  const binary = path.join(mlDir, 'cardiovision-server');
  fs.accessSync(binary, fs.constants.X_OK);
  fs.accessSync(path.join(apiDir, 'index.mjs'), fs.constants.R_OK);
  fs.accessSync(path.join(apiDir, 'siri_tts.swift'), fs.constants.R_OK);
  fs.accessSync(path.join(resourcesDir, 'app', 'frontend-build', 'index.html'), fs.constants.R_OK);
  for (const executable of [path.join(bundle, 'MacOS', product), binary]) {
    if (execFileSync('/usr/bin/lipo', ['-archs', executable], { encoding: 'utf8' }).trim() !== 'arm64') {
      throw new Error(`afterPack: Expected arm64 binary at ${executable}`);
    }
  }
  verifyResourceHygiene(resourcesDir);
  const modelFiles = await verifyModelFiles(path.join(mlDir, 'models'));
  console.log(`[afterPack] Verified Apple Silicon runtime and ${modelFiles} Core ML file hashes.`);
};
