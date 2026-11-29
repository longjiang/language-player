#!/usr/bin/env python3.10
"""Derive the shipped AI Chat avatar sheet from a 20x10 source image.

The renderer (`ChatAvatar` on web and mobile) assumes a 2000x1000 sheet of
exactly 100x100 cells. Supplied sheets are not necessarily 2:1, and the faces
can be packed tighter than the nominal 1/20 cell width, so a plain grid crop
pulls a neighbouring face into the edge of a cell.

This script detects the 20 faces in each row (OpenCV Haar cascade), sorts them
left to right, and crops a square centred on each detected face. It exits
non-zero if a row does not yield exactly 20 faces, so a bad sheet cannot be
shipped silently.

Dependencies: Pillow and opencv-python-headless.

Usage:
    python3.10 scripts/derive-ai-avatars.py tmp/openai-generated-avatars.png
"""

import argparse
from pathlib import Path

import cv2
from PIL import Image, ImageDraw

COLUMNS = 20
ROWS = 10
CELL = 100
OUTPUTS = (
    Path("apps/web/public/avatars/ai-avatars.jpg"),
    Path("apps/mobile/assets/avatars/ai-avatars.jpg"),
)


def detect_row_faces(gray, row, cell_height, cascade):
    """Return 20 face boxes (x, y, w, h) in source pixels, left to right."""
    top = round(row * cell_height)
    bottom = round((row + 1) * cell_height)
    strip = gray[top:bottom, :]
    upscaled = cv2.resize(strip, None, fx=2, fy=2, interpolation=cv2.INTER_CUBIC)
    detections = cascade.detectMultiScale(
        upscaled, scaleFactor=1.08, minNeighbors=3, minSize=(40, 40)
    )
    faces = [
        (x / 2, y / 2 + top, width / 2, height / 2)
        for x, y, width, height in detections
        if width / 2 >= 45
    ]
    faces.sort(key=lambda face: face[0] + face[2] / 2)

    # Drop duplicate detections for the same face (some rows produce two boxes).
    kept = []
    for face in faces:
        centre = face[0] + face[2] / 2
        if kept and centre - (kept[-1][0] + kept[-1][2] / 2) < 45:
            if face[2] * face[3] > kept[-1][2] * kept[-1][3]:
                kept[-1] = face
        else:
            kept.append(face)
    return kept


def derive(source: Path) -> Image.Image:
    bgr = cv2.imread(str(source))
    if bgr is None:
        raise SystemExit(f"could not read {source}")
    gray = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)
    height, width = gray.shape
    cell_height = height / ROWS
    cascade = cv2.CascadeClassifier(
        cv2.data.haarcascades + "haarcascade_frontalface_default.xml"
    )

    rows = [detect_row_faces(gray, row, cell_height, cascade) for row in range(ROWS)]
    counts = [len(faces) for faces in rows]
    if counts != [COLUMNS] * ROWS:
        raise SystemExit(
            "expected 20 faces in each row, got "
            + ", ".join(f"row {i + 1}: {count}" for i, count in enumerate(counts))
        )

    all_widths = sorted(face[2] for faces in rows for face in faces)
    median_width = all_widths[len(all_widths) // 2]
    side = min(width / COLUMNS * 0.98, max(60, median_width * 1.18))

    source_image = Image.open(source).convert("RGB")
    sheet = Image.new("RGB", (COLUMNS * CELL, ROWS * CELL), (255, 255, 255))
    for row, faces in enumerate(rows):
        for column, (x, y, face_width, _face_height) in enumerate(faces):
            centre_x = x + face_width / 2
            left = centre_x - side / 2
            top = y - side * 0.14
            left = max(0, min(width - side, left))
            top = max(0, min(height - side, top))
            cell = source_image.crop(
                (
                    round(left),
                    round(top),
                    round(left + side),
                    round(top + side),
                )
            ).resize((CELL, CELL), Image.LANCZOS)
            sheet.paste(cell, (column * CELL, row * CELL))
    print(f"face width median={median_width:.1f}px, crop side={side:.1f}px")
    return sheet


def write_preview(sheet: Image.Image, path: Path) -> None:
    preview = sheet.copy()
    draw = ImageDraw.Draw(preview)
    for column in range(COLUMNS + 1):
        draw.line([(column * CELL, 0), (column * CELL, ROWS * CELL)], fill=(255, 0, 0), width=2)
    for row in range(ROWS + 1):
        draw.line([(0, row * CELL), (COLUMNS * CELL, row * CELL)], fill=(255, 0, 0), width=2)
    preview.save(path)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "source",
        nargs="?",
        default="tmp/openai-generated-avatars.png",
        type=Path,
    )
    parser.add_argument("--quality", type=int, default=82)
    parser.add_argument("--preview", type=Path, help="write a numbered grid preview")
    args = parser.parse_args()

    sheet = derive(args.source)
    for output in OUTPUTS:
        output.parent.mkdir(parents=True, exist_ok=True)
        sheet.save(
            output,
            format="JPEG",
            quality=args.quality,
            optimize=True,
            progressive=True,
        )
        print(f"{output}: {sheet.size[0]}x{sheet.size[1]}, {output.stat().st_size:,} bytes")
    if args.preview:
        write_preview(sheet, args.preview)
        print(f"{args.preview}: grid preview")


if __name__ == "__main__":
    main()
