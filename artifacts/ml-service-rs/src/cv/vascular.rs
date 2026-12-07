use std::cmp::Ordering;
use std::collections::{BinaryHeap, HashMap};
use std::f64::consts::PI;

use image::{Rgb, RgbImage};
use serde::Serialize;

use super::avr::AvrMeasurement;
use super::morphology::{Kernel, clahe, gray, morph};
use super::retinal_crop;

const MAX_NATIVE_DIM: u32 = 640;
const MIN_COMPONENT_PX: usize = 24;
const MIN_ARC_LENGTH_PX: f64 = 15.0;
const MIN_CHORD_LENGTH_PX: f64 = 5.0;

#[derive(Debug, Clone, Serialize)]
pub struct VascularBiomarkers {
    pub vad: f64,
    pub vld: f64,
    pub fractal_dimension_skeleton: Option<f64>,
    pub r_squared: Option<f64>,
    pub tortuosity_wmean: Option<f64>,
    pub tortuosity_median: Option<f64>,
    pub mean_caliber_fov_pct: Option<f64>,
    pub excluded_lesion_px: usize,
    pub trained_vessel_model: bool,
    pub avr: AvrMeasurement,
}

pub struct VascularAnalysis {
    pub biomarkers: VascularBiomarkers,
    pub overlay: RgbImage,
}

struct FovResult {
    fov_raw: Vec<bool>,
    fov_interior: Vec<bool>,
    eroded_fov_pixels: usize,
    fov_diameter_px: f64,
}

pub fn analyze_vascular(
    image: &RgbImage,
    dark_lesion_mask: Option<&[bool]>,
) -> VascularAnalysis {
    let (src_w, src_h) = image.dimensions();
    let expected_len = src_w as usize * src_h as usize;
    let valid_lesion = dark_lesion_mask.filter(|m| m.len() == expected_len);

    // Keep native resolution up to 640px for exact parity with compute_biomarkers.py;
    // standardize larger images to a 512x512 FOV crop so vascular latency stays < 45 ms.
    let (work_img, work_lesion, crop_bounds) = if src_w.max(src_h) <= MAX_NATIVE_DIM {
        (None, valid_lesion.map(|m| m.to_vec()), None)
    } else {
        let (cropped, bounds) = retinal_crop(image);
        let mapped_lesion = valid_lesion.map(|m| map_mask_to_crop(m, src_w, src_h, bounds, 512));
        (Some(cropped), mapped_lesion, Some(bounds))
    };

    let target_img = work_img.as_ref().unwrap_or(image);
    let w = target_img.width() as usize;
    let h = target_img.height() as usize;

    let fov = compute_fov_mask(target_img);
    let (vessel_mask_raw, g_clahe) =
        extract_frangi_vessel_mask(target_img, &fov.fov_raw, &fov.fov_interior, fov.fov_diameter_px);

    let mut excluded_lesion_mask = vec![false; w * h];
    let (vessel_mask, excluded_lesion_px) = if let Some(ref dark_union) = work_lesion {
        let mut excl_count = 0usize;
        let mut subtracted = vec![false; w * h];
        for i in 0..(w * h) {
            if vessel_mask_raw[i] && dark_union[i] {
                excluded_lesion_mask[i] = true;
                excl_count += 1;
            } else if vessel_mask_raw[i] {
                subtracted[i] = true;
            }
        }
        (
            remove_small_components(&subtracted, w, h, MIN_COMPONENT_PX),
            excl_count,
        )
    } else {
        (vessel_mask_raw, 0)
    };

    let skeleton = zhang_suen_skeletonize(&vessel_mask, w, h);

    let fov_pixels = fov.eroded_fov_pixels.max(1);
    let vessel_pixels = vessel_mask.iter().filter(|&&v| v).count();
    let skeleton_pixels = skeleton.iter().filter(|&&v| v).count();
    let vad = round_digits(vessel_pixels as f64 / fov_pixels as f64, 5);
    let vld = round_digits(skeleton_pixels as f64 / fov_pixels as f64, 5);

    let ((fractal_dimension_skeleton, r_squared), (tortuosity_wmean, tortuosity_median, junction_mask), edt) =
        std::thread::scope(|scope| {
            let h_fd = scope.spawn(|| compute_box_counting_fd(&skeleton, w, h));
            let h_tort = scope.spawn(|| {
                compute_tortuosity(&skeleton, w, h, MIN_ARC_LENGTH_PX, MIN_CHORD_LENGTH_PX)
            });
            let h_edt = scope.spawn(|| {
                let not_vessel: Vec<bool> = vessel_mask.iter().map(|&v| !v).collect();
                edt_2d(&not_vessel, w, h).0
            });
            (
                h_fd.join().expect("fd worker"),
                h_tort.join().expect("tort worker"),
                h_edt.join().expect("edt worker"),
            )
        });
    let mean_caliber_fov_pct =
        compute_vessel_caliber_fov_pct_from_edt(&edt, &skeleton, &junction_mask, w, h, fov.fov_diameter_px);

    let overlay = if let Some(bounds) = crop_bounds {
        let full_vessels = unmap_mask_from_crop(&vessel_mask, 512, bounds, src_w, src_h);
        let full_excluded = if excluded_lesion_px > 0 {
            Some(unmap_mask_from_crop(&excluded_lesion_mask, 512, bounds, src_w, src_h))
        } else {
            None
        };
        let src_green: Vec<u8> = image.pixels().map(|p| p[1]).collect();
        let src_clahe = clahe(&src_green, src_w as usize, src_h as usize);
        render_vessel_overlay(
            &src_clahe,
            src_w,
            src_h,
            &full_vessels,
            full_excluded.as_deref(),
        )
    } else {
        render_vessel_overlay(
            &g_clahe,
            src_w,
            src_h,
            &vessel_mask,
            if excluded_lesion_px > 0 {
                Some(&excluded_lesion_mask)
            } else {
                None
            },
        )
    };

    let biomarkers = VascularBiomarkers {
        vad,
        vld,
        fractal_dimension_skeleton,
        r_squared,
        tortuosity_wmean,
        tortuosity_median,
        mean_caliber_fov_pct,
        excluded_lesion_px,
        trained_vessel_model: false,
        avr: AvrMeasurement::abstained(
            "UNAVAILABLE",
            "Trained A/V segmentation and Zone B AVR were not executed for this call.",
            None,
        ),
    };

    VascularAnalysis {
        biomarkers,
        overlay,
    }
}

pub fn render_vessel_overlay(
    g_clahe: &[u8],
    width: u32,
    height: u32,
    vessel_mask: &[bool],
    excluded_lesion_mask: Option<&[bool]>,
) -> RgbImage {
    let w = width as usize;
    RgbImage::from_fn(width, height, |col, row| {
        let idx = row as usize * w + col as usize;
        let base = f32::from(g_clahe[idx]);
        if excluded_lesion_mask.is_some_and(|m| m[idx]) {
            Rgb([
                (base * 0.25 + 235.0 * 0.75) as u8,
                (base * 0.25 + 60.0 * 0.75) as u8,
                (base * 0.25 + 255.0 * 0.75) as u8,
            ])
        } else if vessel_mask[idx] {
            Rgb([
                (base * 0.30 + 255.0 * 0.70) as u8,
                (base * 0.30 + 65.0 * 0.70) as u8,
                (base * 0.30 + 65.0 * 0.70) as u8,
            ])
        } else {
            let v = g_clahe[idx];
            Rgb([v, v, v])
        }
    })
}

