use image::{Rgb, RgbImage};

// Pillow's default JPEG path uses the integer inverse DCT and phase-adjusted
// chroma interpolation. Decode single-scan 8-bit YCbCr here to match its RGB
// provenance and model inputs. Other JPEG variants use the image crate.
const ZIGZAG: [usize; 64] = [
    0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20,
    13, 6, 7, 14, 21, 28, 35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59,
    52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63,
];

// The libjpeg integer inverse DCT uses 13-bit coefficients. This matrix follows
// by evaluating its linear combinations on each unit vector. Rows 4–7 are
// the reverse of rows 0–3 with the odd-frequency terms negated.
// Reference: https://github.com/libjpeg-turbo/libjpeg-turbo/blob/3.1.3/src/jidctint.c
const IDCT: [[i64; 8]; 8] = [
    [8192, 11363, 10703, 9633, 8192, 6437, 4433, 2260],
    [8192, 9633, 4433, -2259, -8192, -11362, -10704, -6436],
    [8192, 6437, -4433, -11362, -8192, 2261, 10704, 9633],
    [8192, 2260, -10703, -6436, 8192, 9633, -4433, -11363],
    [8192, -2260, -10703, 6436, 8192, -9633, -4433, 11363],
    [8192, -6437, -4433, 11362, -8192, -2261, 10704, -9633],
    [8192, -9633, 4433, 2259, -8192, 11362, -10704, 6436],
    [8192, -11363, 10703, -9633, 8192, -6437, 4433, -2260],
];

fn dequantized_idct(coefficients: &[i64; 64]) -> [[u8; 8]; 8] {
    let byte = |value: i64| (value + 128).clamp(0, 255) as u8;
    if coefficients[1..].iter().all(|&value| value == 0) {
        return [[byte((coefficients[0] + 4) >> 3); 8]; 8];
    }
    let mut work = [[0; 8]; 8];
    for x in 0..8 {
        let column: [i64; 8] = std::array::from_fn(|f| coefficients[f * 8 + x]);
        if column[1..].iter().all(|&value| value == 0) {
            for row in &mut work {
                row[x] = column[0] << 2;
            }
        } else {
            for (row, basis) in work.iter_mut().zip(IDCT) {
                let dot: i64 = basis.into_iter().zip(column).map(|(a, b)| a * b).sum();
                row[x] = (dot + (1 << 10)) >> 11;
            }
        }
    }
    work.map(|row| {
        IDCT.map(|basis| {
            let dot: i64 = basis.into_iter().zip(row).map(|(a, b)| a * b).sum();
            byte((dot + (1 << 17)) >> 18)
        })
    })
}

fn take_prefix<'a>(bytes: &mut &'a [u8], count: usize) -> Option<&'a [u8]> {
    let (prefix, rest) = bytes.split_at_checked(count)?;
    *bytes = rest;
    Some(prefix)
}

fn next_marker(bytes: &mut &[u8]) -> Option<u8> {
    if take_prefix(bytes, 1)? != [0xff] {
        return None;
    }
    loop {
        let flag = take_prefix(bytes, 1)?[0];
        if flag != 0xff {
            return (flag != 0).then_some(flag);
        }
    }
}

fn segment<'a>(bytes: &mut &'a [u8]) -> Option<(u8, &'a [u8])> {
    let marker = next_marker(bytes)?;
    let size = usize::from(u16::from_be_bytes(take_prefix(bytes, 2)?.try_into().ok()?));
    let data = take_prefix(bytes, size.checked_sub(2)?)?;
    Some((marker, data))
}

pub fn frame_component_count(mut bytes: &[u8]) -> Option<u8> {
    if take_prefix(&mut bytes, 2)? != [0xff, 0xd8] {
        return None;
    }
    loop {
        let (marker, data) = segment(&mut bytes)?;
        match marker {
            0xc0..=0xc3 | 0xc5..=0xc7 | 0xc9..=0xcb | 0xcd..=0xcf => {
                return data.get(5).copied();
            }
            0xda => return None,
            _ => {}
        }
    }
}

