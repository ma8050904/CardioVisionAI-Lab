import json
import hashlib
import platform
from pathlib import Path
from datetime import datetime
from collections import defaultdict

import numpy as np
import pandas as pd
import torch
import torchvision
import joblib

from PIL import Image
from sklearn.model_selection import StratifiedShuffleSplit, StratifiedKFold
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import (
    roc_auc_score,
    average_precision_score,
    brier_score_loss,
    confusion_matrix,
    roc_curve,
)

from torchvision.models import (
    efficientnet_b0,
    EfficientNet_B0_Weights,
)

SEED = 42
torch.manual_seed(SEED)
np.random.seed(SEED)

HOME = Path.home()
DATA = HOME / "CardioVisionAI-Datasets/CVD/RET-Amrita"
MANIFEST = DATA / "final/ret_amrita_manifest.csv"
IMAGES = DATA / "audit/extracted"

RUN = (
    Path.cwd()
    / "runs/cvd"
    / datetime.now().strftime("ret_amrita_%Y%m%d_%H%M%S")
)
RUN.mkdir(parents=True, exist_ok=False)

LABELS = ["CVD", "CAD", "Stroke"]

def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for block in iter(lambda: f.read(1024 * 1024), b""):
            h.update(block)
    return h.hexdigest()

print("\n=== CARDIOVISIONAI CVD TRAINING ===", flush=True)
print("Run:", RUN, flush=True)

# 1. Verify manifest and labels.
df = pd.read_csv(MANIFEST)
df["record_id"] = df["record_id"].astype(str)

required = ["record_id", "archive_path", "cad", "stroke"]
assert all(c in df.columns for c in required)
assert len(df) == 500

for col in ["cad", "stroke"]:
    df[col] = df[col].astype(str).str.strip().str.lower()
    assert set(df[col].unique()) <= {"yes", "no"}

assert (
    df.groupby("record_id")[["cad", "stroke"]]
    .nunique()
    .max()
    .max()
    == 1
), "Conflicting labels within record_id"

df["CAD"] = df["cad"].eq("yes").astype(int)
df["Stroke"] = df["stroke"].eq("yes").astype(int)
df["CVD"] = (df["CAD"] | df["Stroke"]).astype(int)

# Check exact image duplication across records.
seen = {}

for r in df.itertuples(index=False):
    path = (IMAGES / str(r.archive_path)).resolve()

    assert path.is_relative_to(IMAGES.resolve()), (
        "Image path escapes dataset directory"
    )
    assert path.is_file(), f"Missing: {path}"

    digest = sha256(path)
    previous = seen.get(digest)

    if previous is not None and previous != r.record_id:
        raise RuntimeError(
            "Identical image assigned to different record_ids: "
            f"{previous}, {r.record_id}"
        )

    seen[digest] = r.record_id

patients = df.groupby("record_id", sort=True)[
    ["CVD", "CAD", "Stroke"]
].first()

ids = patients.index.to_numpy()
Y = patients[LABELS].to_numpy(dtype=int)

assert len(ids) == 230
assert int(Y[:, 0].sum()) == 72
assert int(Y[:, 1].sum()) == 49
assert int(Y[:, 2].sum()) == 33

# Four mutually exclusive combinations.
strata = Y[:, 1] * 2 + Y[:, 2]

# 2. Freeze a patient-level holdout.
split = StratifiedShuffleSplit(
    n_splits=1,
    test_size=0.20,
    random_state=SEED,
)

dev_idx, test_idx = next(split.split(ids, strata))

dev_ids = ids[dev_idx]
test_ids = ids[test_idx]

cv = StratifiedKFold(
    n_splits=5,
    shuffle=True,
    random_state=SEED,
)

dev_folds = np.full(len(dev_ids), -1)

for fold, (_, validation_indices) in enumerate(
    cv.split(dev_ids, strata[dev_idx])
):
    dev_folds[validation_indices] = fold

split_rows = []

