"""FastAPI backend for Real-Time Pothole & Crack Detection.

This module initializes the FastAPI application, configures CORS for local
frontend development, initializes the SQLite database on startup, and exposes
core health and detection persistence endpoints.
"""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Literal

from fastapi import FastAPI, HTTPException, status
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

try:
    from backend import database
except ImportError:
    import database


# ---------------------------------------------------------------------------
# Application Lifespan & Initialization
# ---------------------------------------------------------------------------
@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    """Ensure the SQLite database and detections table exist on startup."""
    database.init_db()
    yield


app = FastAPI(
    title="Real-Time Pothole & Crack Detection API",
    description=(
        "Backend API for an AI-powered road monitoring system that detects "
        "potholes and road cracks from a mobile camera stream."
    ),
    version="0.1.0",
    lifespan=lifespan,
)

# ---------------------------------------------------------------------------
# CORS Configuration
# ---------------------------------------------------------------------------
# Allow requests from any local frontend origin during development (e.g.,
# Live Server, python -m http.server, or file:// pages). Restrict this list
# to specific trusted origins before deploying to production.
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ---------------------------------------------------------------------------
# Pydantic Schemas
# ---------------------------------------------------------------------------
class DetectionCreate(BaseModel):
    """Request payload for storing a road damage detection."""

    detection_type: Literal["pothole", "crack"] = Field(
        ...,
        description="Type of road defect detected ('pothole' or 'crack').",
    )
    latitude: float = Field(..., description="GPS latitude coordinate.")
    longitude: float = Field(..., description="GPS longitude coordinate.")
    confidence: float = Field(..., description="Detection confidence score.")
    image_path: str | None = Field(
        default=None,
        description="Optional path to the saved detection image.",
    )


class DetectionResponse(BaseModel):
    """Response representation of a persisted detection record."""

    id: int
    detection_type: Literal["pothole", "crack"]
    latitude: float | None = None
    longitude: float | None = None
    confidence: float | None = None
    image_path: str | None = None
    detected_at: str


# ---------------------------------------------------------------------------
# Core Routes
# ---------------------------------------------------------------------------
@app.get("/", tags=["General"])
def read_root() -> dict[str, str]:
    """Return a welcome message and the current application status."""
    return {
        "message": "Welcome to the Real-Time Pothole & Crack Detection API",
        "status": "running",
        "version": app.version,
    }


@app.get("/health", tags=["Health"])
def health_check() -> dict[str, str]:
    """Confirm that the backend service is running and responsive."""
    return {
        "status": "ok",
        "service": "pothole-crack-detection-backend",
    }


# ---------------------------------------------------------------------------
# Detection Routes
# ---------------------------------------------------------------------------
@app.post(
    "/detections",
    response_model=DetectionResponse,
    status_code=status.HTTP_201_CREATED,
    tags=["Detections"],
)
def create_detection(payload: DetectionCreate) -> DetectionResponse:
    """Validate and save a new pothole or crack detection to SQLite."""
    try:
        detection_id = database.insert_detection(
            detection_type=payload.detection_type,
            latitude=payload.latitude,
            longitude=payload.longitude,
            confidence=payload.confidence,
            image_path=payload.image_path,
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=str(exc),
        ) from exc
    except RuntimeError as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=str(exc),
        ) from exc

    saved = database.get_detection_by_id(detection_id)
    if saved is None:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Detection was inserted but could not be retrieved.",
        )
    return DetectionResponse(**saved)


@app.get(
    "/detections",
    response_model=list[DetectionResponse],
    tags=["Detections"],
)
def list_detections() -> list[DetectionResponse]:
    """Retrieve all saved detections ordered from newest to oldest."""
    try:
        records = database.get_all_detections()
        return [DetectionResponse(**record) for record in records]
    except RuntimeError as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=str(exc),
        ) from exc


@app.get(
    "/detections/{detection_id}",
    response_model=DetectionResponse,
    tags=["Detections"],
)
def get_detection(detection_id: int) -> DetectionResponse:
    """Retrieve a single detection record by its numeric ID."""
    try:
        record = database.get_detection_by_id(detection_id)
    except RuntimeError as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=str(exc),
        ) from exc

    if record is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Detection with ID {detection_id} not found.",
        )
    return DetectionResponse(**record)
