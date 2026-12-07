#!/usr/bin/env bash
# ==============================================================================
# CardioVisionAI — Unified Launch Script
# Starts:
#   1. Rust/CoreML ML Inference Service (port 8001, Python rollback available)
#   2. Node.js API Gateway (Express on port 3000)
#   3. React Frontend Application (Vite on port 5173)
# ==============================================================================

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$SCRIPT_DIR"

ML_BACKEND="${CARDIO_ML_BACKEND:-rust}"

echo "================================================================="
echo "CardioVisionAI — Initializing Research Software Release"
echo "================================================================="
echo "Project Root: $PROJECT_ROOT"

case "$ML_BACKEND" in
rust)
    if [[ "$(uname -s)" != Darwin || "$(uname -m)" != arm64 ]]; then
        echo "[-] The Rust CoreML backend requires Apple Silicon macOS."
        exit 1
    fi
    ML_RUST_BIN="${CARDIO_ML_RUST_BIN:-$PROJECT_ROOT/artifacts/ml-service-rs/target/release/cardiovision-server}"
    if [[ ! -x "$ML_RUST_BIN" ]]; then
        echo "[-] Rust backend binary missing at $ML_RUST_BIN"
        echo "    Build it with cargo build --release --manifest-path artifacts/ml-service-rs/Cargo.toml"
        exit 1
    fi
    ;;
python)
    PYTHON_BIN="${CARDIO_PYTHON_BIN:-$PROJECT_ROOT/.venv/bin/python}"
    UVICORN_BIN="${CARDIO_UVICORN_BIN:-$PROJECT_ROOT/.venv/bin/uvicorn}"
    if [[ ! -x "$PYTHON_BIN" ]]; then
        echo "[-] Error: Python virtual environment not found at $PYTHON_BIN"
        exit 1
    fi
    if [[ -x "$UVICORN_BIN" ]]; then
        UVICORN_CMD=("$UVICORN_BIN")
    else
        UVICORN_CMD=("$PYTHON_BIN" -m uvicorn)
    fi

    echo "[*] Validating Python runtime dependencies..."
    "$PYTHON_BIN" -c '
import sys
required = ["torch", "torchvision", "transformers", "ultralytics", "fastapi", "uvicorn", "PIL", "cv2", "timm"]
missing = []
for pkg in required:
    try:
        __import__(pkg)
    except ImportError:
        missing.append(pkg)
if missing:
    print(f"[-] Error: Missing required Python packages: {missing}")
    sys.exit(1)
'
    echo "[+] Python runtime: $("$PYTHON_BIN" --version) ($PYTHON_BIN)"
    ;;
*)
    echo "[-] CARDIO_ML_BACKEND must be rust or python."
    exit 1
    ;;
esac
echo "[+] Node.js runtime: $(node --version)"
echo "[+] pnpm runtime: $(pnpm --version)"

# Cleanup on exit
PIDS=()
cleanup() {
    echo ""
    echo "[*] Shutting down CardioVisionAI services..."
    for pid in "${PIDS[@]:-}"; do
        if kill -0 "$pid" 2>/dev/null; then
            echo "[*] Stopping PID $pid..."
            kill "$pid" 2>/dev/null || true
        fi
    done
    wait 2>/dev/null || true
    echo "[+] All services terminated gracefully."
}
trap cleanup EXIT
trap 'exit 130' SIGINT
trap 'exit 143' SIGTERM

# Reject occupied ports before starting any service; never accept another checkout's health.
for port in 8001 3000 5173; do
    if lsof -nP -iTCP:"$port" -sTCP:LISTEN >/dev/null 2>&1; then
        echo "[-] Port $port is already occupied. Stop the existing instance before launching."
        exit 1
    fi
done

# Compile the exact checked-out gateway before launching (dist must never be stale).
echo "[*] Building current API gateway sources..."
(cd "$PROJECT_ROOT/artifacts/api-server" && pnpm run build)
export CARDIO_RUNTIME_ID="$(node -p 'require("node:crypto").randomUUID()')"