for i, record_id in enumerate(dev_ids):
    split_rows.append({
        "record_id": record_id,
        "split": "development",
        "cv_fold": int(dev_folds[i]),
    })

for record_id in test_ids:
    split_rows.append({
        "record_id": record_id,
        "split": "test",
        "cv_fold": -1,
    })

pd.DataFrame(split_rows).to_csv(
    RUN / "frozen_patient_splits.csv",
    index=False,
)

assert set(dev_ids).isdisjoint(set(test_ids))

print(
    f"Records: {len(ids)} | "
    f"Development: {len(dev_ids)} | "
    f"Test: {len(test_ids)}",
    flush=True,
)

# 3. Pretrained retinal image feature extraction.
device = torch.device(
    "mps" if torch.backends.mps.is_available() else "cpu"
)

weights = EfficientNet_B0_Weights.IMAGENET1K_V1

print("Device:", device, flush=True)
print("Loading pretrained EfficientNet-B0...", flush=True)

base = efficientnet_b0(weights=weights)

encoder = torch.nn.Sequential(
    base.features,
    base.avgpool,
    torch.nn.Flatten(),
)

encoder.eval().to(device)

for parameter in encoder.parameters():
    parameter.requires_grad_(False)

transform = weights.transforms()

@torch.inference_mode()
def extract_record_features(record_ids, batch_size=8):
    allowed = set(record_ids)

    subset = df[df["record_id"].isin(allowed)]
    buckets = defaultdict(list)

    total = len(subset)

    for start in range(0, total, batch_size):
        batch = subset.iloc[start:start + batch_size]

        tensors = []

        for r in batch.itertuples(index=False):
            path = IMAGES / str(r.archive_path)

            with Image.open(path) as im:
                tensors.append(transform(im.convert("RGB")))

        images = torch.stack(tensors).to(device)
        features = encoder(images).cpu().numpy()

        for record_id, feature in zip(
            batch["record_id"], features
        ):
            buckets[record_id].append(feature)

        print(
            f"Encoded {min(start + batch_size, total)}/{total}",
            end="\r",
            flush=True,
        )

    print()

    # Average both eyes/views belonging to the same record.
    return np.stack([
        np.mean(buckets[record_id], axis=0)
        for record_id in record_ids
    ]).astype(np.float32)

print("\nExtracting DEVELOPMENT image features...", flush=True)

X_dev = extract_record_features(dev_ids)
Y_dev = Y[dev_idx]

print("Development features:", X_dev.shape, flush=True)

# 4. Train five-fold out-of-fold models.
def new_head():
    return LogisticRegression(
        C=0.2,
        solver="liblinear",
        class_weight="balanced",
        max_iter=2000,
        random_state=SEED,
    )

oof = np.full((len(dev_ids), 3), np.nan)

for fold, (train_i, val_i) in enumerate(
    cv.split(dev_ids, strata[dev_idx])
):
    print(f"\nTraining CV fold {fold + 1}/5", flush=True)

    for j, label in enumerate(LABELS):
        model = new_head()

        model.fit(
            X_dev[train_i],
            Y_dev[train_i, j],
        )

        oof[val_i, j] = model.predict_proba(
            X_dev[val_i]
        )[:, 1]

assert np.isfinite(oof).all()

def choose_threshold(y, score):
    fpr, tpr, thresholds = roc_curve(y, score)

    utility = tpr - fpr
    utility[~np.isfinite(thresholds)] = -np.inf

    return float(thresholds[np.argmax(utility)])

def measure(y, score, threshold):
    pred = (score >= threshold).astype(int)

    tn, fp, fn, tp = confusion_matrix(
        y, pred, labels=[0, 1]
    ).ravel()

    return {
        "records": int(len(y)),
        "positives": int(y.sum()),
        "auroc": float(roc_auc_score(y, score)),
        "auprc": float(average_precision_score(y, score)),
        "brier": float(brier_score_loss(y, score)),
        "sensitivity": float(tp / max(1, tp + fn)),
        "specificity": float(tn / max(1, tn + fp)),
        "threshold": float(threshold),
        "tp": int(tp),
        "tn": int(tn),
        "fp": int(fp),
        "fn": int(fn),
    }

