//! Native Rust + Core ML Retinal Artery/Vein Segmentation (768x768),
//! VascX Optic-Disc Detection, and Knudtson Zone B AVR Pipeline.
//!
//! Faithful Rust port of `isef-av-vessel-staging/src/optic_disc.py` and `src/avr.py`.

use std::f64::consts::PI;

use image::{Rgb, RgbImage};
use serde::Serialize;

use crate::coreml::Model;
use crate::cv::morphology::{Kernel, gray, morph};
use crate::cv::resize::{PillowFilter, resize_cv_linear, resize_pillow};
use crate::cv::vascular::{
    erode_binary_ellipse_zero_padded, fill_interior_holes, zhang_suen_skeletonize,
};
use crate::cv::{crop, nchw};

pub const AV_SIZE: usize = 768;
pub const DISC_PREPROCESS_SIZE: usize = 1024;
pub const DISC_INPUT_SIZE: usize = 512;

const N_VESSELS: usize = 6;
const MIN_FOV_COVERAGE: f64 = 0.90;
const COEFF_ARTERY: f64 = 0.88;
const COEFF_VEIN: f64 = 0.95;

#[derive(Debug, Clone, Copy, Serialize)]
pub struct DiscGeometry {
    pub x: f64,
    pub y: f64,
    pub diameter_px: f64,
}

