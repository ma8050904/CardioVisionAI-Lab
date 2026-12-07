use image::{Rgb, RgbImage};
use serde::Serialize;

use super::resize::bilinear_f32;
use super::vascular::analyze_vascular;

pub fn segment_vessels(image: &RgbImage, dark_lesion_mask: Option<&[bool]>) -> RgbImage {
    analyze_vascular(image, dark_lesion_mask).overlay
}

#[derive(Debug, Serialize)]
pub struct GradCamStats {
    pub raw_cam_max: f32,
    pub cam_min: f32,
    pub cam_max: f32,
    pub cam_mean: f32,
    pub cam_argmax_xy: [u32; 2],
}

pub fn gradcam_overlay(
    image: &RgbImage,
    bbox: [u32; 4],
    cam: &[f32],
    cam_width: u32,
    cam_height: u32,
) -> (RgbImage, GradCamStats) {
    let [left, top, right, bottom] = bbox;
    let ch = bottom.saturating_sub(top) as usize;
    let cw = right.saturating_sub(left) as usize;
    let side = cw.max(ch);
    let oy = (side - ch) / 2;
    let ox = (side - cw) / 2;
    let resized = bilinear_f32(cam, cam_width as usize, cam_height as usize, side, side);
    let value_at = |x: u32, y: u32| -> f32 {
        if (left..right).contains(&x) && (top..bottom).contains(&y) {
            let idx = ((y - top) as usize + oy) * side + (x - left) as usize + ox;
            resized.get(idx).copied().unwrap_or_default()
        } else {
            0.0
        }
    };
    let mut raw_cam_max = f32::NEG_INFINITY;
    let mut raw_cam_min = f32::INFINITY;
    let mut cam_argmax_xy = [0, 0];
    for (x, y, _) in image.enumerate_pixels() {
        let value = value_at(x, y);
        if value > raw_cam_max {
            raw_cam_max = value;
            cam_argmax_xy = [x, y];
        }
        raw_cam_min = raw_cam_min.min(value);
    }
    let scale = if raw_cam_max > 0.0 { raw_cam_max } else { 1.0 };
    let mut sum = 0.0f64;
    let overlay = RgbImage::from_fn(image.width(), image.height(), |x, y| {
        let value = value_at(x, y) / scale;
        sum += f64::from(value);
        let heatmap = jet((value * 255.0) as u8);
        let pixel = image.get_pixel(x, y);
        Rgb(std::array::from_fn(|c| {
            (f32::from(pixel[c]) * 0.65 + f32::from(heatmap[c]) * 0.35).round_ties_even() as u8
        }))
    });
    let cam_mean = (sum / (u64::from(image.width()) * u64::from(image.height())) as f64) as f32;
    let stats = GradCamStats {
        raw_cam_max,
        cam_min: raw_cam_min / scale,
        cam_max: raw_cam_max / scale,
        cam_mean,
        cam_argmax_xy,
    };
    (overlay, stats)
}

fn jet(index: u8) -> [u8; 3] {
    let v = i32::from(index);
    let channel = |mid: i32| (383 - (4 * v - mid).abs()).clamp(0, 255) as u8;
    [channel(765), channel(510), channel(255)]
}
