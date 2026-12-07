"""Exact EyePACS fov512 preparation extracted from eyepacs_prepare_retina.py.
No dataset enumeration or writes. Crop coordinates refer to the input RGB image.
"""
import cv2
import numpy as np
TARGET = 512

def retinal_crop(rgb):
    h, w = rgb.shape[:2]

    gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)

    # Conservative black-border mask.
    mask = (gray > 10).astype(np.uint8) * 255

    kernel = np.ones((7, 7), np.uint8)
    mask = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, kernel)

    n, labels, stats, _ = cv2.connectedComponentsWithStats(mask, 8)

    fallback = False

    if n <= 1:
        fallback = True
        x0, y0, x1, y1 = 0, 0, w, h
    else:
        idx = 1 + np.argmax(stats[1:, cv2.CC_STAT_AREA])

        x = int(stats[idx, cv2.CC_STAT_LEFT])
        y = int(stats[idx, cv2.CC_STAT_TOP])
        bw = int(stats[idx, cv2.CC_STAT_WIDTH])
        bh = int(stats[idx, cv2.CC_STAT_HEIGHT])
        area = int(stats[idx, cv2.CC_STAT_AREA])

        # If detection looks implausible, preserve original image.
        if area < 0.15 * h * w:
            fallback = True
            x0, y0, x1, y1 = 0, 0, w, h
        else:
            margin = int(round(0.02 * max(bw, bh)))

            x0 = max(0, x - margin)
            y0 = max(0, y - margin)
            x1 = min(w, x + bw + margin)
            y1 = min(h, y + bh + margin)

    crop = rgb[y0:y1, x0:x1]

    ch, cw = crop.shape[:2]
    side = max(ch, cw)

    canvas = np.zeros((side, side, 3), dtype=np.uint8)

    oy = (side - ch) // 2
    ox = (side - cw) // 2

    canvas[oy:oy + ch, ox:ox + cw] = crop

    resized = cv2.resize(
        canvas,
        (TARGET, TARGET),
        interpolation=cv2.INTER_AREA if side > TARGET else cv2.INTER_LANCZOS4,
    )

    return resized, fallback, (x0, y0, x1, y1)