impl DiscGeometry {
    #[inline]
    pub fn radius(&self) -> f64 {
        self.diameter_px * 0.5
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct MeasuredVessel {
    pub diameter_px: f64,
    pub x: usize,
    pub y: usize,
    pub transects: usize,
}

#[derive(Debug, Clone, Serialize)]
pub struct OpticDiscDetection {
    pub model: &'static str,
    pub status: &'static str,
    pub reason: Option<String>,
    pub mean_component_probability: Option<f64>,
    pub diameter_fraction_of_fundus: Option<f64>,
    pub native_disc: Option<DiscGeometry>,
}

#[derive(Debug, Clone, Serialize)]
pub struct AvrMeasurement {
    pub method: &'static str,
    pub status: &'static str,
    pub reason: Option<String>,
    pub avr: Option<f64>,
    pub crae_px: Option<f64>,
    pub crve_px: Option<f64>,
    pub artery_candidates: usize,
    pub vein_candidates: usize,
    pub zone_b_fov_fraction: Option<f64>,
    pub disc: Option<DiscGeometry>,
    pub native_disc: Option<DiscGeometry>,
    pub arteries: Vec<MeasuredVessel>,
    pub veins: Vec<MeasuredVessel>,
    pub fov_source: &'static str,
    pub disc_source: &'static str,
    pub optic_disc_detection: Option<OpticDiscDetection>,
}

impl AvrMeasurement {
    pub fn abstained(
        status: &'static str,
        reason: impl Into<String>,
        optic_disc_detection: Option<OpticDiscDetection>,
    ) -> Self {
        Self {
            method: "Knudtson Zone B",
            status,
            reason: Some(reason.into()),
            avr: None,
            crae_px: None,
            crve_px: None,
            artery_candidates: 0,
            vein_candidates: 0,
            zone_b_fov_fraction: None,
            disc: None,
            native_disc: None,
            arteries: Vec::new(),
            veins: Vec::new(),
            fov_source: "automatic",
            disc_source: "automatic",
            optic_disc_detection,
        }
    }
}

pub struct AvAnalysis {
    pub avr: AvrMeasurement,
    pub overlay: Option<RgbImage>,
}

struct PreparedFundus {
    fov: Vec<bool>,
    cx: f64,
    cy: f64,
    radius: f64,
}

struct CropMapping {
    fov_box: [u32; 4],
    resize_size: [u32; 2],
    pad_offset: [u32; 2],
}

#[inline]
fn sigmoid_f32(x: f32) -> f32 {
    1.0 / (1.0 + (-x).exp())
}

fn percentile_u8(vals: &mut [u8], p: f64) -> f64 {
    if vals.is_empty() {
        return 0.0;
    }
    vals.sort_unstable();
    let pos = (p / 100.0) * (vals.len() - 1) as f64;
    let lo = pos.floor() as usize;
    let hi = pos.ceil() as usize;
    let frac = pos - lo as f64;
    f64::from(vals[lo]) + frac * f64::from(vals[hi] - vals[lo])
}

/// Fit a circle (cx, cy, radius) via algebraic least squares (Kasa method) to 2D points.
fn kasa_circle_fit(points: &[(f64, f64)]) -> Option<(f64, f64, f64)> {
    let n = points.len() as f64;
    if points.len() < 3 {
        return None;
    }
    let (mut sx, mut sy) = (0.0, 0.0);
    for &(x, y) in points {
        sx += x;
        sy += y;
    }
    let mx = sx / n;
    let my = sy / n;

    let (mut suu, mut suv, mut svv, mut suuu, mut svvv, mut suvv, mut svuu) =
        (0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0);
    for &(x, y) in points {
        let u = x - mx;
        let v = y - my;
        let uu = u * u;
        let vv = v * v;
        suu += uu;
        suv += u * v;
        svv += vv;
        suuu += uu * u;
        svvv += vv * v;
        suvv += u * vv;
        svuu += v * uu;
    }
    let det = suu * svv - suv * suv;
    if det.abs() < 1e-9 {
        return None;
    }
    let rhs1 = 0.5 * (suuu + suvv);
    let rhs2 = 0.5 * (svvv + svuu);
    let uc = (rhs1 * svv - rhs2 * suv) / det;
    let vc = (suu * rhs2 - suv * rhs1) / det;
    let r = (uc * uc + vc * vc + (suu + svv) / n).sqrt();
    if !r.is_finite() || r <= 0.0 {
        return None;
    }
    Some((mx + uc, my + vc, r))
}

fn prepare_fundus(image: &RgbImage) -> Option<PreparedFundus> {
    let (w, h) = image.dimensions();
    if w.min(h) < 128 {
        return None;
    }

    // Match optic_disc.py thumbnail color & contrast sanity gate.
    let thumb = resize_pillow(image, 96, 96, PillowFilter::Bilinear);
    let total_px = 96 * 96;
    let mut visible_max = Vec::with_capacity(total_px);
    let mut colorful = 0usize;
    for p in thumb.pixels() {
        let r = p[0];
        let g = p[1];
        let b = p[2];
        let hi = r.max(g).max(b);
        let lo = r.min(g).min(b);
        if hi >= 16 {
            visible_max.push(hi);
            if hi - lo >= 12 {
                colorful += 1;
            }
        }
    }
    if (visible_max.len() as f64) < (total_px as f64) * 0.2 {
        return None;
    }
    let p10 = percentile_u8(&mut visible_max, 10.0);
    let p90 = percentile_u8(&mut visible_max, 90.0);
    if p90 - p10 < 18.0 || (colorful as f64 / visible_max.len() as f64) < 0.25 {
        return None;
    }

    // Extract binary retinal FOV mask at a downscaled 256-long grid for speed & smoothness,
    // then map to native resolution and fit the circular aperture.
    let wu = w as usize;
    let hu = h as usize;
    let red_or_gray: Vec<u8> = {
        let g = gray(image);
        image
            .pixels()
            .zip(g)
            .map(|(p, gv)| if p[0].max(gv) > 10 { 255 } else { 0 })
            .collect()
    };

    // Scale down to <= 256px for morphological close + circle fit (fast even on 3504x2336 HRF).
    let long = w.max(h) as f64;
    let ds_scale = (256.0 / long).min(1.0);
    let dw = ((w as f64 * ds_scale).round() as usize).max(16);
    let dh = ((h as f64 * ds_scale).round() as usize).max(16);
    let mut small_bin = vec![0u8; dw * dh];
    for sy in 0..dh {
        let ny = ((sy as f64 / ds_scale).floor() as usize).min(hu - 1);
        for sx in 0..dw {
            let nx = ((sx as f64 / ds_scale).floor() as usize).min(wu - 1);
            small_bin[sy * dw + sx] = red_or_gray[ny * wu + nx];
        }
    }

    let k = Kernel::Ellipse(5);
    let dil = morph(&small_bin, dw, dh, k, true);
    let closed = morph(&dil, dw, dh, k, false);

    // Largest 8-connected component on small grid.
    let comp = largest_component_u8(&closed, dw, dh, (0.15 * (dw * dh) as f64) as usize)?;
    let filled_small = fill_interior_holes(&comp, dw, dh);

    // Collect non-border boundary pixels on small grid for circular aperture fit.
    let mut boundary_pts = Vec::new();
    for y in 2..(dh.saturating_sub(2)) {
        for x in 2..(dw.saturating_sub(2)) {
            let idx = y * dw + x;
            if !filled_small[idx] {
                continue;
            }
            if !filled_small[idx - 1]
                || !filled_small[idx + 1]
                || !filled_small[idx - dw]
                || !filled_small[idx + dw]
            {
                boundary_pts.push((x as f64 / ds_scale, y as f64 / ds_scale));
            }
        }
    }

    // Fit circle with robust 1-step inlier trimming (rejects straight top/bottom clips).
    let (cx, cy, radius) = if let Some((mut cx, mut cy, mut r)) = kasa_circle_fit(&boundary_pts) {
        let mut residuals: Vec<f64> = boundary_pts
            .iter()
            .map(|&(x, y)| ((x - cx).hypot(y - cy) - r).abs())
            .collect();
        residuals.sort_by(|a, b| a.total_cmp(b));
        let med_res = residuals[residuals.len() / 2];
        let thr = (med_res * 2.5).max(0.015 * r);
        let inliers: Vec<(f64, f64)> = boundary_pts
            .iter()
            .copied()
            .filter(|&(x, y)| ((x - cx).hypot(y - cy) - r).abs() <= thr)
            .collect();
        if inliers.len() >= 20 {
            if let Some((cx2, cy2, r2)) = kasa_circle_fit(&inliers) {
                cx = cx2;
                cy = cy2;
                r = r2;
            }
        }
        // Sanity check fitted circle against image size.
        let min_r = 0.20 * w.min(h) as f64;
        let max_r = 1.25 * (w as f64).hypot(h as f64);
        if r >= min_r && r <= max_r {
            (cx, cy, r)
        } else {
            let margin = (0.001 * long).max(1.0);
            (w as f64 * 0.5, h as f64 * 0.5, (w as f64 * 0.5).hypot(h as f64 * 0.5) + margin)
        }
    } else {
        let margin = (0.001 * long).max(1.0);
        (w as f64 * 0.5, h as f64 * 0.5, (w as f64 * 0.5).hypot(h as f64 * 0.5) + margin)
    };

    // Upsample small filled FOV back to native resolution and intersect with fitted circle (1% shrink).
    let r_shrunk = 0.99 * radius;
    let r_shrunk_sq = r_shrunk * r_shrunk;
    let mut fov = vec![false; wu * hu];
    let mut fov_count = 0usize;
    for y in 0..hu {
        let sy = (((y as f64) * ds_scale).floor() as usize).min(dh - 1);
        let dy = y as f64 - cy;
        let dy2 = dy * dy;
        let row_off = y * wu;
        let srow = sy * dw;
        for x in 0..wu {
            let sx = (((x as f64) * ds_scale).floor() as usize).min(dw - 1);
            if filled_small[srow + sx] {
                let dx = x as f64 - cx;
                if dx * dx + dy2 < r_shrunk_sq {
                    fov[row_off + x] = true;
                    fov_count += 1;
                }
            }
        }
    }

    if (fov_count as f64 / (wu * hu) as f64) < 0.15 {
        return None;
    }

    Some(PreparedFundus {
        fov,
        cx,
        cy,
        radius,
    })
}

fn largest_component_u8(binary: &[u8], w: usize, h: usize, min_area: usize) -> Option<Vec<u8>> {
    let len = w * h;
    let mut labels = vec![0u32; len];
    let mut stack = Vec::new();
    let mut best_label = 0u32;
    let mut best_area = 0usize;
    let mut next_label = 1u32;

    for start in 0..len {
        if binary[start] == 0 || labels[start] != 0 {
            continue;
        }
        let label = next_label;
        next_label += 1;
        labels[start] = label;
        stack.push(start);
        let mut area = 0usize;
        while let Some(idx) = stack.pop() {
            area += 1;
            let x = idx % w;
            let y = idx / w;
            let y_lo = y.saturating_sub(1);
            let y_hi = (y + 1).min(h - 1);
            let x_lo = x.saturating_sub(1);
            let x_hi = (x + 1).min(w - 1);
            for ny in y_lo..=y_hi {
                let row = ny * w;
                for nx in x_lo..=x_hi {
                    let nidx = row + nx;
                    if binary[nidx] != 0 && labels[nidx] == 0 {
                        labels[nidx] = label;
                        stack.push(nidx);
                    }
                }
            }
        }
        if area > best_area {
            best_area = area;
            best_label = label;
        }
    }
    if best_label == 0 || best_area < min_area {
        return None;
    }
    Some(
        labels
            .into_iter()
            .map(|l| if l == best_label { 255 } else { 0 })
            .collect(),
    )
}

/// Bilinear warp of RGB image centered on (cx, cy) with scale = out_size / (2 * radius).
fn warp_rgb_crop(image: &RgbImage, cx: f64, cy: f64, scale: f64, out_size: usize) -> RgbImage {
    let (sw, sh) = image.dimensions();
    let sw_i = sw as i64;
    let sh_i = sh as i64;
    let raw = image.as_raw();
    let stride = sw as usize * 3;
    let half = out_size as f64 * 0.5;
    let inv_scale = 1.0 / scale;
    let mut out = vec![0u8; out_size * out_size * 3];

    for dy in 0..out_size {
        let src_y = cy + (dy as f64 - half) * inv_scale;
        let y0 = src_y.floor() as i64;
        let fy = src_y - y0 as f64;
        let y1 = y0 + 1;
        let wy0 = 1.0 - fy;
        let wy1 = fy;
        for dx in 0..out_size {
            let src_x = cx + (dx as f64 - half) * inv_scale;
            let x0 = src_x.floor() as i64;
            let fx = src_x - x0 as f64;
            let x1 = x0 + 1;
            let wx0 = 1.0 - fx;
            let wx1 = fx;

            let sample = |xx: i64, yy: i64, ch: usize| -> f64 {
                if xx < 0 || yy < 0 || xx >= sw_i || yy >= sh_i {
                    0.0
                } else {
                    f64::from(raw[yy as usize * stride + xx as usize * 3 + ch])
                }
            };
            let dst_idx = (dy * out_size + dx) * 3;
            for ch in 0..3 {
                let val = wy0 * (wx0 * sample(x0, y0, ch) + wx1 * sample(x1, y0, ch))
                    + wy1 * (wx0 * sample(x0, y1, ch) + wx1 * sample(x1, y1, ch));
                out[dst_idx + ch] = val.round().clamp(0.0, 255.0) as u8;
            }
        }
    }
    RgbImage::from_raw(out_size as u32, out_size as u32, out).expect("valid warped rgb")
}

fn warp_mask_nearest(mask: &[bool], sw: usize, sh: usize, cx: f64, cy: f64, scale: f64, out_size: usize) -> Vec<bool> {
    let half = out_size as f64 * 0.5;
    let inv_scale = 1.0 / scale;
    let mut out = vec![false; out_size * out_size];
    for dy in 0..out_size {
        let sy = (cy + (dy as f64 - half) * inv_scale).round() as isize;
        if sy < 0 || sy >= sh as isize {
            continue;
        }
        let srow = sy as usize * sw;
        let drow = dy * out_size;
        for dx in 0..out_size {
            let sx = (cx + (dx as f64 - half) * inv_scale).round() as isize;
            if sx >= 0 && sx < sw as isize {
                out[drow + dx] = mask[srow + sx as usize];
            }
        }
    }
    out
}

fn upsample_bilinear_f32(src: &[f32], sw: usize, sh: usize, dw: usize, dh: usize) -> Vec<f32> {
    let mut out = vec![0.0f32; dw * dh];
    let scale_x = sw as f64 / dw as f64;
    let scale_y = sh as f64 / dh as f64;
    for y in 0..dh {
        let sy = ((y as f64 + 0.5) * scale_y - 0.5).clamp(0.0, (sh - 1) as f64);
        let y0 = sy.floor() as usize;
        let y1 = (y0 + 1).min(sh - 1);
        let fy = (sy - y0 as f64) as f32;
        for x in 0..dw {
            let sx = ((x as f64 + 0.5) * scale_x - 0.5).clamp(0.0, (sw - 1) as f64);
            let x0 = sx.floor() as usize;
            let x1 = (x0 + 1).min(sw - 1);
            let fx = (sx - x0 as f64) as f32;
            let v00 = src[y0 * sw + x0];
            let v01 = src[y0 * sw + x1];
            let v10 = src[y1 * sw + x0];
            let v11 = src[y1 * sw + x1];
            let top = v00 + (v01 - v00) * fx;
            let bot = v10 + (v11 - v10) * fx;
            out[y * dw + x] = top + (bot - top) * fy;
        }
    }
    out
}

fn detect_optic_disc(
    disc_model: &Model,
    image: &RgbImage,
    fundus: &PreparedFundus,
) -> Result<OpticDiscDetection, String> {
    let scale = DISC_PREPROCESS_SIZE as f64 / (2.0 * fundus.radius);
    let cropped_1024 = warp_rgb_crop(image, fundus.cx, fundus.cy, scale, DISC_PREPROCESS_SIZE);
    let resized_512 = resize_cv_linear(
        &cropped_1024,
        DISC_INPUT_SIZE as u32,
        DISC_INPUT_SIZE as u32,
    );
    let tensor = nchw(&resized_512, true);
    let outputs = disc_model.predict(
        &tensor,
        &[1, 3, DISC_INPUT_SIZE, DISC_INPUT_SIZE],
        &[("prediction", &[1, 1, 2, DISC_INPUT_SIZE, DISC_INPUT_SIZE])],
    )?;
    let logits = &outputs[0];
    let plane = DISC_INPUT_SIZE * DISC_INPUT_SIZE;
    let mut prob_512 = vec![0.0f32; plane];
    for i in 0..plane {
        prob_512[i] = sigmoid_f32(logits[plane + i] - logits[i]);
    }
    let prob_1024 = upsample_bilinear_f32(
        &prob_512,
        DISC_INPUT_SIZE,
        DISC_INPUT_SIZE,
        DISC_PREPROCESS_SIZE,
        DISC_PREPROCESS_SIZE,
    );
    let fov_1024 = warp_mask_nearest(
        &fundus.fov,
        image.width() as usize,
        image.height() as usize,
        fundus.cx,
        fundus.cy,
        scale,
        DISC_PREPROCESS_SIZE,
    );

    Ok(disc_geometry_from_probability(
        &prob_1024,
        &fov_1024,
        fundus.cx,
        fundus.cy,
        scale,
    ))
}

fn disc_geometry_from_probability(
    prob: &[f32],
    fov: &[bool],
    cx: f64,
    cy: f64,
    scale: f64,
) -> OpticDiscDetection {
    let n = DISC_PREPROCESS_SIZE;
    let len = n * n;
    let mut labels = vec![0u32; len];
    let mut stack = Vec::new();
    let mut areas: Vec<usize> = Vec::new();

    for start in 0..len {
        if prob[start] < 0.5 || labels[start] != 0 {
            continue;
        }
        let label = (areas.len() + 1) as u32;
        labels[start] = label;
        stack.push(start);
        let mut area = 0usize;
        while let Some(idx) = stack.pop() {
            area += 1;
            let x = idx % n;
            let y = idx / n;
            let y_lo = y.saturating_sub(1);
            let y_hi = (y + 1).min(n - 1);
            let x_lo = x.saturating_sub(1);
            let x_hi = (x + 1).min(n - 1);
            for ny in y_lo..=y_hi {
                let row = ny * n;
                for nx in x_lo..=x_hi {
                    let nidx = row + nx;
                    if prob[nidx] >= 0.5 && labels[nidx] == 0 {
                        labels[nidx] = label;
                        stack.push(nidx);
                    }
                }
            }
        }
        areas.push(area);
    }

    if areas.is_empty() {
        return OpticDiscDetection {
            model: "Eyened VascX disc_may26 (Core ML FP32 / pinned ONNX)",
            status: "disc_unavailable",
            reason: Some("No optic-disc component detected".into()),
            mean_component_probability: None,
            diameter_fraction_of_fundus: None,
            native_disc: None,
        };
    }

    let (main_idx, &main_area) = areas
        .iter()
        .enumerate()
        .max_by_key(|&(_, a)| *a)
        .expect("non-empty areas");
    let second_area = areas
        .iter()
        .enumerate()
        .filter(|&(i, _)| i != main_idx)
        .map(|(_, &a)| a)
        .max()
        .unwrap_or(0);

    let main_label = (main_idx + 1) as u32;
    let main_u8: Vec<u8> = labels
        .into_iter()
        .map(|l| if l == main_label { 255 } else { 0 })
        .collect();
    let filled = fill_interior_holes(&main_u8, n, n);

    let mut count = 0usize;
    let mut prob_sum = 0.0f64;
    let mut fov_hits = 0usize;
    let mut sum_x = 0.0f64;
    let mut sum_y = 0.0f64;
    for (idx, &is_in) in filled.iter().enumerate() {
        if is_in {
            count += 1;
            prob_sum += f64::from(prob[idx]);
            if fov[idx] {
                fov_hits += 1;
            }
            sum_x += (idx % n) as f64;
            sum_y += (idx / n) as f64;
        }
    }
    let diameter = 2.0 * (count as f64 / PI).sqrt();
    let fraction = diameter / n as f64;
    let mean_prob = prob_sum / count.max(1) as f64;
    let fov_overlap = fov_hits as f64 / count.max(1) as f64;

    let reject = |reason: &str| OpticDiscDetection {
        model: "Eyened VascX disc_may26 (Core ML FP32 / pinned ONNX)",
        status: "disc_unavailable",
        reason: Some(reason.into()),
        mean_component_probability: Some(mean_prob),
        diameter_fraction_of_fundus: Some(fraction),
        native_disc: None,
    };

    if mean_prob < 0.80 {
        return reject("Optic-disc probability did not reach the acceptance threshold");
    }
    if !(0.035..=0.32).contains(&fraction) {
        return reject("Optic-disc size is outside the supported geometric range");
    }
    if areas.len() > 1 && (second_area as f64) >= 0.50 * (main_area as f64) {
        return reject("Multiple competing optic-disc components");
    }
    if fov_overlap < 0.97 {
        return reject("Optic-disc boundary is clipped by the field of view");
    }

    let mx = sum_x / count as f64;
    let my = sum_y / count as f64;
    let (mut cxx, mut cxy, mut cyy) = (0.0f64, 0.0f64, 0.0f64);
    for (idx, &is_in) in filled.iter().enumerate() {
        if is_in {
            let dx = (idx % n) as f64 - mx;
            let dy = (idx / n) as f64 - my;
            cxx += dx * dx;
            cxy += dx * dy;
            cyy += dy * dy;
        }
    }
    let denom = (count.saturating_sub(1)).max(1) as f64;
    cxx /= denom;
    cxy /= denom;
    cyy /= denom;
    let trace = cxx + cyy;
    let disc_term = ((cxx - cyy) * (cxx - cyy) + 4.0 * cxy * cxy).sqrt();
    let lam_max = 0.5 * (trace + disc_term);
    let lam_min = 0.5 * (trace - disc_term);
    if lam_max <= 0.0 || lam_min / lam_max < 0.18 {
        return reject("Predicted optic-disc component is too elongated");
    }

    let half = n as f64 * 0.5;
    let native_x = cx + (mx - half) / scale;
    let native_y = cy + (my - half) / scale;
    let native_diameter = diameter / scale;

    OpticDiscDetection {
        model: "Eyened VascX disc_may26 (Core ML FP32 / pinned ONNX)",
        status: "detected",
        reason: None,
        mean_component_probability: Some(mean_prob),
        diameter_fraction_of_fundus: Some(fraction),
        native_disc: Some(DiscGeometry {
            x: native_x,
            y: native_y,
            diameter_px: native_diameter,
        }),
    }
}

fn mask_bbox(mask: &[bool], w: u32, h: u32) -> Option<[u32; 4]> {
    let wu = w as usize;
    let hu = h as usize;
    let mut left = wu;
    let mut top = hu;
    let mut right = 0usize;
    let mut bottom = 0usize;
    for y in 0..hu {
        let row = y * wu;
        for x in 0..wu {
            if mask[row + x] {
                if x < left {
                    left = x;
                }
                if y < top {
                    top = y;
                }
                if x + 1 > right {
                    right = x + 1;
                }
                if y + 1 > bottom {
                    bottom = y + 1;
                }
            }
        }
    }
    if left >= right || top >= bottom {
        None
    } else {
        Some([left as u32, top as u32, right as u32, bottom as u32])
    }
}

fn resize_crop_av(
    image: &RgbImage,
    fov: &[bool],
    fov_box: [u32; 4],
) -> (RgbImage, Vec<bool>, CropMapping) {
    let [left, top, right, bottom] = fov_box;
    let bw = (right - left) as usize;
    let bh = (bottom - top) as usize;
    let scale = AV_SIZE as f64 / bw.max(bh) as f64;
    let rw = ((bw as f64 * scale).round_ties_even() as u32).max(1);
    let rh = ((bh as f64 * scale).round_ties_even() as u32).max(1);
    let ox = (AV_SIZE as u32 - rw) / 2;
    let oy = (AV_SIZE as u32 - rh) / 2;

    let cropped = crop(image, fov_box);
    let resized_rgb = resize_pillow(&cropped, rw, rh, PillowFilter::Bilinear);
    let mut canvas = RgbImage::from_pixel(AV_SIZE as u32, AV_SIZE as u32, Rgb([0, 0, 0]));
    image::imageops::replace(&mut canvas, &resized_rgb, i64::from(ox), i64::from(oy));

    let sw = image.width() as usize;
    let mut fov_768 = vec![false; AV_SIZE * AV_SIZE];
    for y in 0..(rh as usize) {
        let sy = top as usize + (((y as f64 + 0.5) * bh as f64 / rh as f64).floor() as usize).min(bh - 1);
        let dst_row = (oy as usize + y) * AV_SIZE + ox as usize;
        let src_row = sy * sw;
        for x in 0..(rw as usize) {
            let sx = left as usize + (((x as f64 + 0.5) * bw as f64 / rw as f64).floor() as usize).min(bw - 1);
            fov_768[dst_row + x] = fov[src_row + sx];
        }
    }

    (
        canvas,
        fov_768,
        CropMapping {
            fov_box,
            resize_size: [rw, rh],
            pad_offset: [ox, oy],
        },
    )
}

fn map_disc_to_model(disc: DiscGeometry, map: &CropMapping) -> DiscGeometry {
    let [left, top, right, bottom] = map.fov_box;
    let scale_x = f64::from(map.resize_size[0]) / f64::from(right - left);
    let scale_y = f64::from(map.resize_size[1]) / f64::from(bottom - top);
    let x = (disc.x - f64::from(left) + 0.5) * scale_x + f64::from(map.pad_offset[0]) - 0.5;
    let y = (disc.y - f64::from(top) + 0.5) * scale_y + f64::from(map.pad_offset[1]) - 0.5;
    DiscGeometry {
        x,
        y,
        diameter_px: disc.diameter_px * (scale_x * scale_y).sqrt(),
    }
}

/// Knudtson equivalent caliber (CRAE k=0.88, CRVE k=0.95) over the 6 widest vessels.
pub fn equivalent_caliber(widths: &[f64], coeff: f64) -> Option<f64> {
    if widths.len() < N_VESSELS || widths.iter().any(|&w| !w.is_finite() || w <= 0.0) {
        return None;
    }
    let mut vals: Vec<f64> = widths.to_vec();
    vals.sort_by(|a, b| b.total_cmp(a));
    vals.truncate(N_VESSELS);
    while vals.len() > 1 {
        let mid = vals.len() / 2;
        let mut combined = Vec::with_capacity(mid + (vals.len() % 2));
        for i in 0..mid {
            combined.push(coeff * vals[i].hypot(vals[vals.len() - 1 - i]));
        }
        if vals.len() % 2 == 1 {
            combined.push(vals[mid]);
        }
        combined.sort_by(|a, b| b.total_cmp(a));
        vals = combined;
    }
    Some(vals[0])
}

#[inline]
fn bilinear_mask_sample(mask: &[bool], w: usize, h: usize, y: f64, x: f64) -> f64 {
    if y < 0.0 || x < 0.0 || y > (h - 1) as f64 || x > (w - 1) as f64 {
        return 0.0;
    }
    let y0 = y.floor() as usize;
    let x0 = x.floor() as usize;
    let y1 = (y0 + 1).min(h - 1);
    let x1 = (x0 + 1).min(w - 1);
    let fy = y - y0 as f64;
    let fx = x - x0 as f64;
    let v00 = if mask[y0 * w + x0] { 1.0 } else { 0.0 };
    let v01 = if mask[y0 * w + x1] { 1.0 } else { 0.0 };
    let v10 = if mask[y1 * w + x0] { 1.0 } else { 0.0 };
    let v11 = if mask[y1 * w + x1] { 1.0 } else { 0.0 };
    (1.0 - fy) * ((1.0 - fx) * v00 + fx * v01) + fy * ((1.0 - fx) * v10 + fx * v11)
}

#[inline]
fn nearest_mask_sample(mask: &[bool], w: usize, h: usize, y: f64, x: f64) -> bool {
    let yi = y.round() as isize;
    let xi = x.round() as isize;
    if yi < 0 || xi < 0 || yi >= h as isize || xi >= w as isize {
        return false;
    }
    mask[yi as usize * w + xi as usize]
}

fn measure_transect(
    mask: &[bool],
    fov: &[bool],
    other_mask: &[bool],
    w: usize,
    h: usize,
    point: (f64, f64),
    neighbors: &[(f64, f64)],
    half_length: f64,
) -> Option<f64> {
    let n = neighbors.len() as f64;
    let (mut my, mut mx) = (0.0, 0.0);
    for &(y, x) in neighbors {
        my += y;
        mx += x;
    }
    my /= n;
    mx /= n;

    let (mut cyy, mut cyx, mut cxx) = (0.0, 0.0, 0.0);
    for &(y, x) in neighbors {
        let dy = y - my;
        let dx = x - mx;
        cyy += dy * dy;
        cyx += dy * dx;
        cxx += dx * dx;
    }
    // Eigenvalues/eigenvectors of 2x2 symmetric covariance matrix [[cyy, cyx], [cyx, cxx]].
    let trace = cyy + cxx;
    let diff = cyy - cxx;
    let disc = (diff * diff + 4.0 * cyx * cyx).sqrt();
    let lam_max = 0.5 * (trace + disc);
    let lam_min = 0.5 * (trace - disc);
    if lam_max < 3.0 * lam_min.max(0.01) {
        return None;
    }
    // Normal vector corresponds to smallest eigenvalue lam_min.
    let (ny, nx) = if cyx.abs() > 1e-12 {
        let vy = lam_min - cxx;
        let vx = cyx;
        let norm = vy.hypot(vx);
        (vy / norm, vx / norm)
    } else if cyy <= cxx {
        (1.0, 0.0)
    } else {
        (0.0, 1.0)
    };

    let n_steps = (half_length / 0.25).floor() as usize + 1;
    let mut ends = [0.0f64; 2];
    for (dir_idx, &sign) in [-1.0f64, 1.0f64].iter().enumerate() {
        let mut prev_val = bilinear_mask_sample(mask, w, h, point.0, point.1);
        if prev_val < 0.5 {
            return None;
        }
        let mut found = None;
        for step in 1..n_steps {
            let off = sign * (step as f64) * 0.25;
            let sy = point.0 + ny * off;
            let sx = point.1 + nx * off;
            let val = bilinear_mask_sample(mask, w, h, sy, sx);
            if val < 0.5 {
                let frac = (prev_val - 0.5) / (prev_val - val);
                found = Some(0.25 * ((step - 1) as f64 + frac));
                break;
            }
            prev_val = val;
        }
        ends[dir_idx] = found?;
    }

    // Reject if any covered point along the transect leaves FOV or hits other_mask.
    let neg_steps = (ends[0] / 0.25).floor() as isize;
    let pos_steps = (ends[1] / 0.25).floor() as isize;
    for s in (-neg_steps)..=pos_steps {
        let off = s as f64 * 0.25;
        let sy = point.0 + ny * off;
        let sx = point.1 + nx * off;
        if !nearest_mask_sample(fov, w, h, sy, sx) {
            return None;
        }
        if nearest_mask_sample(other_mask, w, h, sy, sx) {
            return None;
        }
    }
    Some(ends[0] + ends[1])
}

fn vessel_candidates(
    mask: &[bool],
    other_mask: &[bool],
    fov: &[bool],
    w: usize,
    h: usize,
    disc: DiscGeometry,
) -> Vec<MeasuredVessel> {
    let len = w * h;
    let skeleton = zhang_suen_skeletonize(mask, w, h);
    let radius = disc.radius();
    let r_lo = 2.0 * radius;
    let r_hi = 3.0 * radius;

    // Identify junction pixels (8-neighbor degree > 2) and dilate 2 iterations (8-connected).
    let mut junctions = vec![false; len];
    for y in 0..h {
        let y_lo = y.saturating_sub(1);
        let y_hi = (y + 1).min(h - 1);
        for x in 0..w {
            let idx = y * w + x;
            if !skeleton[idx] {
                continue;
            }
            let x_lo = x.saturating_sub(1);
            let x_hi = (x + 1).min(w - 1);
            let mut deg = 0u8;
            for ny in y_lo..=y_hi {
                let row = ny * w;
                for nx in x_lo..=x_hi {
                    if skeleton[row + nx] {
                        deg += 1;
                    }
                }
            }
            if deg.saturating_sub(1) > 2 {
                junctions[idx] = true;
            }
        }
    }
    for _ in 0..2 {
        let mut next = junctions.clone();
        for y in 0..h {
            let y_lo = y.saturating_sub(1);
            let y_hi = (y + 1).min(h - 1);
            for x in 0..w {
                if !junctions[y * w + x] {
                    continue;
                }
                let x_lo = x.saturating_sub(1);
                let x_hi = (x + 1).min(w - 1);
                for ny in y_lo..=y_hi {
                    let row = ny * w;
                    for nx in x_lo..=x_hi {
                        next[row + nx] = true;
                    }
                }
            }
        }
        junctions = next;
    }

    // Build skeleton-in-Zone-B mask and label 8-connected components.
    let mut skel_ring = vec![false; len];
    for y in 0..h {
        let dy = y as f64 - disc.y;
        let row = y * w;
        for x in 0..w {
            let idx = row + x;
            if skeleton[idx] {
                let d = dy.hypot(x as f64 - disc.x);
                if d >= r_lo && d <= r_hi {
                    skel_ring[idx] = true;
                }
            }
        }
    }

    let mut visited = vec![false; len];
    let mut stack = Vec::new();
    let mut candidates = Vec::new();
    let probe = (0.055 * radius).max(3.0);
    let probe_sq = probe * probe;
    let half_length = (0.23 * radius).max(4.0);

    for start in 0..len {
        if !skel_ring[start] || visited[start] {
            continue;
        }
        visited[start] = true;
        stack.push(start);
        let mut comp_pts: Vec<(usize, usize, f64)> = Vec::new();
        let mut d_min = f64::INFINITY;
        let mut d_max = 0.0f64;

        while let Some(idx) = stack.pop() {
            let x = idx % w;
            let y = idx / w;
            let d = (y as f64 - disc.y).hypot(x as f64 - disc.x);
            if d < d_min {
                d_min = d;
            }
            if d > d_max {
                d_max = d;
            }
            comp_pts.push((y, x, d));

            let y_lo = y.saturating_sub(1);
            let y_hi = (y + 1).min(h - 1);
            let x_lo = x.saturating_sub(1);
            let x_hi = (x + 1).min(w - 1);
            for ny in y_lo..=y_hi {
                let row = ny * w;
                for nx in x_lo..=x_hi {
                    let nidx = row + nx;
                    if skel_ring[nidx] && !visited[nidx] {
                        visited[nidx] = true;
                        stack.push(nidx);
                    }
                }
            }
        }

        if comp_pts.len() < 6 || d_min > 2.45 * radius || d_max < 2.55 * radius {
            continue;
        }

        let mut supported: Vec<(f64, usize, usize, f64)> = Vec::new();
        let mut local_neighbors = Vec::with_capacity(32);
        for &(py, px, pd) in &comp_pts {
            let pidx = py * w + px;
            if junctions[pidx] || other_mask[pidx] || !fov[pidx] {
                continue;
            }
            let pf = (py as f64, px as f64);
            local_neighbors.clear();
            for &(qy, qx, _) in &comp_pts {
                let dy = qy as f64 - pf.0;
                let dx = qx as f64 - pf.1;
                if dy * dy + dx * dx <= probe_sq {
                    local_neighbors.push((qy as f64, qx as f64));
                }
            }
            if local_neighbors.len() < 4 {
                continue;
            }
            if let Some(width) = measure_transect(
                mask,
                fov,
                other_mask,
                w,
                h,
                pf,
                &local_neighbors,
                half_length,
            ) {
                supported.push((width, px, py, pd));
            }
        }

        if supported.len() < 4 {
            continue;
        }
        let mut widths: Vec<f64> = supported.iter().map(|s| s.0).collect();
        widths.sort_by(|a, b| a.total_cmp(b));
        let mid = widths.len() / 2;
        let median = if widths.len() % 2 == 1 {
            widths[mid]
        } else {
            0.5 * (widths[mid - 1] + widths[mid])
        };
        let &(_, rep_x, rep_y, _) = supported
            .iter()
            .min_by(|a, b| (a.3 - 2.5 * radius).abs().total_cmp(&(b.3 - 2.5 * radius).abs()))
            .expect("non-empty supported");
        candidates.push(MeasuredVessel {
            diameter_px: median,
            x: rep_x,
            y: rep_y,
            transects: supported.len(),
        });
    }

    candidates.sort_by(|a, b| b.diameter_px.total_cmp(&a.diameter_px));
    candidates
}

pub fn estimate_avr_on_grid(
    artery: &[bool],
    vein: &[bool],
    fov: &[bool],
    w: usize,
    h: usize,
    disc: DiscGeometry,
    native_disc: Option<DiscGeometry>,
    optic_disc_detection: Option<OpticDiscDetection>,
) -> AvrMeasurement {
    let radius = disc.radius();
    if !disc.x.is_finite()
        || !disc.y.is_finite()
        || !radius.is_finite()
        || disc.x < 0.0
        || disc.y < 0.0
        || disc.x > (w - 1) as f64
        || disc.y > (h - 1) as f64
        || radius < 5.0
    {
        return AvrMeasurement::abstained(
            "disc_unavailable",
            "Detected optic disc falls outside the valid measurement grid",
            optic_disc_detection,
        );
    }

    let r_lo = 2.0 * radius;
    let r_hi = 3.0 * radius;
    let mut ring_fov_px = 0usize;
    for y in 0..h {
        let dy = y as f64 - disc.y;
        let row = y * w;
        for x in 0..w {
            if !fov[row + x] {
                continue;
            }
            let d = dy.hypot(x as f64 - disc.x);
            if d >= r_lo && d <= r_hi {
                ring_fov_px += 1;
            }
        }
    }
    let expected_area = PI * 5.0 * radius * radius;
    let fov_fraction = (ring_fov_px as f64 / expected_area).min(1.0);
    let cy_i = (disc.y.round() as usize).min(h - 1);
    let cx_i = (disc.x.round() as usize).min(w - 1);

    if fov_fraction < MIN_FOV_COVERAGE || !fov[cy_i * w + cx_i] {
        return AvrMeasurement {
            method: "Knudtson Zone B",
            status: "insufficient_zone_b_coverage",
            reason: Some(format!(
                "Zone B field-of-view coverage ({:.1}%) is below the 90.0% minimum protocol threshold",
                fov_fraction * 100.0
            )),
            avr: None,
            crae_px: None,
            crve_px: None,
            artery_candidates: 0,
            vein_candidates: 0,
            zone_b_fov_fraction: Some(fov_fraction),
            disc: Some(disc),
            native_disc,
            arteries: Vec::new(),
            veins: Vec::new(),
            fov_source: "automatic",
            disc_source: "automatic",
            optic_disc_detection,
        };
    }

    let artery_in: Vec<bool> = artery.iter().zip(fov).map(|(&a, &f)| a && f).collect();
    let vein_in: Vec<bool> = vein.iter().zip(fov).map(|(&v, &f)| v && f).collect();

    let (arteries, veins) = std::thread::scope(|s| {
        let ha = s.spawn(|| vessel_candidates(&artery_in, &vein_in, fov, w, h, disc));
        let hv = s.spawn(|| vessel_candidates(&vein_in, &artery_in, fov, w, h, disc));
        (
            ha.join().expect("artery candidates"),
            hv.join().expect("vein candidates"),
        )
    });

    let artery_candidates = arteries.len();
    let vein_candidates = veins.len();
    let top_arteries: Vec<MeasuredVessel> = arteries.into_iter().take(N_VESSELS).collect();
    let top_veins: Vec<MeasuredVessel> = veins.into_iter().take(N_VESSELS).collect();

    if artery_candidates.min(vein_candidates) < N_VESSELS {
        return AvrMeasurement {
            method: "Knudtson Zone B",
            status: "insufficient_vessels",
            reason: Some(format!(
                "Found {artery_candidates} qualifying arteries and {vein_candidates} qualifying veins in Zone B (at least 6 per class required)"
            )),
            avr: None,
            crae_px: None,
            crve_px: None,
            artery_candidates,
            vein_candidates,
            zone_b_fov_fraction: Some(fov_fraction),
            disc: Some(disc),
            native_disc,
            arteries: top_arteries,
            veins: top_veins,
            fov_source: "automatic",
            disc_source: "automatic",
            optic_disc_detection,
        };
    }

    let a_widths: Vec<f64> = top_arteries.iter().map(|v| v.diameter_px).collect();
    let v_widths: Vec<f64> = top_veins.iter().map(|v| v.diameter_px).collect();
    let crae = equivalent_caliber(&a_widths, COEFF_ARTERY);
    let crve = equivalent_caliber(&v_widths, COEFF_VEIN);
    let avr = match (crae, crve) {
        (Some(a), Some(v)) if v > 0.0 => Some(a / v),
        _ => None,
    };

    AvrMeasurement {
        method: "Knudtson Zone B",
        status: if avr.is_some() {
            "measured"
        } else {
            "insufficient_vessels"
        },
        reason: None,
        avr,
        crae_px: crae,
        crve_px: crve,
        artery_candidates,
        vein_candidates,
        zone_b_fov_fraction: Some(fov_fraction),
        disc: Some(disc),
        native_disc,
        arteries: top_arteries,
        veins: top_veins,
        fov_source: "automatic",
        disc_source: "automatic",
        optic_disc_detection,
    }
}

fn draw_circle_outline(img: &mut RgbImage, cx: f64, cy: f64, radius: f64, color: Rgb<u8>) {
    let (w, h) = (img.width() as i32, img.height() as i32);
    let steps = (2.0 * PI * radius * 2.0).max(64.0) as usize;
    for i in 0..steps {
        let theta = 2.0 * PI * (i as f64) / (steps as f64);
        let px = (cx + radius * theta.cos()).round() as i32;
        let py = (cy + radius * theta.sin()).round() as i32;
        for dy in -1..=1 {
            for dx in -1..=1 {
                let nx = px + dx;
                let ny = py + dy;
                if nx >= 0 && ny >= 0 && nx < w && ny < h {
                    img.put_pixel(nx as u32, ny as u32, color);
                }
            }
        }
    }
}

fn draw_marker(img: &mut RgbImage, cx: i32, cy: i32, color: Rgb<u8>) {
    let (w, h) = (img.width() as i32, img.height() as i32);
    for dy in -4..=4 {
        for dx in -4..=4 {
            let d2 = dx * dx + dy * dy;
            if d2 <= 16 {
                let nx = cx + dx;
                let ny = cy + dy;
                if nx >= 0 && ny >= 0 && nx < w && ny < h {
                    let c = if d2 <= 9 { color } else { Rgb([15, 20, 30]) };
                    img.put_pixel(nx as u32, ny as u32, c);
                }
            }
        }
    }
}

/// Inward circular erosion applied to the FOV mask before compositing the A/V overlay.
/// Scales with canvas resolution (5 px at 768x768, 3 px at 512x512) to cleanly suppress
/// dark-rim and out-of-FOV U-Net predictions without affecting interior vessels or AVR math.
const OVERLAY_FOV_ERODE_REF_PX: f64 = 5.0;

fn erode_overlay_fov(fov_mask: &[bool], width: usize, height: usize) -> Vec<bool> {
    let min_dim = width.min(height);
    let radius = ((min_dim as f64 / AV_SIZE as f64) * OVERLAY_FOV_ERODE_REF_PX)
        .round()
        .max(3.0) as usize;
    let eroded = erode_binary_ellipse_zero_padded(fov_mask, width, height, radius);
    if eroded.iter().any(|&v| v) {
        eroded
    } else {
        fov_mask.to_vec()
    }
}

pub(crate) fn render_av_zone_overlay(
    canvas: &RgbImage,
    artery: &[bool],
    vein: &[bool],
    fov_mask: &[bool],
    avr: &AvrMeasurement,
) -> RgbImage {
    let (w_u32, h_u32) = canvas.dimensions();
    let (w, h) = (w_u32 as usize, h_u32 as usize);
    let overlay_fov = erode_overlay_fov(fov_mask, w, h);

    let mut out = RgbImage::from_fn(w_u32, h_u32, |x, y| {
        let idx = y as usize * w + x as usize;
        let p = canvas.get_pixel(x, y);
        let in_fov = overlay_fov[idx];
        let a = in_fov && artery[idx];
        let v = in_fov && vein[idx];
        if a && v {
            Rgb([
                (f32::from(p[0]) * 0.25 + 40.0 * 0.75) as u8,
                (f32::from(p[1]) * 0.25 + 235.0 * 0.75) as u8,
                (f32::from(p[2]) * 0.25 + 220.0 * 0.75) as u8,
            ])
        } else if a {
            Rgb([
                (f32::from(p[0]) * 0.30 + 255.0 * 0.70) as u8,
                (f32::from(p[1]) * 0.30 + 75.0 * 0.70) as u8,
                (f32::from(p[2]) * 0.30 + 75.0 * 0.70) as u8,
            ])
        } else if v {
            Rgb([
                (f32::from(p[0]) * 0.30 + 70.0 * 0.70) as u8,
                (f32::from(p[1]) * 0.30 + 165.0 * 0.70) as u8,
                (f32::from(p[2]) * 0.30 + 255.0 * 0.70) as u8,
            ])
        } else {
            Rgb([
                (f32::from(p[0]) * 0.75) as u8,
                (f32::from(p[1]) * 0.75) as u8,
                (f32::from(p[2]) * 0.75) as u8,
            ])
        }
    });

    if let Some(disc) = avr.disc {
        draw_circle_outline(&mut out, disc.x, disc.y, disc.radius(), Rgb([255, 255, 255]));
        draw_circle_outline(&mut out, disc.x, disc.y, 2.0 * disc.radius(), Rgb([255, 227, 106]));
        draw_circle_outline(&mut out, disc.x, disc.y, 3.0 * disc.radius(), Rgb([255, 227, 106]));
        for vessel in &avr.arteries {
            draw_marker(&mut out, vessel.x as i32, vessel.y as i32, Rgb([255, 101, 93]));
        }
        for vessel in &avr.veins {
            draw_marker(&mut out, vessel.x as i32, vessel.y as i32, Rgb([90, 182, 255]));
        }
    }
    out
}

/// Full automatic A/V + VascX Optic Disc + Knudtson Zone B AVR pipeline.
pub(crate) fn analyze_av_and_avr(
    image: &RgbImage,
    disc_model: &Model,
    av_model: &Model,
) -> Result<AvAnalysis, String> {
    let Some(fundus) = prepare_fundus(image) else {
        return Ok(AvAnalysis {
            avr: AvrMeasurement::abstained(
                "invalid_fundus",
                "Insufficient color, contrast, resolution, or usable retinal field",
                None,
            ),
            overlay: None,
        });
    };

    let Some(fov_box) = mask_bbox(&fundus.fov, image.width(), image.height()) else {
        return Ok(AvAnalysis {
            avr: AvrMeasurement::abstained("invalid_fundus", "Detected retinal FOV is empty", None),
            overlay: None,
        });
    };

    // Run optic-disc detection and 768x768 A/V segmentation.
    let (canvas_768, fov_768, mapping) = resize_crop_av(image, &fundus.fov, fov_box);
    let av_tensor = nchw(&canvas_768, true);

    let disc_detection = detect_optic_disc(disc_model, image, &fundus)?;
    let av_outputs = av_model.predict_named(
        "fundus_rgb",
        &av_tensor,
        &[1, 3, AV_SIZE, AV_SIZE],
        &[("av_logits", &[1, 2, AV_SIZE, AV_SIZE])],
    )?;
    let logits = &av_outputs[0];
    let plane = AV_SIZE * AV_SIZE;
    let mut artery = vec![false; plane];
    let mut vein = vec![false; plane];
    for i in 0..plane {
        artery[i] = logits[i] >= 0.0;
        vein[i] = logits[plane + i] >= 0.0;
    }

    let Some(native_disc) = disc_detection.native_disc else {
        let reason = disc_detection
            .reason
            .clone()
            .unwrap_or_else(|| "Optic disc unavailable".into());
        let avr = AvrMeasurement::abstained("disc_unavailable", reason, Some(disc_detection));
        let overlay = render_av_zone_overlay(&canvas_768, &artery, &vein, &fov_768, &avr);
        return Ok(AvAnalysis {
            avr,
            overlay: Some(overlay),
        });
    };

    let model_disc = map_disc_to_model(native_disc, &mapping);
    let avr = estimate_avr_on_grid(
        &artery,
        &vein,
        &fov_768,
        AV_SIZE,
        AV_SIZE,
        model_disc,
        Some(native_disc),
        Some(disc_detection),
    );
    let overlay = render_av_zone_overlay(&canvas_768, &artery, &vein, &fov_768, &avr);

    Ok(AvAnalysis {
        avr,
        overlay: Some(overlay),
    })
}
