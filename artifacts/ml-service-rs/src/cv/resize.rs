use std::f64::consts::PI;

use fast_image_resize::{ResizeAlg, ResizeOptions, Resizer};
use image::{Rgb, RgbImage};

#[derive(Clone, Copy)]
pub enum PillowFilter {
    Bilinear,
    Bicubic,
    Lanczos,
}

impl PillowFilter {
    fn radius(self) -> f64 {
        match self {
            Self::Bilinear => 1.0,
            Self::Bicubic => 2.0,
            Self::Lanczos => 3.0,
        }
    }

    fn weight(self, x: f64) -> f64 {
        let x = x.abs();
        if x >= self.radius() {
            return 0.0;
        }
        match self {
            Self::Bilinear => 1.0 - x,
            Self::Bicubic if x < 1.0 => (1.5 * x - 2.5) * x * x + 1.0,
            Self::Bicubic => -0.5 * (((x - 5.0) * x + 8.0) * x - 4.0),
            Self::Lanczos => sinc(x) * sinc(x / 3.0),
        }
    }
}

const PILLOW_BITS: u32 = 22;
const PILLOW_ROUND: i32 = 1 << (PILLOW_BITS - 1);

fn pillow_coefficients(
    source: usize,
    target: usize,
    filter: PillowFilter,
) -> Vec<(usize, Vec<i32>)> {
    let scale = source as f64 / target as f64;
    let filter_scale = scale.max(1.0);
    let inverse = 1.0 / filter_scale;
    let radius = filter.radius() * filter_scale;
    (0..target)
        .map(|pixel| {
            let center = (pixel as f64 + 0.5) * scale;
            let left = (center - radius + 0.5) as usize;
            let right = ((center + radius + 0.5) as usize).min(source);
            let weights: Vec<f64> = (left..right)
                .map(|index| filter.weight((index as f64 - center + 0.5) * inverse))
                .collect();
            let sum = weights.iter().sum::<f64>();
            let weights = weights
                .into_iter()
                .map(|weight| (weight / sum * f64::from(1 << PILLOW_BITS)).round() as i32)
                .collect();
            (left, weights)
        })
        .collect()
}

pub fn resize_pillow(src: &RgbImage, width: u32, height: u32, filter: PillowFilter) -> RgbImage {
    let (sw, sh) = src.dimensions();
    // Pillow rounds the horizontal pass to 8 bits before applying the vertical pass.
    // This order and coefficient precision affect model inputs by up to one pixel value.
    let horizontal;
    let src = if sw != width {
        let x_axis = pillow_coefficients(sw as usize, width as usize, filter);
        let mut intermediate = RgbImage::new(width, sh);
        for (output, input) in intermediate
            .as_mut()
            .chunks_exact_mut(width as usize * 3)
            .zip(src.as_raw().chunks_exact(sw as usize * 3))
        {
            for ((start, kernel), output) in x_axis.iter().zip(output.chunks_exact_mut(3)) {
                let mut sum = [PILLOW_ROUND; 3];
                for (&weight, sample) in kernel.iter().zip(input[start * 3..].chunks_exact(3)) {
                    for (sum, &value) in sum.iter_mut().zip(sample) {
                        *sum += i32::from(value) * weight;
                    }
                }
                for (out, value) in output.iter_mut().zip(sum) {
                    *out = (value >> PILLOW_BITS).clamp(0, 255) as u8;
                }
            }
        }
        if sh == height {
            return intermediate;
        }
        horizontal = intermediate;
        &horizontal
    } else {
        src
    };
    if sh == height {
        return src.clone();
    }

    let y_axis = pillow_coefficients(sh as usize, height as usize, filter);
    let mut out = RgbImage::new(width, height);
    let stride = width as usize * 3;
    let mut sums = vec![PILLOW_ROUND; stride];
    for ((start, kernel), output) in y_axis.iter().zip(out.as_mut().chunks_exact_mut(stride)) {
        sums.fill(PILLOW_ROUND);
        for (&weight, input) in kernel
            .iter()
            .zip(src.as_raw()[start * stride..].chunks_exact(stride))
        {
            for (sum, &value) in sums.iter_mut().zip(input) {
                *sum += i32::from(value) * weight;
            }
        }
        for (out, &value) in output.iter_mut().zip(&sums) {
            *out = (value >> PILLOW_BITS).clamp(0, 255) as u8;
        }
    }
    out
}

