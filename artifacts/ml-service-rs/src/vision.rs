use crate::coreml::Model;
use crate::cv::YoloInput;
use crate::heads::sigmoid;
use image::{Rgb, RgbImage};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::BTreeMap;

pub(crate) const LESION_CLASSES: [&str; 4] = ["EX", "SE", "MA", "HE"];
const LESION_COLORS: [[u8; 3]; 4] = [[255, 255, 0], [0, 255, 255], [255, 0, 0], [255, 0, 255]];
const DETECTION_COLORS: [Rgb<u8>; 4] = [
    Rgb([220, 50, 50]),
    Rgb([50, 220, 220]),
    Rgb([50, 220, 50]),
    Rgb([50, 50, 220]),
];
const YOLO_LEVELS: [(&str, usize); 3] = [("head8", 8), ("head16", 16), ("head32", 32)];

#[derive(Deserialize)]
pub(crate) struct Calibration {
    pub checkpoint_sha256: String,
    pub classes: BTreeMap<String, Threshold>,
}

#[derive(Deserialize)]
pub(crate) struct Threshold {
    best_validation_threshold: f64,
}

impl Calibration {
    pub(crate) fn thresholds(&self) -> Result<BTreeMap<String, f64>, String> {
        LESION_CLASSES
            .into_iter()
            .map(|name| {
                self.classes
                    .get(name)
                    .map(|threshold| threshold.best_validation_threshold)
                    .filter(|threshold| *threshold > 0.0 && *threshold < 1.0)
                    .map(|threshold| (name.to_owned(), threshold))
                    .ok_or_else(|| format!("Missing or invalid SegFormer threshold {name}"))
            })
            .collect()
    }
}

pub(crate) struct Segmentation {
    pub image: RgbImage,
    pub findings: Vec<Value>,
    pub summary: Value,
    pub dark_lesion_mask: Vec<bool>,
}

pub(crate) fn segment(
    image: &RgbImage,
    logits: &[f32],
    thresholds: &BTreeMap<String, f64>,
) -> Result<Segmentation, String> {
    const GRID: usize = 160;
    const PLANE: usize = GRID * GRID;
    if logits.len() != LESION_CLASSES.len() * PLANE {
        return Err("Invalid SegFormer output shape".into());
    }

    let (width, height) = (image.width() as usize, image.height() as usize);
    let x_map = interpolation_axis(GRID, width);
    let y_map = interpolation_axis(GRID, height);
    let mut overlay = image.clone();
    let mut union = vec![false; width * height];
    let mut dark_lesion_mask = vec![false; width * height];
    let mut findings = Vec::new();
    let mut present = Vec::new();
    for ((name, plane), color) in LESION_CLASSES
        .into_iter()
        .zip(logits.chunks_exact(PLANE))
        .zip(LESION_COLORS)
    {
        let limit = thresholds[name] as f32;
        let is_dark_lesion = name == "MA" || name == "HE";
        let mut max_logit = f32::NEG_INFINITY;
        let mut pixel_count = 0;
        for (row, &(top, bottom, fraction_y)) in y_map.iter().enumerate() {
            for (col, &(left, right, fraction_x)) in x_map.iter().enumerate() {
                let upper = plane[top * GRID + left] * (1.0 - fraction_x)
                    + plane[top * GRID + right] * fraction_x;
                let lower = plane[bottom * GRID + left] * (1.0 - fraction_x)
                    + plane[bottom * GRID + right] * fraction_x;
                let value = upper * (1.0 - fraction_y) + lower * fraction_y;
                max_logit = max_logit.max(value);
                if sigmoid(value) >= limit {
                    let pixel = overlay.get_pixel_mut(col as u32, row as u32);
                    for (channel, tint) in pixel.0.iter_mut().zip(color) {
                        *channel = ((u16::from(*channel) + u16::from(tint)) / 2) as u8;
                    }
                    let flat = row * width + col;
                    union[flat] = true;
                    if is_dark_lesion {
                        dark_lesion_mask[flat] = true;
                    }
                    pixel_count += 1;
                }
            }
        }
        if pixel_count > 0 {
            present.push(name);
            findings.push(json!({
                "class": name,
                "pixels": pixel_count,
                "max_probability": f64::from(sigmoid(max_logit)),
                "area_fraction": pixel_count as f64 / (width * height) as f64,
            }));
        }
    }
    let lesion_pixels = union.iter().filter(|pixel| **pixel).count();
    Ok(Segmentation {
        image: overlay,
        findings,
        summary: json!({
            "status": "SEGMENTED",
            "has_lesions": lesion_pixels > 0,
            "lesion_pixels": lesion_pixels,
            "lesion_ratio": lesion_pixels as f64 / union.len() as f64,
            "lesion_classes_present": present,
            "thresholds": thresholds,
            "total_pixels": union.len(),
            "area_definition": "union of class masks divided by full source image pixels; overlaps counted once",
        }),
        dark_lesion_mask,
    })
}