fn round_digits(val: f64, digits: i32) -> f64 {
    let factor = 10f64.powi(digits);
    (val * factor).round() / factor
}

fn map_mask_to_crop(
    mask: &[bool],
    src_w: u32,
    src_h: u32,
    bounds: [u32; 4],
    side_out: usize,
) -> Vec<bool> {
    let [left, top, right, bottom] = bounds;
    let cw = right.saturating_sub(left) as usize;
    let ch = bottom.saturating_sub(top) as usize;
    let side = cw.max(ch).max(1);
    let ox = (side - cw) / 2;
    let oy = (side - ch) / 2;
    let mut out = vec![false; side_out * side_out];
    for y in 0..side_out {
        let cy = (y * side) / side_out;
        if cy < oy || cy >= oy + ch {
            continue;
        }
        let sy = top as usize + (cy - oy);
        if sy >= src_h as usize {
            continue;
        }
        for x in 0..side_out {
            let cx = (x * side) / side_out;
            if cx < ox || cx >= ox + cw {
                continue;
            }
            let sx = left as usize + (cx - ox);
            if sx < src_w as usize {
                out[y * side_out + x] = mask[sy * src_w as usize + sx];
            }
        }
    }
    out
}

fn unmap_mask_from_crop(
    mask: &[bool],
    side_in: usize,
    bounds: [u32; 4],
    src_w: u32,
    src_h: u32,
) -> Vec<bool> {
    let [left, top, right, bottom] = bounds;
    let cw = right.saturating_sub(left) as usize;
    let ch = bottom.saturating_sub(top) as usize;
    let side = cw.max(ch).max(1);
    let ox = (side - cw) / 2;
    let oy = (side - ch) / 2;
    let mut out = vec![false; src_w as usize * src_h as usize];
    for sy in top as usize..bottom.min(src_h) as usize {
        let cy = sy - top as usize + oy;
        let my = ((cy * side_in) / side).min(side_in - 1);
        for sx in left as usize..right.min(src_w) as usize {
            let cx = sx - left as usize + ox;
            let mx = ((cx * side_in) / side).min(side_in - 1);
            out[sy * src_w as usize + sx] = mask[my * side_in + mx];
        }
    }
    out
}

fn compute_fov_mask(rgb: &RgbImage) -> FovResult {
    let w = rgb.width() as usize;
    let h = rgb.height() as usize;
    let len = w * h;
    let raw_fg: Vec<u8> = gray(rgb)
        .into_iter()
        .map(|g| if g > 10 { 255 } else { 0 })
        .collect();

    let close_k = Kernel::Ellipse(9);
    let dilated = morph(&raw_fg, w, h, close_k, true);
    let closed = morph(&dilated, w, h, close_k, false);

    let min_area = (0.15 * len as f64) as usize;
    let fov_raw_u8 = largest_component_mask(&closed, w, h, min_area)
        .unwrap_or_else(|| vec![255u8; len]);

    let filled_bool = fill_interior_holes(&fov_raw_u8, w, h);
    let raw_fov_pixels = filled_bool.iter().filter(|&&v| v).count();
    let fov_diameter_px = if raw_fov_pixels > 0 {
        2.0 * (raw_fov_pixels as f64 / PI).sqrt()
    } else {
        w.min(h) as f64
    };

    let erode_radius = ((0.03 * fov_diameter_px).round_ties_even() as usize).max(10);
    let fov_interior = erode_binary_ellipse_zero_padded(&filled_bool, w, h, erode_radius);
    let mut eroded_count = fov_interior.iter().filter(|&&v| v).count();
    let fov_interior = if eroded_count < 500 {
        eroded_count = raw_fov_pixels;
        filled_bool.clone()
    } else {
        fov_interior
    };

    FovResult {
        fov_raw: filled_bool,
        fov_interior,
        eroded_fov_pixels: eroded_count,
        fov_diameter_px,
    }
}

pub(super) fn erode_binary_ellipse_zero_padded(mask: &[bool], w: usize, h: usize, radius: usize) -> Vec<bool> {
    if radius == 0 {
        return mask.to_vec();
    }
    let r = radius as isize;
    let r2 = (radius * radius) as f64;
    let mut half_widths = Vec::with_capacity(2 * radius + 1);
    for dy in -r..=r {
        let hw = (r2 - (dy * dy) as f64).max(0.0).sqrt().round_ties_even() as usize;
        half_widths.push((dy, hw));
    }

    // Build per-row prefix sum of foreground pixels (size w + 1 per row)
    let stride = w + 1;
    let mut prefix = vec![0u32; h * stride];
    for y in 0..h {
        let src = &mask[y * w..(y + 1) * w];
        let dst = &mut prefix[y * stride..(y + 1) * stride];
        let mut acc = 0u32;
        dst[0] = 0;
        for x in 0..w {
            acc += u32::from(src[x]);
            dst[x + 1] = acc;
        }
    }

    let mut out = vec![false; w * h];
    if h <= 2 * radius || w <= 2 * radius {
        return out;
    }
    for y in radius..(h - radius) {
        let out_row = &mut out[y * w..(y + 1) * w];
        for x in radius..(w - radius) {
            let mut ok = true;
            for &(dy, hw) in &half_widths {
                let ny = (y as isize + dy) as usize;
                let p_row = &prefix[ny * stride..(ny + 1) * stride];
                let need = (2 * hw + 1) as u32;
                if p_row[x + hw + 1] - p_row[x - hw] != need {
                    ok = false;
                    break;
                }
            }
            out_row[x] = ok;
        }
    }
    out
}

