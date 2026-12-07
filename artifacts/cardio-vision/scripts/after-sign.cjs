const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

/**
 * Resolve the best available local macOS code-signing identity from the Keychain
 * while never failing when no distribution certificate is present.
 * Preference: explicit CARDIO_CODESIGN_IDENTITY/CSC_NAME -> Developer ID Application -> Apple Development -> ad-hoc ('-').
 */
function resolveSigningIdentity() {
  const explicit = process.env.CARDIO_CODESIGN_IDENTITY || process.env.CSC_NAME;
  if (explicit && explicit.trim()) {
    return { hash: explicit.trim(), label: explicit.trim(), isAdHoc: explicit.trim() === '-' };
  }

  try {
    const out = execFileSync('security', ['find-identity', '-v', '-p', 'codesigning'], {
      encoding: 'utf8'
    });
    const identities = [];
    for (const line of out.split('\n')) {
      const m = line.match(/^\s*\d+\)\s+([0-9A-F]{40})\s+"([^"]+)"/);
      if (m) {
        identities.push({ hash: m[1], label: m[2] });
      }
    }
    const devId = identities.find((id) => id.label.startsWith('Developer ID Application:'));
    if (devId) return { ...devId, isAdHoc: false };
    const appleDev = identities.find((id) => id.label.startsWith('Apple Development:'));
    if (appleDev) return { ...appleDev, isAdHoc: false };
  } catch (err) {
    console.warn(`[afterSign] Could not query Keychain identities (${err.message}); falling back to ad-hoc.`);
  }

  return { hash: '-', label: 'ad-hoc (-)', isAdHoc: true };
}

function isMachOFile(filePath) {
  let fd;
  try {
    const stat = fs.lstatSync(filePath);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size < 8) return false;
    fd = fs.openSync(filePath, 'r');
    const buf = Buffer.alloc(8);
    if (fs.readSync(fd, buf, 0, 8, 0) < 8) return false;
    const magic = buf.readUInt32BE(0);
    if (
      magic === 0xfeedface ||
      magic === 0xcefaedfe ||
      magic === 0xfeedfacf ||
      magic === 0xcffaedfe
    ) {
      return true;
    }
    // Universal Mach-O shares 0xcafebabe with Java .class; real fat Mach-O headers have small nfat_arch (< 20).
    if (magic === 0xcafebabe || magic === 0xbebafeca) {
      const nfat = magic === 0xcafebabe ? buf.readUInt32BE(4) : buf.readUInt32LE(4);
      return nfat > 0 && nfat < 20;
    }
    return false;
  } catch {
    return false;
  } finally {
    if (fd !== undefined) {
      try {
        fs.closeSync(fd);
      } catch {}
    }
  }
}

function collectInnerMachOs(dir, excludedFiles, results = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isSymbolicLink()) continue;
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectInnerMachOs(fullPath, excludedFiles, results);
    } else if (!excludedFiles.has(fullPath) && isMachOFile(fullPath)) {
      results.push(fullPath);
    }
  }
  return results;
}

function signTarget(targetPath, identity) {
  const args = ['--force', '--sign', identity.hash];
  // Local Apple Development certs cannot be notarized; omit Hardened Runtime (V8 JIT would require
  // provisioning entitlements) and omit TSA timestamps so offline/local signing stays deterministic.
  if (!identity.isAdHoc) {
    args.push('--timestamp=none');
  }
  args.push('--preserve-metadata=entitlements', targetPath);
  execFileSync('codesign', args, { stdio: 'inherit' });
}

/**
 * Electron-builder afterSign hook:
 * Performs bottom-up signing across the native ML executable, Electron helper libraries,
 * Frameworks, Helper apps, and the outer bundle using an available local certificate or '-' ad-hoc.
 */
module.exports = async function afterSign(context) {
  const { appOutDir, electronPlatformName } = context;
  if (electronPlatformName !== 'darwin') return;

  const appBundle = fs
    .readdirSync(appOutDir)
    .find((name) => name.endsWith('.app'));
  if (!appBundle) {
    throw new Error(`afterSign: No .app bundle found in ${appOutDir}`);
  }

  const appPath = path.join(appOutDir, appBundle);
  const identity = resolveSigningIdentity();
  const frameworksDir = path.join(appPath, 'Contents', 'Frameworks');
  const bundleTargets = [];
  const bundleMainExecutables = new Set();

  const mainMacOsDir = path.join(appPath, 'Contents', 'MacOS');
  if (fs.existsSync(mainMacOsDir)) {
    for (const f of fs.readdirSync(mainMacOsDir)) {
      bundleMainExecutables.add(path.join(mainMacOsDir, f));
    }
  }

  if (fs.existsSync(frameworksDir)) {
    const entries = fs.readdirSync(frameworksDir);
    for (const entry of entries) {
      if (entry.endsWith('.framework')) {
        const fwName = entry.slice(0, -'.framework'.length);
        const versionA = path.join(frameworksDir, entry, 'Versions', 'A');
        const fwTarget = fs.existsSync(versionA) ? versionA : path.join(frameworksDir, entry);
        bundleTargets.push(fwTarget);
        bundleMainExecutables.add(path.join(fwTarget, fwName));
      }
    }
    for (const entry of entries) {
      if (entry.endsWith('.app')) {
        const helperApp = path.join(frameworksDir, entry);
        bundleTargets.push(helperApp);
        const helperMacOs = path.join(helperApp, 'Contents', 'MacOS');
        if (fs.existsSync(helperMacOs)) {
          for (const f of fs.readdirSync(helperMacOs)) {
            bundleMainExecutables.add(path.join(helperMacOs, f));
          }
        }
      }
    }
  }
  bundleTargets.push(appPath);

  console.log(`[afterSign] Signing ${appBundle} bottom-up with identity: ${identity.label}`);

  const innerMachOs = identity.isAdHoc
    ? []
    : collectInnerMachOs(path.join(appPath, 'Contents'), bundleMainExecutables).sort(
        (a, b) => b.length - a.length
      );
  if (innerMachOs.length > 0) {
    console.log(`[afterSign] Signing ${innerMachOs.length} nested Mach-O binaries...`);
    for (const binPath of innerMachOs) {
      signTarget(binPath, identity);
    }
  }

  for (const target of bundleTargets) {
    signTarget(target, identity);
  }

  console.log(`[afterSign] Verifying bundle signature (${appBundle})...`);
  execFileSync('codesign', ['--verify', '--deep', '--strict', '--verbose=2', appPath], {
    stdio: 'inherit'
  });
};
