use image::RgbImage;
use serde_json::{Value, json};

use super::fundus::round;
use super::morphology::{Kernel, clahe, gray, laplacian, morph, reflect101};
use super::resize::{area_gray, resize_area};
use super::retinal_crop;

const SIDE: usize = 128;

fn gaussian_7(src: &[f32]) -> Vec<f32> {
    // The zero-sigma OpenCV 7x7 Gaussian is separable with this 1/64 kernel.
    const WEIGHTS: [f32; 4] = [18.0 / 64.0, 14.0 / 64.0, 7.0 / 64.0, 2.0 / 64.0];
    let offsets: Vec<_> = (0..SIDE)
        .map(|x| {
            std::array::from_fn::<_, 3, _>(|i| {
                let delta = i as isize + 1;
                (
                    reflect101(x as isize - delta, SIDE),
                    reflect101(x as isize + delta, SIDE),
                )
            })
        })
        .collect();
    let mut temp = vec![0.0; src.len()];
    let mut smooth = vec![0.0; src.len()];
    for y in 0..SIDE {
        for (x, offsets) in offsets.iter().enumerate() {
            let row = y * SIDE;
            let mut sum = src[row + x] * WEIGHTS[0];
            for ((lo, hi), weight) in offsets.iter().zip(&WEIGHTS[1..]) {
                sum += (src[row + lo] + src[row + hi]) * weight;
            }
            temp[row + x] = sum;
        }
    }
    for (y, offsets) in offsets.into_iter().enumerate() {
        for x in 0..SIDE {
            let idx = y * SIDE + x;
            let mut sum = temp[idx] * WEIGHTS[0];
            for ((lo, hi), weight) in offsets.iter().zip(&WEIGHTS[1..]) {
                sum += (temp[lo * SIDE + x] + temp[hi * SIDE + x]) * weight;
            }
            smooth[idx] = sum;
        }
    }
    smooth
}

fn mean_patch(gray: &[u8], width: usize, x: usize, y: usize, w: usize, h: usize) -> f64 {
    let mut total = 0;
    for row in y..y + h {
        total += gray[row * width + x..row * width + x + w]
            .iter()
            .copied()
            .map(u64::from)
            .sum::<u64>();
    }
    total as f64 / (w * h) as f64
}

fn percentile(hist: &[u64; 256], n: u64, fraction: f64) -> f64 {
    let target = (n - 1) as f64 * fraction;
    let search = |k| {
        let mut total = 0u64;
        let mut result = 0;
        for (value, count) in hist.iter().enumerate() {
            total += count;
            if total > k {
                result = value;
                break;
            }
        }
        result as f64
    };
    let a = search(target.floor() as u64);
    let b = search(target.ceil() as u64);
    a + (b - a) * target.fract()
}

fn std_float(values: &[f32]) -> f32 {
    let mean = values.iter().copied().map(f64::from).sum::<f64>() / values.len() as f64;
    (values
        .iter()
        .copied()
        .map(|v| (f64::from(v) - mean).powi(2))
        .sum::<f64>()
        / values.len() as f64)
        .sqrt() as f32
}

fn grad_energy(smooth: &[f32]) -> f64 {
    let mut energy = 0.0;
    for y in 0..SIDE {
        let rows = [
            reflect101(y as isize - 1, SIDE),
            y,
            reflect101(y as isize + 1, SIDE),
        ]
        .map(|y| y * SIDE);
        for x in 0..SIDE {
            let cols = [
                reflect101(x as isize - 1, SIDE),
                x,
                reflect101(x as isize + 1, SIDE),
            ];
            let p = |r, c| smooth[rows[r] + cols[c]];
            let gx = (p(0, 2) - p(0, 0)) + 2.0 * (p(1, 2) - p(1, 0)) + (p(2, 2) - p(2, 0));
            let gy = (p(2, 0) + 2.0 * p(2, 1) + p(2, 2)) - (p(0, 0) + 2.0 * p(0, 1) + p(0, 2));
            energy += f64::from(f32::hypot(gx, gy));
        }
    }
    energy / (SIDE * SIDE) as f64
}

