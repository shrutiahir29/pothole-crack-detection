"""FastAPI backend for RoadWatch — Real-Time Pothole & Crack Detection.

Exposes YOLOv8 segmentation inference, image upload, duplicate-aware report
storage, live dashboard statistics, and transparent model performance metrics.
"""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Literal
from uuid import uuid4

from fastapi import FastAPI, File, Form, HTTPException, Query, UploadFile, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from PIL import Image
from io import BytesIO

try:
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import letter
    from reportlab.lib.styles import getSampleStyleSheet
    from reportlab.lib.utils import ImageReader
    from reportlab.platypus import Image as PDFImage, Paragraph, SimpleDocTemplate, Spacer, Table
except ImportError:
    colors = None

try:
    from backend import database
    from backend.config import BASE_DIR, settings
    from backend.detector import (
        InferenceResult,
        RoadDamageDetector,
        encode_jpeg_data_url,
        render_overlay_image,
        save_evidence_images,
    )
except ImportError:
    import database
    from config import BASE_DIR, settings
    from detector import (
        InferenceResult,
        RoadDamageDetector,
        encode_jpeg_data_url,
        render_overlay_image,
        save_evidence_images,
    )


# ---------------------------------------------------------------------------
# Singleton Detector & Application Lifespan
# ---------------------------------------------------------------------------
detector = RoadDamageDetector(
    model_path=settings.model_path,
    conf_threshold=settings.conf_threshold,
    imgsz=settings.imgsz,
)

SEVERITY_RANK: dict[str, int] = {"minor": 1, "moderate": 2, "severe": 3}
TRAINING_ARTIFACTS = {
    "training_report.md": BASE_DIR / "training_report.md",
    "results.png": BASE_DIR / "results.png",
    "confusion_matrix.png": BASE_DIR / "confusion_matrix.png",
    "val_predictions.jpg": BASE_DIR / "val_predictions.jpg",
}


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    """Initialize SQLite storage, evidence directory, and load YOLOv8 once."""
    settings.evidence_dir.mkdir(parents=True, exist_ok=True)
    database.init_db(settings.db_path)
    detector.load()
    yield


app = FastAPI(
    title=settings.app_name,
    description=(
        "Real-time road damage detection and reporting API powered by "
        "Ultralytics YOLOv8 segmentation, OpenCV, and SQLite."
    ),
    version=settings.app_version,
    lifespan=lifespan,
)

# Serve saved evidence and overlay images for dashboard & map popups
settings.evidence_dir.mkdir(parents=True, exist_ok=True)
app.mount(
    "/evidence",
    StaticFiles(directory=str(settings.evidence_dir)),
    name="evidence",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=list(settings.cors_origins),
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ---------------------------------------------------------------------------
# Pydantic Schemas
# ---------------------------------------------------------------------------
class DetectionCreate(BaseModel):
    """Legacy request payload for storing a raw detection row."""

    detection_type: Literal["pothole", "crack"]
    latitude: float
    longitude: float
    confidence: float
    image_path: str | None = None


class DetectionResponse(BaseModel):
    """Legacy response representation of a raw detection row."""

    id: int
    detection_type: Literal["pothole", "crack"]
    latitude: float | None = None
    longitude: float | None = None
    confidence: float | None = None
    image_path: str | None = None
    detected_at: str


class SegmentationDetection(BaseModel):
    """Single YOLOv8 segmentation prediction."""

    class_id: int
    class_name: Literal["pothole", "crack"]
    confidence: float
    severity: Literal["minor", "moderate", "severe"]
    mask_area_percent: float
    bbox: list[float]
    polygon: list[list[float]]
    polygon_normalized: list[list[float]]


class ReportOutcome(BaseModel):
    """Outcome of report persistence / duplicate prevention for a detected class."""

    report_id: str
    detection_type: Literal["pothole", "crack"]
    confidence: float
    severity: Literal["minor", "moderate", "severe"]
    mask_area_percent: float
    latitude: float | None = None
    longitude: float | None = None
    image_path: str | None = None
    overlay_image_path: str | None = None
    detected_at: str
    is_duplicate: bool
    duplicate_of: str | None = None
    distance_meters: float | None = None
    age_seconds: float | None = None


class PredictResponse(BaseModel):
    """Structured inference and report status returned by /predict."""

    image_width: int
    image_height: int
    inference_ms: float
    conf_threshold: float
    detections: list[SegmentationDetection]
    report_status: Literal["created", "duplicate", "no_detections", "skipped"]
    reports: list[ReportOutcome]


class UploadImageResponse(PredictResponse):
    """Extended /upload-image response including base64 preview images."""

    original_image_data_url: str
    overlay_image_data_url: str


class ReportRecord(BaseModel):
    """Persisted report item returned by /reports."""

    id: int
    report_id: str
    detection_type: Literal["pothole", "crack"]
    confidence: float
    severity: Literal["minor", "moderate", "severe"]
    mask_area_percent: float
    latitude: float | None = None
    longitude: float | None = None
    image_path: str | None = None
    overlay_image_path: str | None = None
    detected_at: str
    status: Literal["pending", "verified", "in_progress", "resolved"] = "pending"
    source: Literal["detected", "citizen"] = "detected"


class StatusUpdate(BaseModel):
    status: Literal["pending", "verified", "in_progress", "resolved"]


class ReportStats(BaseModel):
    """Aggregate report counts for dashboard summary cards."""

    total: int
    pothole: int
    crack: int
    minor: int
    moderate: int
    severe: int


class ReportsListResponse(BaseModel):
    """Response wrapper for GET /reports."""

    total: int
    filtered_count: int
    stats: ReportStats
    reports: list[ReportRecord]


# ---------------------------------------------------------------------------
# Internal Helpers
# ---------------------------------------------------------------------------
def _validate_inputs(
    latitude: float | None,
    longitude: float | None,
    conf_threshold: float | None,
) -> None:
    if (latitude is None) != (longitude is None):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Both latitude and longitude must be provided together.",
        )
    if latitude is not None and not (-90.0 <= latitude <= 90.0):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="latitude must be between -90 and 90.",
        )
    if longitude is not None and not (-180.0 <= longitude <= 180.0):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="longitude must be between -180 and 180.",
        )
    if conf_threshold is not None and not (0.0 < conf_threshold <= 1.0):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="conf_threshold must be greater than 0 and at most 1.0.",
        )


