#!/bin/bash
set -e

echo "[startup] Starting Python ML service in background..."
cd /home/runner/workspace/artifacts/ml-service
python main.py &
ML_PID=$!

echo "[startup] Starting Node.js API server immediately on port $PORT..."
cd /home/runner/workspace
node --enable-source-maps artifacts/api-server/dist/index.mjs &
NODE_PID=$!

echo "[startup] Waiting for ML service to be ready (up to 120s)..."
for i in $(seq 1 40); do
  if ! kill -0 $NODE_PID 2>/dev/null; then
    echo "[startup] Node.js process exited unexpectedly!"
    exit 1
  fi
  if curl -sf http://localhost:8000/health > /dev/null 2>&1; then
    echo "[startup] ML service ready."
    break
  fi
  if ! kill -0 $ML_PID 2>/dev/null; then
    echo "[startup] ML service process exited unexpectedly!"
    exit 1
  fi
  sleep 3
done

echo "[startup] Both services running. Waiting..."
wait $NODE_PID
