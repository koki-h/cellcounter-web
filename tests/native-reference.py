#!/usr/bin/env python3
"""Generate native OpenCV 4.12 parity fixtures from the original CellCounter image.

One-time developer dependency: opencv-python-headless==4.12.0.88 and Pillow.
This is a reference implementation of the original Objective-C++ processing
pipeline, not part of the browser app or its runtime dependencies.
"""

from hashlib import sha256
import json
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageOps


ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "public/samples/original.jpg"
PNG = ROOT / "tests/fixtures/reference.png"
RESULTS = ROOT / "tests/reference-counts.json"


def main():
    # Decode the JPEG once, then retain exact RGB bytes in a lossless PNG.
    # The browser and native implementation compare that PNG, not independent
    # JPEG decoders whose rounding or color conversion can differ.
    image = ImageOps.exif_transpose(Image.open(SOURCE)).convert("RGB")
    PNG.parent.mkdir(parents=True, exist_ok=True)
    image.save(PNG, format="PNG", optimize=True)
    rgb = np.array(image, dtype=np.uint8)
    gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)
    contrast = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(8, 8)).apply(gray)

    cases = [
        ("auto-default", True, 128, 0, 9000),
        ("manual-128", False, 128, 0, 9000),
        ("auto-min-50", True, 128, 50, 9000),
        ("auto-area-100-5000", True, 128, 100, 5000),
    ]
    expected = []
    for name, automatic, intensity, minimum, maximum in cases:
        flags = cv2.THRESH_BINARY | (cv2.THRESH_OTSU if automatic else 0)
        threshold, binary = cv2.threshold(
            contrast, 0 if automatic else intensity, 255, flags
        )
        contours, _ = cv2.findContours(
            binary, cv2.RETR_LIST, cv2.CHAIN_APPROX_NONE
        )
        accepted = [c for c in contours if minimum <= cv2.contourArea(c) <= maximum]
        expected.append({
            "name": name,
            "settings": {
                "auto": automatic,
                "lightness": intensity,
                "areaMin": minimum,
                "areaMax": maximum,
                "edgeColor": "#37dd92",
                "edgeOpacity": 1,
            },
            "count": len(accepted),
            "threshold": threshold,
        })

    result = {
        "nativeOpenCV": cv2.__version__,
        "source": "koki-h/CellCounter@418d1d2ed2a00111899ce6e50e08179b97f82b55/CellCounter/dummyCellImage.jpg",
        "sourceSha256": sha256(SOURCE.read_bytes()).hexdigest(),
        "fixture": "tests/fixtures/reference.png",
        "fixtureSha256": sha256(PNG.read_bytes()).hexdigest(),
        "width": image.width,
        "height": image.height,
        "rgbaSha256": sha256(image.convert("RGBA").tobytes()).hexdigest(),
        "note": "PNG fixes decoder output; compare unscaled full-frame RGBA pixels. This is algorithm parity, not biological ground truth or the original iOS display crop.",
        "cases": expected,
    }
    RESULTS.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n")
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