thresholds = {}
cv_results = {}

for j, label in enumerate(LABELS):
    threshold = choose_threshold(Y_dev[:, j], oof[:, j])

    thresholds[label] = threshold
    cv_results[label] = measure(
        Y_dev[:, j], oof[:, j], threshold
    )

pd.DataFrame({
    "record_id": dev_ids,
    "CVD_actual": Y_dev[:, 0],
    "CAD_actual": Y_dev[:, 1],
    "Stroke_actual": Y_dev[:, 2],
    "CVD_score": oof[:, 0],
    "CAD_score": oof[:, 1],
    "Stroke_score": oof[:, 2],
}).to_csv(RUN / "development_oof_predictions.csv", index=False)

# 5. Freeze final heads and thresholds before test evaluation.
final_heads = {}

for j, label in enumerate(LABELS):
    model = new_head()
    model.fit(X_dev, Y_dev[:, j])
    final_heads[label] = model

joblib.dump({
    "heads": final_heads,
    "thresholds": thresholds,
    "encoder": "torchvision.efficientnet_b0",
    "weights": "IMAGENET1K_V1",
    "feature_aggregation": "mean_per_record_id",
    "labels": LABELS,
}, RUN / "cvd_frozen_model.joblib")

# 6. Open held-out test only after model selection is frozen.
print("\nExtracting HELD-OUT TEST features...", flush=True)

X_test = extract_record_features(test_ids)
Y_test = Y[test_idx]

test_scores = np.column_stack([
    final_heads[label].predict_proba(X_test)[:, 1]
    for label in LABELS
])

test_results = {}

for j, label in enumerate(LABELS):
    test_results[label] = measure(
        Y_test[:, j],
        test_scores[:, j],
        thresholds[label],
    )

pd.DataFrame({
    "record_id": test_ids,
    "CVD_actual": Y_test[:, 0],
    "CAD_actual": Y_test[:, 1],
    "Stroke_actual": Y_test[:, 2],
    "CVD_score": test_scores[:, 0],
    "CAD_score": test_scores[:, 1],
    "Stroke_score": test_scores[:, 2],
}).to_csv(RUN / "heldout_test_predictions.csv", index=False)

report = {
    "status": "TRAINING_COMPLETE",
    "dataset": "RET-Amrita",
    "manifest_sha256": sha256(MANIFEST),
    "seed": SEED,
    "records": int(len(ids)),
    "development_records": int(len(dev_ids)),
    "test_records": int(len(test_ids)),
    "architecture": "Frozen EfficientNet-B0 + logistic heads",
    "device": str(device),
    "torch": torch.__version__,
    "torchvision": torchvision.__version__,
    "python": platform.python_version(),
    "cross_validation": cv_results,
    "heldout_test": test_results,
    "limitations": [
        "Research-only retrospective disease-status classification.",
        "Not a validated future cardiovascular risk calculator.",
        "Scores are not externally calibrated clinical probabilities.",
        "Small sample and limited positive cases.",
        "Patient identity must be confirmed from dataset documentation.",
        "Exact-duplicate audit does not detect all near-duplicates.",
    ],
}

with open(RUN / "training_report.json", "w") as f:
    json.dump(report, f, indent=2)

print("\n" + "=" * 50)
print("CARDIOVISIONAI — CVD TRAINING COMPLETE")
print("=" * 50)

for label in LABELS:
    r = test_results[label]

    print(
        f"{label}: "
        f"AUROC={r['auroc']:.4f} | "
        f"AUPRC={r['auprc']:.4f} | "
        f"Sensitivity={r['sensitivity']:.4f} | "
        f"Specificity={r['specificity']:.4f}"
    )

print("\nSaved to:", RUN)
print("STATUS: TRAINING_COMPLETE")