def _select_primary_by_class(
    detections: list[dict[str, Any]],
) -> dict[str, dict[str, Any]]:
    """Select the highest-severity, highest-confidence detection per class."""
    grouped: dict[str, dict[str, Any]] = {}
    for det in detections:
        cls = det["class_name"]
        current = grouped.get(cls)
        if current is None:
            grouped[cls] = det
            continue
        new_key = (SEVERITY_RANK.get(det["severity"], 0), det["confidence"])
        cur_key = (SEVERITY_RANK.get(current["severity"], 0), current["confidence"])
        if new_key > cur_key:
            grouped[cls] = det
    return grouped


def _process_inference_and_reports(
    image_bytes: bytes,
    latitude: float | None,
    longitude: float | None,
    conf_threshold: float | None,
    save_report: bool,
) -> tuple[InferenceResult, str, list[ReportOutcome]]:
    """Run segmentation inference and execute report persistence + deduplication."""
    _validate_inputs(latitude, longitude, conf_threshold)

    if not detector.model_loaded:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=detector.model_error
            or "YOLOv8 segmentation model is unavailable.",
        )

    try:
        result = detector.predict_image(image_bytes, conf_threshold=conf_threshold)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc
    except RuntimeError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(exc),
        ) from exc

    if not result.detections:
        return result, "no_detections", []

    if not save_report:
        return result, "skipped", []

    now_dt = datetime.now(timezone.utc)
    now_iso = now_dt.isoformat()
    grouped = _select_primary_by_class(result.detections)
    outcomes: list[ReportOutcome] = []
    overlay_bgr = None
    created_any = False

    for cls_name, det in grouped.items():
        duplicate = database.find_duplicate_report(
            detection_type=cls_name,
            latitude=latitude,
            longitude=longitude,
            reference_time=now_dt,
            distance_meters=settings.duplicate_distance_meters,
            time_seconds=settings.duplicate_time_seconds,
            db_path=settings.db_path,
        )

        if duplicate is not None:
            outcomes.append(
                ReportOutcome(
                    report_id=duplicate["report_id"],
                    detection_type=duplicate["detection_type"],
                    confidence=duplicate["confidence"],
                    severity=duplicate["severity"],
                    mask_area_percent=duplicate["mask_area_percent"],
                    latitude=duplicate["latitude"],
                    longitude=duplicate["longitude"],
                    image_path=duplicate["image_path"],
                    overlay_image_path=duplicate["overlay_image_path"],
                    detected_at=duplicate["detected_at"],
                    is_duplicate=True,
                    duplicate_of=duplicate["report_id"],
                    distance_meters=duplicate.get("distance_meters"),
                    age_seconds=duplicate.get("age_seconds"),
                )
            )
            continue

        if overlay_bgr is None:
            overlay_bgr = render_overlay_image(result.image_bgr, result.detections)

        report_id = f"RW-{now_dt.strftime('%Y%m%d%H%M%S')}-{uuid4().hex[:6].upper()}"
        orig_url, overlay_url = save_evidence_images(
            result.image_bgr,
            overlay_bgr,
            report_id=report_id,
            evidence_dir=settings.evidence_dir,
        )
        saved = database.insert_report(
            report_id=report_id,
            detection_type=cls_name,
            confidence=det["confidence"],
            severity=det["severity"],
            mask_area_percent=det["mask_area_percent"],
            latitude=latitude,
            longitude=longitude,
            image_path=orig_url,
            overlay_image_path=overlay_url,
            detected_at=now_iso,
            db_path=settings.db_path,
        )
        created_any = True
        outcomes.append(
            ReportOutcome(
                report_id=saved["report_id"],
                detection_type=saved["detection_type"],
                confidence=saved["confidence"],
                severity=saved["severity"],
                mask_area_percent=saved["mask_area_percent"],
                latitude=saved["latitude"],
                longitude=saved["longitude"],
                image_path=saved["image_path"],
                overlay_image_path=saved["overlay_image_path"],
                detected_at=saved["detected_at"],
                is_duplicate=False,
            )
        )

    report_status = "created" if created_any else "duplicate"
    return result, report_status, outcomes


