# LEARNING-RATE SCHEDULE REVIEW: CANDIDATE REFIT (`CosineAnnealingLR`)

**Script Inspected:** [`scripts/train_cvd_retfound_v3.py`](file:///Users/mohammedalshourati/CardioVisionAI-Training/scripts/train_cvd_retfound_v3.py#L264-L298) (`lines 264–298` and `lines 371–383`)  
**Code Under Review:**
```python
def fit(model, train_ids, paths, targets, device, output,
        epochs, horizon, accum, validation_ids=None):
    optimizer = torch.optim.AdamW(trainables(model), lr=1e-4, weight_decay=1e-4)
    schedule = torch.optim.lr_scheduler.CosineAnnealingLR(optimizer, T_max=horizon)
```
- **Stage A (Inner Validation Fit, lines 372–373):** `best = fit(model, train_ids, paths, targets, device, directory, args.epochs, args.epochs, args.accum, val_ids)` (`epochs = args.epochs`, `horizon = args.epochs`)
- **Stage B (Outer Candidate Refit, lines 382–383):** `fit(model, candidates, paths, targets, device, refit, best, args.epochs, args.accum)` (`epochs = best`, `horizon = args.epochs`)

---

## 1. Is Using `horizon = args.epochs` During the `best_epoch` Refit Intentional?

**YES — It is explicitly intentional by design.**

1. **Deliberate Two-Parameter Signature (`epochs, horizon`):**
   - In `fit(model, train_ids, paths, targets, device, output, epochs, horizon, accum, validation_ids=None)`, the author specifically separated `epochs` (the loop bound `for epoch in range(1, epochs + 1):`) from `horizon` (`T_max=horizon` in `CosineAnnealingLR`) for the sole purpose of passing `(best, args.epochs)` at line 383.
2. **Mathematical Justification (Trajectory & Step-Budget Parity):**
   - In Stage A, `schedule.step()` is called at the end of each epoch (`line 274`). Thus, during epoch $t \in \{1, \dots, b\}$ (where $b = \text{best\_epoch}$ and $H = \text{args.epochs}$), `one_epoch()` executes with learning rate:
     $$\eta_t(H) = \frac{1}{2} \eta_0 \left(1 + \cos\left(\frac{(t-1)\pi}{H}\right)\right), \quad \eta_0 = 10^{-4}$$
   - The inner validation state selected at epoch $b$ (`best_adapter.pt`) is the direct product of taking $b$ epochs along the curve $\eta_1(H), \eta_2(H), \dots, \eta_b(H)$ with cumulative learning-rate budget $S(b, H) = \sum_{t=1}^{b} \eta_t(H)$.
   - When Stage B re-initializes the model from `RETFound_mae_natureCFP.pth` (`line 379`) and refits on `candidates` (`train_ids + val_ids`, `147`/`148` records instead of `117`/`118`) without an inner validation set, keeping `horizon = args.epochs` ($H$) guarantees that **every epoch $t \in \{1, \dots, b\}$ during the refit uses the exact same learning rate $\eta_t(H)$ and reaches the exact same cumulative epoch learning-rate budget $S(b, H)$** as the inner run up to epoch $b$.
   - Conversely, if `horizon` were changed to `best` ($T_{\max} = b$), the cosine curve would be compressed horizontally by a factor of $b / H$. For example, in Fold 0 where $b = 11$ and $H = 35$:
     - With `horizon = 35`: epoch 11 LR is `8.1174e-05` and cumulative LR budget $\sum_{t=1}^{11} \eta_t(35) = 1.0258 \times 10^{-3}$.
     - With `horizon = 11`: epoch 11 LR drops to `2.0091e-06` and cumulative LR budget $\sum_{t=1}^{11} \eta_t(11) = 6.0000 \times 10^{-4}$ — a **41.5% reduction in total effective step size**, leaving the refitted adapter under-trained relative to the selected inner model.

---

## 2. Recommendation: Is a Code Change Justified?

**NO CODE CHANGE IS RECOMMENDED.**

- **Why:**
  1. Replaying the exact Stage A learning-rate prefix $\eta_1(H), \dots, \eta_b(H)$ during Stage B refit is standard practice when refitting early-stopped models without a validation split, preventing the 30%–45% cumulative step-budget shrinkage that occurs when compressing $T_{\max}$ to an early stopping epoch $b$.
  2. Furthermore, because `candidates` (`147` records, ~`321` images) is 25% larger than `train_ids` (`117` records, ~`258` images), each refit epoch already performs ~40 optimizer updates (`321 / 8`) compared to ~32 updates (`258 / 8`) in Stage A, providing ample optimization convergence at $\eta_t(H)$.
  3. Preserving `scripts/train_cvd_retfound_v3.py` unmodified maintains 100% cryptographic provenance (`SHA-256: 618c3493cab98397410ce311af426a85d12571f37481d26f0007884cd5570d4c`) and compatibility with downstream `train_cvd_multimodal_fusion_v1.py` and `cardio_explain_v1.py`.
- **Documented Nuance:** Because the refit stops at epoch $b < H$, the final refit epoch executes at $\eta_b(H) > 0$ rather than annealing all the way to $0.0$. This behavior is documented as an expected characteristic of prefix-matched early-stopping refits.

---

## 3. Exact Learning-Rate Sequence Tables

### A. Default Horizon `H = 35` (`--epochs 35`, Matching Historical Run `20261009_204641_948678`)

| Epoch (`t`) | LR Used in `one_epoch()` (`eta_t`) | LR After `schedule.step()` | Cumulative LR Budget (`sum_{k=1}^t eta_k`) | Notes |
| :---: | :---: | :---: | :---: | :--- |
| 01 | `1.00000000e-04` | `9.97987147e-05` | `1.000000e-04` |  |
| 02 | `9.97987147e-05` | `9.91964794e-05` | `1.997987e-04` |  |
| 03 | `9.91964794e-05` | `9.81981430e-05` | `2.989952e-04` |  |
| 04 | `9.81981430e-05` | `9.68117435e-05` | `3.971933e-04` |  |
| 05 | `9.68117435e-05` | `9.50484434e-05` | `4.940051e-04` |  |
| 06 | `9.50484434e-05` | `9.29224397e-05` | `5.890535e-04` |  |
| 07 | `9.29224397e-05` | `9.04508497e-05` | `6.819760e-04` |  |
| 08 | `9.04508497e-05` | `8.76535733e-05` | `7.724268e-04` |  |
| 09 | `8.76535733e-05` | `8.45531324e-05` | `8.600804e-04` |  |
| 10 | `8.45531324e-05` | `8.11744901e-05` | `9.446335e-04` |  |
| 11 | `8.11744901e-05` | `7.75448491e-05` | `1.025808e-03` | Fold 0 `best_inner_epoch = 11` (Refit stops here) |
| 12 | `7.75448491e-05` | `7.36934331e-05` | `1.103353e-03` |  |
| 13 | `7.36934331e-05` | `6.96512516e-05` | `1.177046e-03` |  |
| 14 | `6.96512516e-05` | `6.54508497e-05` | `1.246698e-03` |  |
| 15 | `6.54508497e-05` | `6.11260467e-05` | `1.312148e-03` | Fold 2 `best_inner_epoch = 15` (Refit stops here; min early-stop epoch) |
| 16 | `6.11260467e-05` | `5.67116633e-05` | `1.373274e-03` |  |
| 17 | `5.67116633e-05` | `5.22432415e-05` | `1.429986e-03` |  |
| 18 | `5.22432415e-05` | `4.77567585e-05` | `1.482229e-03` |  |
| 19 | `4.77567585e-05` | `4.32883367e-05` | `1.529986e-03` |  |
| 20 | `4.32883367e-05` | `3.88739533e-05` | `1.573274e-03` | Fold 3 `best_inner_epoch = 20` (Refit stops here) |
| 21 | `3.88739533e-05` | `3.45491503e-05` | `1.612148e-03` |  |
| 22 | `3.45491503e-05` | `3.03487484e-05` | `1.646698e-03` |  |
| 23 | `3.03487484e-05` | `2.63065669e-05` | `1.677046e-03` | Fold 1 `best_inner_epoch = 23` (Refit stops here) |
| 24 | `2.63065669e-05` | `2.24551509e-05` | `1.703353e-03` |  |
| 25 | `2.24551509e-05` | `1.88255099e-05` | `1.725808e-03` | Fold 4 `best_inner_epoch = 25` (Refit stops here) |
| 26 | `1.88255099e-05` | `1.54468676e-05` | `1.744634e-03` |  |
| 27 | `1.54468676e-05` | `1.23464267e-05` | `1.760080e-03` |  |
| 28 | `1.23464267e-05` | `9.54915028e-06` | `1.772427e-03` |  |
| 29 | `9.54915028e-06` | `7.07756032e-06` | `1.781976e-03` |  |
| 30 | `7.07756032e-06` | `4.95155660e-06` | `1.789054e-03` |  |
| 31 | `4.95155660e-06` | `3.18825647e-06` | `1.794005e-03` |  |
| 32 | `3.18825647e-06` | `1.80185697e-06` | `1.797193e-03` |  |
| 33 | `1.80185697e-06` | `8.03520570e-07` | `1.798995e-03` |  |
| 34 | `8.03520570e-07` | `2.01285300e-07` | `1.799799e-03` |  |
| 35 | `2.01285300e-07` | `0.00000000e+00` | `1.800000e-03` | Default `--epochs 35` horizon (`T_max = 35`) |

---

### B. Extended Horizon `H = 40` (`--epochs 40`)

| Epoch (`t`) | LR Used in `one_epoch()` (`eta_t`) | LR After `schedule.step()` | Cumulative LR Budget (`sum_{k=1}^t eta_k`) | Notes |
| :---: | :---: | :---: | :---: | :--- |
| 01 | `1.00000000e-04` | `9.98458667e-05` | `1.000000e-04` |  |
| 02 | `9.98458667e-05` | `9.93844170e-05` | `1.998459e-04` |  |
| 03 | `9.93844170e-05` | `9.86184960e-05` | `2.992303e-04` |  |
| 04 | `9.86184960e-05` | `9.75528258e-05` | `3.978488e-04` |  |
| 05 | `9.75528258e-05` | `9.61939766e-05` | `4.954016e-04` |  |
| 06 | `9.61939766e-05` | `9.45503262e-05` | `5.915956e-04` |  |
| 07 | `9.45503262e-05` | `9.26320082e-05` | `6.861459e-04` |  |
| 08 | `9.26320082e-05` | `9.04508497e-05` | `7.787779e-04` |  |
| 09 | `9.04508497e-05` | `8.80202983e-05` | `8.692288e-04` |  |
| 10 | `8.80202983e-05` | `8.53553391e-05` | `9.572491e-04` |  |
| 11 | `8.53553391e-05` | `8.24724024e-05` | `1.042604e-03` |  |
| 12 | `8.24724024e-05` | `7.93892626e-05` | `1.125077e-03` |  |
| 13 | `7.93892626e-05` | `7.61249282e-05` | `1.204466e-03` |  |
| 14 | `7.61249282e-05` | `7.26995250e-05` | `1.280591e-03` |  |
| 15 | `7.26995250e-05` | `6.91341716e-05` | `1.353291e-03` | Min early-stop epoch (`15`) |
| 16 | `6.91341716e-05` | `6.54508497e-05` | `1.422425e-03` |  |
| 17 | `6.54508497e-05` | `6.16722682e-05` | `1.487876e-03` |  |
| 18 | `6.16722682e-05` | `5.78217233e-05` | `1.549548e-03` |  |
| 19 | `5.78217233e-05` | `5.39229548e-05` | `1.607370e-03` |  |
| 20 | `5.39229548e-05` | `5.00000000e-05` | `1.661292e-03` |  |
| 21 | `5.00000000e-05` | `4.60770452e-05` | `1.711292e-03` |  |
| 22 | `4.60770452e-05` | `4.21782767e-05` | `1.757370e-03` |  |
| 23 | `4.21782767e-05` | `3.83277318e-05` | `1.799548e-03` |  |
| 24 | `3.83277318e-05` | `3.45491503e-05` | `1.837876e-03` |  |
| 25 | `3.45491503e-05` | `3.08658284e-05` | `1.872425e-03` |  |
| 26 | `3.08658284e-05` | `2.73004750e-05` | `1.903291e-03` |  |
| 27 | `2.73004750e-05` | `2.38750718e-05` | `1.930591e-03` |  |
| 28 | `2.38750718e-05` | `2.06107374e-05` | `1.954466e-03` |  |
| 29 | `2.06107374e-05` | `1.75275976e-05` | `1.975077e-03` |  |
| 30 | `1.75275976e-05` | `1.46446609e-05` | `1.992604e-03` |  |
| 31 | `1.46446609e-05` | `1.19797017e-05` | `2.007249e-03` |  |
| 32 | `1.19797017e-05` | `9.54915028e-06` | `2.019229e-03` |  |
| 33 | `9.54915028e-06` | `7.36799178e-06` | `2.028778e-03` |  |
| 34 | `7.36799178e-06` | `5.44967379e-06` | `2.036146e-03` |  |
| 35 | `5.44967379e-06` | `3.80602337e-06` | `2.041596e-03` |  |
| 36 | `3.80602337e-06` | `2.44717419e-06` | `2.045402e-03` |  |
| 37 | `2.44717419e-06` | `1.38150398e-06` | `2.047849e-03` |  |
| 38 | `1.38150398e-06` | `6.15582970e-07` | `2.049230e-03` |  |
| 39 | `6.15582970e-07` | `1.54133313e-07` | `2.049846e-03` |  |
| 40 | `1.54133313e-07` | `0.00000000e+00` | `2.050000e-03` | CLI `--epochs 40` horizon (`T_max = 40`) |