fn largest_component_mask(binary: &[u8], w: usize, h: usize, min_area: usize) -> Option<Vec<u8>> {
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

pub(super) fn fill_interior_holes(mask_u8: &[u8], w: usize, h: usize) -> Vec<bool> {
    let len = w * h;
    let mut exterior = vec![false; len];
    let mut stack = Vec::new();

    for x in 0..w {
        for idx in [x, (h - 1) * w + x] {
            if mask_u8[idx] == 0 && !exterior[idx] {
                exterior[idx] = true;
                stack.push(idx);
            }
        }
    }
    for y in 0..h {
        for idx in [y * w, y * w + (w - 1)] {
            if mask_u8[idx] == 0 && !exterior[idx] {
                exterior[idx] = true;
                stack.push(idx);
            }
        }
    }

    while let Some(idx) = stack.pop() {
        let x = idx % w;
        let y = idx / w;
        if x > 0 && mask_u8[idx - 1] == 0 && !exterior[idx - 1] {
            exterior[idx - 1] = true;
            stack.push(idx - 1);
        }
        if x + 1 < w && mask_u8[idx + 1] == 0 && !exterior[idx + 1] {
            exterior[idx + 1] = true;
            stack.push(idx + 1);
        }
        if y > 0 && mask_u8[idx - w] == 0 && !exterior[idx - w] {
            exterior[idx - w] = true;
            stack.push(idx - w);
        }
        if y + 1 < h && mask_u8[idx + w] == 0 && !exterior[idx + w] {
            exterior[idx + w] = true;
            stack.push(idx + w);
        }
    }

    exterior.into_iter().map(|ext| !ext).collect()
}

fn remove_small_components(mask: &[bool], w: usize, h: usize, min_component_px: usize) -> Vec<bool> {
    if min_component_px <= 1 {
        return mask.to_vec();
    }
    let len = w * h;
    let mut visited = vec![false; len];
    let mut out = vec![false; len];
    let mut stack = Vec::new();
    let mut comp = Vec::new();

    for start in 0..len {
        if !mask[start] || visited[start] {
            continue;
        }
        visited[start] = true;
        stack.push(start);
        comp.clear();
        while let Some(idx) = stack.pop() {
            comp.push(idx);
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
                    if mask[nidx] && !visited[nidx] {
                        visited[nidx] = true;
                        stack.push(nidx);
                    }
                }
            }
        }
        if comp.len() >= min_component_px {
            for &idx in &comp {
                out[idx] = true;
            }
        }
    }
    out
}

// Exact O(W * H) 2D Euclidean Distance Transform (Felzenszwalb & Huttenlocher, 2012)
// Returns (distance_to_nearest_zero, nearest_zero_flat_index).
fn edt_2d(zero_mask: &[bool], w: usize, h: usize) -> (Vec<f32>, Vec<usize>) {
    const INF: f32 = 1e20;
    const THREADS: usize = 4;
    let len = w * h;
    let mut d1_t = vec![INF; len]; // transposed [x * h + y] for cache-friendly column pass
    let mut src_y_t = vec![0usize; len];

    // Pass 1: columns (parallel over column strips, contiguous in transposed layout)
    let cols_per = w.div_ceil(THREADS).max(1);
    std::thread::scope(|scope| {
        let mut d1_rem = d1_t.as_mut_slice();
        let mut sy_rem = src_y_t.as_mut_slice();
        let mut x_start = 0;
        while x_start < w {
            let count = cols_per.min(w - x_start);
            let (d1_chunk, d1_rest) = d1_rem.split_at_mut(count * h);
            let (sy_chunk, sy_rest) = sy_rem.split_at_mut(count * h);
            d1_rem = d1_rest;
            sy_rem = sy_rest;
            let xs = x_start;
            x_start += count;
            scope.spawn(move || {
                let mut f = vec![0.0f32; h];
                let mut v = vec![0usize; h];
                let mut z = vec![0.0f32; h + 1];
                for lx in 0..count {
                    let x = xs + lx;
                    for y in 0..h {
                        f[y] = if zero_mask[y * w + x] { 0.0 } else { INF };
                    }
                    let off = lx * h;
                    edt_1d(
                        &f,
                        &mut d1_chunk[off..off + h],
                        &mut sy_chunk[off..off + h],
                        &mut v,
                        &mut z,
                    );
                }
            });
        }
    });

    // Pass 2: rows (parallel over row strips)
    let mut dist = vec![0.0f32; len];
    let mut nearest = vec![0usize; len];
    let rows_per = h.div_ceil(THREADS).max(1);
    let d1_ref = &d1_t;
    let sy_ref = &src_y_t;
    std::thread::scope(|scope| {
        let mut dist_rem = dist.as_mut_slice();
        let mut near_rem = nearest.as_mut_slice();
        let mut y_start = 0;
        while y_start < h {
            let count = rows_per.min(h - y_start);
            let (dist_chunk, dist_rest) = dist_rem.split_at_mut(count * w);
            let (near_chunk, near_rest) = near_rem.split_at_mut(count * w);
            dist_rem = dist_rest;
            near_rem = near_rest;
            let ys = y_start;
            y_start += count;
            scope.spawn(move || {
                let mut f = vec![0.0f32; w];
                let mut d_buf = vec![0.0f32; w];
                let mut arg_buf = vec![0usize; w];
                let mut v = vec![0usize; w];
                let mut z = vec![0.0f32; w + 1];
                for ly in 0..count {
                    let y = ys + ly;
                    for x in 0..w {
                        f[x] = d1_ref[x * h + y];
                    }
                    edt_1d(&f, &mut d_buf, &mut arg_buf, &mut v, &mut z);
                    let row = ly * w;
                    for x in 0..w {
                        dist_chunk[row + x] = d_buf[x].sqrt();
                        let best_x = arg_buf[x];
                        let best_y = sy_ref[best_x * h + y];
                        near_chunk[row + x] = best_y * w + best_x;
                    }
                }
            });
        }
    });

    (dist, nearest)
}

fn edt_1d(f: &[f32], d_out: &mut [f32], argmin_out: &mut [usize], v: &mut [usize], z: &mut [f32]) {
    const INF_THRESHOLD: f32 = 1e19;
    let n = f.len();
    if n == 0 {
        return;
    }
    let mut k: usize = 0;
    v[0] = 0;
    z[0] = f32::NEG_INFINITY;
    z[1] = f32::INFINITY;

    for q in 1..n {
        if f[q] >= INF_THRESHOLD {
            continue;
        }
        if k == 0 && f[v[0]] >= INF_THRESHOLD {
            v[0] = q;
            z[0] = f32::NEG_INFINITY;
            z[1] = f32::INFINITY;
            continue;
        }
        let fq_term = f[q] + (q * q) as f32;
        loop {
            let vk = v[k];
            let s = (fq_term - (f[vk] + (vk * vk) as f32)) / (2.0 * (q as f32 - vk as f32));
            if s <= z[k] {
                if k == 0 {
                    v[0] = q;
                    z[0] = f32::NEG_INFINITY;
                    z[1] = f32::INFINITY;
                    break;
                }
                k -= 1;
            } else {
                k += 1;
                v[k] = q;
                z[k] = s;
                z[k + 1] = f32::INFINITY;
                break;
            }
        }
    }

    if f[v[0]] >= INF_THRESHOLD {
        for i in 0..n {
            d_out[i] = 1e20;
            argmin_out[i] = i;
        }
        return;
    }

    let mut k_idx = 0usize;
    for q in 0..n {
        let qf = q as f32;
        while z[k_idx + 1] < qf {
            k_idx += 1;
        }
        let best = v[k_idx];
        let diff = qf - best as f32;
        d_out[q] = diff * diff + f[best];
        argmin_out[q] = best;
    }
}

#[inline]
fn reflect_scipy(i: isize, len: usize) -> usize {
    if len <= 1 {
        return 0;
    }
    let n = len as isize;
    let period = 2 * n;
    let mut r = i.rem_euclid(period);
    if r >= n {
        r = period - 1 - r;
    }
    r as usize
}