fn interpolation_axis(input: usize, output: usize) -> Vec<(usize, usize, f32)> {
    let scale = input as f32 / output as f32;
    (0..output)
        .map(|index| {
            let position = ((index as f32 + 0.5) * scale - 0.5).clamp(0.0, (input - 1) as f32);
            let lower = position as usize;
            (lower, (lower + 1).min(input - 1), position - lower as f32)
        })
        .collect()
}

#[derive(Clone)]
struct Candidate {
    class_id: usize,
    confidence: f32,
    coordinates: [f32; 4],
}

#[derive(Serialize)]
pub(crate) struct Detection {
    pub label: String,
    pub class_id: usize,
    pub confidence: f32,
    #[serde(rename = "box")]
    pub coordinates: [u32; 4],
}

pub(crate) fn predict_yolo(
    model: &Model,
    tensor: &[f32],
    width: usize,
    height: usize,
) -> Result<Vec<Vec<f32>>, String> {
    let shapes = YOLO_LEVELS.map(|(_, stride)| [1, 68, height / stride, width / stride]);
    let specs =
        std::array::from_fn::<_, 3, _>(|index| (YOLO_LEVELS[index].0, shapes[index].as_slice()));
    model.predict(tensor, &[1, 3, height, width], &specs)
}

pub(crate) fn detect(
    model: &Model,
    input: &YoloInput,
    image: &RgbImage,
    class_mapping: &Value,
) -> Result<(RgbImage, Vec<Detection>), String> {
    let (width, height) = (input.width as usize, input.height as usize);
    let outputs = predict_yolo(model, &input.tensor, width, height)?;
    let mut candidates = Vec::new();
    for ((_, stride), logits) in YOLO_LEVELS.into_iter().zip(&outputs) {
        let columns = width / stride;
        let cells = columns * (height / stride);
        for cell in 0..cells {
            let (class_id, score) = (0..4)
                .map(|class| (class, logits[(64 + class) * cells + cell]))
                .max_by(|(i, a), (j, b)| a.total_cmp(b).then_with(|| j.cmp(i)))
                .ok_or("Empty YOLO classes")?;
            let confidence = sigmoid(score);
            if confidence <= 0.25 {
                continue;
            }
            let offsets = std::array::from_fn::<_, 4, _>(|side| {
                dfl(&logits[side * 16 * cells..], cells, cell)
            });
            let (x, y) = ((cell % columns) as f32 + 0.5, (cell / columns) as f32 + 0.5);
            let coordinates = [
                (x - offsets[0]) * stride as f32,
                (y - offsets[1]) * stride as f32,
                (x + offsets[2]) * stride as f32,
                (y + offsets[3]) * stride as f32,
            ];
            candidates.push(Candidate {
                class_id,
                confidence,
                coordinates,
            });
        }
    }
    candidates.sort_by(|a, b| b.confidence.total_cmp(&a.confidence));

    let mut kept: Vec<Candidate> = Vec::new();
    for candidate in candidates {
        if kept.iter().any(|previous| {
            previous.class_id == candidate.class_id
                && box_iou(previous.coordinates, candidate.coordinates) > 0.7
        }) {
            continue;
        }
        kept.push(candidate);
        if kept.len() == 300 {
            break;
        }
    }

    let gain = (input.width as f64 / f64::from(image.width()))
        .min(input.height as f64 / f64::from(image.height()));
    let pad_x = ((f64::from(input.width) - (f64::from(image.width()) * gain).round_ties_even())
        / 2.0
        - 0.1)
        .round_ties_even() as f32;
    let pad_y = ((f64::from(input.height) - (f64::from(image.height()) * gain).round_ties_even())
        / 2.0
        - 0.1)
        .round_ties_even() as f32;

    let mut overlay = image.clone();
    let mut detections = Vec::with_capacity(kept.len());
    for candidate in kept {
        let [x1, y1, x2, y2] = candidate.coordinates;
        let limit_x = overlay.width() as f32;
        let limit_y = overlay.height() as f32;
        let coordinates = [
            ((x1 - pad_x) / gain as f32).clamp(0.0, limit_x) as u32,
            ((y1 - pad_y) / gain as f32).clamp(0.0, limit_y) as u32,
            ((x2 - pad_x) / gain as f32).clamp(0.0, limit_x) as u32,
            ((y2 - pad_y) / gain as f32).clamp(0.0, limit_y) as u32,
        ];
        let label = class_mapping[candidate.class_id.to_string()]
            .as_str()
            .map(str::to_owned)
            .unwrap_or_else(|| format!("Finding-{}", candidate.class_id));
        let color = DETECTION_COLORS[candidate.class_id];
        draw_outline(&mut overlay, coordinates, color);
        draw_label(&mut overlay, coordinates, &label, color);
        detections.push(Detection {
            label,
            class_id: candidate.class_id,
            confidence: candidate.confidence,
            coordinates,
        });
    }
    Ok((overlay, detections))
}