// OpenCV uses 11 fractional bits for 8-bit linear and Lanczos4 resampling.
const CV_COEFFICIENT_SCALE: f32 = 2048.0;

fn linear_indices(
    old: usize,
    new: usize,
    area: bool,
    clamp_fraction: bool,
) -> Vec<([usize; 2], [f32; 2])> {
    let inv_scale = new as f64 / old as f64;
    let scale = 1.0 / inv_scale;
    (0..new)
        .map(|i| {
            let (start, mut weight) = if area {
                let start = (i as f64 * scale).floor() as isize;
                let delta = ((i + 1) as f64 - (start + 1) as f64 * inv_scale) as f32;
                (start, delta.max(0.0).fract())
            } else {
                let at = ((i as f64 + 0.5) * scale - 0.5) as f32;
                let start = at.floor();
                (start as isize, at - start)
            };
            let limit = old as isize - 1;
            if clamp_fraction && (start < 0 || start >= limit) {
                weight = 0.0;
            }
            (
                [
                    start.clamp(0, limit) as usize,
                    (start + 1).clamp(0, limit) as usize,
                ],
                [1.0 - weight, weight],
            )
        })
        .collect()
}

fn scale_linear(src: &RgbImage, width: u32, height: u32, area: bool) -> RgbImage {
    let x = linear_indices(src.width() as usize, width as usize, area, true);
    let y = linear_indices(src.height() as usize, height as usize, area, false);
    let to_fixed =
        |weights: [f32; 2]| weights.map(|w| (w * CV_COEFFICIENT_SCALE).round_ties_even() as i32);
    let x: Vec<_> = x.into_iter().map(|(idx, w)| (idx, to_fixed(w))).collect();
    let y: Vec<_> = y.into_iter().map(|(idx, w)| (idx, to_fixed(w))).collect();
    RgbImage::from_fn(width, height, |col, row| {
        let ([x0, x1], [a0, a1]) = x[col as usize];
        let ([y0, y1], [b0, b1]) = y[row as usize];
        let p00 = src.get_pixel(x0 as u32, y0 as u32);
        let p01 = src.get_pixel(x1 as u32, y0 as u32);
        let p10 = src.get_pixel(x0 as u32, y1 as u32);
        let p11 = src.get_pixel(x1 as u32, y1 as u32);
        Rgb(std::array::from_fn(|c| {
            let top = (i32::from(p00[c]) * a0 + i32::from(p01[c]) * a1) >> 4;
            let bottom = (i32::from(p10[c]) * a0 + i32::from(p11[c]) * a1) >> 4;
            (((top * b0 >> 16) + (bottom * b1 >> 16) + 2) >> 2) as u8
        }))
    })
}

pub fn resize_cv_linear(src: &RgbImage, width: u32, height: u32) -> RgbImage {
    if src.dimensions() == (width, height) {
        return src.clone();
    }
    if src.width() == 2 * width && src.height() == 2 * height {
        return resize_area(src, width, height);
    }
    scale_linear(src, width, height, false)
}

fn area_indices(old: usize, new: usize) -> Vec<Vec<(usize, f32)>> {
    let scale = 1.0 / (new as f64 / old as f64);
    (0..new)
        .map(|index| {
            let left = index as f64 * scale;
            let right = left + scale;
            let covered = scale.min(old as f64 - left);
            let mut row = Vec::with_capacity(scale.ceil() as usize + 1);
            for input in left.floor() as usize..(right.ceil() as usize).min(old) {
                let overlap = right.min((input + 1) as f64) - left.max(input as f64);
                if overlap > 1e-3 {
                    row.push((input, (overlap / covered) as f32));
                }
            }
            row
        })
        .collect()
}