fn reject(reason: &str, metrics: Value) -> Value {
    let mut result = json!({
        "is_interpretable": false,
        "gradability_tier": "Truly Ungradable",
        "reason": reason
    });
    if let (Some(record), Some(metrics)) = (result.as_object_mut(), metrics.as_object()) {
        record.extend(metrics.clone());
    }
    result
}

pub fn assess_image_usability(image: &RgbImage) -> Value {
    let (width, height) = image.dimensions();
    if width.min(height) < 64 || f64::from(width.max(height)) / f64::from(width.min(height)) > 4.0 {
        return reject(
            "dimensions_or_aspect_invalid",
            json!({"width": width, "height": height}),
        );
    }
    let (width, height) = (width as usize, height as usize);
    let gray_pixels = gray(image);
    let mut hist = [0u64; 256];
    let mut brightness = 0;
    let mut brightness_square = 0;
    let mut rgb_totals = [0u64; 3];
    let mut fg = 0;
    for (value, rgb) in gray_pixels.iter().copied().zip(image.pixels()) {
        if value > 8 {
            fg += 1;
            hist[value as usize] += 1;
            brightness += u64::from(value);
            brightness_square += u64::from(value).pow(2);
            for (total, c) in rgb_totals.iter_mut().zip(rgb.0) {
                *total += u64::from(c);
            }
        }
    }
    let fg_fraction = fg as f64 / (width * height) as f64;
    if fg_fraction < 0.10 {
        return reject(
            "insufficient_foreground_dark_frame",
            json!({"fg_fraction": round(fg_fraction, 4)}),
        );
    }
    let mean_brightness = brightness as f64 / fg as f64;
    let std_brightness = (brightness_square as f64 / fg as f64 - mean_brightness.powi(2)).sqrt();
    let dynamic_range = percentile(&hist, fg, 0.99) - percentile(&hist, fg, 0.01);
    let clipped_high = hist[249..].iter().sum::<u64>() as f64 / fg as f64;
    if mean_brightness < 8.0 || clipped_high > 0.85 {
        return reject(
            "extreme_exposure_uninterpretable",
            json!({
                "mean_brightness": round(mean_brightness, 2),
                "clipped_high": round(clipped_high, 4)
            }),
        );
    }
    if std_brightness < 4.0 || dynamic_range < 15.0 {
        return reject(
            "uniform_or_flat_field_no_anatomy",
            json!({
                "std_brightness": round(std_brightness, 2),
                "dynamic_range_p99_p1": round(dynamic_range, 2)
            }),
        );
    }
    let rgb_means = rgb_totals.map(|v| v as f64 / fg as f64);
    let [r_fg, g_fg, b_fg] = rgb_means;
    let pad_h = (height / 10).max(4);
    let pad_w = (width / 10).max(4);
    let corner_positions = [
        (0, 0),
        (width - pad_w, 0),
        (0, height - pad_h),
        (width - pad_w, height - pad_h),
    ];
    let corner_mean = corner_positions
        .iter()
        .map(|&(x, y)| mean_patch(&gray_pixels, width, x, y, pad_w, pad_h))
        .sum::<f64>()
        / 4.0;
    let center_mean = mean_patch(
        &gray_pixels,
        width,
        width / 4,
        height / 4,
        3 * width / 4 - width / 4,
        3 * height / 4 - height / 4,
    );
    let aperture = corner_mean < 30.0
        && center_mean > corner_mean + 10.0
        && (0.15..=0.96).contains(&fg_fraction);
    let chromatic_fundus = r_fg > b_fg * 1.03 && r_fg >= g_fg * 0.70 && r_fg >= 10.0;
    if !(chromatic_fundus || aperture) {
        return reject(
            "non_retinal_chromatic_or_aperture_distribution",
            json!({
                "rgb_means": rgb_means.map(|c| round(c, 2)),
                "corner_mean": round(corner_mean, 2),
                "center_mean": round(center_mean, 2)
            }),
        );
    }

    let small = area_gray(&gray_pixels, width, height, SIDE, SIDE);
    let smooth = gaussian_7(&small);
    let coherence_ratio = f64::from(std_float(&smooth) / (std_float(&small) + 1e-5));
    let grad_energy = grad_energy(&smooth);
    if coherence_ratio < 0.45 || grad_energy < 1.0 {
        return reject(
            "incoherent_noise_or_featureless_field",
            json!({
                "coherence_ratio": round(coherence_ratio, 4),
                "grad_energy": round(grad_energy, 4)
            }),
        );
    }

    let (crop, _) = retinal_crop(image);
    let crop = resize_area(&crop, 256, 256);
    let gray_crop = gray(&crop);
    let green_crop: Vec<u8> = crop.pixels().map(|pixel| pixel[1]).collect();
    let mask: Vec<u8> = gray_crop.iter().map(|&p| u8::from(p > 8)).collect();
    let foreground_count = mask.iter().filter(|&v| *v != 0).count();
    let crop_mean_b = if foreground_count > 0 {
        gray_crop
            .iter()
            .zip(&mask)
            .map(|(&b, &mask)| u64::from(b) * u64::from(mask))
            .sum::<u64>() as f64
            / foreground_count as f64
    } else {
        mean_brightness
    };
    let mut interior = morph(&mask, 256, 256, Kernel::Ellipse(25), false);
    if interior.iter().filter(|&&v| v != 0).count() < 200 {
        interior = mask;
    }
    let enhanced = clahe(&green_crop, 256, 256);
    let kernel = Kernel::Ellipse(11);
    let dilated = morph(&enhanced, 256, 256, kernel, true);
    let closed = morph(&dilated, 256, 256, kernel, false);
    let (mut count, mut vessel_pixels, mut lap_sum, mut lap_square) = (0, 0, 0.0, 0.0);
    for (i, &in_field) in interior.iter().enumerate() {
        if in_field != 0 {
            count += 1;
            vessel_pixels += usize::from(closed[i].saturating_sub(enhanced[i]) > 12);
            let lap = laplacian(&gray_crop, 256, 256, i % 256, i / 256, false);
            lap_sum += lap;
            lap_square += lap * lap;
        }
    }
    let divisor = count.max(1) as f64;
    let vessel_density = vessel_pixels as f64 / divisor;
    let lap_var = lap_square / divisor - (lap_sum / divisor).powi(2);

    if (vessel_density < 0.015 && lap_var < 5.5)
        || (crop_mean_b < 35.0 && vessel_density < 0.035 && lap_var < 10.5)
    {
        return reject(
            "ungradable_media_opacity_or_severe_blur",
            json!({
                "fg_fraction": round(fg_fraction, 4),
                "mean_brightness": round(crop_mean_b, 2),
                "std_brightness": round(std_brightness, 2),
                "vessel_density": round(vessel_density, 4),
                "lap_var": round(lap_var, 2)
            }),
        );
    }

    let (tier, reason) = if vessel_density < 0.075 || lap_var < 11.0 || crop_mean_b < 45.0 {
        (
            "Partially Interpretable",
            "partially_interpretable_retinal_field",
        )
    } else {
        ("Interpretable", "interpretable_retinal_field")
    };
    json!({
        "is_interpretable": true,
        "gradability_tier": tier,
        "reason": reason,
        "fg_fraction": round(fg_fraction, 4),
        "mean_brightness": round(mean_brightness, 2),
        "std_brightness": round(std_brightness, 2),
        "dynamic_range_p99_p1": round(dynamic_range, 2),
        "rgb_means": rgb_means.map(|c| round(c, 2)),
        "coherence_ratio": round(coherence_ratio, 4),
        "grad_energy": round(grad_energy, 4),
        "vessel_density": round(vessel_density, 4),
        "lap_var": round(lap_var, 2),
    })
}
