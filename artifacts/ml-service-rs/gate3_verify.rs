use cardiovision_ml_core::{Engine, InferenceError};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;
use std::io::BufReader;
use std::path::Path;
use std::time::Instant;

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let args: Vec<_> = std::env::args_os().skip(1).collect();
    let [root, models, reference, result] = args.as_slice() else {
        return Err("usage: gate3-verify REPO_ROOT MODEL_DIR GOLDEN_JSON OUTPUT_JSON".into());
    };
    let reference: Value =
        serde_json::from_reader(BufReader::new(std::fs::File::open(reference)?))?;
    let engine = Engine::load(Path::new(models))?;
    let mut results = BTreeMap::new();
    for (name, sample) in reference["samples"]
        .as_object()
        .ok_or("missing golden samples")?
    {
        let path = sample["image_path"]
            .as_str()
            .ok_or("missing sample input path")?;
        let bytes = std::fs::read(Path::new(root).join(path))?;
        let source_sha256 = format!("{:x}", Sha256::digest(&bytes));
        if sample["input_file_sha256"] != source_sha256 {
            return Err(format!("source hash mismatch for {name}").into());
        }

        let age = sample["clinical_inputs"]["age"].as_f64();
        let sex = sample["clinical_inputs"]["sex"].as_str();
        let start = Instant::now();
        let output = engine.infer(&bytes, age, sex);
        let elapsed_ms = start.elapsed().as_secs_f64() * 1_000.0;
        let capture = match output {
            Ok(output) => json!({
                "outcome": "ACCEPTED",
                "response": output.response,
                "gradcam": output.gradcam,
                "retfound_probabilities": output.retfound_probabilities,
                "clinical_probabilities": output.clinical_probabilities,
                "elapsed_ms": elapsed_ms,
            }),
            Err(InferenceError::QualityRejected(detail)) => json!({
                "outcome": "REJECTED", "detail": detail, "elapsed_ms": elapsed_ms,
            }),
            Err(InferenceError::InvalidImage(detail) | InferenceError::Model(detail)) => {
                json!({ "outcome": "ERROR", "detail": detail, "elapsed_ms": elapsed_ms })
            }
        };
        eprintln!("{name}: {} ({elapsed_ms:.2} ms)", capture["outcome"]);
        results.insert(name, capture);
    }
    serde_json::to_writer(std::fs::File::create(result)?, &results)?;
    Ok(())
}
