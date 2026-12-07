"""Conservative preparation of an iPhone fundus original before model inference.

This is an optical quality gate, not proof that tissue is retina. Keep the original
unchanged and calibrate thresholds on images from the actual camera and adapter.
"""

import base64
import io
from dataclasses import dataclass

import cv2
import numpy as np
from PIL import Image, ImageOps, UnidentifiedImageError

MAX_PIXELS = 36_000_000
PROFILE = "fundus-original-v1"


class PreparationRejected(ValueError):
    pass


@dataclass(frozen=True)
class PreparedFundus:
    jpeg: bytes
    roi_box: tuple[int, int, int, int]
    quality: dict


def prepare_original(data: bytes) -> PreparedFundus:
    if not data or len(data) > 15 * 1024 * 1024:
        raise PreparationRejected("original-size")
    try:
        with Image.open(io.BytesIO(data)) as source:
            if source.format != "JPEG" or source.width * source.height > MAX_PIXELS:
                raise PreparationRejected("original-format-or-dimensions")
            orientation = source.getexif().get(274, 1)
            was_rgb = source.mode == "RGB"
            original = ImageOps.exif_transpose(source).convert("RGB")
    except (UnidentifiedImageError, OSError, ValueError) as exc:
        if isinstance(exc, PreparationRejected):
            raise
        raise PreparationRejected("unreadable-jpeg") from exc

    width, height = original.size
    if min(width, height) < 256:
        raise PreparationRejected("resolution-too-low")
    scale = min(1.0, 1024.0 / max(width, height))
    sample = np.asarray(original.resize((round(width * scale), round(height * scale)), Image.Resampling.BILINEAR))
    sh, sw = sample.shape[:2]
    red, green, blue = (sample[:, :, channel].astype(np.float32) for channel in (0, 1, 2))
    hsv = cv2.cvtColor(sample, cv2.COLOR_RGB2HSV)
    saturation, value = hsv[:, :, 1], hsv[:, :, 2]
    candidate = ((value > 30) & (value < 252) & (saturation > 25) &
                 (red > green * .78) & (red > blue * 1.12)).astype(np.uint8) * 255
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7))
    candidate = cv2.morphologyEx(candidate, cv2.MORPH_CLOSE, kernel)
    candidate = cv2.morphologyEx(candidate, cv2.MORPH_OPEN, kernel)
    count, labels, stats, centroids = cv2.connectedComponentsWithStats(candidate)
    if count < 2:
        raise PreparationRejected("fundus-field-not-found")
    index = 1 + np.argmax(stats[1:, cv2.CC_STAT_AREA])
    x, y, bw, bh, area = (int(v) for v in stats[index])
    area_fraction = area / (sw * sh)
    fill_fraction = area / (bw * bh)
    cx, cy = centroids[index]
    if not (.08 <= area_fraction <= .83 and .48 <= fill_fraction and
            .55 <= bw / bh <= 1.82 and abs(cx / sw - .5) <= .24 and
            abs(cy / sh - .5) <= .28):
        raise PreparationRejected("fundus-field-ambiguous")

    # Evaluate the interior, including white glare excluded by the color mask.
    yy, xx = np.ogrid[:sh, :sw]
    ellipse = (((xx - cx) / max(1, bw * .40)) ** 2 +
               ((yy - cy) / max(1, bh * .40)) ** 2) < 1
    gray = cv2.cvtColor(sample, cv2.COLOR_RGB2GRAY)
    inner = gray[ellipse]
    if inner.size < 200:
        raise PreparationRejected("fundus-field-small")
    brightness = float(np.mean(inner))
    clipped = float(np.mean((inner > 245) | (inner < 9)))
    glare = float(np.mean((np.min(sample, axis=2) > 235)[ellipse]))
    lap = cv2.Laplacian(gray, cv2.CV_32F, ksize=3)
    sharpness = float(np.var(lap[ellipse]))
    if not (36 <= brightness <= 224 and clipped < .22 and glare < .12 and sharpness >= 35):
        raise PreparationRejected("fundus-quality-low")

    margin = round(max(bw, bh) * .025)
    left = max(0, int((x - margin) / scale))
    top = max(0, int((y - margin) / scale))
    right = min(width, int(np.ceil((x + bw + margin) / scale)))
    bottom = min(height, int(np.ceil((y + bh + margin) / scale)))
    if min(right - left, bottom - top) < 224:
        raise PreparationRejected("roi-resolution-too-low")
    # Preserve untouched JPEG bytes when no crop, rotation, or colorspace conversion was required.
    if (left, top, right, bottom) == (0, 0, width, height) and orientation in (None, 1) and was_rgb:
        prepared_bytes = data
    else:
        roi = original.crop((left, top, right, bottom))
        # No invented detail. The model's existing resize/normalization remains unchanged.
        buffer = io.BytesIO()
        roi.save(buffer, format="JPEG", quality=95, subsampling=0)
        prepared_bytes = buffer.getvalue()
    return PreparedFundus(prepared_bytes, (left, top, right, bottom), {
        "profile": PROFILE,
        "field_fraction": round(area_fraction, 4),
        "field_fill": round(fill_fraction, 4),
        "brightness": round(brightness, 2),
        "clipped_fraction": round(clipped, 4),
        "glare_fraction": round(glare, 4),
        "laplacian_variance": round(sharpness, 2),
        "orientation_normalized": True,
        "upscaled": False,
    })


def prepare_base64(image_base64: str) -> dict:
    prepared = prepare_original(base64.b64decode(image_base64, validate=True))
    return {
        "image_base64": base64.b64encode(prepared.jpeg).decode("ascii"),
        "image_mime": "image/jpeg",
        "roi_box": list(prepared.roi_box),
        "quality": prepared.quality,
    }
