#!/usr/bin/env node
import { parseArgs } from "node:util";
import process from "node:process";
import * as img from "./lib/image_gen.mjs";
import {
  resolveConfig,
  buildPreparePayload,
  buildInferencePayload,
  buildAnalyzePayload,
  buildRetinascopeCapturePayload,
} from "./lib/http_client.mjs";
import { startSelfTestFixture } from "./lib/self_test_fixture.mjs";
import { getTier1Tests } from "./suites/tier1_features.mjs";
import { getTier2Tests } from "./suites/tier2_edges.mjs";
import { getTier3AndTier4Tests } from "./suites/tier3_tier4_e2e.mjs";

function printHelp() {
  console.log(`CardioVisionAI Opaque-Box E2E Test Runner (Node ${process.version})

Usage:
  node tests/e2e/run.mjs [options]

Options:
  --tier <1|2|3|4>      Run specific tier(s) (repeatable or comma-separated)
  --all                 Run all tiers (1, 2, 3, 4) [default]
  --dry-run             Enumerate tests & verify synthetic image generators without network I/O
  --self-test           Boot ephemeral 127.0.0.1:0 fixture servers & run tests against them
  --ml-url <url>        ML service base URL (env E2E_ML_URL, default http://127.0.0.1:8001)
  --api-url <url>       API gateway base URL (env E2E_API_URL, default http://127.0.0.1:3000)
  --frontend-url <url>  Frontend base URL (env E2E_FRONTEND_URL, default http://127.0.0.1:5173)
  --timeout-ms <ms>     Per-request timeout in ms (env E2E_TIMEOUT_MS, default 60000)
  --filter <substr>     Filter tests by ID, feature, or name (case-insensitive)
  --json                Emit machine-readable JSON summary on stdout
  -h, --help            Show this help message
`);
}

function parseCli(argv) {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      strict: true,
      allowPositionals: false,
      options: {
        tier: { type: "string", multiple: true },
        all: { type: "boolean", default: false },
        "dry-run": { type: "boolean", default: false },
        "self-test": { type: "boolean", default: false },
        "ml-url": { type: "string" },
        "api-url": { type: "string" },
        "frontend-url": { type: "string" },
        "timeout-ms": { type: "string" },
        filter: { type: "string" },
        json: { type: "boolean", default: false },
        help: { type: "boolean", short: "h", default: false },
      },
    });
  } catch (err) {
    console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
    printHelp();
    process.exit(2);
  }

  const values = parsed.values;
  if (values.help) {
    printHelp();
    process.exit(0);
  }

  const selectedTiers = new Set();
  if (values.all || !values.tier || values.tier.length === 0) {
    if (!values.tier || values.tier.length === 0 || values.all) {
      selectedTiers.add(1);
      selectedTiers.add(2);
      selectedTiers.add(3);
      selectedTiers.add(4);
    }
  }
  if (values.tier && values.tier.length > 0 && !values.all) {
    selectedTiers.clear();
    for (const raw of values.tier) {
      for (const part of raw.split(",")) {
        const trimmed = part.trim();
        if (!/^[1-4]$/.test(trimmed)) {
          console.error(`Error: Invalid --tier value "${trimmed}". Expected 1, 2, 3, or 4.`);
          process.exit(2);
        }
        selectedTiers.add(Number(trimmed));
      }
    }
  }

  let timeoutMs;
  if (values["timeout-ms"] !== undefined) {
    timeoutMs = Number(values["timeout-ms"]);
    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
      console.error(`Error: Invalid --timeout-ms value "${values["timeout-ms"]}".`);
      process.exit(2);
    }
  }

  return {
    tiers: Array.from(selectedTiers).sort((a, b) => a - b),
    dryRun: Boolean(values["dry-run"]),
    selfTest: Boolean(values["self-test"]),
    mlUrl: values["ml-url"],
    apiUrl: values["api-url"],
    frontendUrl: values["frontend-url"],
    timeoutMs,
    filter: values.filter ? values.filter.toLowerCase() : null,
    json: Boolean(values.json),
  };
}

function verifyDryRunGenerators() {
  const clean = img.fullFrameCleanJpeg(640, 640);
  const bordered = img.borderedFundusJpeg(800, 1000);
  const blurry = img.blurryFundusJpeg(640, 640);
  const glare = img.glareFundusJpeg(640, 640);
  const lowJpg = img.lowResJpeg(200, 200);
  const rot = img.exifRotatedJpeg();
  const big = img.oversizedBytesJpeg();
  const rgba = img.rgbaRetinaPng(512, 512);
  const mega = img.oversizedDimensionsPng();
  const lowPng = img.lowResPng(200, 200);
  const tiny = img.tinyPng(48, 48);
  const nr = img.nonRetinalPngs();
  const cb = img.corruptBytes();

  const checks = [
    ["fullFrameCleanJpeg", clean[0] === 0xff && clean[1] === 0xd8 && clean[clean.length - 1] === 0xd9],
    ["borderedFundusJpeg", bordered[0] === 0xff && bordered[1] === 0xd8],
    ["blurryFundusJpeg", blurry[0] === 0xff && blurry[1] === 0xd8],
    ["glareFundusJpeg", glare[0] === 0xff && glare[1] === 0xd8],
    ["lowResJpeg", lowJpg[0] === 0xff && lowJpg[1] === 0xd8],
    ["exifRotatedJpeg", rot.includes(Buffer.from("Exif\0\0", "ascii"))],
    ["oversizedBytesJpeg", big.length > 15 * 1024 * 1024],
    ["rgbaRetinaPng", rgba[0] === 0x89 && rgba[25] === 6],
    ["oversizedDimensionsPng", mega.readUInt32BE(16) === 6050 && mega.readUInt32BE(20) === 6050],
    ["lowResPng", lowPng[0] === 0x89 && lowPng[25] === 2],
    ["tinyPng", tiny[0] === 0x89 && tiny.readUInt32BE(16) === 48],
    ["nonRetinalPngs", nr.solidBlack[0] === 0x89 && nr.blueGradient[0] === 0x89 && nr.uncorrelatedNoise[0] === 0x89],
    ["corruptBytes", cb.htmlAsPng.length > 0 && cb.truncatedJpeg.length === 128],
    ["payloadBuilders", Boolean(buildPreparePayload(clean).image_base64 && buildInferencePayload(clean).image_base64 && buildAnalyzePayload(clean).image_base64 && buildRetinascopeCapturePayload(clean).image_sha256)],
  ];

  for (const [name, ok] of checks) {
    if (!ok) {
      throw new Error(`Dry-run generator verification failed for "${name}"`);
    }
  }
  return checks.map(([name]) => name);
}

