"""FastAPI backend foundation for Real-Time Pothole & Crack Detection.

This module initializes the core FastAPI application, configures CORS for local
frontend development, and exposes basic status and health-check endpoints.
Model inference, camera streaming, GPS, database, and dashboard features will
be added in subsequent milestones.
"""

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

# ---------------------------------------------------------------------------
# Application Initialization
# ---------------------------------------------------------------------------
app = FastAPI(
    title="Real-Time Pothole & Crack Detection API",
    description=(
        "Backend API for an AI-powered road monitoring system that detects "
        "potholes and road cracks from a mobile camera stream."
    ),
    version="0.1.0",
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
