# CardioVisionAI: Initial State Audit

## Overview
- **Timestamp**: 2026-10-10T01:10:00+03:00
- **Canonical Workspace**: `/Users/mohammedalshourati/Downloads/CardioVisionAI-Project copy`
- **Git Commit (HEAD)**: `cf59bebe33d8da3a44f0c69c5b37aeddbcd6ade0`
- **Commit Message**: `feat(assurance): achieve all-green pass-only beyond-production medical AI certification`
- **Branch**: `main`

## Working Tree Inventory
- **Total Changes**: 245 paths
- **Modified Tracked Files**: 38 files
- **Deleted Tracked Files**: 79 files
- **Untracked Entries**: 128 items

### Deletion Analysis
Of the 79 deleted tracked files, 58 files reside under:
`artifacts/ml-service/cardiofusion/`
Including:
- `cache/` (feature extraction scripts, loader, feature npz)
- `checkpoints/` (backbone, fusion metadata, joint finetune manifests)
- `models/` (backbone, fusion, trainers)
- `reports/` (b3, b4, b5, b6 records and audits)
- `tests/` (pipeline, backbone, fusion, statistical validation tests)
- `train_b4_clean_runner.py`, `train_b5_runner.py`

Other deleted files include:
- `artifacts/ml-service/core/config.py`
- `artifacts/ml-service/reports/performance_baseline.json`
- `artifacts/ml-service/scripts/benchmark_m5.py`
- `artifacts/ml-service/tests/golden_fixture.json`, `test_failure_injection.py`, `test_golden_inference.py`
- `requirements_matrix.json`, `requirements_matrix.md`

**Preservation Decision**: All deleted file paths and historical states are captured in git history and preserved in the external backup bundle. They are NOT automatically discarded or blindly restored, respecting intentional user refactoring while maintaining full recovery capacity.

### Key Modified Files
- `artifacts/ml-service/clinical_rag.py`
- `artifacts/ml-service/main.py`
- `artifacts/ml-service/requirements.txt`
- `artifacts/ml-service/tests/test_main.py`
- `lib/api-spec/openapi.yaml`
- `lib/api-zod/src/generated/api.ts`
- `pnpm-lock.yaml`, `pnpm-workspace.yaml`

### Key Untracked Assets & Directories
- `attached_assets/best.pt` (YOLO detection weights: 109MB)
- `attached_assets/final_model.pth` (16MB)
- `attached_assets/final_model_(1)_1774251582047.pth` (16MB)
- `attached_assets/beating-heart.glb` (12MB)
- `artifacts/api-server/src/routes/retinascope.ts`, `retinascope-v2.ts`
- `artifacts/cardio-vision/src/components/cardio/cinematic-intro.tsx`
- `artifacts/cardio-vision/src/components/cardio/risk-radar-chart.tsx`
- `artifacts/ml-service/fundus_prepare.py`
- `artifacts/ml-service/tests/test_fundus_prepare.py`

## External Environment Context
- **OS**: macOS (Apple Silicon M5, 16 GB Unified Memory)
- **External Training Directory**: `~/CardioVisionAI-Training` (Python 3.9.6, PyTorch 2.8.0, TorchVision 0.23.0, Transformers 4.57.6, timm 1.0.30)
- **External Dataset Directory**: `~/CardioVisionAI-Datasets` (CVD, EyePACS, EyeQ, FGADR, IDRiD)
- **Node.js**: v24.20.0
- **pnpm**: 11.21.0
- **Available CLIs**: `claude` (/Users/mohammedalshourati/.local/bin/claude), `opencode` (/Users/mohammedalshourati/.opencode/bin/opencode)
