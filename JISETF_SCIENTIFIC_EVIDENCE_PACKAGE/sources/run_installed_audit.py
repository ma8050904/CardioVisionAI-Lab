"""Run the installed Tauri package in an isolated profile, with local reporting."""
import argparse
import base64
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
import os
from pathlib import Path
import re
import signal
import socket
import subprocess
import tempfile
import time
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

PACKAGE = Path(__file__).resolve().parents[1]
REPO = PACKAGE.parent
DEST = PACKAGE / "supporting_evidence/current"
DEMO = PACKAGE / "supporting_evidence/demo_inputs"
STAGING = REPO / "isef-medgemma-staging"


def elapsed(start):
    return round((time.monotonic() - start) * 1000, 3)


def request(url, payload=None):
    data = json.dumps(payload, separators=(",", ":")).encode() if payload is not None else None
    return urlopen(Request(url, data=data, headers={"Content-Type": "application/json"}), timeout=135)


def get(url):
    try:
        with request(url) as response:
            return response.status, json.load(response)
    except HTTPError as error:
        return error.code, None


def secure_report(ui, profile, frames):
    report = frames["local"]["report_id"]
    token = frames["done"]["reportToken"]
    path = f"{ui}/api/cardio/report/{report}"
    status, result = get(path + "?" + urlencode({"token": token}))
    report_path = profile / "reports" / (report + ".json")
    encrypted = report_path.read_text() if report_path.is_file() else ""
    return {
        "token_http": status,
        "missing_token_http": get(path)[0],
        "wrong_token_http": get(path + "?token=" + "0" * 32)[0],
        "encrypted_payload_format": bool(re.fullmatch(r"[a-f0-9]{32}:[a-f0-9]{32}:[a-f0-9]+", encrypted)),
        "matches_stream": bool(result and result.get("explanation") == frames["insights"].get("explanation")),
        "persisted_risk_is_null": bool(result and "risk_percent" in result and result["risk_percent"] is None),
    }


def summary(body):
    quality = body.get("quality") or {}
    vascular = body.get("vascular_biomarkers") or {}
    avr = vascular.get("avr")
    association = body.get("cvd_experimental") or {}
    fusion = association.get("multimodal_fusion") or {}
    return {
        "diagnosis": body.get("diagnosis"), "confidence": body.get("confidence"),
        "quality": {key: quality.get(key) for key in (
            "is_acceptable", "status", "quality_label", "reason", "eyeq_shadow_rejected")},
        "risk_field_present_and_null": "risk_percent" in body and body["risk_percent"] is None,
        "avr": avr, "vascular_keys": list(vascular),
        "fusion_mode": fusion.get("mode"), "fusion_status": fusion.get("status"),
        "overlays": {key: bool(body.get(key)) for key in ("gradcam_base64", "vessel_base64",
                     "yolo_base64", "segformer_base64")},
        "yolo_boxes": len(body.get("yolo_boxes") or []),
    }


def native(ml, payload):
    start = time.monotonic()
    try:
        with request(ml + "/inference", payload) as response:
            data = response.read()
            ms = elapsed(start)
        return {"http": 200, "inference_ms": ms, **summary(json.loads(data))}
    except HTTPError as error:
        return {"http": error.code, "inference_ms": elapsed(start), "detail": error.read().decode()[:500]}


def full(ui, profile, payload):
    frames, timing = {}, {}
    start = time.monotonic()
    try:
        with request(ui + "/api/cardio/analyze", payload) as response:
            for line in response:
                received = elapsed(start)
                frame = json.loads(line)
                frames[frame["type"]] = frame
                timing[frame["type"] + "_ms"] = received
    except HTTPError as error:
        return {"http": error.code, "complete_ms": elapsed(start), "detail": error.read().decode()[:500]}
    timing["complete_ms"] = elapsed(start)
    output = {"http": 200, **timing, **summary(frames.get("local", {}))}
    insights = frames.get("insights", {})
    output["report"] = {key: insights.get(key) for key in (
        "is_local_synthesis", "llm_error", "explanation", "cardio_link", "advice", "sources")}
    if "done" in frames and "insights" in frames:
        output["persistence"] = secure_report(ui, profile, frames)
    else:
        output["stream_error"] = frames.get("error", {}).get("error")
    return output