# ---------------------------------------------------------------------------
# Core & Health Endpoints
# ---------------------------------------------------------------------------
@app.get("/", tags=["General"])
def read_root() -> dict[str, Any]:
    """Return application overview and model readiness status."""
    return {
        "message": "Welcome to the RoadWatch Real-Time Pothole & Crack Detection API",
        "status": "running",
        "version": settings.app_version,
        "model_loaded": detector.model_loaded,
    }


@app.get("/health", tags=["Health"])
def health_check() -> dict[str, Any]:
    """Confirm backend health, database status, model readiness, and thresholds."""
    return {
        "status": "ok" if detector.model_loaded else "degraded",
        "service": "roadwatch-backend",
        "version": settings.app_version,
        "model_loaded": detector.model_loaded,
        "model_path": str(settings.model_path),
        "model_error": detector.model_error,
        "classes": detector.class_names,
        "conf_threshold": settings.conf_threshold,
        "severity_thresholds": {
            "minor_max_percent": settings.severity_moderate_percent,
            "moderate_max_percent": settings.severity_severe_percent,
        },
        "duplicate_thresholds": {
            "distance_meters": settings.duplicate_distance_meters,
            "time_seconds": settings.duplicate_time_seconds,
        },
    }


# ---------------------------------------------------------------------------
# Inference & Upload Endpoints
# ---------------------------------------------------------------------------
@app.post("/predict", response_model=PredictResponse, tags=["Inference"])
async def predict(
    file: UploadFile = File(..., description="JPEG/PNG image frame from camera or device"),
    latitude: float | None = Form(default=None),
    longitude: float | None = Form(default=None),
    conf_threshold: float | None = Form(default=None),
    save_report: bool = Form(default=True),
) -> PredictResponse:
    """Run YOLOv8 segmentation on a camera frame and optionally store reports."""
    image_bytes = await file.read()
    result, report_status, outcomes = _process_inference_and_reports(
        image_bytes=image_bytes,
        latitude=latitude,
        longitude=longitude,
        conf_threshold=conf_threshold,
        save_report=save_report,
    )

    return PredictResponse(
        image_width=result.image_width,
        image_height=result.image_height,
        inference_ms=result.inference_ms,
        conf_threshold=result.conf_threshold,
        detections=[SegmentationDetection(**d) for d in result.detections],
        report_status=report_status,
        reports=outcomes,
    )


@app.post("/upload-image", response_model=UploadImageResponse, tags=["Inference"])
async def upload_image(
    file: UploadFile = File(..., description="Uploaded road image from phone or computer"),
    latitude: float | None = Form(default=None),
    longitude: float | None = Form(default=None),
    conf_threshold: float | None = Form(default=None),
    save_report: bool = Form(default=True),
) -> UploadImageResponse:
    """Run segmentation on an uploaded image and return preview overlays + report status."""
    image_bytes = await file.read()
    result, report_status, outcomes = _process_inference_and_reports(
        image_bytes=image_bytes,
        latitude=latitude,
        longitude=longitude,
        conf_threshold=conf_threshold,
        save_report=save_report,
    )

    overlay_bgr = render_overlay_image(result.image_bgr, result.detections)
    return UploadImageResponse(
        image_width=result.image_width,
        image_height=result.image_height,
        inference_ms=result.inference_ms,
        conf_threshold=result.conf_threshold,
        detections=[SegmentationDetection(**d) for d in result.detections],
        report_status=report_status,
        reports=outcomes,
        original_image_data_url=encode_jpeg_data_url(result.image_bgr),
        overlay_image_data_url=encode_jpeg_data_url(overlay_bgr),
    )


