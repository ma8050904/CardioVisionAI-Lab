# FINAL SAFE TERMINAL COMMAND (VERIFIED FOR MANUAL EXECUTION)

**Project:** CardioVisionAI | **Dataset:** RET-Amrita (`184` Development Records, Nested 5-Fold CV)  
**Target Script:** `/Users/mohammedalshourati/CardioVisionAI-Training/scripts/train_cvd_retfound_v3.py`  
**Execution Authority:** Project Owner Only (Manual Execution from macOS Terminal)  
**Safety Status:** All CLI flags verified against `argparse` (lines 302–311); zero unrecognized arguments; zero overwrite of prior runs or dataset files.

---

## 1. Primary 5-Fold Cross-Validation Training Command

Copy and run the following block directly in your **macOS Terminal**:

```bash
cd /Users/mohammedalshourati/CardioVisionAI-Training && set -o pipefail && mkdir -p /Users/mohammedalshourati/CardioVisionAI-Training/runs/cvd_retfound_v3 && PYTORCH_ENABLE_MPS_FALLBACK=1 caffeinate -i /Users/mohammedalshourati/CardioVisionAI-Training/.venv/bin/python -u /Users/mohammedalshourati/CardioVisionAI-Training/scripts/train_cvd_retfound_v3.py   --epochs 40   --folds 5   --mps-memory-gb 4.0   --accum 8   2>&1 | tee "/Users/mohammedalshourati/CardioVisionAI-Training/runs/cvd_retfound_v3/manual_run_$(date +%Y%m%d_%H%M%S).log"
```

*(Note: To use the script's built-in defaults of `35` epochs and `4.2` GB MPS memory limit, you may also pass `--epochs 35 --folds 5 --mps-memory-gb 4.2 --accum 8` or omit those optional flags.)*

---

## 2. Crash-Safe Resume Command (If Interrupted Mid-Run)

If a manual run is interrupted after completing one or more folds, resume from the exact timestamped run directory `<RUN_DIR>` printed at startup using [`scripts/train_cvd_retfound_v3_resume.py`](file:///Users/mohammedalshourati/CardioVisionAI-Training/scripts/train_cvd_retfound_v3_resume.py):

```bash
cd /Users/mohammedalshourati/CardioVisionAI-Training && set -o pipefail && PYTORCH_ENABLE_MPS_FALLBACK=1 caffeinate -i /Users/mohammedalshourati/CardioVisionAI-Training/.venv/bin/python -u /Users/mohammedalshourati/CardioVisionAI-Training/scripts/train_cvd_retfound_v3_resume.py   --resume "/Users/mohammedalshourati/CardioVisionAI-Training/runs/cvd_retfound_v3/<YYYYMMDD_HHMMSS_ffffff>"   --epochs 40   --folds 5   --mps-memory-gb 4.0   --accum 8   2>&1 | tee -a "/Users/mohammedalshourati/CardioVisionAI-Training/runs/cvd_retfound_v3/manual_run_resume_$(date +%Y%m%d_%H%M%S).log"
```

---

## 3. Optional 1-Step Smoke Verification Command (Manual Only)

If you wish to run a 1-image forward/backward/AdamW smoke test before full 5-fold CV:

```bash
cd /Users/mohammedalshourati/CardioVisionAI-Training && PYTORCH_ENABLE_MPS_FALLBACK=1 /Users/mohammedalshourati/CardioVisionAI-Training/.venv/bin/python -u /Users/mohammedalshourati/CardioVisionAI-Training/scripts/train_cvd_retfound_v3.py   --smoke   --mps-memory-gb 4.0
```

---

## 4. Why Previous Phase 3.4 Command Flags Were Removed

The previous `MANUAL_TERMINAL_TRAINING_COMMAND.md` included `--project-root`, `--data-root`, `--weights`, `--output-dir`, `--device mps`, and `--seed 42`. Direct inspection of `scripts/train_cvd_retfound_v3.py` (lines 302–326) confirmed that those 6 parameters are resolved internally by the script and are **not registered in `argparse`**. Removing them prevents an immediate `unrecognized arguments` crash on launch.
