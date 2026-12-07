pub mod avr;
mod fundus;
mod jpeg;
mod morphology;
mod resize;
mod usability;
mod vascular;
mod visualization;

use std::io::Cursor;

use image::{ImageReader, Rgb, RgbImage};

pub use avr::{
    AV_SIZE, AvAnalysis, AvrMeasurement, DISC_INPUT_SIZE, DiscGeometry, OpticDiscDetection,
};
pub(crate) use avr::analyze_av_and_avr;
pub use fundus::{PreparedFundus, prepare_original};
pub use resize::bilinear_f32;
pub use usability::assess_image_usability;
pub use vascular::{VascularAnalysis, VascularBiomarkers, analyze_vascular};
pub use visualization::{GradCamStats, gradcam_overlay, segment_vessels};

use morphology::{Kernel, connected_component, gray, morph};
use resize::{PillowFilter, resize_area, resize_cv_linear, resize_lanczos4, resize_pillow};

const MAX_PIXELS: u64 = 36_000_000;
const MEAN: [f32; 3] = [0.485, 0.456, 0.406];
const STD: [f32; 3] = [0.229, 0.224, 0.225];

pub fn decode_rgb(bytes: &[u8]) -> Result<RgbImage, String> {
    if let Some(image) = jpeg::decode_baseline(bytes) {
        return Ok(image);
    }
    let reader = || ImageReader::new(Cursor::new(bytes)).with_guessed_format();
    let (width, height) = reader()
        .map_err(|err| err.to_string())?
        .into_dimensions()
        .map_err(|err| err.to_string())?;
    if width == 0 || height == 0 || u64::from(width) * u64::from(height) > MAX_PIXELS {
        return Err("invalid image dimensions".into());
    }
    let image = reader()
        .map_err(|err| err.to_string())?
        .decode()
        .map_err(|err| err.to_string())?;
    Ok(image.into_rgb8())
}

fn nchw(image: &RgbImage, normalized: bool) -> Vec<f32> {
    let len = image.width() as usize * image.height() as usize;
    let mut tensor = vec![0.0; 3 * len];
    for (i, pixel) in image.pixels().enumerate() {
        for channel in 0..3 {
            let value = f32::from(pixel[channel]) / 255.0;
            tensor[channel * len + i] = if normalized {
                (value - MEAN[channel]) / STD[channel]
            } else {
                value
            };
        }
    }
    tensor
}

fn crop(image: &RgbImage, bounds: [u32; 4]) -> RgbImage {
    let [left, top, right, bottom] = bounds;
    image::imageops::crop_imm(image, left, top, right - left, bottom - top).to_image()
}

fn padded_square(image: &RgbImage, side: u32, color: Rgb<u8>, nearest_center: bool) -> RgbImage {
    let center = |dim| {
        let offset = side - dim;
        if nearest_center {
            (offset as f64 / 2.0).round_ties_even() as u32
        } else {
            offset / 2
        }
    };
    let mut canvas = RgbImage::from_pixel(side, side, color);
    image::imageops::replace(
        &mut canvas,
        image,
        i64::from(center(image.width())),
        i64::from(center(image.height())),
    );
    canvas
}

fn center_by_extent(counts: &[u32]) -> f64 {
    let max = counts.iter().copied().max().unwrap_or_default() as f64;
    let mut sum = 0;
    let mut count = 0;
    for (idx, value) in counts.iter().enumerate() {
        if f64::from(*value) > max * 0.95 {
            sum += idx;
            count += 1;
        }
    }
    if count > 0 {
        sum as f64 / count as f64
    } else {
        counts.len() as f64 / 2.0
    }
}

fn flood_exterior(image: &mut [u8], width: usize, height: usize, start: usize) {
    if image[start] == 0 {
        return;
    }
    image[start] = 0;
    let mut pending = vec![start];
    while let Some(at) = pending.pop() {
        let x = at % width;
        let y = at / width;
        let mut enqueue = |next: usize| {
            if image[next] != 0 {
                image[next] = 0;
                pending.push(next);
            }
        };
        if x > 0 {
            enqueue(at - 1);
        }
        if y > 0 {
            enqueue(at - width);
        }
        if x + 1 < width {
            enqueue(at + 1);
        }
        if y + 1 < height {
            enqueue(at + width);
        }
    }
}

