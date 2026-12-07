# LABEL HANDLING & CLINICAL GROUND TRUTH AUDIT

**Primary Script Inspected:** [`scripts/train_cvd_retfound_v3.py`](file:///Users/mohammedalshourati/CardioVisionAI-Training/scripts/train_cvd_retfound_v3.py#L30-L135)  
**Manifest Inspected:** [`final/ret_amrita_manifest.csv`](file:///Users/mohammedalshourati/CardioVisionAI-Datasets/CVD/RET-Amrita/final/ret_amrita_manifest.csv) (`500` rows, `230` unique `record_id`s)  
**Upstream Metadata Inspected:** `raw/METADATA_and_DESCRIPTION.zip -> METADATA.xlsx` & `DATA_DESCRIPTION_REFERENCE.pdf`

---

## 1. Exact Target Labels and Binary Mapping

In [`scripts/train_cvd_retfound_v3.py`](file:///Users/mohammedalshourati/CardioVisionAI-Training/scripts/train_cvd_retfound_v3.py):
- **Target Tuple (line 30):** `LABELS = ("CVD", "CAD", "Stroke")`
- **String Normalization & Validation (lines 118–123):**
  ```python
  for col in ("cad", "stroke"):
      df[col] = df[col].astype(str).str.strip().str.lower()
      if set(df[col]) != {"yes", "no"}:
          raise ValueError("Unexpected labels in " + col)
      if df.groupby("record_id")[col].nunique().max() != 1:
          raise ValueError("Conflicting labels within record_id")
  ```
- **Binary & Composite Target Construction (lines 126–129):**
  ```python
  for rid, group in df.groupby("record_id"):
      cad = int(group.cad.iloc[0] == "yes")
      stroke = int(group.stroke.iloc[0] == "yes")
      targets[rid] = np.array([int(cad or stroke), cad, stroke], dtype=np.float32)
  ```
  - Index `0` (`CVD`): `1.0` if `cad == 1` OR `stroke == 1`, else `0.0` (derived composite label; not a separate column in `METADATA.xlsx`).
  - Index `1` (`CAD`): `1.0` if `CORONARY ARTERY DISEASE == "Yes"`, else `0.0`.
  - Index `2` (`Stroke`): `1.0` if `STROKE == "Yes"`, else `0.0`.
  - Other clinical columns in `ret_amrita_manifest.csv` (`age`, `gender`, `diabetes`, `hypertension`) are **not used** by `train_cvd_retfound_v3.py` (whereas `age` and `gender` are later used in `train_cvd_multimodal_fusion_v1.py`).

---

## 2. Multi-Task Loss & Multi-Image Weighting

In `one_epoch()` (lines 239–261) and `make_loss_weights()` (lines 210–217):
1. **Positive Class Weights (`posweight`):**
   - Computed strictly on the active training partition (`train_ids` in inner fit; `candidates` in outer refit):
     `pos_weight = np.clip((len(y) - pos) / pos, 1, 6)`.
2. **Task Weights (`tw`):**
   - Hardcoded at line 243: `tw = torch.tensor([1.0, 0.3, 0.3], device=device)` for `[CVD, CAD, Stroke]`.
   - Normalized by `tw.sum() = 1.6`, giving effective weights: `CVD = 0.625`, `CAD = 0.1875`, `Stroke = 0.1875`.
   - *(Note: `VERIFIED_TRAINING_CONFIG.json` from Phase 3.4 erroneously reported `[1.0, 0.35, 0.35]`; the actual code uses `[1.0, 0.3, 0.3]`.)*
3. **Per-Record View Normalization (`sample_w`):**
   - Because records have between `1` and `6` images, `RetinaViews.__getitem__` (line 93) emits `sample_w = 1 / len(self.paths[rid])`, and line 251 multiplies the image loss by `sample_w` so every `record_id` contributes equal total weight (`1.0`) per epoch regardless of image count.

---

## 3. Handling of `N/A`, Missing, Unknown, and Conflicting Labels

| Condition | Code-Level Behavior in `train_cvd_retfound_v3.py` | Upstream Dataset Reality (`METADATA.xlsx` & `DATA_DESCRIPTION_REFERENCE.pdf`) |
| :--- | :--- | :--- |
| **`N/A`, `NaN`, `null`, or `unknown` in `cad` / `stroke`** | **Hard Fail (`ValueError`):** `set(df[col]) != {"yes", "no"}` raises `ValueError("Unexpected labels in " + col)`. The script never silently coerces `N/A` or missing strings to `0`. | **Upstream Pre-Release Collapse:** `DATA_DESCRIPTION_REFERENCE.pdf` (Page 4) explicitly notes: *"N/A values: Present in HYPERTENSION, CORONARY ARTERY DISEASE, and STROKE for a subset of records where comorbidity data was not collected"*. However, direct inspection of `METADATA.xlsx` inside `raw/METADATA_and_DESCRIPTION.zip` confirms all 230 rows contain strictly `'Yes'` or `'No'`. Thus, uncollected `N/A` values were converted to `'No'` by the dataset creators prior to release and cannot be separated from true negatives. |
| **Conflicting labels within the same `record_id`** | **Hard Fail (`ValueError`):** `df.groupby("record_id")[col].nunique().max() != 1` raises `ValueError("Conflicting labels within record_id")`. | All rows sharing a `record_id` in `ret_amrita_manifest.csv` derive from the same single row in `METADATA.xlsx`, so within-`record_id` conflicts are 0. |
| **Conflicting labels across different `record_id`s with duplicate images** | **Undetected by `read_data()`:** Because `read_data()` groups solely by `record_id`, it treats every `record_id` as an independent ground-truth unit. | **Confirmed Forensic Contradictions:**<br>1. **Within-Dev pair `135` vs. `136`** (both in `cv_fold=1`): Same physical eye capture, but `record_id=135` is labeled `CAD=No` (`CVD=0`) while `record_id=136` is labeled `CAD=Yes` (`CVD=1`).<br>2. **Cross-split `PAIR_114_162`**: Dev `record_id=95` (`cv_fold=4`) is labeled `Stroke=No` (`CVD=0`) while quarantined Test `record_id=70` is labeled `Stroke=Yes` (`CVD=1`).<br>3. **Cross-split `PAIR_198_499`, `PAIR_159_211`, `PAIR_318_321`**: Exhibit Diabetes (`113` vs `229`), Hypertension/Gender/Age (`119` vs `93`), and Gender/Age (`166` vs `165`) contradictions across duplicate captures. |
