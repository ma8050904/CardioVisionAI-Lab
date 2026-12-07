# CARDIOVISIONAI — PRE-TRAINING EXECUTION SAFETY GATE AUDIT

**Task ID:** `TASK-023-4c446c`  
**Audit Mode:** Read-Only Code & Configuration Verification (Zero Training / Zero Warm-Up Executed)  
**Final Verdict:** `READY_WITH_DOCUMENTED_LIMITATIONS`

---

## 1. Executive Summary & Critical Gate Catch

Direct inspection of [`scripts/train_cvd_retfound_v3.py`](file:///Users/mohammedalshourati/CardioVisionAI-Training/scripts/train_cvd_retfound_v3.py) (`SHA-256: 618c3493cab98397410ce311af426a85d12571f37481d26f0007884cd5570d4c`), [`scripts/train_cvd_retfound_v3_resume.py`](file:///Users/mohammedalshourati/CardioVisionAI-Training/scripts/train_cvd_retfound_v3_resume.py) (`SHA-256: 155b55bc73a42f7f10f72cbdd9d4af68a64dd3aa96549fafdc513536754ab270`), and [`scripts/train_cvd_ret_amrita.py`](file:///Users/mohammedalshourati/CardioVisionAI-Training/scripts/train_cvd_ret_amrita.py) (`SHA-256: d9ee7d3924c21c4ff48e195e504822e01edf8cdddaad94a27f06b2771f76be3f`) against the Phase 3.4 documentation artifacts ([`VERIFIED_TRAINING_CONFIG.json`](file:///Users/mohammedalshourati/CardioVisionAI-Datasets/CVD/RET-Amrita/audit/near_duplicate_qa/phase3_4/VERIFIED_TRAINING_CONFIG.json) and [`MANUAL_TERMINAL_TRAINING_COMMAND.md`](file:///Users/mohammedalshourati/CardioVisionAI-Datasets/CVD/RET-Amrita/audit/near_duplicate_qa/phase3_4/MANUAL_TERMINAL_TRAINING_COMMAND.md)) identified **critical command-line and metadata discrepancies** in the Phase 3.4 handoff notes while confirming that the underlying Python training script itself is safe, self-contained, and ready for manual terminal execution.

### Critical Discrepancies Caught Between Phase 3.4 Documentation and Actual Code

| Parameter / Aspect | Phase 3.4 Documentation (`VERIFIED_TRAINING_CONFIG.json` / `MANUAL_TERMINAL_TRAINING_COMMAND.md`) | Actual Code (`scripts/train_cvd_retfound_v3.py`) | Impact & Resolution |
| :--- | :--- | :--- | :--- |
| **CLI Arguments** | Passed `--project-root`, `--data-root`, `--weights`, `--output-dir`, `--device mps`, `--seed 42` | `argparse` (lines 302–308) accepts **ONLY** `--smoke`, `--epochs`, `--folds`, `--mps-memory-gb`, `--accum` | Running the Phase 3.4 command verbatim fails immediately with `argparse` exit code 2 (`unrecognized arguments`). Corrected in `FINAL_SAFE_TERMINAL_COMMAND.md`. |
| **Task Loss Weights (`tw`)** | Reported `[1.0, 0.35, 0.35]` in `VERIFIED_TRAINING_CONFIG.json` (lines 39–43) | Hardcoded `tw = torch.tensor([1.0, 0.3, 0.3], device=device)` in `one_epoch()` (line 243), normalized by `tw.sum() = 1.6` (`[0.625, 0.1875, 0.1875]`) | Code behavior is `[1.0, 0.3, 0.3]`. Documented accurately here. |
| **Output Directory** | Reported `/Users/mohammedalshourati/CardioVisionAI-Training/runs/cvd/retfound_v3_execution` or `.../retfound_v3_manual_run` | Hardcoded timestamped directory `project / "runs/cvd_retfound_v3" / datetime.now().strftime("%Y%m%d_%H%M%S_%f")` with `exist_ok=False` (lines 325–326) | Prevents any overwrite of prior runs (`20261009_204641_948678`). |
| **Device Selection** | Passed `--device mps` flag | Auto-selected at line 318: `torch.device("mps" if torch.backends.mps.is_available() else "cpu")` | Automatically selects `mps` on this Mac without a CLI flag. |
| **Random Seed** | Passed `--seed 42` flag | Hardcoded module constant `SEED = 42` (line 31); derived per-fold seeds `SEED + fold` and `SEED + 100 + fold` | Deterministic seeding (`42`) is built in without a CLI flag. |
| **MPS Memory Limit** | Reported `4.0` GB in `VERIFIED_TRAINING_CONFIG.json` | CLI `--mps-memory-gb` defaults to `4.2` GB (line 306; valid range `0.5` to `5.0` GB) | Pass `--mps-memory-gb 4.0` (or default `4.2`) explicitly via CLI. |
| **Default Epochs** | Passed `--epochs 40` | CLI `--epochs` defaults to `35` (line 304; valid range `1` to `80`) | Both `--epochs 35` and `--epochs 40` are valid CLI values. |

---

## 2. Twelve-Point Verification Matrix

### Verification 1: Exact Split Strategy Implemented by the Training Script
- **Split-Generation Module ([`scripts/train_cvd_ret_amrita.py`](file:///Users/mohammedalshourati/CardioVisionAI-Training/scripts/train_cvd_ret_amrita.py#L104-L165)):**
  - Grouped the 500 manifest rows by `record_id` (`n = 230` unique `record_id`s).
  - Constructed a 4-class joint stratification target `strata = Y[:, 1] * 2 + Y[:, 2]` (`2 * CAD + Stroke`).
  - Executed `StratifiedShuffleSplit(n_splits=1, test_size=0.20, random_state=42)` to partition the 230 `record_id`s into **184 `development` records** and **46 `test` records** (`cv_fold = -1`).
  - Executed `StratifiedKFold(n_splits=5, shuffle=True, random_state=42)` across the 184 `development` records to assign fixed outer folds `cv_fold in {0, 1, 2, 3, 4}` (37 records in folds 0–3; 36 records in fold 4), saving the result to `runs/cvd/ret_amrita_20261009_162254/frozen_patient_splits.csv`.
- **Training Script ([`scripts/train_cvd_retfound_v3.py`](file:///Users/mohammedalshourati/CardioVisionAI-Training/scripts/train_cvd_retfound_v3.py#L101-L144) & [`L353-L407`](file:///Users/mohammedalshourati/CardioVisionAI-Training/scripts/train_cvd_retfound_v3.py#L353-L407)):**
  - Loads `frozen_patient_splits.csv`, verifies `len(dev) == 184` and `len(heldout) == 46`, asserts disjointness, and **discards `heldout`** (returning only `dev`).
  - For each outer fold `fold in range(args.folds)` (`0..4`):
    1. **Outer Test Fold (`outer_ids`):** `dev[dev.cv_fold.astype(int) == fold]` (37 or 36 records).
    2. **Outer Candidate Pool (`candidates`):** `dev[dev.cv_fold.astype(int) != fold]` (147 or 148 records).
    3. **Inner Validation Split (`train_ids`, `val_ids`):** Splits `candidates` 80/20 via `StratifiedShuffleSplit(n_splits=1, test_size=0.20, random_state=42 + fold)` stratified on `2 * CAD + Stroke` (`117`/`118` inner train records, `30` inner val records).
    4. **Stage A — Inner Training & Early Stopping:** Trains a fresh model (`seed = 42 + fold`) on `train_ids` for up to `args.epochs`, evaluating after every epoch on `val_ids` and selecting `best_epoch` by highest inner validation `CVD` AUPRC (`patience = 10` once `epoch >= 15`).
    5. **Stage B — Outer Candidate Refit:** Instantiates a fresh model from `RETFound_mae_natureCFP.pth` (`seed = 142 + fold`) and trains on all `candidates` (`train_ids + val_ids`, `147`/`148` records) for `best` epochs (`validation_ids=None`).
    6. **Stage C — Outer Fold Evaluation:** Evaluates the refitted model once on `outer_ids` (averaging sigmoid probabilities across all images belonging to each `record_id`), writing out-of-fold predictions to `oof_predictions.csv`.

### Verification 2: Is Five-Fold Stratified Cross-Validation Actually Implemented?
- **YES — Fully implemented and active by default (`--folds 5`).**
- Outer 5-fold stratification is loaded from `frozen_patient_splits.csv` (`cv_fold` 0..4), inner 80/20 stratification is computed dynamically via `StratifiedShuffleSplit`, and lines 409–418 verify that when `args.folds == 5`, all 184 unique development `record_id`s are covered in `oof_predictions.csv` before computing `pooled_oof` AUROC and AUPRC.

### Verification 3: Exact Target Labels and Mapping
- Defined at line 30: `LABELS = ("CVD", "CAD", "Stroke")`.
- Mapped in `read_data()` (lines 118–129):
  - `cad = int(group.cad.iloc[0] == "yes")` (`"yes" -> 1`, `"no" -> 0`)
  - `stroke = int(group.stroke.iloc[0] == "yes")` (`"yes" -> 1`, `"no" -> 0`)
  - `CVD = int(cad or stroke)` (`1` if `cad == 1` or `stroke == 1`, else `0`)
  - Stored as `np.array([CVD, cad, stroke], dtype=np.float32)`.

### Verification 4: Handling of N/A, Missing, Unknown, and Conflicting Clinical Labels
- **Code-level validation (lines 118–123):**
  - Converts `cad` and `stroke` via `.astype(str).str.strip().str.lower()`.
  - Checks `if set(df[col]) != {"yes", "no"}: raise ValueError("Unexpected labels in " + col)`. Any `"n/a"`, `"nan"`, `""`, or `"unknown"` string immediately aborts execution with `ValueError` rather than being coerced to `0`.
  - Checks `if df.groupby("record_id")[col].nunique().max() != 1: raise ValueError("Conflicting labels within record_id")`.
- **Upstream data & forensic limitations:**
  - `DATA_DESCRIPTION_REFERENCE.pdf` (Page 4) states that `N/A` values existed for a subset of records where comorbidity history was not collected, yet the released `METADATA.xlsx` in `raw/METADATA_and_DESCRIPTION.zip` contains strictly `'Yes'` and `'No'` in all 230 rows — proving that uncollected `N/A` entries were collapsed into `'No'` upstream before dataset publication.
  - Because `read_data()` checks consistency only *within* each `record_id`, it cannot detect cross-`record_id` contradictions on duplicate retinal images (e.g., within-Dev pair `135` `CAD=No` vs `136` `CAD=Yes`, or cross-split `PAIR_114_162` Dev `95` `Stroke=No` vs Test `70` `Stroke=Yes`).

### Verification 5: Confirmation That No Test Records Enter Training or Model Selection
- **Verified at code level (lines 136–144):**
  - `heldout = splits[splits.split == "test"].copy()` (46 records) is checked for size (`46`) and disjointness against `dev` (`184`), and is **not returned** by `read_data()`.
  - No test `record_id` is ever instantiated in `RetinaViews`, iterated in `make_loader()`, trained in `fit()`, or evaluated in `evaluate()`.
- **Forensic note:** Five development records (`95`, `113`, `119`, `166`, `173`) have transformed duplicate images in the quarantined 46-record `test` split (`70`, `229`, `93`, `165`, `228`). Because the 46-record `test` split is never opened during training or CV evaluation, no test-to-dev feedback occurs; however, the frozen 46-record test split itself remains invalid as an independent benchmark.

### Verification 6: Record-Level vs. Patient-Level Folds
- **Folds are strictly `record_id`-level (clinical visit/encounter level), NOT verified biological patient-level.**
- All images (`1` to `6` views) sharing the same `record_id` are grouped into the same fold and weighted by `1 / len(paths[rid])`.
- However, `DATA_DESCRIPTION_REFERENCE.pdf` (Page 5) explicitly documents that *"one patient may contribute multiple records"*, and no biological `patient_id` exists in the dataset.
- Forensic trace of known within-Dev duplicates (`record_id=135` and `record_id=136`): both are assigned to `cv_fold = 1` (`outer` in Fold 1) and both fall into `train_ids` (never `val_ids`) in Folds 0, 2, 3, and 4. Thus, the known within-Dev duplicate pair does not leak across inner train/val or outer train/eval partitions, though unlinked multi-visit records from the same patient across different `record_id`s cannot be ruled out without hospital MPI linkage.

### Verification 7: Exact Hyperparameters, Optimizer, Scheduler, Checkpointing, and Seed
- **Batch size:** `1` image per forward pass (`make_loader`, line 98), weighted by `sample_w = 1 / len(paths[rid])` (line 93).
- **Gradient accumulation:** `--accum 8` (default `8`, line 307); `(loss / accum).backward()` (line 253); `clip_grad_norm_(trainables(model), 1.0)` and `optimizer.step()` every `8` images or at end of epoch (lines 255–258).
- **Trainable parameters:** `136,195` trainable parameters out of `303,435,779` total (`LoRAQKV` with `rank=8, alpha=16` on `blocks.20..23` `attn.qkv` = `131,072` params + `fc_norm` `LayerNorm(1024)` = `2,048` params + `head` `Linear(1024, 3)` = `3,075` params).
- **Optimizer:** `torch.optim.AdamW(trainables(model), lr=1e-4, weight_decay=1e-4)` (line 266).
- **Scheduler:** `torch.optim.lr_scheduler.CosineAnnealingLR(optimizer, T_max=horizon)` stepped once per epoch (lines 267, 274). *Note:* In the stage-B candidate refit (line 382–383), `fit()` runs for `best` epochs while `horizon` is passed as `args.epochs`, so the cosine schedule anneals over `1..best` out of `T_max=args.epochs`.
- **Epochs & Early Stopping:** `--epochs` default `35` (configurable `1..80`). Inner loop stops early if `epoch >= 15` and `patience >= 10` on inner validation `CVD` AUPRC (`value > best_ap + 1e-6`, lines 282, 295).
- **Checkpointing:** Saves compact trainable-parameter-only state dicts (`adapter_state(model)`, ~550 KB each) to `fold_<f>/best_adapter.pt` (inner loop) and `fold_<f>/final_adapter.pt` (after candidate refit, alongside manifest and split SHA-256 hashes).
- **Random Seed:** Hardcoded `SEED = 42` (`random`, `numpy`, `torch`). Fold-specific seeds: `42 + fold` (inner split & inner model init) and `142 + fold` (refit model init).

### Verification 8: MPS Support Across All Model & Training Operations
- `torch 2.8.0` with `torch.backends.mps.is_available() == True` and `torch.backends.mps.is_built() == True`.
- Every operation in `vit_large_patch16_224` (`Conv2d` patch embed, `LayerNorm`, `LoRAQKV` linear projections, scaled dot-product attention, `GELU`, `Linear` head), `F.binary_cross_entropy_with_logits`, `clip_grad_norm_`, and `AdamW` is natively supported on MPS in `float32`.

### Verification 9: Does `PYTORCH_ENABLE_MPS_FALLBACK=1` Trigger Any CPU Fallbacks?
- **No.** Inspection of `/Users/mohammedalshourati/CardioVisionAI-Training/retfound_v3_training.log` (889 lines across all 5 folds on this machine) confirms **zero MPS-to-CPU fallback warnings**.
- Intentional CPU operations are restricted to PIL image decoding/augmentation in `RetinaViews.__getitem__`, initial `mmap=True` checkpoint filtering in `create_model()`, and `sklearn.metrics` (`roc_auc_score`, `average_precision_score`) in `evaluate()`.

### Verification 10: Safe Creation of Output Directory and Log Paths
- `train_cvd_retfound_v3.py` line 325 creates `run = project / "runs/cvd_retfound_v3" / datetime.now().strftime("%Y%m%d_%H%M%S_%f")` with `run.mkdir(parents=True, exist_ok=False)` and per-fold subdirectories `fold_0..fold_4` with `directory.mkdir()`.
- In `FINAL_SAFE_TERMINAL_COMMAND.md`, the `tee` log path also uses a timestamp (`runs/cvd_retfound_v3/manual_run_$(date +%Y%m%d_%H%M%S).log`) after `mkdir -p`, ensuring safe creation without colliding with any existing file.

### Verification 11: Verification of Accepted Command-Line Arguments
- Verified via `train_cvd_retfound_v3.py --help` and source inspection (lines 302–311):
  - Accepted flags: `[-h] [--smoke] [--epochs EPOCHS] [--folds FOLDS] [--mps-memory-gb MPS_MEMORY_GB] [--accum ACCUM]`.
  - For crash recovery, `train_cvd_retfound_v3_resume.py` additionally accepts `[--resume RESUME]`.

### Verification 12: Confirmation of Non-Overwriting Behavior
- Confirmed:
  1. `run.mkdir(parents=True, exist_ok=False)` guarantees a unique microsecond-timestamped run directory under `runs/cvd_retfound_v3/`.
  2. Existing completed run `runs/cvd_retfound_v3/20261009_204641_948678/` and smoke run `20261009_204341_673691/` remain untouched.
  3. Pretrained weights (`RETFound_mae_natureCFP.pth`) are opened read-only via `mmap=True`.
  4. Dataset manifest (`ret_amrita_manifest.csv`), frozen splits (`frozen_patient_splits.csv`), and extracted fundus images (`audit/extracted/`) are opened strictly read-only.