struct JpegBits<'a> {
    bytes: &'a [u8],
    byte: u8,
    remaining: u8,
}

impl JpegBits<'_> {
    fn next(&mut self) -> Option<u16> {
        if self.remaining == 0 {
            self.byte = take_prefix(&mut self.bytes, 1)?[0];
            if self.byte == 0xff && take_prefix(&mut self.bytes, 1)? != [0] {
                return None;
            }
            self.remaining = 8;
        }
        self.remaining -= 1;
        Some(u16::from((self.byte >> self.remaining) & 1))
    }

    fn receive_signed(&mut self, count: u8) -> Option<i64> {
        if count == 0 {
            return Some(0);
        }
        let mut value = 0;
        for _ in 0..count {
            value = (value << 1) | i64::from(self.next()?);
        }
        if value < 1 << (count - 1) {
            value -= (1 << count) - 1;
        }
        Some(value)
    }

    fn marker(&mut self) -> Option<u8> {
        self.remaining = 0;
        next_marker(&mut self.bytes)
    }
}

struct Huffman {
    first: [u16; 16],
    length: [u8; 16],
    offset: [usize; 16],
    values: Vec<u8>,
}

impl Huffman {
    fn parse(counts: &[u8], bytes: &mut &[u8]) -> Option<Self> {
        let length: [u8; 16] = counts.try_into().ok()?;
        let mut first = [0; 16];
        let mut offset = [0; 16];
        let mut begin = 0u32;
        let mut count = 0usize;
        for (i, &length) in length.iter().enumerate() {
            let end = begin + u32::from(length);
            if end >= (2 << i) {
                return None;
            }
            first[i] = begin as u16;
            offset[i] = count;
            begin = end << 1;
            count += usize::from(length);
        }
        let values = take_prefix(bytes, count)?.to_vec();
        Some(Self {
            first,
            length,
            offset,
            values,
        })
    }

    fn symbol(&self, bits: &mut JpegBits<'_>) -> Option<u8> {
        let mut code = 0;
        for i in 0..16 {
            code = (code << 1) | bits.next()?;
            if let Some(index) = code.checked_sub(self.first[i])
                && index < u16::from(self.length[i])
            {
                return self
                    .values
                    .get(self.offset[i] + usize::from(index))
                    .copied();
            }
        }
        None
    }
}

#[derive(Clone, Copy)]
struct Component {
    horiz: usize,
    vert: usize,
    quantization: usize,
}

struct Frame {
    width: usize,
    height: usize,
    components: [Component; 3],
}

impl Frame {
    fn parse(bytes: &[u8]) -> Option<Self> {
        let [8, h0, h1, w0, w1, 3, 1, y, qy, 2, cb, qcb, 3, cr, qcr] = *bytes else {
            return None;
        };
        let width = usize::from(u16::from_be_bytes([w0, w1]));
        let height = usize::from(u16::from_be_bytes([h0, h1]));
        if width == 0 || height == 0 || width as u64 * height as u64 > super::MAX_PIXELS {
            return None;
        }
        if !matches!(y, 0x11 | 0x12 | 0x21 | 0x22) || cb != 0x11 || cr != 0x11 {
            return None;
        }
        let component = |sampling: u8, quantization: u8| Component {
            horiz: usize::from(sampling >> 4),
            vert: usize::from(sampling & 15),
            quantization: usize::from(quantization),
        };
        Some(Self {
            width,
            height,
            components: [component(y, qy), component(cb, qcb), component(cr, qcr)],
        })
    }
}

struct BlockDecoder<'a> {
    component: Component,
    dc: &'a Huffman,
    ac: &'a Huffman,
    quantization: &'a [u16; 64],
    previous_dc: i64,
}

