from __future__ import annotations

import argparse
from pathlib import Path


IMAGE_SUFFIXES = {".jpg", ".jpeg", ".png", ".bmp", ".webp"}


def contains_class(label_path: Path, class_id: int) -> bool:
    if not label_path.is_file():
        return False
    for line in label_path.read_text().splitlines():
        fields = line.split()
        if fields and fields[0].isdigit() and int(fields[0]) == class_id:
            return True
    return False

def write_image_list(
    dataset: Path,
    split: str,
    crack_repeat: int,
) -> list[Path]:
    images_dir = dataset / "images" / split
    labels_dir = dataset / "labels" / split
    if not images_dir.is_dir():
        raise SystemExit(f"Missing image directory: {images_dir}")

    entries: list[Path] = []
    for image_path in sorted(
        path for path in images_dir.iterdir()
        if path.is_file() and path.suffix.lower() in IMAGE_SUFFIXES
    ):
        label_path = labels_dir / f"{image_path.stem}.txt"
        repeat = crack_repeat if contains_class(label_path, 1) else 1
        entries.extend([image_path.resolve()] * repeat)
    return entries


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Train a crack-focused YOLOv8-seg model from the combined dataset."
    )
    parser.add_argument(
        "--dataset",
        type=Path,
        default=Path("Pothole_Crack_Project/combined_yolo"),
    )
    parser.add_argument("--model", default="yolov8m-seg.pt")
    parser.add_argument("--imgsz", type=int, default=1280)
    parser.add_argument("--epochs", type=int, default=150)
    parser.add_argument("--batch", type=int, default=2)
    parser.add_argument("--device", default="0")
    parser.add_argument("--crack-repeat", type=int, default=2)
    parser.add_argument(
        "--project",
        type=Path,
        default=Path("Pothole_Crack_Project/training_results"),
    )
    parser.add_argument("--name", default="pothole_crack_yolov8m_seg_crack_focused")
    args = parser.parse_args()

    try:
        from ultralytics import YOLO
    except ImportError as exc:
        raise SystemExit(
            "Ultralytics is not installed. Install a supported Python/Ultralytics "
            "environment with PyTorch before retraining."
        ) from exc

    dataset = args.dataset.resolve()
    train_entries = write_image_list(dataset, "train", args.crack_repeat)
    val_entries = write_image_list(dataset, "val", 1)
    test_entries = write_image_list(dataset, "test", 1)
    if not train_entries or not val_entries:
        raise SystemExit("The dataset is missing train or validation images.")

    output_dir = args.project.resolve() / "_crack_focused_lists"
    output_dir.mkdir(parents=True, exist_ok=True)
    train_list = output_dir / "train.txt"
    val_list = output_dir / "val.txt"
    test_list = output_dir / "test.txt"
    train_list.write_text("".join(f"{path}\n" for path in train_entries))
    val_list.write_text("".join(f"{path}\n" for path in val_entries))
    test_list.write_text("".join(f"{path}\n" for path in test_entries))

    data_yaml = output_dir / "data.yaml"
    data_yaml.write_text(
        f"path: {dataset}\n"
        f"train: {train_list}\n"
        f"val: {val_list}\n"
        f"test: {test_list}\n"
        "nc: 2\n"
        "names:\n"
        "  0: pothole\n"
        "  1: crack\n"
    )

    model = YOLO(args.model)
    model.train(
        task="segment",
        data=str(data_yaml),
        epochs=args.epochs,
        imgsz=args.imgsz,
        batch=args.batch,
        device=args.device,
        workers=4,
        project=str(args.project),
        name=args.name,
        exist_ok=False,
        pretrained=True,
        seed=0,
        deterministic=True,
        patience=30,
        save=True,
        save_period=10,
        amp=True,
        close_mosaic=15,
        cos_lr=True,
        lr0=0.005,
        lrf=0.01,
        mosaic=0.8,
        mixup=0.05,
        copy_paste=0.1,
        hsv_h=0.01,
        hsv_s=0.5,
        hsv_v=0.3,
        degrees=5,
        translate=0.1,
        scale=0.5,
        fliplr=0.5,
        flipud=0.2,
        erasing=0.15,
        box=7.5,
        cls=1.2,
        dfl=1.5,
        plots=True,
    )


if __name__ == "__main__":
    main()