pub fn eyeq_tensor(image: &RgbImage) -> Result<Vec<f32>, String> {
    eyeq_input(image).map(|(image, _)| nchw(&image, true))
}

pub fn eyeq_input(image: &RgbImage) -> Result<(RgbImage, [u32; 4]), String> {
    let (width, height) = image.dimensions();
    let w2 = (f64::from(width) * 0.5).round_ties_even() as usize;
    let h2 = (f64::from(height) * 0.5).round_ties_even() as usize;
    if w2 == 0 || h2 == 0 {
        return Err("EyeQ half-resolution image dimensions are empty".into());
    }
    let gray = gray(image);
    let mut small = resize::resize_gray_half(&gray, width as usize, height as usize, w2, h2);
    let low = small.iter().copied().min().unwrap_or_default();
    let high = small.iter().copied().max().unwrap_or_default();
    let scale = if high == low {
        0.0
    } else {
        255.0 / f32::from(high - low)
    };
    let shift = -f32::from(low) * scale;
    for value in &mut small {
        *value = f32::from(*value).mul_add(scale, shift).round_ties_even() as u8;
    }
    let threshold =
        (small.iter().map(|v| u64::from(*v)).sum::<u64>() as f64 / small.len() as f64 / 3.0 - 5.0)
            .max(0.0);
    let mut exterior: Vec<u8> = small
        .iter()
        .map(|value| u8::from(f64::from(*value) <= threshold))
        .collect();
    flood_exterior(&mut exterior, w2, h2, 0);
    flood_exterior(&mut exterior, w2, h2, small.len() - 1);
    for (pixel, hole) in small.iter_mut().zip(exterior) {
        *pixel = u8::from(f64::from(*pixel) > threshold) + hole;
    }
    let rectangular = Kernel::Rectangle(20);
    let eroded = morph(&small, w2, h2, rectangular, false);
    let mask = morph(&eroded, w2, h2, rectangular, true);
    let rows: Vec<u32> = mask
        .chunks_exact(w2)
        .map(|row| row.iter().map(|v| u32::from(*v)).sum())
        .collect();
    let mut cols = vec![0; w2];
    for row in mask.chunks_exact(w2) {
        for (total, value) in cols.iter_mut().zip(row) {
            *total += u32::from(*value);
        }
    }
    let center_y = center_by_extent(&rows);
    let center_x = center_by_extent(&cols);
    let fallback_radius = (w2.min(h2) / 2).max(1);
    let ellipse = Kernel::Ellipse((w2 / 400 * 2 + 1).max(3));
    let minimum = morph(&mask, w2, h2, ellipse, false);
    let maximum = morph(&mask, w2, h2, ellipse, true);
    let mut radii = vec![0; w2 + h2 + 1];
    for (idx, (lo, hi)) in minimum.into_iter().zip(maximum).enumerate() {
        if hi > lo {
            let dx = (idx % w2) as f64 - center_x;
            let dy = (idx / w2) as f64 - center_y;
            radii[dx.hypot(dy).ceil() as usize] += 1;
        }
    }
    let best = radii.iter().copied().max().unwrap_or_default() as f64;
    let radius = 2 * radii
        .iter()
        .rposition(|&n| (n as f64) > 0.995 * best)
        .unwrap_or(fallback_radius)
        .max(1);
    let cx = (center_x * 2.0) as i64;
    let cy = (center_y * 2.0) as i64;
    let left = cx
        .saturating_sub(radius as i64)
        .clamp(0, i64::from(width - 1)) as u32;
    let top = cy
        .saturating_sub(radius as i64)
        .clamp(0, i64::from(height - 1)) as u32;
    let right = (left + 2 * radius as u32).min(width);
    let bottom = (top + 2 * radius as u32).min(height);
    let bounds = [left, top, right, bottom];
    let mut cropped = crop(image, bounds);
    for (x, y, pixel) in cropped.enumerate_pixels_mut() {
        let dx = i64::from(x + left) - cx;
        let dy = i64::from(y + top) - cy;
        if dx * dx + dy * dy > (radius * radius) as i64 {
            *pixel = Rgb([0; 3]);
        }
    }
    let canvas = padded_square(
        &cropped,
        cropped.width().max(cropped.height()),
        Rgb([0; 3]),
        false,
    );
    let resized = resize_area(&canvas, 800, 800);
    Ok((
        resize_pillow(&resized, 256, 256, PillowFilter::Bilinear),
        bounds,
    ))
}