fn gaussian_kernel_1d(sigma: f64, order: u8) -> Vec<f32> {
    let radius = (4.0 * sigma + 0.5) as isize;
    let sigma2 = sigma * sigma;
    let len = (2 * radius + 1) as usize;
    let mut phi = vec![0.0f64; len];
    let mut sum = 0.0f64;
    for i in 0..len {
        let x = (i as isize - radius) as f64;
        let v = (-0.5 * x * x / sigma2).exp();
        phi[i] = v;
        sum += v;
    }
    for v in &mut phi {
        *v /= sum;
    }
    match order {
        0 => phi.into_iter().map(|v| v as f32).collect(),
        1 => phi
            .into_iter()
            .enumerate()
            .map(|(i, v)| {
                let x = (i as isize - radius) as f64;
                (v * (-x / sigma2)) as f32
            })
            .collect(),
        2 => phi
            .into_iter()
            .enumerate()
            .map(|(i, v)| {
                let x = (i as isize - radius) as f64;
                (v * ((x * x / sigma2 - 1.0) / sigma2)) as f32
            })
            .collect(),
        _ => unreachable!(),
    }
}

fn convolve_horizontal_sym(
    src: &[f32],
    dst: &mut [f32],
    w: usize,
    h: usize,
    kernel: &[f32],
    antisym: bool,
) {
    let r = kernel.len() / 2;
    let center = kernel[r];
    for y in 0..h {
        let row = &src[y * w..(y + 1) * w];
        let out = &mut dst[y * w..(y + 1) * w];
        let left_end = r.min(w);
        for x in 0..left_end {
            let mut acc = 0.0f32;
            for (ki, &kv) in kernel.iter().enumerate() {
                let sx = reflect_scipy(x as isize + ki as isize - r as isize, w);
                acc += row[sx] * kv;
            }
            out[x] = acc;
        }
        if w > 2 * r {
            let inner_len = w - 2 * r;
            if !antisym {
                let c_src = &row[r..w - r];
                let dst = &mut out[r..w - r];
                for i in 0..inner_len {
                    dst[i] = c_src[i] * center;
                }
                for d in 1..=r {
                    let kv = kernel[r + d];
                    let lo = &row[(r - d)..(w - r - d)];
                    let hi = &row[(r + d)..(w - r + d)];
                    for i in 0..inner_len {
                        dst[i] += (lo[i] + hi[i]) * kv;
                    }
                }
            } else {
                let dst = &mut out[r..w - r];
                dst.fill(0.0);
                for d in 1..=r {
                    let kv = kernel[r + d];
                    let lo = &row[(r - d)..(w - r - d)];
                    let hi = &row[(r + d)..(w - r + d)];
                    for i in 0..inner_len {
                        dst[i] += (hi[i] - lo[i]) * kv;
                    }
                }
            }
            for x in (w - r)..w {
                let mut acc = 0.0f32;
                for (ki, &kv) in kernel.iter().enumerate() {
                    let sx = reflect_scipy(x as isize + ki as isize - r as isize, w);
                    acc += row[sx] * kv;
                }
                out[x] = acc;
            }
        } else {
            for x in left_end..w {
                let mut acc = 0.0f32;
                for (ki, &kv) in kernel.iter().enumerate() {
                    let sx = reflect_scipy(x as isize + ki as isize - r as isize, w);
                    acc += row[sx] * kv;
                }
                out[x] = acc;
            }
        }
    }
}

fn convolve_vertical_sym(
    src: &[f32],
    dst: &mut [f32],
    w: usize,
    h: usize,
    kernel: &[f32],
    antisym: bool,
) {
    let r = kernel.len() / 2;
    let center = kernel[r];
    let top_end = r.min(h);
    for y in 0..top_end {
        let out_row = &mut dst[y * w..(y + 1) * w];
        out_row.fill(0.0);
        for (ki, &kv) in kernel.iter().enumerate() {
            let sy = reflect_scipy(y as isize + ki as isize - r as isize, h);
            let src_row = &src[sy * w..(sy + 1) * w];
            for x in 0..w {
                out_row[x] += src_row[x] * kv;
            }
        }
    }
    if h > 2 * r {
        for y in r..(h - r) {
            let out_row = &mut dst[y * w..(y + 1) * w];
            if !antisym {
                let c_row = &src[y * w..(y + 1) * w];
                for x in 0..w {
                    out_row[x] = c_row[x] * center;
                }
                for d in 1..=r {
                    let kv = kernel[r + d];
                    let r_lo = &src[(y - d) * w..(y - d + 1) * w];
                    let r_hi = &src[(y + d) * w..(y + d + 1) * w];
                    for x in 0..w {
                        out_row[x] += (r_lo[x] + r_hi[x]) * kv;
                    }
                }
            } else {
                out_row.fill(0.0);
                for d in 1..=r {
                    let kv = kernel[r + d];
                    let r_lo = &src[(y - d) * w..(y - d + 1) * w];
                    let r_hi = &src[(y + d) * w..(y + d + 1) * w];
                    for x in 0..w {
                        out_row[x] += (r_hi[x] - r_lo[x]) * kv;
                    }
                }
            }
        }
        for y in (h - r)..h {
            let out_row = &mut dst[y * w..(y + 1) * w];
            out_row.fill(0.0);
            for (ki, &kv) in kernel.iter().enumerate() {
                let sy = reflect_scipy(y as isize + ki as isize - r as isize, h);
                let src_row = &src[sy * w..(sy + 1) * w];
                for x in 0..w {
                    out_row[x] += src_row[x] * kv;
                }
            }
        }
    } else {
        for y in top_end..h {
            let out_row = &mut dst[y * w..(y + 1) * w];
            out_row.fill(0.0);
            for (ki, &kv) in kernel.iter().enumerate() {
                let sy = reflect_scipy(y as isize + ki as isize - r as isize, h);
                let src_row = &src[sy * w..(sy + 1) * w];
                for x in 0..w {
                    out_row[x] += src_row[x] * kv;
                }
            }
        }
    }
}

fn percentile_f32(vals: &mut [f32], p: f64) -> f64 {
    if vals.is_empty() {
        return 0.0;
    }
    let n = vals.len();
    if n == 1 {
        return f64::from(vals[0]);
    }
    let pos = (p / 100.0) * (n - 1) as f64;
    let lo = pos.floor() as usize;
    let hi = pos.ceil() as usize;
    let frac = pos - lo as f64;
    vals.select_nth_unstable_by(lo, |a, b| a.total_cmp(b));
    let v_lo = f64::from(vals[lo]);
    if hi == lo {
        return v_lo;
    }
    let v_hi = f64::from(
        vals[lo + 1..]
            .iter()
            .copied()
            .fold(f32::INFINITY, f32::min),
    );
    v_lo + frac * (v_hi - v_lo)
}