fn area_shrink<const C: usize>(
    bytes: &[u8],
    old_width: usize,
    old_height: usize,
    width: usize,
    height: usize,
) -> Vec<f32> {
    let x = area_indices(old_width, width);
    let y = area_indices(old_height, height);
    let mut tmp = vec![0.0; width * old_height * C];
    for row in 0..old_height {
        for (col, input) in x.iter().enumerate() {
            for &(idx, weight) in input {
                for c in 0..C {
                    tmp[(row * width + col) * C + c] +=
                        f32::from(bytes[(row * old_width + idx) * C + c]) * weight;
                }
            }
        }
    }
    let mut out = vec![0.0; width * height * C];
    for (row, input) in y.iter().enumerate() {
        for &(idx, weight) in input {
            for (v, t) in out[row * width * C..(row + 1) * width * C]
                .iter_mut()
                .zip(&tmp[idx * width * C..(idx + 1) * width * C])
            {
                *v += *t * weight;
            }
        }
    }
    out
}

pub fn area_gray(src: &[u8], sw: usize, sh: usize, width: usize, height: usize) -> Vec<f32> {
    if sw >= width && sh >= height {
        return area_shrink::<1>(src, sw, sh, width, height);
    }
    let x = linear_indices(sw, width, true, true);
    let y = linear_indices(sh, height, true, false);
    let mut out = Vec::with_capacity(width * height);
    for ([y0, y1], [b0, b1]) in y {
        for &([x0, x1], [a0, a1]) in &x {
            let top = f32::from(src[y0 * sw + x0]) * a0 + f32::from(src[y0 * sw + x1]) * a1;
            let bottom = f32::from(src[y1 * sw + x0]) * a0 + f32::from(src[y1 * sw + x1]) * a1;
            out.push(top * b0 + bottom * b1);
        }
    }
    out
}

pub fn resize_area(src: &RgbImage, width: u32, height: u32) -> RgbImage {
    let (sw, sh) = src.dimensions();
    if (sw, sh) == (width, height) {
        return src.clone();
    }
    if sw < width || sh < height {
        if width.is_multiple_of(sw) && height.is_multiple_of(sh) {
            let mut resized = RgbImage::new(width, height);
            let options = ResizeOptions::new().resize_alg(ResizeAlg::Nearest);
            if Resizer::new().resize(src, &mut resized, &options).is_ok() {
                return resized;
            }
        }
        return scale_linear(src, width, height, true);
    }
    if sw == 2 * width && sh == 2 * height {
        return RgbImage::from_fn(width, height, |x, y| {
            let (x, y) = (2 * x, 2 * y);
            let pixels = [
                src.get_pixel(x, y),
                src.get_pixel(x + 1, y),
                src.get_pixel(x, y + 1),
                src.get_pixel(x + 1, y + 1),
            ];
            Rgb(std::array::from_fn(|c| {
                ((pixels.iter().map(|p| u32::from(p[c])).sum::<u32>() + 2) / 4) as u8
            }))
        });
    }
    let out = area_shrink::<3>(
        src.as_raw(),
        sw as usize,
        sh as usize,
        width as usize,
        height as usize,
    );
    let mut result = RgbImage::new(width, height);
    for (dst, value) in result.as_mut().iter_mut().zip(out) {
        *dst = value.round_ties_even() as u8;
    }
    result
}

fn sinc(z: f64) -> f64 {
    if z.abs() < f64::EPSILON {
        1.0
    } else {
        (PI * z).sin() / (PI * z)
    }
}

fn lanczos4_indices(old: usize, new: usize) -> Vec<([usize; 8], [i32; 8])> {
    let scale = 1.0 / (new as f64 / old as f64);
    (0..new)
        .map(|index| {
            let coordinate = ((index as f64 + 0.5) * scale - 0.5) as f32;
            let base = coordinate.floor();
            let fraction = f64::from(coordinate - base);
            let samples = std::array::from_fn(|k| {
                (base as isize + k as isize - 3).clamp(0, old as isize - 1) as usize
            });
            let weights: [f32; 8] = std::array::from_fn(|k| {
                let dist = k as f64 - 3.0 - fraction;
                if dist.abs() < 4.0 {
                    (sinc(dist) * sinc(dist / 4.0)) as f32
                } else {
                    0.0
                }
            });
            let norm = 1.0 / weights.iter().sum::<f32>();
            let weights =
                weights.map(|w| (w * norm * CV_COEFFICIENT_SCALE).round_ties_even() as i32);
            (samples, weights)
        })
        .collect()
}

