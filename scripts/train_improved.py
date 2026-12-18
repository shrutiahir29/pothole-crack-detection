from __future__ import annotations

import argparse
from pathlib import Path


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Train a higher-resolution RoadWatch YOLO segmentation model."
    )
    parser.add_argument(
        "--data",
        type=Path,
        default=Path("Pothole_Crack_Project/combined_yolo/data.yaml"),
    )
    parser.add_argument("--model", default="yolov8m-seg.pt")
    parser.add_argument("--imgsz", type=int, default=1280)
    parser.add_argument("--epochs", type=int, default=150)
    parser.add_argument("--batch", type=int, default=4)
    parser.add_argument("--device", default="0")
    parser.add_argument(
        "--project",
        type=Path,
        default=Path("Pothole_Crack_Project/training_results"),
    )
    parser.add_argument("--name", default="pothole_crack_yolov8m_seg_1280")
    args = parser.parse_args()

    try:
        from ultralytics import YOLO
    except ImportError as exc:
        raise SystemExit(
            "Ultralytics is not installed. Install project training dependencies "
            "(for example: pip install ultralytics) before retraining."
        ) from exc

    data = args.data.resolve()
    if not data.is_file():
        raise SystemExit(f"Dataset config not found: {data}")

    model = YOLO(args.model)
    model.train(
        task="segment",
        data=str(data),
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
        mixup=0.1,
        copy_paste=0.1,
        hsv_h=0.015,
        hsv_s=0.7,
        hsv_v=0.4,
        degrees=5,
        translate=0.1,
        scale=0.5,
        fliplr=0.5,
        flipud=0.0,
        erasing=0.2,
        box=7.5,
        cls=0.7,
        dfl=1.5,
        plots=True,
    )


if __name__ == "__main__":
    main()
