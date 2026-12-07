use crate::coreml;
use serde::Deserialize;
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;
use std::fs::{self, File};
use std::io::{self, BufReader};
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};

const MODEL_NAMES: [&str; 7] = [
    "eyeq",
    "eyepacs",
    "segformer",
    "yolo",
    "retfound",
    "av_vessel",
    "optic_disc",
];
const ASSET_NAMES: [&str; 5] = [
    "clinical_head",
    "eyepacs_cam_head",
    "fusion_calibrator",
    "preprocessing",
    "validation_threshold_audit",
];

#[derive(Deserialize)]
struct FileEntry {
    sha256: String,
    size_bytes: u64,
}

#[derive(Deserialize)]
pub(crate) struct ModelEntry {
    pub path: PathBuf,
    pub compute_units: String,
    precision: String,
}

#[derive(Deserialize)]
pub(crate) struct Manifest {
    schema_version: u32,
    models: BTreeMap<String, ModelEntry>,
    assets: BTreeMap<String, PathBuf>,
    files: BTreeMap<PathBuf, FileEntry>,
    pub model_manifest: Value,
}

impl Manifest {
    pub(crate) fn verify(root: &Path) -> Result<Self, String> {
        let manifest_path = root.join("exported_manifest.json");
        let input = File::open(&manifest_path)
            .map_err(|error| format!("{}: {error}", manifest_path.display()))?;
        let manifest: Self = serde_json::from_reader(BufReader::new(input))
            .map_err(|error| format!("{}: {error}", manifest_path.display()))?;
        if manifest.schema_version != 1 {
            return Err(format!(
                "Unsupported Core ML manifest schema: {}",
                manifest.schema_version
            ));
        }
        for name in MODEL_NAMES {
            let model = manifest.model(name)?;
            if !matches!(model.precision.as_str(), "fp16" | "fp32") {
                return Err(format!("Unknown precision for {name}"));
            }
            if !matches!(
                model
                    .path
                    .extension()
                    .and_then(|extension| extension.to_str()),
                Some("mlpackage" | "mlmodelc")
            ) {
                return Err(format!("Unsupported Core ML model bundle for {name}"));
            }
            let path = checked_path(root, &model.path)?;
            let files = manifest.require_bundle_files(root, &path)?;
            if files == 0 {
                return Err(format!("Empty Core ML bundle for {name}"));
            }
        }
        for name in ASSET_NAMES {
            let path = manifest.asset(name)?;
            if !manifest.files.contains_key(path) {
                return Err(format!("Missing checksum for {name}"));
            }
        }
        let mut jobs: Vec<(PathBuf, u64, &str)> = Vec::with_capacity(manifest.files.len());
        for (path, entry) in &manifest.files {
            let path = checked_path(root, path)?;
            let metadata = fs::metadata(&path).map_err(|error| file_error(&path, error))?;
            if !metadata.is_file() || metadata.len() != entry.size_bytes {
                return Err(format!(
                    "Unexpected file type or size for {}",
                    path.display()
                ));
            }
            jobs.push((path, entry.size_bytes, entry.sha256.as_str()));
        }
        // Largest files first across all available CPU cores (e.g., all 10 cores on Apple M5)
        // so RETFound starts immediately on a P-core while all remaining files finish concurrently.
        jobs.sort_by(|a, b| b.1.cmp(&a.1));
        let worker_count = std::thread::available_parallelism()
            .map(|n| n.get())
            .unwrap_or(8)
            .clamp(1, 16)
            .min(jobs.len().max(1));
        let next_idx = AtomicUsize::new(0);
        let jobs_ref = &jobs;
        let next_ref = &next_idx;
        std::thread::scope(|scope| -> Result<(), String> {
            let mut handles = Vec::with_capacity(worker_count);
            for _ in 0..worker_count {
                handles.push(scope.spawn(move || -> Result<(), String> {
                    coreml::set_startup_qos();
                    loop {
                        let idx = next_ref.fetch_add(1, Ordering::Relaxed);
                        if idx >= jobs_ref.len() {
                            return Ok(());
                        }
                        let (path, _, expected_sha) = &jobs_ref[idx];
                        let actual_sha = coreml::sha256_file_hex(path)?;
                        if actual_sha != *expected_sha {
                            return Err(format!("SHA-256 mismatch for {}", path.display()));
                        }
                    }
                }));
            }
            for handle in handles {
                handle
                    .join()
                    .map_err(|_| "Manifest verification worker panicked".to_string())??;
            }
            Ok(())
        })?;
        for name in MODEL_NAMES.into_iter().chain(["cvd_clinical"]) {
            let source = &manifest.model_manifest[name];
            if source["status"] != "READY" || source["sha256"].as_str().is_none() {
                return Err(format!("Missing verified model provenance for {name}"));
            }
        }
        Ok(manifest)
    }

    pub(crate) fn model(&self, name: &str) -> Result<&ModelEntry, String> {
        self.models
            .get(name)
            .ok_or_else(|| format!("Missing Core ML manifest entry for {name}"))
    }

    pub(crate) fn model_fingerprint(&self, name: &str) -> Result<String, String> {
        let model = self.model(name)?;
        let mut sha256 = Sha256::new();
        sha256.update(name.as_bytes());
        sha256.update(b"\0");
        for (path, entry) in &self.files {
            if path.starts_with(&model.path) {
                sha256.update(path.to_string_lossy().as_bytes());
                sha256.update(b"=");
                sha256.update(entry.sha256.as_bytes());
                sha256.update(b"\n");
            }
        }
        let digest = format!("{:x}", sha256.finalize());
        Ok(format!("{name}-{}", &digest[..16]))
    }

    pub(crate) fn asset(&self, name: &str) -> Result<&Path, String> {
        self.assets
            .get(name)
            .map(PathBuf::as_path)
            .ok_or_else(|| format!("Missing Core ML manifest asset {name}"))
    }

    fn require_bundle_files(&self, root: &Path, path: &Path) -> Result<usize, String> {
        let entries = fs::read_dir(path).map_err(|error| file_error(path, error))?;
        let mut file_count = 0;
        for entry in entries {
            let entry = entry.map_err(|error| file_error(path, error))?;
            let entry_path = entry.path();
            let kind = entry
                .file_type()
                .map_err(|error| file_error(&entry_path, error))?;
            if kind.is_dir() {
                file_count += self.require_bundle_files(root, &entry_path)?;
            } else {
                let relative = entry_path
                    .strip_prefix(root)
                    .map_err(|error| error.to_string())?;
                if !kind.is_file() || !self.files.contains_key(relative) {
                    return Err(format!(
                        "Unverified Core ML bundle entry {}",
                        entry_path.display()
                    ));
                }
                file_count += 1;
            }
        }
        Ok(file_count)
    }
}

fn checked_path(root: &Path, relative: &Path) -> Result<PathBuf, String> {
    if relative.as_os_str().is_empty() {
        return Err("Empty model artifact path".into());
    }
    let mut path = root.to_path_buf();
    for component in relative.components() {
        let Component::Normal(name) = component else {
            return Err(format!(
                "Invalid model artifact path {}",
                relative.display()
            ));
        };
        path.push(name);
        let metadata = fs::symlink_metadata(&path).map_err(|error| file_error(&path, error))?;
        if metadata.file_type().is_symlink() {
            return Err(format!(
                "Symbolic link in model artifact path {}",
                path.display()
            ));
        }
    }
    Ok(path)
}

fn file_error(path: &Path, error: io::Error) -> String {
    format!("{}: {error}", path.display())
}
