"""YOLOv8 segmentation inference, polygon extraction, severity scoring, and overlay rendering."""

import base64
from dataclasses import dataclass
from pathlib import Path
import threading
import time
from typing import Any

import cv2
import numpy as np
from ultralytics import YOLO

try:
    from backend.config import settings
except ImportError:
    from config import settings


# BGR colors matching RoadWatch severity UI indicators
SEVERITY_BGR: dict[str, tuple[int, int, int]] = {
    "minor": (191, 212, 45),     # Teal (#2DD4BF)
    "moderate": (11, 158, 245),  # Amber (#F59E0B)
    "severe": (68, 68, 239),     # Red (#EF4444)
}


@dataclass
class InferenceResult:
    """Structured output returned by RoadDamageDetector.predict_image."""

    image_bgr: np.ndarray
    image_width: int
    image_height: int
    inference_ms: float
    conf_threshold: float
    detections: list[dict[str, Any]]


class RoadDamageDetector:
    """Manages loading and running the trained YOLOv8 segmentation model."""

    def __init__(
        self,
        model_path: Path = settings.model_path,
        conf_threshold: float = settings.conf_threshold,
        imgsz: int = settings.imgsz,
    ) -> None:
        self.model_path = Path(model_path)
        self.default_conf = conf_threshold
        self.crack_conf_threshold = settings.crack_conf_threshold
        self.imgsz = imgsz
        self.model: YOLO | None = None
        self.model_loaded: bool = False
        self.model_error: str | None = None
        self.class_names: dict[int, str] = {0: "pothole", 1: "crack"}
        self._lock = threading.Lock()

    def load(self) -> None:
        """Load the trained YOLOv8 segmentation weights once at startup."""
        if not self.model_path.exists():
            self.model = None
            self.model_loaded = False
            self.model_error = (
                f"Trained model weights not found at '{self.model_path}'. "
                "Please place your trained model at 'weights/best_model_640px.pt' "
                "or configure the MODEL_PATH environment variable."
            )
            return

        try:
            model = YOLO(str(self.model_path))
            if getattr(model, "task", None) != "segment":
                raise RuntimeError(
                    f"Expected a YOLOv8 segmentation model ('segment'), got {model.task!r}."
                )

            if isinstance(model.names, dict) and model.names:
                self.class_names = {
                    int(k): str(v).lower() for k, v in model.names.items()
                }

            # Warm up once on a blank frame so the first live frame is fast.
            dummy = np.zeros((self.imgsz, self.imgsz, 3), dtype=np.uint8)
            model.predict(
                source=dummy,
                conf=min(self.default_conf, self.crack_conf_threshold),
                imgsz=self.imgsz,
                retina_masks=True,
                verbose=False,
            )

            self.model = model
            self.model_loaded = True
            self.model_error = None
        except Exception as exc:
            self.model = None
            self.model_loaded = False
            self.model_error = f"Failed to load YOLOv8 model at '{self.model_path}': {exc}"

    @staticmethod
    def classify_severity(area_percent: float) -> str:
        """Estimate prototype damage severity from mask area percentage.

        Note: This is a prototype image-area heuristic, not a certified
        civil-engineering assessment.
        """
        if area_percent < settings.severity_moderate_percent:
            return "minor"
        if area_percent < settings.severity_severe_percent:
            return "moderate"
        return "severe"

    def predict_image(
        self,
        image_bytes: bytes,
        conf_threshold: float | None = None,
    ) -> InferenceResult:
        """Decode image bytes and run YOLOv8 segmentation inference."""
        if not self.model_loaded or self.model is None:
            raise RuntimeError(
                self.model_error
                or "YOLOv8 segmentation model is not loaded."
            )

        if not image_bytes:
            raise ValueError("Uploaded image file is empty.")

        np_buf = np.frombuffer(image_bytes, dtype=np.uint8)
        image_bgr = cv2.imdecode(np_buf, cv2.IMREAD_COLOR)
        if image_bgr is None or image_bgr.size == 0:
            raise ValueError("Unable to decode image. Upload a valid JPEG, PNG, or WebP file.")

        height, width = image_bgr.shape[:2]
        total_pixels = float(height * width)
        conf = self.default_conf if conf_threshold is None else float(conf_threshold)

        model_conf = min(conf, self.crack_conf_threshold)
        with self._lock:
            start = time.perf_counter()
            results = self.model.predict(
                source=image_bgr,
                conf=model_conf,
                imgsz=self.imgsz,
                retina_masks=True,
                verbose=False,
            )
            inference_ms = round((time.perf_counter() - start) * 1000.0, 2)

        detections: list[dict[str, Any]] = []
        result = results[0] if results else None

        if result is not None and result.boxes is not None and len(result.boxes) > 0:
            masks_data = result.masks.data if result.masks is not None else None
            masks_xy = result.masks.xy if result.masks is not None else None
            masks_xyn = result.masks.xyn if result.masks is not None else None

            for idx, box in enumerate(result.boxes):
                class_id = int(box.cls[0].item())
                raw_name = self.class_names.get(class_id, str(class_id)).lower()
                if raw_name not in ("pothole", "crack"):
                    continue
                confidence = round(float(box.conf[0].item()), 4)
                required_conf = (
                    conf if raw_name == "pothole" else self.crack_conf_threshold
                )
                if confidence < required_conf:
                    continue
                bbox = [round(float(v), 2) for v in box.xyxy[0].tolist()]

                polygon: list[list[float]] = []
                polygon_normalized: list[list[float]] = []
                if masks_xy is not None and idx < len(masks_xy):
                    polygon = [
                        [round(float(pt[0]), 2), round(float(pt[1]), 2)]
                        for pt in masks_xy[idx]
                    ]
                if masks_xyn is not None and idx < len(masks_xyn):
                    polygon_normalized = [
                        [round(float(pt[0]), 5), round(float(pt[1]), 5)]
                        for pt in masks_xyn[idx]
                    ]

                area_percent = 0.0
                if masks_data is not None and idx < len(masks_data):
                    mask_np = masks_data[idx].cpu().numpy()
                    if mask_np.shape[:2] != (height, width):
                        mask_np = cv2.resize(
                            mask_np,
                            (width, height),
                            interpolation=cv2.INTER_NEAREST,
                        )
                    mask_pixels = float(np.count_nonzero(mask_np > 0.5))
                    area_percent = round((mask_pixels / total_pixels) * 100.0, 3)
                elif len(polygon) >= 3:
                    contour = np.array(polygon, dtype=np.float32)
                    area_px = float(cv2.contourArea(contour))
                    area_percent = round((area_px / total_pixels) * 100.0, 3)

                severity = self.classify_severity(area_percent)

                detections.append(
                    {
                        "class_id": class_id,
                        "class_name": raw_name,
                        "confidence": confidence,
                        "severity": severity,
                        "mask_area_percent": area_percent,
                        "bbox": bbox,
                        "polygon": polygon,
                        "polygon_normalized": polygon_normalized,
                    }
                )

        return InferenceResult(
            image_bgr=image_bgr,
            image_width=width,
            image_height=height,
            inference_ms=inference_ms,
            conf_threshold=conf,
            detections=detections,
        )