impl BlockDecoder<'_> {
    fn block(&mut self, bits: &mut JpegBits<'_>) -> Option<[[u8; 8]; 8]> {
        let mut coefficients = [0; 64];
        let size = self.dc.symbol(bits)?;
        if size > 11 {
            return None;
        }
        self.previous_dc += bits.receive_signed(size)?;
        if !(-2048..=2047).contains(&self.previous_dc) {
            return None;
        }
        coefficients[0] = self.previous_dc * i64::from(self.quantization[0]);
        let mut index = 1;
        while index < 64 {
            let symbol = self.ac.symbol(bits)?;
            if symbol == 0 {
                break;
            }
            let signed_size = symbol & 15;
            let skipped = usize::from(symbol >> 4);
            if signed_size == 0 {
                if skipped != 15 || index + 16 > 64 {
                    return None;
                }
                index += 16;
            } else {
                index += skipped;
                if index >= 64 || signed_size > 10 {
                    return None;
                }
                coefficients[ZIGZAG[index]] =
                    bits.receive_signed(signed_size)? * i64::from(self.quantization[index]);
                index += 1;
            }
        }
        Some(dequantized_idct(&coefficients))
    }
}

struct Plane {
    stride: usize,
    data: Vec<u8>,
}

impl Plane {
    fn get(&self, x: usize, y: usize) -> i32 {
        i32::from(self.data[y * self.stride + x])
    }

    fn store_block(&mut self, x: usize, y: usize, block: [[u8; 8]; 8]) {
        for (dy, row) in block.into_iter().enumerate() {
            let base = (y + dy) * self.stride + x;
            self.data[base..base + 8].copy_from_slice(&row);
        }
    }
}

struct Decoder {
    frame: Option<Frame>,
    quantization: [Option<[u16; 64]>; 4],
    dc: [Option<Huffman>; 4],
    ac: [Option<Huffman>; 4],
    restart_interval: usize,
}

impl Decoder {
    fn quantization(&mut self, mut bytes: &[u8]) -> Option<()> {
        while let Some((id, rest)) = bytes.split_first() {
            bytes = rest;
            if *id >= 4 {
                return None;
            }
            self.quantization[usize::from(*id)] = Some(
                <[u8; 64]>::try_from(take_prefix(&mut bytes, 64)?)
                    .ok()?
                    .map(u16::from),
            );
        }
        Some(())
    }

    fn huffman(&mut self, mut bytes: &[u8]) -> Option<()> {
        while let Some((descriptor, rest)) = bytes.split_first() {
            bytes = rest;
            let values = Huffman::parse(take_prefix(&mut bytes, 16)?, &mut bytes)?;
            let tables = match descriptor >> 4 {
                0 => &mut self.dc,
                1 => &mut self.ac,
                _ => return None,
            };
            *tables.get_mut(usize::from(descriptor & 15))? = Some(values);
        }
        Some(())
    }