async function main() {
  const opts = parseCli(process.argv.slice(2));
  const allTests = [...getTier1Tests(), ...getTier2Tests(), ...getTier3AndTier4Tests()];

  let tests = allTests.filter((t) => opts.tiers.includes(t.tier));
  if (opts.filter) {
    tests = tests.filter(
      (t) =>
        t.id.toLowerCase().includes(opts.filter) ||
        t.feature.toLowerCase().includes(opts.filter) ||
        t.name.toLowerCase().includes(opts.filter),
    );
  }

  if (tests.length === 0) {
    console.error("Error: No tests matched the requested --tier / --filter criteria.");
    process.exit(2);
  }

  if (opts.dryRun) {
    const verifiedGenerators = verifyDryRunGenerators();
    const tierCounts = { 1: 0, 2: 0, 3: 0, 4: 0 };
    for (const t of tests) tierCounts[t.tier] = (tierCounts[t.tier] || 0) + 1;

    if (opts.json) {
      console.log(
        JSON.stringify(
          {
            mode: "dry-run",
            tiers: opts.tiers,
            total: tests.length,
            tierCounts,
            verifiedGenerators,
            tests: tests.map((t) => ({ id: t.id, tier: t.tier, feature: t.feature, name: t.name })),
          },
          null,
          2,
        ),
      );
    } else {
      console.log(`Dry-run: ${tests.length} tests selected (T1=${tierCounts[1]}, T2=${tierCounts[2]}, T3=${tierCounts[3]}, T4=${tierCounts[4]})`);
      console.log(`Synthetic image generators verified: ${verifiedGenerators.join(", ")}`);
      for (const t of tests) {
        console.log(`  [T${t.tier}][${t.feature}] ${t.id} — ${t.name}`);
      }
    }
    process.exit(0);
  }

  let fixture = null;
  let config;
  try {
    if (opts.selfTest) {
      fixture = await startSelfTestFixture();
      config = resolveConfig({
        mlUrl: fixture.mlUrl,
        apiUrl: fixture.apiUrl,
        frontendUrl: fixture.frontendUrl,
        timeoutMs: opts.timeoutMs || 30_000,
      });
    } else {
      config = resolveConfig({
        mlUrl: opts.mlUrl,
        apiUrl: opts.apiUrl,
        frontendUrl: opts.frontendUrl,
        timeoutMs: opts.timeoutMs,
      });
    }

    const ctx = {
      ...config,
      isSelfTest: opts.selfTest,
      allTests,
    };

    if (!opts.json) {
      console.log(
        `Running ${tests.length} E2E tests [${opts.selfTest ? "SELF-TEST FIXTURE" : "LIVE"}] ` +
          `(ML=${ctx.mlUrl}, API=${ctx.apiUrl}, FE=${ctx.frontendUrl})`,
      );
    }

    const results = [];
    const suiteStart = Date.now();
    for (const t of tests) {
      const t0 = Date.now();
      try {
        await t.run(ctx);
        const durationMs = Date.now() - t0;
        results.push({ id: t.id, tier: t.tier, feature: t.feature, name: t.name, status: "PASS", durationMs });
        if (!opts.json) {
          console.log(`  PASS  ${t.id} (${durationMs}ms) — ${t.name}`);
        }
      } catch (err) {
        const durationMs = Date.now() - t0;
        const error = err instanceof Error ? err.stack || err.message : String(err);
        results.push({ id: t.id, tier: t.tier, feature: t.feature, name: t.name, status: "FAIL", durationMs, error });
        if (!opts.json) {
          console.error(`  FAIL  ${t.id} (${durationMs}ms) — ${t.name}\n        ${err instanceof Error ? err.message : String(err)}`);
        }
      }
    }

    const passed = results.filter((r) => r.status === "PASS").length;
    const failed = results.length - passed;
    const totalMs = Date.now() - suiteStart;

    if (opts.json) {
      console.log(
        JSON.stringify(
          {
            mode: opts.selfTest ? "self-test" : "live",
            endpoints: { mlUrl: ctx.mlUrl, apiUrl: ctx.apiUrl, frontendUrl: ctx.frontendUrl },
            total: results.length,
            passed,
            failed,
            durationMs: totalMs,
            results,
          },
          null,
          2,
        ),
      );
    } else {
      console.log(`\nSummary: ${passed}/${results.length} passed, ${failed} failed (${totalMs}ms)`);
    }

    process.exitCode = failed === 0 ? 0 : 1;
  } finally {
    if (fixture) {
      await fixture.stop();
    }
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.stack || err.message : String(err));
  process.exit(1);
});