# ---------------------------------------------------------------------------
# Reports & Metrics Endpoints
# ---------------------------------------------------------------------------
@app.get("/reports", response_model=ReportsListResponse, tags=["Reports"])
def list_reports(
    detection_type: Literal["pothole", "crack"] | None = Query(default=None),
    severity: Literal["minor", "moderate", "severe"] | None = Query(default=None),
    limit: int = Query(default=200, ge=1, le=1000),
) -> ReportsListResponse:
    """Retrieve persisted RoadWatch reports and aggregate dashboard statistics."""
    try:
        reports = database.get_reports(
            detection_type=detection_type,
            severity=severity,
            limit=limit,
            db_path=settings.db_path,
        )
        stats = database.get_report_stats(db_path=settings.db_path)
    except RuntimeError as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=str(exc),
        ) from exc

    return ReportsListResponse(
        total=stats["total"],
        filtered_count=len(reports),
        stats=ReportStats(**stats),
        reports=[ReportRecord(**r) for r in reports],
    )


@app.post("/reports/{report_id}/status", response_model=ReportRecord, tags=["Reports"])
def update_report_status(report_id: str, payload: StatusUpdate) -> ReportRecord:
    try:
        updated = database.update_report_status(
            report_id,
            payload.status,
            db_path=settings.db_path,
        )
    except (RuntimeError, ValueError) as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc
    if updated is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Report not found.")
    return ReportRecord(**updated)


@app.post("/reports/citizen", response_model=ReportRecord, tags=["Reports"])
async def create_citizen_report(
    file: UploadFile = File(...),
    detection_type: Literal["pothole", "crack"] = Form(...),
    severity: Literal["minor", "moderate", "severe"] = Form("minor"),
    latitude: float = Form(...),
    longitude: float = Form(...),
) -> ReportRecord:
    _validate_inputs(latitude, longitude, None)
    image_bytes = await file.read()
    if not image_bytes:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Image file is empty.")

    settings.evidence_dir.mkdir(parents=True, exist_ok=True)
    report_id = f"CW-{datetime.now(timezone.utc).strftime('%Y%m%d%H%M%S')}-{uuid4().hex[:6].upper()}"
    filename = f"{report_id}_original.jpg"
    image_path = settings.evidence_dir / filename
    try:
        with Image.open(BytesIO(image_bytes)) as image:
            image.convert("RGB").save(image_path, format="JPEG", quality=90)
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid image file.") from exc

    saved = database.insert_report(
        report_id=report_id,
        detection_type=detection_type,
        confidence=0.0,
        severity=severity,
        mask_area_percent=0.0,
        latitude=latitude,
        longitude=longitude,
        image_path=f"/evidence/{filename}",
        detected_at=datetime.now(timezone.utc).isoformat(),
        status_value="pending",
        source="citizen",
        db_path=settings.db_path,
    )
    return ReportRecord(**saved)


@app.get("/reports/pdf", tags=["Reports"])
def download_reports_pdf() -> Response:
    if colors is None:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="PDF support is not installed.")
    reports = database.get_reports(limit=1000, db_path=settings.db_path)
    buffer = BytesIO()
    doc = SimpleDocTemplate(buffer, pagesize=letter)
    styles = getSampleStyleSheet()
    story = [
        Paragraph("RoadWatch Road Damage Report", styles["Title"]),
        Paragraph(f"Generated: {datetime.now(timezone.utc).isoformat()}", styles["Normal"]),
        Spacer(1, 16),
    ]
    story.append(Paragraph(f"Total reports: {len(reports)}", styles["Heading2"]))
    for report in reports:
        story.append(Spacer(1, 12))
        story.append(Paragraph(report["report_id"], styles["Heading3"]))
        story.append(
            Paragraph(
                f"{report['detection_type'].title()} | Severity: {report['severity']} | "
                f"Status: {report.get('status', 'pending')} | Source: {report.get('source', 'detected')}<br/>"
                f"Coordinates: {report.get('latitude')}, {report.get('longitude')}<br/>"
                f"Timestamp: {report['detected_at']}",
                styles["Normal"],
            )
        )
        image_path = report.get("overlay_image_path") or report.get("image_path")
        if image_path:
            disk_path = settings.evidence_dir / Path(image_path).name
            if disk_path.is_file():
                try:
                    image = PDFImage(str(disk_path), width=240, height=150)
                    story.append(image)
                except Exception:
                    pass
    doc.build(story)
    return Response(
        content=buffer.getvalue(),
        media_type="application/pdf",
        headers={"Content-Disposition": 'attachment; filename="roadwatch-report.pdf"'},
    )


