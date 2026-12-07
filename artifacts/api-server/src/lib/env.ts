import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

let envLoaded = false;

function findRepoRoot(): string {
  const candidates: string[] = [];
  const runtimeDir = (globalThis as { __dirname?: string }).__dirname;
  if (runtimeDir) {
    candidates.push(runtimeDir);
  }
  try {
    candidates.push(path.dirname(fileURLToPath(import.meta.url)));
  } catch {
    // ignore
  }
  candidates.push(process.cwd());

  for (const startDir of candidates) {
    let dir = path.resolve(startDir);
    for (let depth = 0; depth < 7; depth++) {
      if (fs.existsSync(path.join(dir, "pnpm-workspace.yaml"))) {
        return dir;
      }
      const parent = path.dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
  }
  return process.cwd();
}

function loadEnvFileIfPresent(filePath: string): void {
  if (!filePath || !fs.existsSync(filePath)) return;
  let content: string;
  try {
    content = fs.readFileSync(filePath, "utf8");
  } catch {
    return;
  }

  for (const rawLine of content.split(/\r?\n/)) {
    let line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    if (line.startsWith("export ")) {
      line = line.slice("export ".length).trim();
    }
    const eqIdx = line.indexOf("=");
    if (eqIdx <= 0) continue;

    const key = line.slice(0, eqIdx).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;

    // Never overwrite already-set non-empty environment variables
    const existing = process.env[key];
    if (existing !== undefined && existing !== "") continue;

    let value = line.slice(eqIdx + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
      (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
    ) {
      value = value.slice(1, -1);
    }
    process.env[key] = value;
  }
}

export function loadEnvOnce(): void {
  if (envLoaded) return;
  envLoaded = true;

  const userEnvPath =
    process.env["CARDIO_USER_ENV_PATH"] ||
    path.join(os.homedir(), ".cardiovision.env");

  if (process.env["CARDIO_PACKAGED"] === "1") {
    loadEnvFileIfPresent(userEnvPath);
    return;
  }

  const repoRoot = findRepoRoot();
  const candidates = [
    path.join(repoRoot, "artifacts", "api-server", ".env"),
    path.join(repoRoot, ".env"),
    path.join(repoRoot, "artifacts", "ml-service", ".env"),
    userEnvPath,
  ];

  for (const candidate of candidates) {
    loadEnvFileIfPresent(candidate);
  }
}

loadEnvOnce();
