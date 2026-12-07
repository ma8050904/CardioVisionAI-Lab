use std::env;
use std::error::Error;
use std::fs;
use std::path::{Path, PathBuf};

use cardiovision_ml_core::cv;
use serde::Deserialize;
use serde_json::{Value, json};

const TENSOR_MAE_LIMIT: f64 = 1.0 / 255.0;
const BOX_PX_LIMIT: u32 = 1;

#[derive(Deserialize)]
struct Fixture {
    id: String,
    image: PathBuf,
    rgb: PathBuf,
    tensors: Vec<TensorFixture>,
    #[serde(default)]
    eyeq_box: Option<[u32; 4]>,
    #[serde(default)]
    eyepacs_box: Option<[u32; 4]>,
    #[serde(default)]
    usability: Option<Value>,
    #[serde(default)]
    yolo_shape: Option<[u32; 2]>,
}

#[derive(Deserialize)]
struct TensorFixture {
    model: String,
    tensor: PathBuf,
}

#[derive(Deserialize)]
struct PrepareFixture {
    id: String,
    image_path: PathBuf,
    expected_outcome: String,
    roi_box: Option<[u32; 4]>,
    output_size: Option<[u32; 2]>,
    quality: Option<Value>,
    bytes_preserved: bool,
    detail: Option<String>,
}

#[derive(Deserialize)]
struct Fixtures {
    samples: Vec<Fixture>,
    prepare: Vec<PrepareFixture>,
}

fn tensor_mae(actual: &[f32], expected: &[u8]) -> Result<f64, Box<dyn Error>> {
    if actual.is_empty() || actual.len() * 4 != expected.len() {
        return Err(format!(
            "tensor length mismatch: {} values vs {} bytes",
            actual.len(),
            expected.len()
        )
        .into());
    }
    let mut sum = 0.0;
    for (&value, bytes) in actual.iter().zip(expected.chunks_exact(4)) {
        let original = f32::from_le_bytes([bytes[0], bytes[1], bytes[2], bytes[3]]);
        if !value.is_finite() || !original.is_finite() {
            return Err("non-finite model input".into());
        }
        sum += f64::from((value - original).abs());
    }
    Ok(sum / actual.len() as f64)
}

fn box_delta(actual: [u32; 4], expected: [u32; 4]) -> u32 {
    actual
        .into_iter()
        .zip(expected)
        .map(|(a, b)| a.abs_diff(b))
        .max()
        .unwrap_or_default()
}

fn compare_samples(fixtures: &[Fixture]) -> Result<(usize, usize), Box<dyn Error>> {
    let mut total = 0;
    let mut failed = 0;
    let mut max_mae = 0.0f64;
    let mut max_box_delta = 0;
    for fixture in fixtures {
        let image = cv::decode_rgb(&fs::read(&fixture.image)?).map_err(std::io::Error::other)?;
        let rgb = fs::read(&fixture.rgb)?;
        if rgb.len() != image.as_raw().len() {
            return Err(format!("decoded RGB size mismatch on {}", fixture.id).into());
        }
        let rgb_mae = image
            .as_raw()
            .iter()
            .zip(&rgb)
            .map(|(a, b)| u64::from(a.abs_diff(*b)))
            .sum::<u64>() as f64
            / rgb.len() as f64;
        println!("DECODE {:32} RGB MAE {:.6}/255", fixture.id, rgb_mae);
        if let Some(reference) = &fixture.usability {
            let actual = cv::assess_image_usability(&image);
            let decision_equal = ["is_interpretable", "reason", "gradability_tier"]
                .iter()
                .all(|&k| actual[k] == reference[k]);
            total += 1;
            failed += usize::from(!decision_equal);
            let diffs: Vec<_> = reference
                .as_object()
                .into_iter()
                .flatten()
                .filter(|(key, value)| actual[*key] != **value)
                .map(|(key, value)| (key, value, &actual[key]))
                .collect();
            println!(
                "USABILITY {:29} decision={} differing_metrics={:?}",
                fixture.id, decision_equal, diffs
            );
        }
        for expected in &fixture.tensors {
            let mut delta = 0;
            let mut shape_equal = true;
            let actual = match expected.model.as_str() {
                "EyeQ" => {
                    if let Some(expected_box) = fixture.eyeq_box {
                        let (_, actual_box) =
                            cv::eyeq_input(&image).map_err(std::io::Error::other)?;
                        delta = box_delta(actual_box, expected_box);
                    }
                    cv::eyeq_tensor(&image).map_err(std::io::Error::other)?
                }
                "EyePACS" => {
                    let (tensor, actual_box) = cv::eyepacs_tensor(&image);
                    if let Some(expected_box) = fixture.eyepacs_box {
                        delta = box_delta(actual_box, expected_box);
                    }
                    tensor
                }
                "SegFormer" => cv::segformer_tensor(&image),
                "RETFound" => cv::retfound_tensor(&image),
                "YOLO" => {
                    let yolo = cv::yolo_input(&image);
                    shape_equal = fixture.yolo_shape == Some([yolo.height, yolo.width]);
                    yolo.tensor
                }
                other => return Err(format!("unknown model {other}").into()),
            };
            let mae = tensor_mae(&actual, &fs::read(&expected.tensor)?)?;
            let pass = mae <= TENSOR_MAE_LIMIT && delta <= BOX_PX_LIMIT && shape_equal;
            max_mae = max_mae.max(mae);
            max_box_delta = max_box_delta.max(delta);
            total += 1;
            failed += usize::from(!pass);
            println!(
                "TENSOR {:32} {:9} MAE {:.9} bbox_delta {} shape_match={} {}",
                fixture.id,
                expected.model,
                mae,
                delta,
                shape_equal,
                if pass { "PASS" } else { "FAIL" }
            );
        }
    }
    println!(
        "MAX tensor_MAE={max_mae:.9} limit={TENSOR_MAE_LIMIT:.9}; bbox_delta={max_box_delta}px limit={BOX_PX_LIMIT}px"
    );
    Ok((total, failed))
}

