# DATA SPLIT EXECUTION TRACE

**Dataset:** RET-Amrita (`230` clinical records, `500` fundus images)  
**Frozen Split File:** [`runs/cvd/ret_amrita_20261009_162254/frozen_patient_splits.csv`](file:///Users/mohammedalshourati/CardioVisionAI-Training/runs/cvd/ret_amrita_20261009_162254/frozen_patient_splits.csv) (`SHA-256: b5203243f8e5442c0d9f34b8790d6a0dd8f658d5403288cbe56ecf9cbfec463f`)  
**Split Generator Script:** [`scripts/train_cvd_ret_amrita.py`](file:///Users/mohammedalshourati/CardioVisionAI-Training/scripts/train_cvd_ret_amrita.py#L104-L165)  
**Consumer Training Script:** [`scripts/train_cvd_retfound_v3.py`](file:///Users/mohammedalshourati/CardioVisionAI-Training/scripts/train_cvd_retfound_v3.py#L101-L144)

---

## 1. Two-Stage Split Architecture

### Stage 1: Frozen Outer Partition (`train_cvd_ret_amrita.py`, lines 104–165)
1. **Grouping Unit:** `record_id` (`1` through `230`, sorted lexicographically as strings in `df.groupby("record_id", sort=True)`).
2. **Joint Stratification Variable:** `strata = Y[:, 1] * 2 + Y[:, 2]` (`2 * CAD + Stroke`), defining 4 mutually exclusive strata:
   - `0`: `CAD=0, Stroke=0` (`158` records)
   - `1`: `CAD=0, Stroke=1` (`23` records)
   - `2`: `CAD=1, Stroke=0` (`39` records)
   - `3`: `CAD=1, Stroke=1` (`10` records)
3. **Development vs. Test Split:** `StratifiedShuffleSplit(n_splits=1, test_size=0.20, random_state=42)` produced:
   - `development`: **184 records** (`401` images; `CVD=57`, `CAD=39`, `Stroke=26`)
   - `test`: **46 records** (`99` images; `CVD=15`, `CAD=10`, `Stroke=7`, assigned `cv_fold = -1`)
4. **Outer 5-Fold Assignment on Development:** `StratifiedKFold(n_splits=5, shuffle=True, random_state=42)` on the 184 `development` records assigned `cv_fold in {0, 1, 2, 3, 4}`.

### Stage 2: Nested Inner Split & Refit (`train_cvd_retfound_v3.py`, lines 136–144 & 354–407)
1. **Hard Quarantine of Held-Out Test Split (lines 136–144):**
   - `read_data()` validates `len(dev) == 184`, `len(heldout) == 46`, and `set(dev.record_id).isdisjoint(set(heldout.record_id))`.
   - `heldout` is **dropped inside `read_data()`** (`return paths, targets, dev, manifest, splitfile`). Zero test records or test image paths are returned to `main()`.
2. **Per-Fold Execution Loop (`for fold in range(5):`, lines 354–407):**
   - `outer_ids = dev[dev.cv_fold.astype(int) == fold].record_id.tolist()`
   - `candidates = dev[dev.cv_fold.astype(int) != fold].record_id.tolist()`
   - `StratifiedShuffleSplit(n_splits=1, test_size=0.20, random_state=42 + fold)` splits `candidates` on `strata = 2 * CAD + Stroke` into `train_ids` (80%) and `val_ids` (20%, 30 records).
   - **Assertion at line 366:** `assert (not set(train_ids) & set(val_ids) and not set(candidates) & set(outer_ids))` enforces strict record-level disjointness.

---

## 2. Exact Partition & Positive Class Count Table Across All 5 Folds

| Outer Fold | Inner Train (`train_ids`) Records / Images | Inner Train Positives `[CVD, CAD, Stroke]` | Inner Train `pos_weight` `[CVD, CAD, Stroke]` | Inner Val (`val_ids`) Records / Images | Inner Val Positives `[CVD, CAD, Stroke]` | Refit Candidates (`candidates`) Records / Images | Refit Positives `[CVD, CAD, Stroke]` | Refit `pos_weight` `[CVD, CAD, Stroke]` | Outer Eval (`outer_ids`) Records / Images | Outer Eval Positives `[CVD, CAD, Stroke]` |
| :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **Fold 0** | 117 / 260 | `[36, 24, 17]` | `[2.250, 3.875, 5.882]` | 30 / 68 | `[9, 6, 4]` | 147 / 328 | `[45, 30, 21]` | `[2.267, 3.900, 6.000]` | 37 / 73 | `[12, 9, 5]` |
| **Fold 1** | 117 / 261 | `[37, 26, 17]` | `[2.162, 3.500, 5.882]` | 30 / 62 | `[9, 6, 4]` | 147 / 323 | `[46, 32, 21]` | `[2.196, 3.594, 6.000]` | 37 / 78 | `[11, 7, 5]` |
| **Fold 2** | 117 / 243 | `[37, 26, 17]` | `[2.162, 3.500, 5.882]` | 30 / 67 | `[9, 6, 4]` | 147 / 310 | `[46, 32, 21]` | `[2.196, 3.594, 6.000]` | 37 / 91 | `[11, 7, 5]` |
| **Fold 3** | 117 / 258 | `[36, 25, 16]` | `[2.250, 3.680, 6.000]` | 30 / 64 | `[9, 6, 4]` | 147 / 322 | `[45, 31, 20]` | `[2.267, 3.742, 6.000]` | 37 / 79 | `[12, 8, 6]` |
| **Fold 4** | 118 / 261 | `[37, 25, 17]` | `[2.189, 3.720, 5.941]` | 30 / 60 | `[9, 6, 4]` | 148 / 321 | `[46, 31, 21]` | `[2.217, 3.774, 6.000]` | 36 / 80 | `[11, 8, 5]` |
| **Pooled OOF** | — | — | — | — | — | — | — | — | **184 / 401** | **`[57, 39, 26]`** |

---

## 3. Record-Level vs. Patient-Level Independence & Forensic Duplicate Trace

1. **Grouping is `record_id`-level, NOT verified biological patient-level:**
   - All images belonging to a single `record_id` (`1..6` images) are always placed in the same partition (`train_ids`, `val_ids`, or `outer_ids`).
   - However, `DATA_DESCRIPTION_REFERENCE.pdf` (Page 5) states: *"The patient‒record relationship is many-to-one: one patient may contribute multiple records (and therefore multiple images)"*. Because no biological `patient_id` exists in `METADATA.xlsx` or `ret_amrita_manifest.csv`, patient-level independence across different `record_id`s is **not guaranteed**.
2. **Trace of the 5 Cross-Split Duplicate Pairs (`Dev` vs. `Test`):**
   - `PAIR_114_162`: Dev `record_id=95` (`cv_fold=4`) vs. Test `record_id=70` (quarantined)
   - `PAIR_159_211`: Dev `record_id=119` (`cv_fold=0`) vs. Test `record_id=93` (quarantined)
   - `PAIR_318_321`: Dev `record_id=166` (`cv_fold=3`) vs. Test `record_id=165` (quarantined)
   - `PAIR_347_498`: Dev `record_id=173` (`cv_fold=2`) vs. Test `record_id=228` (quarantined)
   - `PAIR_198_499`: Dev `record_id=113` (`cv_fold=1`) vs. Test `record_id=229` (quarantined)
   - Because `train_cvd_retfound_v3.py` never accesses the `test` split, none of the 5 test endpoints (`70, 93, 165, 228, 229`) ever enter training or CV evaluation.
3. **Trace of the Known Within-Development Duplicate Pair (`record_id=135` & `record_id=136`):**
   - Both `135` (`CAD=No, Stroke=No`) and `136` (`CAD=Yes, Stroke=No`) were assigned to `cv_fold = 1`.
   - Across the 5 folds:
     - **Fold 0:** `135 in train_ids`, `136 in train_ids`
     - **Fold 1:** `135 in outer_ids`, `136 in outer_ids`
     - **Fold 2:** `135 in train_ids`, `136 in train_ids`
     - **Fold 3:** `135 in train_ids`, `136 in train_ids`
     - **Fold 4:** `135 in train_ids`, `136 in train_ids`
   - Consequently, `135` and `136` **never cross the inner `train_ids`/`val_ids` boundary or the outer `candidates`/`outer_ids` boundary**, preventing duplicate visual leakage between training and validation/evaluation folds, although their conflicting `CAD` labels (`No` vs `Yes`) remain present as label noise within Fold 1 (outer eval) and Folds 0, 2, 3, 4 (training).