@app.get("/metrics", tags=["Metrics"])
def get_metrics() -> dict[str, Any]:
    """Return held-out model evaluation metrics, disclosures, and live report counts."""
    live_stats = database.get_report_stats(db_path=settings.db_path)
    return {
        "model": {
            "name": "YOLOv8s-seg (640px)",
            "weights_path": str(settings.model_path),
            "loaded": detector.model_loaded,
            "error": detector.model_error,
            "weights_available": settings.model_path.is_file(),
            "input_size": settings.imgsz,
            "default_conf_threshold": settings.conf_threshold,
            "classes": {"0": "pothole", "1": "crack"},
        },
        "held_out_test_metrics": [
            {
                "class_name": "Pothole",
                "test_images": 80,
                "mask_map50": 0.931,
                "mask_map50_95": 0.649,
            },
            {
                "class_name": "Crack",
                "test_images": 20,
                "mask_map50": 0.0297,
                "mask_map50_95": 0.00808,
            },
            {
                "class_name": "Overall",
                "test_images": 100,
                "mask_map50": 0.481,
                "mask_map50_95": 0.328,
            },
        ],
        "disclosures": {
            "crack_limitation": (
                "Crack segmentation performance on the held-out 640px test set is weak "
                "(Mask mAP50 = 0.0297, Mask mAP50-95 = 0.00808). Crack predictions "
                "must undergo manual verification before maintenance action."
            ),
            "severity_heuristic": (
                "Severity classification (Minor < 1%, Moderate 1% to < 5%, Severe >= 5% "
                "of image area) is a prototype image-area heuristic and not a certified "
                "civil-engineering structural assessment."
            ),
        },
        "thresholds": {
            "confidence": settings.conf_threshold,
            "severity_moderate_percent": settings.severity_moderate_percent,
            "severity_severe_percent": settings.severity_severe_percent,
            "duplicate_distance_meters": settings.duplicate_distance_meters,
            "duplicate_time_seconds": settings.duplicate_time_seconds,
        },
        "live_stats": live_stats,
    }


@app.get("/artifacts/{artifact_name}", tags=["Metrics"])
def get_training_artifact(artifact_name: str) -> FileResponse:
    """Serve only the published training report and evaluation visualizations."""
    artifact_path = TRAINING_ARTIFACTS.get(artifact_name)
    if artifact_path is None or not artifact_path.is_file():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Training artifact not found.",
        )
    return FileResponse(path=artifact_path)


@app.get("/model/weights", tags=["Metrics"])
def download_model_weights() -> FileResponse:
    """Download the configured production model weights."""
    if not settings.model_path.is_file():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Configured model weights are not available.",
        )
    return FileResponse(
        path=settings.model_path,
        media_type="application/octet-stream",
        filename="best_model_640px.pt",
    )


# ---------------------------------------------------------------------------
# Legacy Detection Endpoints (kept for compatibility)
# ---------------------------------------------------------------------------
@app.post(
    "/detections",
    response_model=DetectionResponse,
    status_code=status.HTTP_201_CREATED,
    tags=["Legacy Detections"],
)
def create_detection(payload: DetectionCreate) -> DetectionResponse:
    """Validate and save a raw detection row to the legacy detections table."""
    detection_id = database.insert_detection(
        detection_type=payload.detection_type,
        latitude=payload.latitude,
        longitude=payload.longitude,
        confidence=payload.confidence,
        image_path=payload.image_path,
        db_path=settings.db_path,
    )
    saved = database.get_detection_by_id(detection_id, db_path=settings.db_path)
    if saved is None:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Detection was inserted but could not be retrieved.",
        )
    return DetectionResponse(**saved)


@app.get(
    "/detections",
    response_model=list[DetectionResponse],
    tags=["Legacy Detections"],
)
def list_detections() -> list[DetectionResponse]:
    """Retrieve all raw detection rows from the legacy detections table."""
    records = database.get_all_detections(db_path=settings.db_path)
    return [DetectionResponse(**record) for record in records]


@app.get(
    "/detections/{detection_id}",
    response_model=DetectionResponse,
    tags=["Legacy Detections"],
)
def get_detection(detection_id: int) -> DetectionResponse:
    """Retrieve a single raw detection row by ID."""
    record = database.get_detection_by_id(detection_id, db_path=settings.db_path)
    if record is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Detection with ID {detection_id} not found.",
        )
    return DetectionResponse(**record)