fn otsu_threshold_masked(vesselness: &[f32], mask: &[bool]) -> u8 {
    let mut hist = [0u64; 256];
    let mut total = 0u64;
    for (&v, &m) in vesselness.iter().zip(mask) {
        if m {
            let bin = (v * 255.0).clamp(0.0, 255.0) as u8;
            hist[bin as usize] += 1;
            total += 1;
        }
    }
    if total == 0 {
        return 0;
    }
    let scale = 1.0 / total as f64;
    let mut mu = 0.0f64;
    for (i, &count) in hist.iter().enumerate() {
        mu += i as f64 * (count as f64 * scale);
    }

    let mut q1 = 0.0f64;
    let mut mu1 = 0.0f64;
    let mut max_sigma = -1.0f64;
    let mut best_t = 0u8;

    for (t, &count) in hist.iter().enumerate() {
        let p_i = count as f64 * scale;
        let q1_next = q1 + p_i;
        let q2 = 1.0 - q1_next;
        if q1_next > 0.0 && q2 > 0.0 {
            let mu1_next = (q1 * mu1 + t as f64 * p_i) / q1_next;
            let mu2 = (mu - q1_next * mu1_next) / q2;
            let sigma = q1_next * q2 * (mu1_next - mu2) * (mu1_next - mu2);
            if sigma > max_sigma {
                max_sigma = sigma;
                best_t = t as u8;
            }
            mu1 = mu1_next;
        } else if q1_next > 0.0 {
            mu1 = (q1 * mu1 + t as f64 * p_i) / q1_next;
        }
        q1 = q1_next;
    }
    best_t
}

fn extract_frangi_vessel_mask(
    rgb: &RgbImage,
    fov_raw: &[bool],
    fov_interior: &[bool],
    fov_diameter_px: f64,
) -> (Vec<bool>, Vec<u8>) {
    let w = rgb.width() as usize;
    let h = rgb.height() as usize;
    let len = w * h;

    let green: Vec<u8> = rgb.pixels().map(|p| p[1]).collect();
    let (g_clahe, nearest_idx) = std::thread::scope(|scope| {
        let h_clahe = scope.spawn(|| clahe(&green, w, h));
        let h_edt = scope.spawn(|| edt_2d(fov_raw, w, h).1);
        (
            h_clahe.join().expect("clahe worker"),
            h_edt.join().expect("edt worker"),
        )
    });

    // Fill outside-FOV pixels with nearest interior intensity
    let g_filled: Vec<f32> = nearest_idx
        .into_iter()
        .map(|idx| f32::from(g_clahe[idx]) / 255.0)
        .collect();

    let scale_factor = (fov_diameter_px / 512.0).max(0.5);
    let sigmas = [1.2, 1.8, 2.6, 3.6, 4.8].map(|s| s * scale_factor);
    let two_beta_sq = 2.0f32 * 0.5 * 0.5;

    let compute_scale = |sigma: f64| -> Vec<f32> {
        let k0 = gaussian_kernel_1d(sigma, 0);
        let k1 = gaussian_kernel_1d(sigma, 1);
        let k2 = gaussian_kernel_1d(sigma, 2);
        let s2 = (sigma * sigma) as f32;

        let (hxx, hyy, hxy) = if sigma > 3.0 {
            std::thread::scope(|s| {
                let h_xx = s.spawn(|| {
                    let mut tmp_h = vec![0.0f32; len];
                    let mut out = vec![0.0f32; len];
                    convolve_horizontal_sym(&g_filled, &mut tmp_h, w, h, &k2, false);
                    convolve_vertical_sym(&tmp_h, &mut out, w, h, &k0, false);
                    out
                });
                let h_yy = s.spawn(|| {
                    let mut tmp_h = vec![0.0f32; len];
                    let mut out = vec![0.0f32; len];
                    convolve_horizontal_sym(&g_filled, &mut tmp_h, w, h, &k0, false);
                    convolve_vertical_sym(&tmp_h, &mut out, w, h, &k2, false);
                    out
                });
                let h_xy = s.spawn(|| {
                    let mut tmp_h = vec![0.0f32; len];
                    let mut out = vec![0.0f32; len];
                    convolve_horizontal_sym(&g_filled, &mut tmp_h, w, h, &k1, true);
                    convolve_vertical_sym(&tmp_h, &mut out, w, h, &k1, true);
                    out
                });
                (
                    h_xx.join().expect("hxx"),
                    h_yy.join().expect("hyy"),
                    h_xy.join().expect("hxy"),
                )
            })
        } else {
            let mut tmp_h = vec![0.0f32; len];
            let mut hxx = vec![0.0f32; len];
            let mut hyy = vec![0.0f32; len];
            let mut hxy = vec![0.0f32; len];
            convolve_horizontal_sym(&g_filled, &mut tmp_h, w, h, &k2, false);
            convolve_vertical_sym(&tmp_h, &mut hxx, w, h, &k0, false);
            convolve_horizontal_sym(&g_filled, &mut tmp_h, w, h, &k0, false);
            convolve_vertical_sym(&tmp_h, &mut hyy, w, h, &k2, false);
            convolve_horizontal_sym(&g_filled, &mut tmp_h, w, h, &k1, true);
            convolve_vertical_sym(&tmp_h, &mut hxy, w, h, &k1, true);
            (hxx, hyy, hxy)
        };

        let mut rb_buf = vec![0.0f32; len];
        let mut s_buf = vec![0.0f32; len];
        let mut dark_buf = vec![false; len];
        let mut s_fov = Vec::with_capacity(len / 2);

        for i in 0..len {
            if !fov_interior[i] {
                continue;
            }
            let xx = hxx[i] * s2;
            let yy = hyy[i] * s2;
            let xy = hxy[i] * s2;
            let diff = xx - yy;
            let tmp = (diff * diff + 4.0 * xy * xy).sqrt();
            let e1 = 0.5 * (xx + yy + tmp);
            let e2 = 0.5 * (xx + yy - tmp);
            let (lam1, lam2) = if e1.abs() > e2.abs() { (e2, e1) } else { (e1, e2) };
            if lam2 > 0.0 {
                let rb = lam1.abs() / (lam2.abs() + 1e-10);
                let s_norm = (lam1 * lam1 + lam2 * lam2).sqrt();
                dark_buf[i] = true;
                rb_buf[i] = rb;
                s_buf[i] = s_norm;
                s_fov.push(s_norm);
            }
        }

        let c_val = if !s_fov.is_empty() {
            (percentile_f32(&mut s_fov, 95.0) * 0.5).max(1e-4) as f32
        } else {
            0.05f32
        };
        let inv_two_c_sq = 1.0f32 / (2.0 * c_val * c_val);

        let mut v_scale = vec![0.0f32; len];
        for i in 0..len {
            if dark_buf[i] {
                let rb = rb_buf[i];
                let sn = s_buf[i];
                v_scale[i] =
                    (-(rb * rb) / two_beta_sq).exp() * (1.0 - (-(sn * sn) * inv_two_c_sq).exp());
            }
        }
        v_scale
    };

    let scale_maps: Vec<Vec<f32>> = std::thread::scope(|scope| {
        let handles: Vec<_> = sigmas
            .into_iter()
            .map(|sigma| scope.spawn(move || compute_scale(sigma)))
            .collect();
        handles
            .into_iter()
            .map(|h| h.join().expect("frangi scale worker"))
            .collect()
    });

    let mut vesselness = vec![0.0f32; len];
    for map in &scale_maps {
        for (dst, &v) in vesselness.iter_mut().zip(map) {
            if v > *dst {
                *dst = v;
            }
        }
    }

    let mut pos_count = 0usize;
    for i in 0..len {
        if fov_interior[i] {
            if vesselness[i] > 0.01 {
                pos_count += 1;
            }
        } else {
            vesselness[i] = 0.0;
        }
    }
    if pos_count < 50 {
        return (vec![false; len], g_clahe);
    }

    let otsu_val = otsu_threshold_masked(&vesselness, fov_interior);
    let high_thr = (f32::from(otsu_val) / 255.0).max(0.14);
    let low_thr = (high_thr * 0.45).max(0.06);

    // Hysteresis via 8-connected flood-fill from strong pixels over weak pixels
    let mut hyst = vec![0u8; len];
    let mut stack = Vec::new();
    for i in 0..len {
        if fov_interior[i] && vesselness[i] >= high_thr {
            hyst[i] = 255;
            stack.push(i);
        }
    }
    while let Some(idx) = stack.pop() {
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
                if hyst[nidx] == 0 && fov_interior[nidx] && vesselness[nidx] >= low_thr {
                    hyst[nidx] = 255;
                    stack.push(nidx);
                }
            }
        }
    }

    // Close tiny 1-pixel micro-gaps with 3x3 ellipse (cross) then remove stray speckles
    let close_k = Kernel::Ellipse(3);
    let dilated = morph(&hyst, w, h, close_k, true);
    let closed = morph(&dilated, w, h, close_k, false);
    let masked: Vec<bool> = closed
        .into_iter()
        .zip(fov_interior)
        .map(|(v, &in_fov)| v > 0 && in_fov)
        .collect();
    let cleaned = remove_small_components(&masked, w, h, MIN_COMPONENT_PX);
    (cleaned, g_clahe)
}

