use std::collections::VecDeque;

use image::RgbImage;

#[derive(Clone, Copy)]
pub enum Kernel {
    Rectangle(usize),
    Ellipse(usize),
}

pub fn gray(image: &RgbImage) -> Vec<u8> {
    image
        .pixels()
        .map(|p| {
            let [r, g, b] = p.0.map(u32::from);
            ((9_798 * r + 19_235 * g + 3_735 * b + (1 << 14)) >> 15) as u8
        })
        .collect()
}

fn combine(a: u8, b: u8, dilate: bool) -> u8 {
    if dilate { a.max(b) } else { a.min(b) }
}

fn line_filter(
    len: usize,
    before: usize,
    after: usize,
    dilate: bool,
    queue: &mut VecDeque<(usize, u8)>,
    mut read: impl FnMut(usize) -> u8,
    mut write: impl FnMut(usize, u8),
) {
    queue.clear();
    let mut next = 0;
    for i in 0..len {
        let left = i.saturating_sub(before);
        if queue.front().is_some_and(|(index, _)| *index < left) {
            queue.pop_front();
        }
        let right = (i + after).min(len - 1);
        while next <= right {
            let value = read(next);
            while queue
                .back()
                .is_some_and(|&(_, last)| combine(last, value, dilate) == value)
            {
                queue.pop_back();
            }
            queue.push_back((next, value));
            next += 1;
        }
        if let Some(&(_, extremum)) = queue.front() {
            write(i, extremum);
        }
    }
}

fn horizontal(src: &[u8], dst: &mut [u8], width: usize, before: usize, after: usize, dilate: bool) {
    if before == 0 && after == 0 {
        dst.copy_from_slice(src);
        return;
    }
    let mut queue = VecDeque::with_capacity(before + after + 1);
    for (dst, src) in dst.chunks_exact_mut(width).zip(src.chunks_exact(width)) {
        line_filter(
            width,
            before,
            after,
            dilate,
            &mut queue,
            |x| src[x],
            |x, value| dst[x] = value,
        );
    }
}

pub fn morph(src: &[u8], width: usize, height: usize, kernel: Kernel, dilate: bool) -> Vec<u8> {
    let mut temp = vec![0; src.len()];
    match kernel {
        Kernel::Rectangle(size) => {
            let before = size / 2;
            let after = size - before - 1;
            horizontal(src, &mut temp, width, before, after, dilate);
            let mut out = vec![0; src.len()];
            let mut queue = VecDeque::with_capacity(size);
            for x in 0..width {
                line_filter(
                    height,
                    before,
                    after,
                    dilate,
                    &mut queue,
                    |y| temp[y * width + x],
                    |y, value| out[y * width + x] = value,
                );
            }
            out
        }
        Kernel::Ellipse(size) => {
            let radius = size / 2;
            let mut offsets = vec![Vec::new(); radius + 1];
            for delta in -(radius as isize)..=radius as isize {
                let distance_sq = (radius * radius - delta.unsigned_abs().pow(2)) as f64;
                let half_width = distance_sq.sqrt().round_ties_even() as usize;
                offsets[half_width].push(delta);
            }
            let neutral = if dilate { 0 } else { 255 };
            let mut out = vec![neutral; src.len()];
            for (half_width, offsets) in offsets.into_iter().enumerate() {
                if offsets.is_empty() {
                    continue;
                }
                horizontal(src, &mut temp, width, half_width, half_width, dilate);
                for offset in offsets {
                    let skip_src = offset.max(0) as usize;
                    let skip_dst = (-offset).max(0) as usize;
                    if skip_src.max(skip_dst) >= height {
                        continue;
                    }
                    for (dst, src) in out[skip_dst * width..]
                        .iter_mut()
                        .zip(&temp[skip_src * width..])
                    {
                        *dst = combine(*dst, *src, dilate);
                    }
                }
            }
            out
        }
    }
}

pub struct Component {
    pub bounds: [u32; 4],
    pub area: usize,
    pub center: [f64; 2],
}