    fn scan(&self, header: &[u8], data: &[u8]) -> Option<RgbImage> {
        let frame = self.frame.as_ref()?;
        let [3, 1, y, 2, cb, 3, cr, 0, 63, 0] = *header else {
            return None;
        };
        let make_block_decoder = |component: Component, tables: u8| {
            Some(BlockDecoder {
                component,
                dc: self.dc.get(usize::from(tables >> 4))?.as_ref()?,
                ac: self.ac.get(usize::from(tables & 15))?.as_ref()?,
                quantization: self.quantization.get(component.quantization)?.as_ref()?,
                previous_dc: 0,
            })
        };
        let [y_component, cb_component, cr_component] = frame.components;
        let mut component_decoders = [
            make_block_decoder(y_component, y)?,
            make_block_decoder(cb_component, cb)?,
            make_block_decoder(cr_component, cr)?,
        ];
        let (x_factor, y_factor) = (y_component.horiz, y_component.vert);
        let mcu_w = frame.width.div_ceil(8 * x_factor);
        let mcu_h = frame.height.div_ceil(8 * y_factor);
        let mut planes = frame.components.map(|component| {
            let stride = mcu_w * 8 * component.horiz;
            let height = mcu_h * 8 * component.vert;
            Plane {
                stride,
                data: vec![0; stride * height],
            }
        });
        let mut bits = JpegBits {
            bytes: data,
            byte: 0,
            remaining: 0,
        };
        for mcu in 0..mcu_h * mcu_w {
            let (x, y) = (mcu % mcu_w, mcu / mcu_w);
            if self.restart_interval > 0 && mcu > 0 && mcu.is_multiple_of(self.restart_interval) {
                let expected = 0xd0 + ((mcu / self.restart_interval - 1) % 8) as u8;
                if bits.marker()? != expected {
                    return None;
                }
                for decoder in &mut component_decoders {
                    decoder.previous_dc = 0;
                }
            }
            for (decoder, plane) in component_decoders.iter_mut().zip(&mut planes) {
                let (horiz, vert) = (decoder.component.horiz, decoder.component.vert);
                for block_y in 0..vert {
                    for block_x in 0..horiz {
                        let block = decoder.block(&mut bits)?;
                        plane.store_block(
                            8 * (x * horiz + block_x),
                            8 * (y * vert + block_y),
                            block,
                        );
                    }
                }
            }
        }
        if bits.marker()? != 0xd9 {
            return None;
        }
        let [y, cb, cr] = planes;
        let chroma_width = frame.width.div_ceil(x_factor);
        let chroma_height = frame.height.div_ceil(y_factor);
        let chroma = |plane: &Plane, x: usize, y: usize| {
            let (sx, sy) = (x / x_factor, y / y_factor);
            let sample = plane.get(sx, sy);
            // The integer JFIF chroma filter gives the nearest sample 3/4 of
            // the weight along each interpolated axis. JPEG's alternating
            // biases keep interpolation centered on chroma sample locations.
            let nx = if x.is_multiple_of(2) {
                sx.saturating_sub(1)
            } else {
                (sx + 1).min(chroma_width - 1)
            };
            let ny = if y.is_multiple_of(2) {
                sy.saturating_sub(1)
            } else {
                (sy + 1).min(chroma_height - 1)
            };
            match (x_factor, y_factor) {
                (2, 2) if chroma_width > 2 => {
                    let horizontal = 3 * sample + plane.get(nx, sy);
                    let adjacent = 3 * plane.get(sx, ny) + plane.get(nx, ny);
                    (3 * horizontal + adjacent + 8 - (x % 2) as i32) >> 4
                }
                (2, 1) if chroma_width > 2 => {
                    (3 * sample + plane.get(nx, sy) + 1 + (x % 2) as i32) >> 2
                }
                (1, 2) => (3 * sample + plane.get(sx, ny) + 1 + (y % 2) as i32) >> 2,
                _ => sample,
            }
        };
        Some(RgbImage::from_fn(
            frame.width as u32,
            frame.height as u32,
            |x, row| {
                let (x, row) = (x as usize, row as usize);
                let luma = y.get(x, row);
                let blue_diff = chroma(&cb, x, row) - 128;
                let red_diff = chroma(&cr, x, row) - 128;
                let red = luma + ((91_881 * red_diff + (1 << 15)) >> 16);
                let green = luma + ((-22_554 * blue_diff - 46_802 * red_diff + (1 << 15)) >> 16);
                let blue = luma + ((116_130 * blue_diff + (1 << 15)) >> 16);
                Rgb([red, green, blue].map(|value| value.clamp(0, 255) as u8))
            },
        ))
    }
}

pub fn decode_baseline(mut bytes: &[u8]) -> Option<RgbImage> {
    if take_prefix(&mut bytes, 2)? != [0xff, 0xd8] {
        return None;
    }
    let mut decoder = Decoder {
        frame: None,
        quantization: [None; 4],
        dc: std::array::from_fn(|_| None),
        ac: std::array::from_fn(|_| None),
        restart_interval: 0,
    };
    loop {
        let (flag, data) = segment(&mut bytes)?;
        match flag {
            0xee if data.starts_with(b"Adobe") && data.get(11) != Some(&1) => return None,
            0xe0..=0xef | 0xfe => {}
            0xc0 if decoder.frame.is_none() => decoder.frame = Some(Frame::parse(data)?),
            0xc4 => decoder.huffman(data)?,
            0xdb => decoder.quantization(data)?,
            0xdd => {
                decoder.restart_interval = usize::from(u16::from_be_bytes(data.try_into().ok()?))
            }
            0xda => return decoder.scan(data, bytes),
            _ => return None,
        }
    }
}
