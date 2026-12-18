from __future__ import annotations

import argparse
import math
from collections import Counter
from pathlib import Path

try:
    from PIL import Image
except ImportError:
    Image = None


def audit(dataset: Path) -> int:
    stems_by_split: dict[str, set[str]] = {}
    failed = False

    for split in ("train", "val", "test"):
        image_dir = dataset / "images" / split
        label_dir = dataset / "labels" / split
        images = {
            path.stem: path
            for path in image_dir.iterdir()
            if path.is_file()
        } if image_dir.exists() else {}
        labels = {path.stem: path for path in label_dir.glob("*.txt")} if label_dir.exists() else {}
        stems_by_split[split] = set(images)

        missing_labels = sorted(set(images) - set(labels))
        missing_images = sorted(set(labels) - set(images))
        print(f"{split}: {len(images)} images, {len(labels)} label files")
        if missing_labels or missing_images:
            failed = True
            print(f"  missing labels: {missing_labels[:5]} ({len(missing_labels)} total)")
            print(f"  missing images: {missing_images[:5]} ({len(missing_images)} total)")

        class_counts: Counter[int] = Counter()
        invalid = 0
        for stem, label_path in labels.items():
            for line in label_path.read_text().splitlines():
                parts = line.split()
                if len(parts) < 7:
                    invalid += 1
                    continue
                try:
                    class_id = int(parts[0])
                    coordinates = [float(value) for value in parts[1:]]
                except ValueError:
                    invalid += 1
                    continue
                if class_id not in (0, 1) or len(coordinates) % 2:
                    invalid += 1
                    continue
                if any(not math.isfinite(value) or value < 0 or value > 1 for value in coordinates):
                    invalid += 1
                    continue
                class_counts[class_id] += 1

            image_path = images.get(stem)
            if image_path and Image is not None:
                try:
                    with Image.open(image_path) as image:
                        image.verify()
                except Exception:
                    invalid += 1

        print(f"  instances: pothole={class_counts[0]}, crack={class_counts[1]}, invalid={invalid}")
        failed |= invalid > 0

    overlaps = {
        first: stems_by_split[first] & stems_by_split[second]
        for first, second in (("train", "val"), ("train", "test"), ("val", "test"))
    }
    for pair, stems in overlaps.items():
        if stems:
            failed = True
            print(f"  split overlap {pair}: {len(stems)}")

    print("Dataset audit passed." if not failed else "Dataset audit found problems.")
    return 1 if failed else 0


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--dataset",
        type=Path,
        default=Path("Pothole_Crack_Project/combined_yolo"),
    )
    args = parser.parse_args()
    raise SystemExit(audit(args.dataset.resolve()))