fn dfl(logits: &[f32], cells: usize, cell: usize) -> f32 {
    let values = std::array::from_fn::<f32, 16, _>(|bin| logits[bin * cells + cell]);
    let max = values.iter().copied().fold(f32::NEG_INFINITY, f32::max);
    let (total, weighted) =
        values
            .iter()
            .enumerate()
            .fold((0.0, 0.0), |(sum, pos), (bin, score)| {
                let weight = (score - max).exp();
                (sum + weight, pos + bin as f32 * weight)
            });
    weighted / total
}

fn box_iou(a: [f32; 4], b: [f32; 4]) -> f32 {
    let intersect =
        (a[2].min(b[2]) - a[0].max(b[0])).max(0.0) * (a[3].min(b[3]) - a[1].max(b[1])).max(0.0);
    let area = |r: [f32; 4]| (r[2] - r[0]) * (r[3] - r[1]);
    intersect / (area(a) + area(b) - intersect + 1e-7)
}

fn draw_outline(image: &mut RgbImage, [x1, y1, x2, y2]: [u32; 4], color: Rgb<u8>) {
    let (x2, y2) = (x2.min(image.width() - 1), y2.min(image.height() - 1));
    for x in x1..=x2 {
        for y in [y1, (y1 + 1).min(y2), y2, y2.saturating_sub(1).max(y1)] {
            if let Some(pixel) = image.get_pixel_mut_checked(x, y) {
                *pixel = color;
            }
        }
    }
    for y in y1..=y2 {
        for x in [x1, (x1 + 1).min(x2), x2, x2.saturating_sub(1).max(x1)] {
            if let Some(pixel) = image.get_pixel_mut_checked(x, y) {
                *pixel = color;
            }
        }
    }
}

fn draw_label(image: &mut RgbImage, [left, top, _, _]: [u32; 4], label: &str, color: Rgb<u8>) {
    const GLYPHS: [[u8; 7]; 26] = [
        [14, 17, 17, 31, 17, 17, 17],
        [30, 17, 17, 30, 17, 17, 30],
        [14, 17, 16, 16, 16, 17, 14],
        [30, 17, 17, 17, 17, 17, 30],
        [31, 16, 16, 30, 16, 16, 31],
        [31, 16, 16, 30, 16, 16, 16],
        [14, 17, 16, 23, 17, 17, 14],
        [17, 17, 17, 31, 17, 17, 17],
        [14, 4, 4, 4, 4, 4, 14],
        [7, 2, 2, 2, 18, 18, 12],
        [17, 18, 20, 24, 20, 18, 17],
        [16, 16, 16, 16, 16, 16, 31],
        [17, 27, 21, 21, 17, 17, 17],
        [17, 25, 25, 21, 19, 19, 17],
        [14, 17, 17, 17, 17, 17, 14],
        [30, 17, 17, 30, 16, 16, 16],
        [14, 17, 17, 17, 21, 18, 13],
        [30, 17, 17, 30, 20, 18, 17],
        [15, 16, 16, 14, 1, 1, 30],
        [31, 4, 4, 4, 4, 4, 4],
        [17, 17, 17, 17, 17, 17, 14],
        [17, 17, 17, 17, 17, 10, 4],
        [17, 17, 17, 21, 21, 21, 10],
        [17, 17, 10, 4, 10, 17, 17],
        [17, 17, 10, 4, 4, 4, 4],
        [31, 1, 2, 4, 8, 16, 31],
    ];
    let top = if top >= 20 { top - 16 } else { top + 3 };
    let max_chars = image.width().saturating_sub(left + 2) as usize / 6;
    let text = label.bytes().take(max_chars);
    let width = text.clone().count() as u32 * 6 + 3;
    for row in top..(top + 11).min(image.height()) {
        for col in left..(left + width).min(image.width()) {
            image.put_pixel(col, row, color);
        }
    }
    for (index, character) in text.enumerate() {
        let letter = character.to_ascii_uppercase();
        if !letter.is_ascii_uppercase() {
            continue;
        }
        let shape = GLYPHS[(letter - b'A') as usize];
        for (row, bits) in shape.into_iter().enumerate() {
            for col in 0..5 {
                if bits & (1 << (4 - col)) != 0
                    && let Some(pixel) = image.get_pixel_mut_checked(
                        left + index as u32 * 6 + 2 + col,
                        top + row as u32 + 2,
                    )
                {
                    *pixel = Rgb([255; 3]);
                }
            }
        }
    }
}