def render_overlay_image(
    image_bgr: np.ndarray,
    detections: list[dict[str, Any]],
) -> np.ndarray:
    """Draw colored segmentation mask polygons, outlines, and labels onto an image copy."""
    canvas = image_bgr.copy()
    if not detections:
        return canvas

    overlay = canvas.copy()
    height, width = canvas.shape[:2]
    font_scale = max(0.45, min(width, height) / 900.0)
    thickness = max(1, int(round(font_scale * 2.2)))

    for det in detections:
        color = SEVERITY_BGR.get(det["severity"], (191, 212, 45))
        polygon = det.get("polygon") or []
        if len(polygon) >= 3:
            pts = np.array(polygon, dtype=np.int32).reshape((-1, 1, 2))
            cv2.fillPoly(overlay, [pts], color)

    cv2.addWeighted(overlay, 0.38, canvas, 0.62, 0.0, dst=canvas)

    for det in detections:
        color = SEVERITY_BGR.get(det["severity"], (191, 212, 45))
        polygon = det.get("polygon") or []
        if len(polygon) >= 3:
            pts = np.array(polygon, dtype=np.int32).reshape((-1, 1, 2))
            cv2.polylines(canvas, [pts], isClosed=True, color=color, thickness=2)

        x1, y1, _, _ = [int(round(v)) for v in det["bbox"]]
        label = (
            f"{det['class_name'].upper()} "
            f"{int(round(det['confidence'] * 100))}% "
            f"[{det['severity'].upper()}]"
        )
        (tw, th), baseline = cv2.getTextSize(
            label, cv2.FONT_HERSHEY_SIMPLEX, font_scale, thickness
        )
        label_y = max(th + 10, y1)
        label_x = max(0, min(x1, width - tw - 12))

        cv2.rectangle(
            canvas,
            (label_x, label_y - th - 10),
            (label_x + tw + 10, label_y + baseline - 2),
            (23, 15, 11),
            -1,
        )
        cv2.rectangle(
            canvas,
            (label_x, label_y - th - 10),
            (label_x + tw + 10, label_y + baseline - 2),
            color,
            1,
        )
        cv2.putText(
            canvas,
            label,
            (label_x + 5, label_y - 5),
            cv2.FONT_HERSHEY_SIMPLEX,
            font_scale,
            (255, 255, 255),
            thickness,
            cv2.LINE_AA,
        )

    return canvas


def encode_jpeg_data_url(image_bgr: np.ndarray, quality: int = 85) -> str:
    """Encode a BGR OpenCV image into a base64 JPEG data URL."""
    ok, buf = cv2.imencode(".jpg", image_bgr, [int(cv2.IMWRITE_JPEG_QUALITY), quality])
    if not ok:
        raise RuntimeError("Failed to encode image as JPEG.")
    encoded = base64.b64encode(buf.tobytes()).decode("ascii")
    return f"data:image/jpeg;base64,{encoded}"


def save_evidence_images(
    original_bgr: np.ndarray,
    overlay_bgr: np.ndarray,
    report_id: str,
    evidence_dir: Path = settings.evidence_dir,
) -> tuple[str, str]:
    """Save original and overlay evidence JPEGs and return their API URL paths."""
    evidence_dir.mkdir(parents=True, exist_ok=True)
    orig_name = f"{report_id}_original.jpg"
    overlay_name = f"{report_id}_overlay.jpg"

    orig_path = evidence_dir / orig_name
    overlay_path = evidence_dir / overlay_name

    if not cv2.imwrite(str(orig_path), original_bgr, [int(cv2.IMWRITE_JPEG_QUALITY), 88]):
        raise RuntimeError(f"Failed to save original evidence image to {orig_path}.")
    if not cv2.imwrite(str(overlay_path), overlay_bgr, [int(cv2.IMWRITE_JPEG_QUALITY), 88]):
        raise RuntimeError(f"Failed to save overlay evidence image to {overlay_path}.")

    return f"/evidence/{orig_name}", f"/evidence/{overlay_name}"