def allocate():
    sockets = [socket.socket() for _ in range(3)]
    try:
        for item in sockets:
            item.bind(("127.0.0.1", 0))
        return [item.getsockname()[1] for item in sockets]
    finally:
        for item in sockets:
            item.close()


def health(ml, ui):
    for _ in range(300):
        try:
            _, service = get(ml + "/health")
            _, gateway = get(ui + "/api/health/ping")
            with request(ui + "/") as response:
                has_html = b"<html" in response.read()
            if service.get("model_loaded") and gateway and has_html:
                return service, {"gateway_and_renderer_served": True,
                                 "runtime_ids_match": service.get("runtime_id") == gateway.get("runtime_id")}
        except (URLError, AttributeError, ConnectionError, TimeoutError):
            pass
        time.sleep(0.2)
    raise RuntimeError("Installed application did not become healthy")


def sanitized_result(output):
    encoded = json.dumps(output, indent=2)
    return re.sub(r"/Users/[^/ ]+/", "~/", encoded) + "\n"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--rounds", type=int, default=3)
    parser.add_argument("--app", type=Path, default=Path("/Applications/Cardio Vision AI.app"))
    parser.add_argument("--adapter", action="store_true", help="Include the locally present LoRA adapter.")
    parser.add_argument("--supplemental-input", type=Path, help="Use one independently obtained research image.")
    args = parser.parse_args()
    manifest_path = args.app / "Contents/Resources/artifacts/ml-service-rs/models/exported_manifest.json"
    executable = args.app / "Contents/MacOS/cardio-vision-tauri"
    stage_paths = {
        "CARDIO_SIDECAR_PYTHON": STAGING / ".mlx-runtime/venv/bin/python",
        "CARDIO_SIDECAR_SCRIPT": STAGING / "sidecar/medgemma_sidecar.py",
        "CARDIO_MEDGEMMA_MODEL_DIR": STAGING / ".mlx-runtime/models/medgemma2-e4b-text-q4",
    }
    if args.adapter:
        stage_paths["CARDIO_MEDGEMMA_ADAPTER_DIR"] = STAGING / "adapters/medgemma2-oculomics-lora"
    fixtures = REPO / "artifacts/ml-service/tests/fixtures/golden_inputs"
    cases = [DEMO / "NEI_EDA06_normal.jpg", DEMO / "NEI_EDA01_proliferative.jpg",
             fixtures / "prep_unmodified_640x640.jpg", fixtures / "reject_non_retinal_blue.png"]
    if args.supplemental_input:
        cases = [args.supplemental_input.resolve()]
    def system(*args):
        return subprocess.check_output(args, text=True).strip()
    output = {
        "started_local": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
        "host": {"architecture": system("uname", "-m"), "chip": system("sysctl", "-n", "machdep.cpu.brand_string"),
                 "memory_bytes": int(system("sysctl", "-n", "hw.memsize")),
                 "os": system("sw_vers", "-productVersion"), "os_build": system("sw_vers", "-buildVersion")},
        "app_executable": executable.name, "app_sha256": hashlib.file_digest(executable.open("rb"), "sha256").hexdigest(),
        "manifest_sha256": hashlib.sha256(manifest_path.read_bytes()).hexdigest(),
        "medgemma": {"local_model": stage_paths["CARDIO_MEDGEMMA_MODEL_DIR"].name, "lora_adapter_enabled": args.adapter},
        "protocol": {"accepted_case_rounds": args.rounds, "age": None, "sex": None, "is_from_phone": False,
                     "lan_enabled": False, "readiness_then_native_warmup_per_case": True,
                     "full_timing": "Start immediately before HTTP POST through Tauri proxy; stop at NDJSON EOF.",
                     "native_timing": "Start immediately before HTTP POST to native service; stop when response body is read."},
        "inputs": {case.name: {"bytes": case.stat().st_size, "sha256": hashlib.sha256(case.read_bytes()).hexdigest()}
                   for case in cases},
        "results": [],
    }
    report_path = DEST / ("installed_runtime_adapter.json" if args.adapter else "installed_runtime.json")
    if args.supplemental_input:
        report_path = DEST / "supplemental_runtime.json"
    with tempfile.TemporaryDirectory(prefix="cardiovision-evidence-") as temporary:
        profile = Path(temporary)
        api_port, ml_port, ui_port = allocate()
        ml, ui = (f"http://127.0.0.1:{port}" for port in (ml_port, ui_port))
        env = {key: os.environ[key] for key in ("HOME", "PATH", "LANG") if key in os.environ}
        env.update({"CARDIO_USER_ENV_PATH": str(profile / "audit.env"), "CARDIO_ENABLE_LAN": "0",
                    "CARDIO_LOCAL_MEDGEMMA": "1", "HF_HUB_OFFLINE": "1", "TRANSFORMERS_OFFLINE": "1",
                    "PORT": str(api_port), "ML_PORT": str(ml_port), "FRONTEND_PORT": str(ui_port),
                    **{key: str(value) for key, value in stage_paths.items()}})
        with (profile / "stdout.log").open("w") as log:
            proc = subprocess.Popen([executable, "--user-data-dir", profile], env=env, stdout=log,
                                    stderr=subprocess.STDOUT, cwd=profile)
            try:
                service, renderer = health(ml, ui)
                output["readiness"] = {**renderer, **{key: service.get(key)
                    for key in ("model_loaded", "model_loading", "runtime", "backend", "model_manifest")}}
                for idx, case in enumerate(cases):
                    payload = {"image_base64": base64.b64encode(case.read_bytes()).decode(),
                               "lang": "en", "is_from_phone": False}
                    if idx < 3:
                        warm = native(ml, payload)
                        output["inputs"][case.name]["warmup_accepted"] = warm.get("quality", {}).get("is_acceptable")
                        rounds = args.rounds if output["inputs"][case.name]["warmup_accepted"] else 1
                    else:
                        rounds = 1
                    for sample in range(1, rounds + 1):
                        row = {"input": case.name, "round": sample, "native": native(ml, payload)}
                        row["complete"] = full(ui, profile, payload)
                        output["results"].append(row)
                        report_path.write_text(sanitized_result(output))
                        print(case.name, sample, row["native"].get("inference_ms"),
                              row["complete"].get("complete_ms"), row["complete"].get("report", {}).get("llm_error"),
                              flush=True)
                if args.supplemental_input:
                    before = get(ml + "/health")[1]["pid"]
                    start = time.monotonic()
                    with ThreadPoolExecutor(max_workers=4) as pool:
                        concurrent = list(pool.map(lambda _: native(ml, payload), range(8)))
                    output["native_concurrency"] = {
                        "elapsed_batch_ms": elapsed(start), "clients": 4, "requests": concurrent,
                        "same_pid": get(ml + "/health")[1]["pid"] == before,
                    }
                    report_path.write_text(sanitized_result(output))
            finally:
                if proc.poll() is None:
                    proc.send_signal(signal.SIGTERM)
                    try:
                        proc.wait(timeout=8)
                    except subprocess.TimeoutExpired:
                        proc.kill()
                        proc.wait(timeout=5)
                allowed = re.compile(r"verif(y|ied|ication)|background AVR.*(ready|fail)|MedGemma|\[sidecar\]", re.I)
                lines = (profile / "stdout.log").read_text(errors="replace").splitlines()
                raw = [re.sub(r"/Users/[^/ ]+/", "~/", line.replace(temporary, "<isolated-profile>"))
                       for line in lines if allowed.search(line) and "secret" not in line.lower()]
                log_name = "installed_runtime_adapter.log" if args.adapter else "installed_runtime.log"
                if args.supplemental_input:
                    log_name = "supplemental_runtime.log"
                (DEST / log_name).write_text("\n".join(raw) + "\n")


if __name__ == "__main__":
    main()