pub(super) fn zhang_suen_skeletonize(binary_mask: &[bool], w: usize, h: usize) -> Vec<bool> {
    let pw = w + 2;
    let ph = h + 2;
    let mut grid = vec![0u8; pw * ph];
    let mut active = Vec::new();

    for y in 0..h {
        let src_row = y * w;
        let dst_row = (y + 1) * pw + 1;
        for x in 0..w {
            if binary_mask[src_row + x] {
                let idx = dst_row + x;
                grid[idx] = 1;
                active.push(idx);
            }
        }
    }

    let mut to_remove = Vec::new();
    let mut next_active = Vec::with_capacity(active.len());

    loop {
        let mut total_removed = 0usize;
        for step in 0..2 {
            to_remove.clear();
            next_active.clear();
            for &idx in &active {
                if grid[idx] == 0 {
                    continue;
                }
                let p2 = grid[idx - pw];
                let p3 = grid[idx - pw + 1];
                let p4 = grid[idx + 1];
                let p5 = grid[idx + pw + 1];
                let p6 = grid[idx + pw];
                let p7 = grid[idx + pw - 1];
                let p8 = grid[idx - 1];
                let p9 = grid[idx - pw - 1];

                let neighbors = p2 + p3 + p4 + p5 + p6 + p7 + p8 + p9;
                if !(2..=6).contains(&neighbors) {
                    next_active.push(idx);
                    continue;
                }
                let transitions = u8::from(p2 == 0 && p3 == 1)
                    + u8::from(p3 == 0 && p4 == 1)
                    + u8::from(p4 == 0 && p5 == 1)
                    + u8::from(p5 == 0 && p6 == 1)
                    + u8::from(p6 == 0 && p7 == 1)
                    + u8::from(p7 == 0 && p8 == 1)
                    + u8::from(p8 == 0 && p9 == 1)
                    + u8::from(p9 == 0 && p2 == 1);
                if transitions != 1 {
                    next_active.push(idx);
                    continue;
                }
                let cond = if step == 0 {
                    (p2 * p4 * p6) == 0 && (p4 * p6 * p8) == 0
                } else {
                    (p2 * p4 * p8) == 0 && (p2 * p6 * p8) == 0
                };
                if cond {
                    to_remove.push(idx);
                } else {
                    next_active.push(idx);
                }
            }
            total_removed += to_remove.len();
            for &idx in &to_remove {
                grid[idx] = 0;
            }
            std::mem::swap(&mut active, &mut next_active);
        }
        if total_removed == 0 {
            break;
        }
    }

    let mut out = vec![false; w * h];
    for y in 0..h {
        let src_row = (y + 1) * pw + 1;
        let dst_row = y * w;
        for x in 0..w {
            out[dst_row + x] = grid[src_row + x] != 0;
        }
    }
    out
}

fn rutovitz_crossing_number(skeleton: &[bool], w: usize, h: usize) -> Vec<u8> {
    let mut cn = vec![0u8; w * h];
    let get = |y: isize, x: isize| -> i8 {
        if y < 0 || x < 0 || y >= h as isize || x >= w as isize {
            0
        } else {
            i8::from(skeleton[y as usize * w + x as usize])
        }
    };
    for y in 0..h {
        let row = y * w;
        let yi = y as isize;
        for x in 0..w {
            if !skeleton[row + x] {
                continue;
            }
            let xi = x as isize;
            let ring = [
                get(yi - 1, xi),     // p2 N
                get(yi - 1, xi + 1), // p3 NE
                get(yi, xi + 1),     // p4 E
                get(yi + 1, xi + 1), // p5 SE
                get(yi + 1, xi),     // p6 S
                get(yi + 1, xi - 1), // p7 SW
                get(yi, xi - 1),     // p8 W
                get(yi - 1, xi - 1), // p9 NW
            ];
            let mut transitions = 0i8;
            for i in 0..8 {
                transitions += (ring[i] - ring[(i + 1) % 8]).abs();
            }
            cn[row + x] = (transitions / 2) as u8;
        }
    }
    cn
}

fn compute_box_counting_fd(binary_mask: &[bool], w: usize, h: usize) -> (Option<f64>, Option<f64>) {
    let min_dim = w.min(h);
    let max_exp = ((min_dim / 4).max(4) as f64).log2().floor() as u32;
    let sizes: Vec<usize> = (1..=max_exp)
        .map(|k| 1usize << k)
        .filter(|&s| s >= 2)
        .collect();
    if sizes.len() < 3 || !binary_mask.iter().any(|&v| v) {
        return (None, None);
    }

    let mut xs = Vec::with_capacity(sizes.len());
    let mut ys = Vec::with_capacity(sizes.len());
    for s in sizes {
        let gh = h.div_ceil(s);
        let gw = w.div_ceil(s);
        let mut occupied = vec![false; gh * gw];
        for y in 0..h {
            let by = y / s;
            let row = y * w;
            let occ_row = by * gw;
            for x in 0..w {
                if binary_mask[row + x] {
                    occupied[occ_row + (x / s)] = true;
                }
            }
        }
        let n_boxes = occupied.into_iter().filter(|&v| v).count();
        if n_boxes > 0 {
            xs.push((1.0 / s as f64).ln());
            ys.push((n_boxes as f64).ln());
        }
    }

    if xs.len() < 3 {
        return (None, None);
    }

    let n = xs.len() as f64;
    let mean_x = xs.iter().sum::<f64>() / n;
    let mean_y = ys.iter().sum::<f64>() / n;
    let mut num = 0.0f64;
    let mut den = 0.0f64;
    for (&x, &y) in xs.iter().zip(&ys) {
        let dx = x - mean_x;
        num += dx * (y - mean_y);
        den += dx * dx;
    }
    if den <= 0.0 {
        return (None, None);
    }
    let slope = num / den;
    let intercept = mean_y - slope * mean_x;
    let mut ss_res = 0.0f64;
    let mut ss_tot = 0.0f64;
    for (&x, &y) in xs.iter().zip(&ys) {
        let pred = slope * x + intercept;
        ss_res += (y - pred) * (y - pred);
        ss_tot += (y - mean_y) * (y - mean_y);
    }
    let r2 = if ss_tot > 0.0 {
        1.0 - ss_res / ss_tot
    } else {
        1.0
    };
    (Some(round_digits(slope, 4)), Some(round_digits(r2, 4)))
}