pub fn retinal_crop(image: &RgbImage) -> (RgbImage, [u32; 4]) {
    let (width, height) = image.dimensions();
    let mask: Vec<u8> = gray(image)
        .into_iter()
        .map(|pixel| u8::from(pixel > 10))
        .collect();
    let w = width as usize;
    let h = height as usize;
    let dilated = morph(&mask, w, h, Kernel::Rectangle(7), true);
    let closed = morph(&dilated, w, h, Kernel::Rectangle(7), false);
    let mut bounds = [0, 0, width, height];
    if let Some(component) = connected_component(closed, w, h)
        && component.area as f64 >= 0.15 * f64::from(width) * f64::from(height)
    {
        let [left, top, right, bottom] = component.bounds;
        let margin = (0.02 * f64::from((right - left).max(bottom - top))).round_ties_even() as u32;
        bounds = [
            left.saturating_sub(margin),
            top.saturating_sub(margin),
            (right + margin).min(width),
            (bottom + margin).min(height),
        ];
    }
    let region = crop(image, bounds);
    let side = region.width().max(region.height());
    let canvas = padded_square(&region, side, Rgb([0; 3]), false);
    let resized = if side > 512 {
        resize_area(&canvas, 512, 512)
    } else {
        resize_lanczos4(&canvas, 512, 512)
    };
    (resized, bounds)
}

pub fn eyepacs_tensor(image: &RgbImage) -> (Vec<f32>, [u32; 4]) {
    let (resized, bounds) = retinal_crop(image);
    let input = resize_pillow(&resized, 448, 448, PillowFilter::Bilinear);
    (nchw(&input, true), bounds)
}

pub fn segformer_tensor(image: &RgbImage) -> Vec<f32> {
    nchw(&resize_pillow(image, 640, 640, PillowFilter::Lanczos), true)
}

pub fn retfound_tensor(image: &RgbImage) -> Vec<f32> {
    let (width, height) = image.dimensions();
    let longest = f64::from(width.max(height));
    let width = (224.0 * f64::from(width) / longest)
        .round_ties_even()
        .max(1.0) as u32;
    let height = (224.0 * f64::from(height) / longest)
        .round_ties_even()
        .max(1.0) as u32;
    let resized = resize_pillow(image, width, height, PillowFilter::Bicubic);
    nchw(&padded_square(&resized, 224, Rgb([0; 3]), true), true)
}

pub struct YoloInput {
    pub tensor: Vec<f32>,
    pub width: u32,
    pub height: u32,
    pub gain: f32,
    pub left: u32,
    pub top: u32,
}

pub fn yolo_input(image: &RgbImage) -> YoloInput {
    let gain = 1024.0 / f64::from(image.width().max(image.height()));
    let resized_w = (f64::from(image.width()) * gain).round_ties_even().max(1.0) as u32;
    let resized_h = (f64::from(image.height()) * gain)
        .round_ties_even()
        .max(1.0) as u32;
    let width_pad = (1024 - resized_w) % 32;
    let height_pad = (1024 - resized_h) % 32;
    let left = width_pad / 2;
    let top = height_pad / 2;
    let width = resized_w + width_pad;
    let height = resized_h + height_pad;
    let resized = resize_cv_linear(image, resized_w, resized_h);
    let mut canvas = RgbImage::from_pixel(width, height, Rgb([114; 3]));
    image::imageops::replace(&mut canvas, &resized, left.into(), top.into());
    YoloInput {
        tensor: nchw(&canvas, false),
        width,
        height,
        gain: gain as f32,
        left,
        top,
    }
}
