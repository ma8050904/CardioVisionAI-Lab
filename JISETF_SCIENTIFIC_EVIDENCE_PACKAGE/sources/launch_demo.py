"""Launch the installed application for the competition rehearsal in a temporary profile."""
import argparse
import os
from pathlib import Path
import subprocess
import tempfile

from run_installed_audit import STAGING

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--app", type=Path, default=Path("/Applications/Cardio Vision AI.app"))
args = parser.parse_args()
app = args.app / "Contents/MacOS/cardio-vision-tauri"
runtime = STAGING / ".mlx-runtime"
paths = {
    "CARDIO_SIDECAR_PYTHON": runtime / "venv/bin/python",
    "CARDIO_SIDECAR_SCRIPT": STAGING / "sidecar/medgemma_sidecar.py",
    "CARDIO_MEDGEMMA_MODEL_DIR": runtime / "models/medgemma2-e4b-text-q4",
    "CARDIO_MEDGEMMA_ADAPTER_DIR": STAGING / "adapters/medgemma2-oculomics-lora",
}
for path in (app, *paths.values(), paths["CARDIO_MEDGEMMA_ADAPTER_DIR"] / "adapters.safetensors"):
    if not path.exists():
        raise SystemExit(f"Local demonstration resource missing: {path}")

with tempfile.TemporaryDirectory(prefix="cardiovision-demo-") as temporary:
    env = {key: os.environ[key] for key in ("HOME", "PATH", "LANG") if key in os.environ}
    env.update({
        "CARDIO_USER_ENV_PATH": str(Path(temporary) / "isolated.env"),
        "CARDIO_ENABLE_LAN": "0", "CARDIO_LOCAL_MEDGEMMA": "1",
        "HF_HUB_OFFLINE": "1", "TRANSFORMERS_OFFLINE": "1",
        **{key: str(value) for key, value in paths.items()},
    })
    subprocess.run([app.resolve(), "--user-data-dir", temporary], env=env, check=True)