#[derive(Copy, Clone)]
struct HeapState {
    dist: f64,
    node: usize,
}

impl PartialEq for HeapState {
    fn eq(&self, other: &Self) -> bool {
        self.dist.to_bits() == other.dist.to_bits() && self.node == other.node
    }
}
impl Eq for HeapState {}

impl Ord for HeapState {
    fn cmp(&self, other: &Self) -> Ordering {
        other
            .dist
            .total_cmp(&self.dist)
            .then_with(|| other.node.cmp(&self.node))
    }
}
impl PartialOrd for HeapState {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        Some(self.cmp(other))
    }
}

fn trace_unbranched_path(coords: &[(usize, usize)]) -> Option<Vec<(usize, usize)>> {
    let n = coords.len();
    if n < 3 {
        return None;
    }
    let mut coord_to_idx: HashMap<(usize, usize), usize> = HashMap::with_capacity(n);
    for (i, &pt) in coords.iter().enumerate() {
        coord_to_idx.insert(pt, i);
    }
    let mut adj: Vec<Vec<(usize, f64)>> = vec![Vec::new(); n];
    for (i, &(r, c)) in coords.iter().enumerate() {
        for dr in -1isize..=1 {
            for dc in -1isize..=1 {
                if dr == 0 && dc == 0 {
                    continue;
                }
                let nr = r as isize + dr;
                let nc = c as isize + dc;
                if nr >= 0 && nc >= 0 {
                    if let Some(&j) = coord_to_idx.get(&(nr as usize, nc as usize)) {
                        let step = if dr != 0 && dc != 0 {
                            std::f64::consts::SQRT_2
                        } else {
                            1.0
                        };
                        adj[i].push((j, step));
                    }
                }
            }
        }
    }

    let farthest = |start: usize| -> (usize, Vec<Option<usize>>) {
        let mut dist = vec![f64::INFINITY; n];
        let mut parent = vec![None; n];
        let mut pq = BinaryHeap::new();
        dist[start] = 0.0;
        pq.push(HeapState {
            dist: 0.0,
            node: start,
        });
        let mut far_node = start;
        let mut max_d = 0.0f64;
        while let Some(HeapState { dist: d, node: cur }) = pq.pop() {
            if d > dist[cur] {
                continue;
            }
            if d > max_d {
                max_d = d;
                far_node = cur;
            }
            for &(nxt, step) in &adj[cur] {
                let nd = d + step;
                if nd < dist[nxt] {
                    dist[nxt] = nd;
                    parent[nxt] = Some(cur);
                    pq.push(HeapState {
                        dist: nd,
                        node: nxt,
                    });
                }
            }
        }
        (far_node, parent)
    };

    let (far_a, _) = farthest(0);
    let (far_b, parent_map) = farthest(far_a);

    let (ra, ca) = coords[far_a];
    let (rb, cb) = coords[far_b];
    if ra.abs_diff(rb) <= 1 && ca.abs_diff(cb) <= 1 && n > 6 {
        return None;
    }

    let mut path = Vec::new();
    let mut cur = Some(far_b);
    while let Some(u) = cur {
        path.push(coords[u]);
        cur = parent_map[u];
    }
    path.reverse();
    Some(path)
}

fn compute_tortuosity(
    skeleton: &[bool],
    w: usize,
    h: usize,
    min_arc_length_px: f64,
    min_chord_length_px: f64,
) -> (Option<f64>, Option<f64>, Vec<bool>) {
    let len = w * h;
    let cn = rutovitz_crossing_number(skeleton, w, h);
    let junction_mask: Vec<bool> = cn.into_iter().map(|v| v >= 3).collect();
    let j_u8: Vec<u8> = junction_mask
        .iter()
        .map(|&v| if v { 255 } else { 0 })
        .collect();
    let junction_zone = morph(&j_u8, w, h, Kernel::Rectangle(3), true);

    let segments_mask: Vec<bool> = skeleton
        .iter()
        .zip(&junction_zone)
        .map(|(&s, &jz)| s && jz == 0)
        .collect();

    let min_coord_count = (min_arc_length_px * 0.7) as usize;
    let mut visited = vec![false; len];
    let mut stack = Vec::new();
    let mut coords = Vec::new();
    let mut dms: Vec<f64> = Vec::new();
    let mut arcs: Vec<f64> = Vec::new();

    for start in 0..len {
        if !segments_mask[start] || visited[start] {
            continue;
        }
        visited[start] = true;
        stack.push(start);
        coords.clear();
        while let Some(idx) = stack.pop() {
            let x = idx % w;
            let y = idx / w;
            coords.push((y, x));
            let y_lo = y.saturating_sub(1);
            let y_hi = (y + 1).min(h - 1);
            let x_lo = x.saturating_sub(1);
            let x_hi = (x + 1).min(w - 1);
            for ny in y_lo..=y_hi {
                let row = ny * w;
                for nx in x_lo..=x_hi {
                    let nidx = row + nx;
                    if segments_mask[nidx] && !visited[nidx] {
                        visited[nidx] = true;
                        stack.push(nidx);
                    }
                }
            }
        }
        if coords.len() < min_coord_count {
            continue;
        }
        let Some(path) = trace_unbranched_path(&coords) else {
            continue;
        };
        if path.len() < 3 {
            continue;
        }
        let mut arc_len = 0.0f64;
        for win in path.windows(2) {
            let dr = win[1].0 as f64 - win[0].0 as f64;
            let dc = win[1].1 as f64 - win[0].1 as f64;
            arc_len += dr.hypot(dc);
        }
        let first = path[0];
        let last = path[path.len() - 1];
        let chord_len = (last.0 as f64 - first.0 as f64).hypot(last.1 as f64 - first.1 as f64);
        if arc_len < min_arc_length_px || chord_len < min_chord_length_px {
            continue;
        }
        let dm = arc_len / chord_len;
        if dm > 5.0 {
            continue;
        }
        arcs.push(round_digits(arc_len, 2));
        dms.push(round_digits(dm, 4));
    }

    if dms.is_empty() {
        return (None, None, junction_mask);
    }

    let arc_sum: f64 = arcs.iter().sum();
    let weighted_sum: f64 = dms.iter().zip(&arcs).map(|(d, a)| d * a).sum();
    let wmean = round_digits(weighted_sum / arc_sum, 4);

    dms.sort_by(|a, b| a.total_cmp(b));
    let mid = dms.len() / 2;
    let median = if dms.len() % 2 == 1 {
        dms[mid]
    } else {
        (dms[mid - 1] + dms[mid]) * 0.5
    };

    (Some(wmean), Some(round_digits(median, 4)), junction_mask)
}