pub fn connected_component(mut mask: Vec<u8>, width: usize, height: usize) -> Option<Component> {
    let mut largest = None::<Component>;
    let mut pending = Vec::new();
    for start in 0..mask.len() {
        if mask[start] == 0 {
            continue;
        }
        pending.push((start / width, start % width));
        let [mut left, mut top, mut right, mut bottom] = [width, height, 0, 0];
        let (mut count, mut sum_x, mut sum_y) = (0, 0u64, 0u64);
        while let Some((y, x)) = pending.pop() {
            let row = y * width;
            if mask[row + x] == 0 {
                continue;
            }
            let mut lo = x;
            let mut hi = x + 1;
            while lo > 0 && mask[row + lo - 1] != 0 {
                lo -= 1;
            }
            while hi < width && mask[row + hi] != 0 {
                hi += 1;
            }
            mask[row + lo..row + hi].fill(0);
            let len = hi - lo;
            left = left.min(lo);
            top = top.min(y);
            right = right.max(hi);
            bottom = bottom.max(y + 1);
            count += len;
            sum_x += (lo + hi - 1) as u64 * len as u64 / 2;
            sum_y += y as u64 * len as u64;
            for other in [y.wrapping_sub(1), y + 1] {
                if other >= height {
                    continue;
                }
                let other_row = other * width;
                let span = &mask[other_row + lo.saturating_sub(1)..other_row + (hi + 1).min(width)];
                let mut in_span = false;
                for (i, value) in span.iter().enumerate() {
                    if !in_span && *value != 0 {
                        pending.push((other, lo.saturating_sub(1) + i));
                    }
                    in_span = *value != 0;
                }
            }
        }
        if largest.as_ref().is_none_or(|value| value.area < count) {
            largest = Some(Component {
                bounds: [left as u32, top as u32, right as u32, bottom as u32],
                area: count,
                center: [sum_x as f64 / count as f64, sum_y as f64 / count as f64],
            });
        }
    }
    largest
}

pub fn reflect101(at: isize, size: usize) -> usize {
    if size < 2 {
        return 0;
    }
    let limit = size as isize - 1;
    let reduced = at.rem_euclid(2 * limit);
    (if reduced <= limit {
        reduced
    } else {
        2 * limit - reduced
    }) as usize
}

pub fn clahe(src: &[u8], width: usize, height: usize) -> Vec<u8> {
    const TILES: usize = 8;
    // OpenCV 4.13 pads both axes to the next multiple when either axis requires padding.
    let tile = |size| {
        if width % TILES == 0 && height % TILES == 0 {
            size / TILES
        } else {
            size / TILES + 1
        }
    };
    let tile_w = tile(width);
    let tile_h = tile(height);
    let area = tile_w * tile_h;
    let clip_limit = (area * 2 / 256).max(1);
    let divisor = 255.0 / area as f32;
    let mut lut = [[[0u8; 256]; TILES]; TILES];
    for (tile_y, lut_strip) in lut.iter_mut().enumerate() {
        for (tile_x, lut) in lut_strip.iter_mut().enumerate() {
            let mut hist = [0usize; 256];
            for y in tile_y * tile_h..(tile_y + 1) * tile_h {
                let row = reflect101(y as isize, height) * width;
                for x in tile_x * tile_w..(tile_x + 1) * tile_w {
                    hist[src[row + reflect101(x as isize, width)] as usize] += 1;
                }
            }
            let mut excess = 0;
            for value in &mut hist {
                excess += value.saturating_sub(clip_limit);
                *value = (*value).min(clip_limit);
            }
            let redistribute = excess / hist.len();
            let leftover = excess % hist.len();
            let step = (hist.len() / leftover.max(1)).max(1);
            for index in (0..hist.len()).step_by(step).take(leftover) {
                hist[index] += 1;
            }
            let mut sum = 0;
            for (out, count) in lut.iter_mut().zip(hist) {
                sum += count + redistribute;
                *out = (sum as f32 * divisor).round_ties_even() as u8;
            }
        }
    }
    let axis = |length, tile_size| {
        let inv = 1.0 / tile_size as f32;
        (0..length)
            .map(|index| {
                let at = index as f32 * inv - 0.5;
                let base = at.floor();
                let t = at - base;
                let low = (base as isize).max(0) as usize;
                let high = ((base as isize + 1) as usize).min(TILES - 1);
                (low, high, t)
            })
            .collect::<Vec<_>>()
    };
    let x_axis = axis(width, tile_w);
    let y_axis = axis(height, tile_h);
    let mut out = vec![0; src.len()];
    for (y, (y0, y1, ty)) in y_axis.into_iter().enumerate() {
        for (x, &(x0, x1, tx)) in x_axis.iter().enumerate() {
            let i = y * width + x;
            let value = src[i] as usize;
            let lerp = |row: usize| {
                f32::from(lut[row][x0][value]) * (1.0 - tx) + f32::from(lut[row][x1][value]) * tx
            };
            out[i] = (lerp(y0) * (1.0 - ty) + lerp(y1) * ty).round_ties_even() as u8;
        }
    }
    out
}

pub fn laplacian(gray: &[u8], w: usize, h: usize, x: usize, y: usize, diagonal: bool) -> f64 {
    let x0 = reflect101(x as isize - 1, w);
    let x1 = reflect101(x as isize + 1, w);
    let y0 = reflect101(y as isize - 1, h) * w;
    let y1 = reflect101(y as isize + 1, h) * w;
    let row = y * w;
    let p = |i| f64::from(gray[i]);
    if diagonal {
        (p(y0 + x0) + p(y0 + x1) + p(y1 + x0) + p(y1 + x1)) * 2.0 - p(row + x) * 8.0
    } else {
        p(y0 + x) + p(y1 + x) + p(row + x0) + p(row + x1) - p(row + x) * 4.0
    }
}