fn compare_prepare(fixtures: &[PrepareFixture]) -> Result<usize, Box<dyn Error>> {
    let mut failed = 0;
    for fixture in fixtures {
        let input = fs::read(&fixture.image_path)?;
        match cv::prepare_original(&input) {
            Ok(result) => {
                let output_size = cv::decode_rgb(&result.jpeg)
                    .map_err(std::io::Error::other)
                    .map(|image| [image.width(), image.height()])?;
                let preserve = result.jpeg == input;
                let delta = fixture
                    .roi_box
                    .map_or(u32::MAX, |expected| box_delta(result.roi_box, expected));
                let pass = fixture.expected_outcome == "ACCEPTED"
                    && delta <= BOX_PX_LIMIT
                    && fixture.bytes_preserved == preserve
                    && fixture.output_size.is_some_and(|size| {
                        size.into_iter()
                            .zip(output_size)
                            .all(|(a, b)| a.abs_diff(b) <= 2)
                    });
                failed += usize::from(!pass);
                println!(
                    "FUNDUS {:31} roi={:?} roi_delta={} size={:?} bytes_preserved={} {}",
                    fixture.id,
                    result.roi_box,
                    delta,
                    output_size,
                    preserve,
                    if pass { "PASS" } else { "FAIL" }
                );
                println!(
                    "        quality expected={} actual={}",
                    fixture.quality.as_ref().unwrap_or(&Value::Null),
                    result.quality
                );
            }
            Err(detail) => {
                let pass = fixture.expected_outcome == "REJECTED"
                    && fixture.detail.as_deref() == Some(detail);
                failed += usize::from(!pass);
                println!(
                    "FUNDUS {:31} reason={} {}",
                    fixture.id,
                    detail,
                    if pass { "PASS" } else { "FAIL" }
                );
            }
        }
    }
    Ok(failed)
}

fn verify(path: &Path) -> Result<bool, Box<dyn Error>> {
    let fixtures: Fixtures = serde_json::from_slice(&fs::read(path)?)?;
    let (total_samples, failed_samples) = compare_samples(&fixtures.samples)?;
    let failed_prepare = compare_prepare(&fixtures.prepare)?;
    let total = total_samples + fixtures.prepare.len();
    let failed = failed_samples + failed_prepare;
    println!(
        "Gate 2: {}/{total} preprocessing checks passed; {failed} failed.",
        total - failed
    );
    Ok(failed == 0)
}

fn prepare(input: &Path, output: &Path) -> Result<(), Box<dyn Error>> {
    let bytes = fs::read(input)?;
    let result = match cv::prepare_original(&bytes) {
        Ok(result) => {
            fs::write(output, &result.jpeg)?;
            json!({ "roi_box": result.roi_box, "quality": result.quality })
        }
        Err(reason) => json!({ "detail": reason }),
    };
    println!("{result}");
    Ok(())
}

fn main() -> Result<std::process::ExitCode, Box<dyn Error>> {
    match env::args().skip(1).collect::<Vec<_>>().as_slice() {
        [action, fixtures] if action == "verify" => Ok(if verify(Path::new(fixtures))? {
            std::process::ExitCode::SUCCESS
        } else {
            std::process::ExitCode::FAILURE
        }),
        [action, input, output] if action == "prepare" => {
            prepare(Path::new(input), Path::new(output))?;
            Ok(std::process::ExitCode::SUCCESS)
        }
        _ => Err("usage: gate2-verify verify FIXTURES.json | prepare INPUT OUTPUT".into()),
    }
}
