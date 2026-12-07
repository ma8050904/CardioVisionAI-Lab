"""Verify native HTTP parity, the original fundus test cases, and request soak."""

import argparse
import base64
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
import importlib.util
import json
from pathlib import Path
import statistics
import subprocess
import sys
import time
import unittest
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from gate3_compare import Comparison, load_json

RUST = Path(__file__).resolve().parent
ROOT = RUST.parents[1]
PYTHON = ROOT / "artifacts/ml-service"
DEFAULT_REFERENCE = PYTHON / "golden_baseline.json"


def request(url, path, payload=None, data=None):
    if payload is not None:
        data = json.dumps(payload).encode()
    headers = {"Content-Type": "application/json"} if data is not None else {}
    req = Request(url + path, data=data, headers=headers)
    try:
        with urlopen(req, timeout=120) as response:
            return response.status, json.load(response)
    except HTTPError as response:
        with response:
            body = response.read()
            return response.code, json.loads(body) if body.startswith(b"{") else None


def encoded(path):
    return base64.b64encode(path.read_bytes()).decode("ascii")


def run_fundus_tests(url):
    sys.path.insert(0, str(PYTHON))
    from fundus_prepare import PreparedFundus, PreparationRejected

    path = PYTHON / "tests/test_fundus_prepare.py"
    spec = importlib.util.spec_from_file_location("fundus_http_cases", path)
    test_module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(test_module)

    def prepare(raw):
        status, body = request(url, "/prepare-retinascope", {
            "image_base64": base64.b64encode(raw).decode("ascii"),
        })
        if status == 422:
            raise PreparationRejected(body["detail"])
        if status != 200:
            raise AssertionError(f"unexpected preparation response HTTP {status}")
        return PreparedFundus(base64.b64decode(body["image_base64"], validate=True),
                              tuple(body["roi_box"]), body["quality"])

    test_module.prepare_original = prepare
    suite = unittest.defaultTestLoader.loadTestsFromModule(test_module)
    return unittest.TextTestRunner(verbosity=1).run(suite).wasSuccessful()


def compare_http(url, python_url, reference, manifest):
    comparison = Comparison(manifest)
    for name, golden in reference["samples"].items():
        payload = {
            "image_base64": encoded(ROOT / golden["image_path"]),
            "lang": "en", **golden["clinical_inputs"],
        }
        accepted = golden["expected_outcome"] == "ACCEPTED"
        expected = (200, golden["inference_response"]) if accepted else (422, {"detail": golden["rejection"]["detail"]})
        actual = request(url, "/inference", payload)
        comparison.tree(expected[0], actual[0], f"{name}.http_status")
        comparison.tree(expected[1], actual[1], f"{name}.response")
        if python_url:
            shadow = request(python_url, "/inference", payload)
            comparison.tree(shadow[0], actual[0], f"{name}.shadow_status")
            comparison.tree(shadow[1], actual[1], f"{name}.response")

    for route, payload, status in [
        ("/inference", {}, 422),
        ("/inference", {"image_base64": "invalid!"}, 400),
        ("/prepare-retinascope", {"image_base64": "invalid!"}, 400),
        ("/email", {}, 404),
        ("/llm-insights", {}, 404),
    ]:
        actual, _ = request(url, route, payload)
        comparison.tree(status, actual, f"{route}.negative_status")
    for failure in comparison.failures:
        print(f"{failure['field']}: {failure['detail']}")
    return {
        "samples": len(reference["samples"]),
        "checked_fields": comparison.checked,
        "matching_boxes": comparison.matched_boxes,
        "failed_fields": len(comparison.failures),
        "live_python_shadow": bool(python_url),
    }


def soak(rust_url, reference, pid):
    cases = [
        reference["samples"][name] for name in
        ("001_male_65", "moderate_male_65", "rect_moderate_832x512")
    ]
    jobs = [
        ("/inference", json.dumps({
            "image_base64": encoded(ROOT / sample["image_path"]), "lang": "en",
            **sample["clinical_inputs"],
        }).encode(), sample["inference_response"]["diagnosis"])
        for sample in cases
    ]
    prep = reference["prepare_retinascope_cases"]["prep_unmodified_640x640"]
    original = encoded(ROOT / prep["image_path"])
    prepare_job = ("/prepare-retinascope", json.dumps({"image_base64": original}).encode(), original)
    health_job = ("/health", None, pid)

    def send(job):
        path, payload, expected = job
        start = time.monotonic()
        status, body = request(rust_url, path, data=payload)
        elapsed_ms = (time.monotonic() - start) * 1000
        if status != 200:
            raise AssertionError(f"{path}: HTTP {status}")
        if path == "/inference":
            assert body["diagnosis"] == expected and body["risk_percent"] is None
            assert body["segformer_summary"]["status"] == "SEGMENTED"
        elif path == "/prepare-retinascope":
            assert body["image_base64"] == expected
        else:
            assert body["model_loaded"] and body["pid"] == expected
        return path, elapsed_ms

    def rss():
        return int(subprocess.check_output(["ps", "-o", "rss=", "-p", str(pid)]).strip()) / 1024

    for _ in range(3):
        for job in (*jobs, prepare_job):
            send(job)
    rss_samples = [rss()]
    completed = []
    with ThreadPoolExecutor(max_workers=16) as pool:
        for index in range(13):
            batch = [jobs[(index + i) % len(jobs)] for i in range(16)]
            completed.extend(pool.map(send, [*batch, prepare_job, health_job]))
            rss_samples.append(rss())
            print(f"Soak {index + 1:02d}/13: {len(completed)} successful, {rss_samples[-1]:.2f} MiB",
                  flush=True)
    requests = Counter(path for path, _ in completed)
    latency = [time for path, time in completed if path == "/inference"]
    steady_range = max(rss_samples[-6:]) - min(rss_samples[-6:])
    return {
        "requests": dict(requests),
        "rss_mib": rss_samples,
        "last_six_batch_rss_range_mib": steady_range,
        "inference_queue_and_runtime_median_ms": statistics.median(latency),
        "inference_queue_and_runtime_p95_ms": statistics.quantiles(latency, n=20)[-1],
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("rust_url")
    parser.add_argument("--python-url")
    parser.add_argument("--soak", action="store_true")
    parser.add_argument("--report", type=Path)
    args = parser.parse_args()
    rust_url = args.rust_url.rstrip("/")
    reference = load_json(DEFAULT_REFERENCE)
    manifest = load_json(RUST / "models/exported_manifest.json")
    status, health = request(rust_url, "/health")
    assert status == 200 and health["model_loaded"] is True and health["model_loading"] is False
    assert health["device"] == "coreml"
    assert health["model_manifest"] == manifest["model_manifest"]
    assert health["pid"] > 0 and "runtime_id" in health
    report = compare_http(rust_url, args.python_url, reference, manifest)
    report["original_fundus_suite_pass"] = run_fundus_tests(rust_url)
    if args.soak and report["failed_fields"] == 0 and report["original_fundus_suite_pass"]:
        report["soak"] = soak(rust_url, reference, health["pid"])
    text = json.dumps(report, indent=2)
    if args.report:
        args.report.write_text(text + "\n")
    print(text)
    return 1 if report["failed_fields"] or not report["original_fundus_suite_pass"] else 0


if __name__ == "__main__":
    raise SystemExit(main())
