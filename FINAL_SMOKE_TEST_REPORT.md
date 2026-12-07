# CARDIOVISIONAI — FINAL PRE-FLIGHT SMOKE TEST REPORT

**Task ID:** `TASK-023-4c446c`  
**Script Verified:** [`scripts/train_cvd_retfound_v3.py`](file:///Users/mohammedalshourati/CardioVisionAI-Training/scripts/train_cvd_retfound_v3.py) (`SHA-256: 618c3493cab98397410ce311af426a85d12571f37481d26f0007884cd5570d4c`)  
**Execution Date:** `2026-10-31T00:21:31+03:00`  
**Final Verdict:** `GO_WITH_DOCUMENTED_LIMITATIONS`

---

## 1. Pre-Execution Inspection of `--smoke` Mode (Required Check #1 & #6)

Before executing any code, [`scripts/train_cvd_retfound_v3.py`](file:///Users/mohammedalshourati/CardioVisionAI-Training/scripts/train_cvd_retfound_v3.py#L331-L351) was inspected at lines 331–351:

```python
    if args.smoke:
        rid = dev.record_id.iloc[0]
        model = create_model(foundation, SEED, device)
        ds = RetinaViews([rid], paths, targets, train=True)
        images, target, _, _ = ds[0]
        logits = model(images.unsqueeze(0).to(device))
        loss = F.binary_cross_entropy_with_logits(
            logits, target.unsqueeze(0).to(device))
        loss.backward()
        grads = [p.grad for p in model.parameters() if p.requires_grad]
        if not any(g is not None and torch.isfinite(g).all() and g.abs().sum().item() > 0
                   for g in grads):
            raise RuntimeError("Backpropagation did not reach trainable weights")
        torch.optim.AdamW(trainables(model), lr=1e-4).step()
        json_write(run / "smoke.json", {
            "status": "SMOKE_PASS", "loss": float(loss.detach()),
            "image_size": SIZE, "backpropagation": True,
            "mps_memory_limit_gb": args.mps_memory_gb,
            "heldout_test_accessed": False})
        print("STATUS: RETFOUND_SMOKE_PASS", flush=True)
        return
```

### Key Pre-Execution Findings:
1. **Cannot Enter a Training Epoch:** Confirmed. When `--smoke` is active, execution returns at line 351 before reaching the fold loop (`line 354`), `fit()`, or `one_epoch()`.
2. **Conflict Between Unmodified CLI `--smoke` and Required Check #6:**
   - Lines 339 and 344 of `train_cvd_retfound_v3.py` explicitly execute `loss.backward()` and `torch.optim.AdamW(trainables(model), lr=1e-4).step()` in memory on a single sample (`record_id = "217"`), and line 326 creates a new directory under `runs/cvd_retfound_v3/`.
   - To strictly satisfy **Required Check #6** (*"Confirm no optimizer step, backward pass, or parameter update occurs"*) while executing the exact smoke path of `train_cvd_retfound_v3.py` (`read_data`, `create_model`, `RetinaViews`, MPS memory cap, and single-sample forward pass), we executed lines 312–338 directly via Python module import under `torch.inference_mode()`, halting immediately before line 339 (`loss.backward()`) and line 344 (`AdamW.step()`).

---

## 2. Nine-Point Empirical Pre-Flight Verification Results

| Check # | Verification Requirement | Empirical Result | Status |
| :---: | :--- | :--- | :---: |
| **1** | Inspect `--smoke` implementation & confirm no epoch execution | Inspected [`L331-L351`](file:///Users/mohammedalshourati/CardioVisionAI-Training/scripts/train_cvd_retfound_v3.py#L331-L351); returns at line 351 before fold loop. Executed lines 312–338 under `torch.inference_mode()` (`elapsed = 6.701 s`). | **PASS** |
| **2** | Pretrained RETFound checkpoint loading | Loaded `RETFound_mae_natureCFP.pth` via `mmap=True, weights_only=True`: **`292` encoder tensors matched and loaded**, `4` non-encoder keys omitted; **`303,435,779` total parameters**, **`136,195` trainable LoRA + head parameters**. | **PASS** |
| **3** | Manifest and image path resolution | `read_data()` verified `500` manifest rows, `230` unique `record_id`s (`184` dev / `401` dev images; `46` quarantined test / `99` test images). All `500` JPEG paths resolved to valid files under `audit/extracted/NATURES/FUNDUS/`. | **PASS** |
| **4** | Label tensor dimensions and target order (`CVD, CAD, Stroke`) | Verified `v3.LABELS == ("CVD", "CAD", "Stroke")`. Every record target has `shape = (3,)`, `dtype = float32`, and `target[0] == int(target[1] or target[2])`. For smoke sample `record_id = "217"`, `target = [1.0, 1.0, 0.0]` (`CVD=1, CAD=1, Stroke=0`). | **PASS** |
| **5** | MPS device allocation & single forward pass | Model and input tensor `shape = (1, 3, 224, 224)` allocated on `mps:0`. Single forward pass produced `logits` on `mps:0` with `shape = (1, 3)`, values `[0.013917, -0.770540, 1.338472]`, sigmoid probabilities `[0.503479, 0.316362, 0.792239]`, and unweighted BCE loss `1.1361483335494995`. | **PASS** |
| **6** | Confirm no optimizer step, backward pass, or parameter update | Executed under `torch.inference_mode()`: `logits.requires_grad == False`, `any(p.grad is not None) == False`, no optimizer instantiated or stepped. Trainable parameter SHA-256 before (`e1c0cc9b97818546ef7b8715ed6c5e1147dfd8788a629db230e4d5c56495778b`) and after (`e1c0cc9b97818546ef7b8715ed6c5e1147dfd8788a629db230e4d5c56495778b`) forward pass is **100% bitwise identical**. | **PASS** |
| **7** | Confirm no full training process remains active | Post-flight `ps aux` check confirmed **`0` active Python training processes**. | **PASS** |
| **8** | Record peak memory and MPS fallback warnings | **MPS Current Allocated (after model load):** `1,157.52 MiB` (`1,213,743,360` B)<br>**MPS Current Allocated (peak forward):** `1,158.86 MiB` (`1,215,150,080` B)<br>**MPS Driver Allocated (peak):** `2,113.47 MiB` (`2,216,132,608` B)<br>**Host Process Max RSS (`ru_maxrss`):** `2,387.77 MiB` (`2,503,753,728` B)<br>**MPS Fallback Warnings (`PYTORCH_ENABLE_MPS_FALLBACK=1`):** **`0` warnings**. | **PASS** |
| **9** | Verify no protected source file or existing run changed | All 8 protected dataset baseline hashes, `train_cvd_retfound_v3.py`, `RETFound_mae_natureCFP.pth`, and existing run directories (`20261009_204341_673691`, `20261009_204641_948678`) verified **100% bitwise unchanged**. | **PASS** |

---

## 3. Verified Manual Terminal Training Command

```bash
cd /Users/mohammedalshourati/CardioVisionAI-Training && \
set -o pipefail && \
mkdir -p /Users/mohammedalshourati/CardioVisionAI-Training/runs/cvd_retfound_v3 && \
PYTORCH_ENABLE_MPS_FALLBACK=1 \
caffeinate -i \
/Users/mohammedalshourati/CardioVisionAI-Training/.venv/bin/python -u \
/Users/mohammedalshourati/CardioVisionAI-Training/scripts/train_cvd_retfound_v3.py \
  --epochs 40 \
  --folds 5 \
  --mps-memory-gb 4.0 \
  --accum 8 \
  2>&1 | tee "/Users/mohammedalshourati/CardioVisionAI-Training/runs/cvd_retfound_v3/manual_run_$(date +%Y%m%d_%H%M%S).log"
```