fn compute_vessel_caliber_fov_pct_from_edt(
    edt: &[f32],
    skeleton: &[bool],
    junction_mask: &[bool],
    w: usize,
    h: usize,
    fov_diameter_px: f64,
) -> Option<f64> {
    let j_u8: Vec<u8> = junction_mask
        .iter()
        .map(|&v| if v { 255 } else { 0 })
        .collect();
    let junction_dilated = morph(&j_u8, w, h, Kernel::Rectangle(5), true);

    let mut sum = 0.0f64;
    let mut count = 0usize;
    for i in 0..(w * h) {
        if skeleton[i] && junction_dilated[i] == 0 {
            sum += 2.0 * f64::from(edt[i]);
            count += 1;
        }
    }
    if count < 10 {
        sum = 0.0;
        count = 0;
        for i in 0..(w * h) {
            if skeleton[i] {
                sum += 2.0 * f64::from(edt[i]);
                count += 1;
            }
        }
    }
    if count == 0 {
        return None;
    }
    let mean_px = sum / count as f64;
    Some(round_digits(
        (mean_px / fov_diameter_px.max(1.0)) * 100.0,
        4,
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;
    use std::time::Instant;

    fn repo_path(rel: &str) -> PathBuf {
        PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("../..")
            .join(rel)
    }

    fn rel_drift(actual: f64, expected: f64) -> f64 {
        ((actual - expected) / expected).abs()
    }

    #[test]
    fn vascular_parity_001_jpg() {
        let bytes = std::fs::read(repo_path("test_imgs/001.jpg")).expect("test_imgs/001.jpg");
        let img = crate::cv::decode_rgb(&bytes).expect("decode 001.jpg");
        let t0 = Instant::now();
        let res = analyze_vascular(&img, None);
        let elapsed_ms = t0.elapsed().as_secs_f64() * 1000.0;
        let b = &res.biomarkers;
        println!(
            "001.jpg ({:.2} ms): {}",
            elapsed_ms,
            serde_json::to_string(b).unwrap()
        );

        // Python baseline (compute_biomarkers.py, Frangi raw):
        // vad=0.19053, vld=0.04569, D0=1.3302, r2=0.9873, wmean=1.0850, med=1.0768, cal=0.9577
        assert!(!b.trained_vessel_model);
        assert_eq!(b.avr.status, "UNAVAILABLE");
        assert_eq!(b.excluded_lesion_px, 0);
        assert_eq!(res.overlay.dimensions(), img.dimensions());
        assert!(
            rel_drift(b.vad, 0.19053) < 0.01,
            "001.jpg VAD drift >= 1%: actual={} expected=0.19053",
            b.vad
        );
        let d0 = b.fractal_dimension_skeleton.expect("D0");
        assert!(
            rel_drift(d0, 1.3302) < 0.01,
            "001.jpg D0 drift >= 1%: actual={} expected=1.3302",
            d0
        );
        let wmean = b.tortuosity_wmean.expect("tortuosity_wmean");
        assert!(
            rel_drift(wmean, 1.0850) < 0.01,
            "001.jpg tortuosity_wmean drift >= 1%: actual={} expected=1.0850",
            wmean
        );
    }

    #[test]
    fn vascular_parity_moderate_retina() {
        let bytes = std::fs::read(repo_path("test_imgs/moderate_retina_1753_3.png"))
            .expect("test_imgs/moderate_retina_1753_3.png");
        let img = crate::cv::decode_rgb(&bytes).expect("decode moderate_retina");
        let t0 = Instant::now();
        let res = analyze_vascular(&img, None);
        let elapsed_ms = t0.elapsed().as_secs_f64() * 1000.0;
        let b = &res.biomarkers;
        println!(
            "moderate_retina ({:.2} ms): {}",
            elapsed_ms,
            serde_json::to_string(b).unwrap()
        );

        // Python baseline (compute_biomarkers.py, Frangi raw):
        // vad=0.20954, vld=0.04163, D0=1.3347, r2=0.9830, wmean=1.1060, med=1.0800, cal=0.8407
        assert!(!b.trained_vessel_model);
        assert_eq!(b.avr.status, "UNAVAILABLE");
        assert_eq!(b.excluded_lesion_px, 0);
        assert_eq!(res.overlay.dimensions(), img.dimensions());
        assert!(
            rel_drift(b.vad, 0.20954) < 0.01,
            "moderate_retina VAD drift >= 1%: actual={} expected=0.20954",
            b.vad
        );
        let d0 = b.fractal_dimension_skeleton.expect("D0");
        assert!(
            rel_drift(d0, 1.3347) < 0.01,
            "moderate_retina D0 drift >= 1%: actual={} expected=1.3347",
            d0
        );
        let wmean = b.tortuosity_wmean.expect("tortuosity_wmean");
        assert!(
            rel_drift(wmean, 1.1060) < 0.01,
            "moderate_retina tortuosity_wmean drift >= 1%: actual={} expected=1.1060",
            wmean
        );
    }

    #[test]
    fn dark_lesion_exclusion_subtracts_overlapping_vessel_pixels() {
        let bytes = std::fs::read(repo_path("test_imgs/001.jpg")).expect("test_imgs/001.jpg");
        let img = crate::cv::decode_rgb(&bytes).expect("decode 001.jpg");
        let baseline = analyze_vascular(&img, None);
        let (w, h) = (img.width() as usize, img.height() as usize);
        let mut lesion_mask = vec![false; w * h];
        // Mark a 100x100 central patch as dark lesions (MA/HE)
        for y in 200..300 {
            for x in 200..300 {
                lesion_mask[y * w + x] = true;
            }
        }
        let excluded = analyze_vascular(&img, Some(&lesion_mask));
        assert!(excluded.biomarkers.excluded_lesion_px > 0);
        assert!(excluded.biomarkers.vad < baseline.biomarkers.vad);
        assert!(!excluded.biomarkers.trained_vessel_model);
        assert_eq!(excluded.biomarkers.avr.status, "UNAVAILABLE");
    }

    #[test]
    fn large_image_standardizes_to_512_fov_and_preserves_overlay_dimensions() {
        let bytes = std::fs::read(repo_path("test_imgs/001.jpg")).expect("test_imgs/001.jpg");
        let small = crate::cv::decode_rgb(&bytes).expect("decode 001.jpg");
        let large = image::imageops::resize(
            &small,
            1024,
            1024,
            image::imageops::FilterType::Triangle,
        );
        let t0 = Instant::now();
        let res = analyze_vascular(&large, None);
        let elapsed_ms = t0.elapsed().as_secs_f64() * 1000.0;
        println!(
            "large 1024x1024 ({:.2} ms): vad={}",
            elapsed_ms, res.biomarkers.vad
        );
        assert_eq!(res.overlay.dimensions(), (1024, 1024));
        assert!(res.biomarkers.vad > 0.05);
    }
}