# The readiness probes identify the child from this launch and require models
# to be ready before the gateway begins accepting requests.
check_health() {
    local url="$1" service_pid="$2" require_models="$3"
    curl --max-time 2 -s -f "$url" | node -e '
        const health = JSON.parse(require("node:fs").readFileSync(0, "utf8"));
        const [runtimeId, servicePid, requireModels] = process.argv.slice(1);
        const ownsPort = health.runtime_id === runtimeId && health.pid === Number(servicePid);
        const modelsReady = health.model_loaded === true && health.model_loading === false;
        process.exitCode = ownsPort && (requireModels !== "true" || modelsReady) ? 0 : 1;
    ' "$CARDIO_RUNTIME_ID" "$service_pid" "$require_models" 2>/dev/null
}

# 1. Start the selected ML Inference Service
echo "[*] Launching $ML_BACKEND ML Inference Service on http://127.0.0.1:8001 ..."
(
    if [[ "$ML_BACKEND" == rust ]]; then
        export PORT=8001
        export CARDIO_ML_MODELS_DIR="${CARDIO_ML_MODELS_DIR:-$PROJECT_ROOT/artifacts/ml-service-rs/models}"
        exec "$ML_RUST_BIN"
    fi
    cd "$PROJECT_ROOT/artifacts/ml-service"
    export YOLO_AUTOINSTALL=False
    exec "${UVICORN_CMD[@]}" main:app --host 127.0.0.1 --port 8001 --log-level info
) &
ML_PID=$!
PIDS+=("$ML_PID")

# 2. Wait for ML Service health
echo "[*] Awaiting ML service readiness..."
for i in {1..90}; do
    if ! kill -0 "$ML_PID" 2>/dev/null; then echo "[-] ML process exited before readiness."; exit 1; fi
    if check_health http://127.0.0.1:8001/health "$ML_PID" true; then
        echo "[+] ML Service is online and ready (PID: $ML_PID)"
        break
    fi
    sleep 1
    if [[ $i -eq 90 ]]; then
        echo "[-] Timeout waiting for ML Service to become healthy."
        exit 1
    fi
done

# 3. Start Express API Gateway
echo "[*] Launching API Gateway on http://127.0.0.1:3000 ..."
(
    cd "$PROJECT_ROOT/artifacts/api-server"
    export PORT=3000
    export ML_SERVICE_URL="http://127.0.0.1:8001"
    export CARDIO_ENABLE_LAN=0
    export RETINASCOPE_BIND_HOST="127.0.0.1"
    exec node --enable-source-maps ./dist/index.mjs
) &
API_PID=$!
PIDS+=("$API_PID")

# 4. Wait for API Server health
echo "[*] Awaiting API gateway readiness..."
for i in {1..20}; do
    if ! kill -0 "$API_PID" 2>/dev/null; then echo "[-] Gateway process exited before readiness."; exit 1; fi
    if check_health http://127.0.0.1:3000/api/health/ping "$API_PID" false; then
        echo "[+] API Gateway is online and ready (PID: $API_PID)"
        break
    fi
    sleep 1
    if [[ $i -eq 20 ]]; then
        echo "[-] Timeout waiting for API Gateway to become healthy."
        exit 1
    fi
done

# 5. Start React Vite Frontend
echo "[*] Launching CardioVisionAI Frontend on http://127.0.0.1:5173 ..."
(
    cd "$PROJECT_ROOT/artifacts/cardio-vision"
    export VITE_API_URL=""
    export CARDIO_API_GATEWAY_URL="http://127.0.0.1:3000"
    exec node ./node_modules/vite/bin/vite.js --config vite.config.ts --host 127.0.0.1 --port 5173 --strictPort
) &
FRONTEND_PID=$!
PIDS+=("$FRONTEND_PID")

echo "[*] Awaiting frontend readiness..."
for i in {1..20}; do
    if ! kill -0 "$FRONTEND_PID" 2>/dev/null; then echo "[-] Frontend process exited before readiness."; exit 1; fi
    if lsof -nP -a -p "$FRONTEND_PID" -iTCP:5173 -sTCP:LISTEN >/dev/null 2>&1 && curl --max-time 2 -s -f http://127.0.0.1:5173/ >/dev/null 2>&1; then
        break
    fi
    sleep 1
    if [[ $i -eq 20 ]]; then echo "[-] Frontend readiness timeout."; exit 1; fi
done

echo "================================================================="
echo "CardioVisionAI is running successfully!"
echo "  • Frontend:    http://localhost:5173"
echo "  • API Gateway: http://localhost:3000/api"
echo "  • ML Engine:   http://localhost:8001"
echo "Press Ctrl+C to stop all services."
echo "================================================================="

wait