pub fn resize_lanczos4(src: &RgbImage, width: u32, height: u32) -> RgbImage {
    if src.dimensions() == (width, height) {
        return src.clone();
    }
    let x = lanczos4_indices(src.width() as usize, width as usize);
    let y = lanczos4_indices(src.height() as usize, height as usize);
    let mut tmp: Vec<[i32; 3]> = Vec::with_capacity(src.height() as usize * width as usize);
    for row in 0..src.height() {
        for (positions, weights) in &x {
            let mut sum = [0; 3];
            for (&pos, &weight) in positions.iter().zip(weights) {
                let pixel = src.get_pixel(pos as u32, row);
                for c in 0..3 {
                    sum[c] += i32::from(pixel[c]) * weight;
                }
            }
            tmp.push(sum);
        }
    }
    RgbImage::from_fn(width, height, |col, row| {
        let mut sum = [1 << 21; 3];
        let (positions, weights) = y[row as usize];
        for (pos, weight) in positions.into_iter().zip(weights) {
            let pixel = tmp[pos * width as usize + col as usize];
            for c in 0..3 {
                sum[c] += pixel[c] * weight;
            }
        }
        Rgb(sum.map(|v| (v >> 22).clamp(0, 255) as u8))
    })
}

pub fn resize_gray_half(src: &[u8], sw: usize, sh: usize, w: usize, h: usize) -> Vec<u8> {
    let mut out = Vec::with_capacity(w * h);
    if sw == 2 * w && sh == 2 * h {
        for y in 0..h {
            let row = y * 2 * sw;
            for x in 0..w {
                let low = row + 2 * x;
                let high = low + sw;
                let sum = u16::from(src[low])
                    + u16::from(src[low + 1])
                    + u16::from(src[high])
                    + u16::from(src[high + 1]);
                out.push(((sum + 2) >> 2) as u8);
            }
        }
        return out;
    }

    // The production ARM HAL rounds each 8-bit axis for non-integral downscales.
    let axis = |old, new| {
        linear_indices(old, new, false, true)
            .into_iter()
            .map(|(index, weights)| (index, (weights[1] * 256.0).round_ties_even() as u32))
            .collect::<Vec<_>>()
    };
    let x_axis = axis(sw, w);
    let y_axis = axis(sh, h);
    let mut vertical = vec![0; sw];
    for ([y0, y1], weight) in y_axis {
        for x in 0..sw {
            let lo = u32::from(src[y0 * sw + x]);
            let hi = u32::from(src[y1 * sw + x]);
            vertical[x] = (lo * (256 - weight) + hi * weight + 128) >> 8;
        }
        for &([x0, x1], weight) in &x_axis {
            out.push(((vertical[x0] * (256 - weight) + vertical[x1] * weight + 128) >> 8) as u8);
        }
    }
    out
}

pub fn bilinear_f32(src: &[f32], sw: usize, sh: usize, w: usize, h: usize) -> Vec<f32> {
    if sw == 0 || sh == 0 || w == 0 || h == 0 || sw.checked_mul(sh) != Some(src.len()) {
        return Vec::new();
    }
    let axis = |old, new| {
        let scale = old as f32 / new as f32;
        (0..new)
            .map(|index| {
                let at = ((index as f32 + 0.5) * scale - 0.5).max(0.0);
                let low = at.floor() as usize;
                let high = (low + 1).min(old - 1);
                (low, high, at - low as f32)
            })
            .collect::<Vec<_>>()
    };
    let x = axis(sw, w);
    let y = axis(sh, h);
    let mut out = Vec::with_capacity(w * h);
    for (y0, y1, ty) in y {
        for &(x0, x1, tx) in &x {
            let a = (1.0 - tx) * src[y0 * sw + x0] + tx * src[y0 * sw + x1];
            let b = (1.0 - tx) * src[y1 * sw + x0] + tx * src[y1 * sw + x1];
            out.push((1.0 - ty) * a + ty * b);
        }
    }
    out
}
