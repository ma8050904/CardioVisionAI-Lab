use std::io::Cursor;

use image::codecs::jpeg::{JpegDecoder, JpegEncoder};
use image::metadata::Orientation;
use image::{DynamicImage, ImageDecoder, ImageFormat};
use serde_json::{Value, json};

use super::morphology::{Kernel, connected_component, gray, laplacian, morph};
use super::resize::{PillowFilter, resize_pillow};
use super::{MAX_PIXELS, crop};

pub struct PreparedFundus {
    pub jpeg: Vec<u8>,
    pub roi_box: [u32; 4],
    pub quality: Value,
}

const MAX_BYTES: usize = 15 * 1024 * 1024;

pub fn round(value: f64, decimal_places: i32) -> f64 {
    let scale = 10.0f64.powi(decimal_places);
    (value * scale).round_ties_even() / scale
}

pub fn prepare_original(bytes: &[u8]) -> Result<PreparedFundus, &'static str> {
    if bytes.is_empty() || bytes.len() > MAX_BYTES {
        return Err("original-size");
    }
    match image::guess_format(bytes) {
        Ok(ImageFormat::Jpeg) => {}
        Ok(_) => return Err("original-format-or-dimensions"),
        Err(_) => return Err("unreadable-jpeg"),
    }
    let mut decoder = JpegDecoder::new(Cursor::new(bytes)).map_err(|_| "unreadable-jpeg")?;
    let (raw_width, raw_height) = decoder.dimensions();
    if u64::from(raw_width) * u64::from(raw_height) > MAX_PIXELS {
        return Err("original-format-or-dimensions");
    }
    let was_rgb = super::jpeg::frame_component_count(bytes) == Some(3);
    let orientation = decoder.orientation().map_err(|_| "unreadable-jpeg")?;
    let mut original = match super::jpeg::decode_baseline(bytes) {
        Some(image) => DynamicImage::ImageRgb8(image),
        None => DynamicImage::from_decoder(decoder).map_err(|_| "unreadable-jpeg")?,
    };
    original.apply_orientation(orientation);
    let original = original.into_rgb8();
    let (width, height) = original.dimensions();
    if width.min(height) < 256 {
        return Err("resolution-too-low");
    }
    let scale = (1024.0 / f64::from(width.max(height))).min(1.0);
    let sw = (f64::from(width) * scale).round_ties_even() as usize;
    let sh = (f64::from(height) * scale).round_ties_even() as usize;
    let sample = resize_pillow(&original, sw as u32, sh as u32, PillowFilter::Bilinear);
    let saturation_scale: [u32; 256] = std::array::from_fn(|value| {
        if value == 0 {
            0
        } else {
            ((255u32 << 12) as f64 / value as f64).round_ties_even() as u32
        }
    });
    let candidate: Vec<u8> = sample
        .pixels()
        .map(|rgb| {
            let high = u32::from(rgb.0.into_iter().max().unwrap_or_default());
            let low = u32::from(rgb.0.into_iter().min().unwrap_or_default());
            let saturation = ((high - low) * saturation_scale[high as usize] + (1 << 11)) >> 12;
            let [red, green, blue] = rgb.0.map(f32::from);
            u8::from(
                high > 30
                    && high < 252
                    && saturation > 25
                    && red > green * 0.78
                    && red > blue * 1.12,
            )
        })
        .collect();
    let kernel = Kernel::Ellipse(7);
    let dilated = morph(&candidate, sw, sh, kernel, true);
    let closed = morph(&dilated, sw, sh, kernel, false);
    let eroded = morph(&closed, sw, sh, kernel, false);
    let opened = morph(&eroded, sw, sh, kernel, true);
    let component = connected_component(opened, sw, sh).ok_or("fundus-field-not-found")?;
    let [x, y, x1, y1] = component.bounds;
    let bw = f64::from(x1 - x);
    let bh = f64::from(y1 - y);
    let area_fraction = component.area as f64 / (sw * sh) as f64;
    let fill_fraction = component.area as f64 / (bw * bh);
    let [cx, cy] = component.center;
    if !(0.08..=0.83).contains(&area_fraction)
        || fill_fraction < 0.48
        || !(0.55..=1.82).contains(&(bw / bh))
        || (cx / sw as f64 - 0.5).abs() > 0.24
        || (cy / sh as f64 - 0.5).abs() > 0.28
    {
        return Err("fundus-field-ambiguous");
    }

    let grayscale = gray(&sample);
    let (rx, ry) = ((bw * 0.40).max(1.0), (bh * 0.40).max(1.0));
    let (mut count, mut clipped, mut glare, mut sum) = (0, 0, 0, 0);
    let (mut lap_sum, mut lap_square) = (0.0, 0.0);
    for (x, y, rgb) in sample.enumerate_pixels() {
        let (fx, fy) = ((f64::from(x) - cx) / rx, (f64::from(y) - cy) / ry);
        if fx * fx + fy * fy >= 1.0 {
            continue;
        }
        let (x, y) = (x as usize, y as usize);
        let gray = grayscale[y * sw + x];
        count += 1;
        sum += u64::from(gray);
        clipped += usize::from(gray > 245 || gray < 9);
        glare += usize::from(rgb.0.iter().all(|&value| value > 235));
        let lap = laplacian(&grayscale, sw, sh, x, y, true);
        lap_sum += lap;
        lap_square += lap * lap;
    }
    if count < 200 {
        return Err("fundus-field-small");
    }
    let count = count as f64;
    let brightness = sum as f64 / count;
    let clipped = clipped as f64 / count;
    let glare = glare as f64 / count;
    let sharpness = lap_square / count - (lap_sum / count).powi(2);
    if !(36.0..=224.0).contains(&brightness) || clipped >= 0.22 || glare >= 0.12 || sharpness < 35.0
    {
        return Err("fundus-quality-low");
    }

    let margin = (bw.max(bh) * 0.025).round_ties_even();
    let left = ((f64::from(x) - margin) / scale).max(0.0) as u32;
    let top = ((f64::from(y) - margin) / scale).max(0.0) as u32;
    let right = (((f64::from(x1) + margin) / scale).ceil() as u32).min(width);
    let bottom = (((f64::from(y1) + margin) / scale).ceil() as u32).min(height);
    let roi_box = [left, top, right, bottom];
    if (right - left).min(bottom - top) < 224 {
        return Err("roi-resolution-too-low");
    }
    let jpeg = if roi_box == [0, 0, width, height]
        && orientation == Orientation::NoTransforms
        && was_rgb
    {
        bytes.to_vec()
    } else {
        let mut jpeg = Vec::new();
        JpegEncoder::new_with_quality(&mut jpeg, 95)
            .encode_image(&crop(&original, roi_box))
            .map_err(|_| "unreadable-jpeg")?;
        jpeg
    };
    let quality = json!({
        "profile": "fundus-original-v1",
        "field_fraction": round(area_fraction, 4),
        "field_fill": round(fill_fraction, 4),
        "brightness": round(brightness, 2),
        "clipped_fraction": round(clipped, 4),
        "glare_fraction": round(glare, 4),
        "laplacian_variance": round(sharpness, 2),
        "orientation_normalized": true,
        "upscaled": false,
    });
    Ok(PreparedFundus {
        jpeg,
        roi_box,
        quality,
    })
}
