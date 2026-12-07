# APPLE SILICON MPS COMPATIBILITY & FALLBACK AUDIT

**Hardware & OS:** Apple Silicon Mac (macOS, 16 GB Unified RAM)  
**Python Environment:** `/Users/mohammedalshourati/CardioVisionAI-Training/.venv/bin/python` (Python `3.9.6`)  
**Libraries Verified:** `torch 2.8.0`, `timm 1.0.30`, `torchvision 0.23.0`, `scikit-learn 1.6.1`  
**MPS Status:** `torch.backends.mps.is_available() == True`, `torch.backends.mps.is_built() == True`  
**Recommended Max Metal Memory:** `11.84 GiB` (`12,713,103,360` bytes)

---

## 1. Device Selection & Memory Cap Mechanism (`scripts/train_cvd_retfound_v3.py`, lines 318–323)

1. **Automatic Device Resolution:**
   ```python
   device = torch.device("mps" if torch.backends.mps.is_available() else "cpu")
   ```
   - Note: `--device mps` is **not** a CLI flag in `train_cvd_retfound_v3.py`; the script automatically binds to `mps` whenever Metal is available.
2. **Per-Process MPS Memory Fraction Cap:**
   ```python
   if device.type == "mps":
       recommended = torch.mps.recommended_max_memory()
       if recommended > 0:
           torch.mps.set_per_process_memory_fraction(
               min(1.0, args.mps_memory_gb * (1024**3) / recommended))
   ```
   - With default `--mps-memory-gb 4.2`, the Metal allocation fraction is set to `4.2 / 11.84 = 0.3547` (`4.2 GiB`).
   - With `--mps-memory-gb 4.0`, the Metal allocation fraction is set to `4.0 / 11.84 = 0.3378` (`4.0 GiB`).
3. **Host + Unified Memory Lifecycle Safeguards:**
   - `torch.load(weights_file, map_location="cpu", mmap=True, weights_only=True)` (line 159–160) memory-maps the 3.95 GB `RETFound_mae_natureCFP.pth` file on CPU without materializing optimizer/decoder states in RAM.
   - `del ckpt, source, selected, result; gc.collect()` (lines 181–182) frees checkpoint dictionaries before calling `model.to(device)` (line 197).
   - Between inner validation training and outer candidate refit, and at the end of each fold (lines 374–377, 403–406), the script executes `del model; gc.collect(); torch.mps.empty_cache()`.

---

## 2. Operator-by-Operator MPS Verification

| Stage / Module | PyTorch / `timm` Operations | Execution Device | Native MPS Kernel Support (`torch 2.8.0`) | CPU Fallback Triggered? |
| :--- | :--- | :---: | :---: | :---: |
| **Dataset & Transform (`RetinaViews`)** | `Image.open`, `ImageOps.pad`, `RandomRotation(5)`, `ColorJitter`, `ToTensor`, `Normalize` | `cpu` (intentional) | N/A (CPU DataLoader, `num_workers=0`) | No (runs on CPU prior to `.to(device)`) |
| **ViT Patch Embed (`patch_embed`)** | `nn.Conv2d(3, 1024, kernel_size=16, stride=16)` + `cls_token` `cat` + `pos_embed` add | `mps` | Yes (`float32` MPS Conv2d & elementwise) | **No** |
| **Transformer Blocks 0–19 (Frozen)** | `nn.LayerNorm(1024)`, `nn.Linear(1024, 3072)`, SDPA Attention, `nn.Linear(1024, 4096)`, `nn.GELU()`, `nn.Linear(4096, 1024)` | `mps` | Yes (native Metal GEMM, SDPA, LayerNorm, GELU) | **No** |
| **Transformer Blocks 20–23 (`LoRAQKV`)** | Base `nn.Linear(1024, 3072)` (frozen) + `down` `nn.Linear(1024, 8)` + `up` `nn.Linear(8, 3072)` (trainable, forward + backward) | `mps` | Yes (native Metal matmul + autograd backward) | **No** |
| **Global Pool & Classification Head** | `x[:, 1:].mean(dim=1)` (`global_pool="avg"`), `fc_norm` `nn.LayerNorm(1024)`, `head` `nn.Linear(1024, 3)` | `mps` | Yes | **No** |
| **Weighted Multi-Task BCE Loss** | `F.binary_cross_entropy_with_logits(..., pos_weight=posweight, reduction="none")`, task weighting, `(loss / accum).backward()` | `mps` | Yes | **No** |
| **Gradient Clipping & Optimizer** | `torch.nn.utils.clip_grad_norm_(trainables(model), 1.0)`, `torch.optim.AdamW(..., lr=1e-4, weight_decay=1e-4).step()` | `mps` | Yes | **No** |
| **Evaluation (`evaluate()`)** | `model(imgs.to(device)).sigmoid()` on `mps`, then `.cpu().numpy()` for `roc_auc_score` & `average_precision_score` | `mps -> cpu` (intentional) | Yes | No (explicit `.cpu().numpy()` transfer for `sklearn`) |

---

## 3. Empirical Verification of `PYTORCH_ENABLE_MPS_FALLBACK=1`

- When `PYTORCH_ENABLE_MPS_FALLBACK=1` is set in PyTorch `2.8.0`, any unsupported MPS operator falling back to CPU emits a `UserWarning: The operator '...' is not currently supported on the MPS backend and will fall back to run on the CPU.`
- Inspection of the complete 889-line historical execution log [`/Users/mohammedalshourati/CardioVisionAI-Training/retfound_v3_training.log`](file:///Users/mohammedalshourati/CardioVisionAI-Training/retfound_v3_training.log) from this exact machine and `.venv` confirms **zero MPS fallback warnings** across all 5 outer folds (inner training, early stopping, candidate refit, and OOF evaluation).
- Conclusion: **100% of neural network forward, backward, loss, gradient clipping, and optimizer operations execute natively on the Apple Silicon MPS GPU.** Setting `PYTORCH_ENABLE_MPS_FALLBACK=1` is purely a harmless defensive safeguard.
