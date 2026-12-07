import io
import os
import sys

import cv2
import numpy as np
import unittest
from PIL import Image

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))
from fundus_prepare import PreparationRejected, prepare_original


def jpeg(array):
    buffer = io.BytesIO()
    Image.fromarray(array).save(buffer, format="JPEG", quality=92)
    return buffer.getvalue()


def sample(glare=False):
    rng = np.random.default_rng(4)
    image = np.zeros((800, 1000, 3), np.uint8)
    y, x = np.ogrid[:800, :1000]
    mask = (x - 500) ** 2 / 350 ** 2 + (y - 400) ** 2 / 320 ** 2 < 1
    noise = rng.normal(0, 12, (800, 1000))
    for index, base in enumerate((145, 76, 49)):
        image[:, :, index][mask] = np.clip(base + noise[mask], 0, 255).astype("uint8")
    for _ in range(20):
        start = (int(rng.integers(250, 750)), int(rng.integers(200, 600)))
        end = (start[0] + int(rng.integers(-90, 90)), start[1] + int(rng.integers(-80, 80)))
        cv2.line(image, start, end, (85, 42, 32), 1)
    if glare:
        image[240:560, 340:660] = 255
    return image


class PrepareTests(unittest.TestCase):
    def test_prep_preserves_field_and_coordinates(self):
        result = prepare_original(jpeg(sample()))
        self.assertEqual(result.quality["profile"], "fundus-original-v1")
        self.assertFalse(result.quality["upscaled"])
        self.assertLess(result.roi_box[0], 160)
        self.assertGreater(result.roi_box[2], 850)
        self.assertLess(result.roi_box[1], 100)
        self.assertGreater(result.roi_box[3], 700)
        prepared = Image.open(io.BytesIO(result.jpeg))
        self.assertEqual(prepared.size, (result.roi_box[2] - result.roi_box[0], result.roi_box[3] - result.roi_box[1]))

    def test_blank_frames_rejected(self):
        for image in (np.zeros((800, 1000, 3), np.uint8), np.full((800, 1000, 3), 255, np.uint8)):
            with self.assertRaises(PreparationRejected):
                prepare_original(jpeg(image))

    def test_large_glare_rejected(self):
        with self.assertRaises(PreparationRejected):
            prepare_original(jpeg(sample(glare=True)))

    def test_small_original_rejected(self):
        with self.assertRaisesRegex(PreparationRejected, "resolution-too-low"):
            prepare_original(jpeg(np.zeros((200, 200, 3), np.uint8)))

    def test_full_frame_unrotated_jpeg_preserves_exact_bytes(self):
        rng = np.random.default_rng(7)
        image = np.zeros((640, 640, 3), np.uint8)
        y, x = np.ogrid[:640, :640]
        mask = (x - 320) ** 2 / 312 ** 2 + (y - 320) ** 2 / 312 ** 2 < 1
        noise = rng.normal(0, 12, (640, 640))
        for index, base in enumerate((165, 82, 52)):
            image[:, :, index][mask] = np.clip(base + noise[mask], 0, 255).astype("uint8")
        for _ in range(25):
            start = (int(rng.integers(120, 520)), int(rng.integers(120, 520)))
            end = (start[0] + int(rng.integers(-70, 70)), start[1] + int(rng.integers(-70, 70)))
            cv2.line(image, start, end, (90, 42, 32), 1)
        raw_jpeg = jpeg(image)
        result = prepare_original(raw_jpeg)
        self.assertEqual(result.roi_box, (0, 0, 640, 640))
        self.assertEqual(result.jpeg, raw_jpeg)


if __name__ == "__main__":
    unittest.main()
