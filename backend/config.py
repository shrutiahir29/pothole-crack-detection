"""Configuration settings for the RoadWatch backend.

All tunable thresholds, paths, and deployment options are loaded from
environment variables with sensible defaults for local development and
Render deployment.
"""

from dataclasses import dataclass
import os
from pathlib import Path

BASE_DIR: Path = Path(__file__).resolve().parent.parent
BACKEND_DIR: Path = Path(__file__).resolve().parent


def _resolve_path(raw_path: str, default_base: Path = BASE_DIR) -> Path:
    path = Path(raw_path)
    return path if path.is_absolute() else (default_base / path).resolve()


def _storage_path_is_writable(path: Path) -> bool:
    try:
        path.mkdir(parents=True, exist_ok=True)
        probe = path / ".roadwatch-write-test"
        probe.touch()
        probe.unlink()
        return True
    except (OSError, PermissionError):
        return False


def _resolve_storage_path(raw_path: str, fallback: Path) -> Path:
    resolved = _resolve_path(raw_path)
    if _storage_path_is_writable(resolved):
        return resolved
    fallback.parent.mkdir(parents=True, exist_ok=True)
    return fallback


def _parse_db_path() -> Path:
    """Resolve SQLite database path from ROADWATCH_DB_PATH or DATABASE_URL."""
    explicit_path = os.getenv("ROADWATCH_DB_PATH") or os.getenv("DATABASE_PATH")
    if explicit_path:
        resolved = _resolve_path(explicit_path)
        if _storage_path_is_writable(resolved.parent):
            return resolved
        fallback = (BACKEND_DIR / "pothole_detection.db").resolve()
        fallback.parent.mkdir(parents=True, exist_ok=True)
        return fallback

    database_url = os.getenv("DATABASE_URL", "").strip()
    if database_url.startswith("sqlite:///"):
        sqlite_target = database_url.removeprefix("sqlite:///")
        if sqlite_target:
            resolved = _resolve_path(sqlite_target)
            if _storage_path_is_writable(resolved.parent):
                return resolved

    return (BACKEND_DIR / "pothole_detection.db").resolve()


def _parse_evidence_dir() -> Path:
    raw_path = os.getenv("ROADWATCH_EVIDENCE_DIR", "backend/evidence")
    resolved = _resolve_path(raw_path)
    if _storage_path_is_writable(resolved):
        return resolved
    fallback = (BACKEND_DIR / "evidence").resolve()
    fallback.mkdir(parents=True, exist_ok=True)
    return fallback


def _parse_cors_origins() -> list[str]:
    raw = os.getenv("CORS_ORIGINS", "*").strip()
    if not raw or raw == "*":
        return ["*"]
    return [origin.strip() for origin in raw.split(",") if origin.strip()]


@dataclass(frozen=True)
class Settings:
    """Immutable application settings loaded from environment variables."""

    app_name: str = "RoadWatch API"
    app_version: str = "1.0.0"
    model_path: Path = _resolve_path(
        os.getenv("MODEL_PATH", "weights/best_model_640px.pt")
    )
    conf_threshold: float = float(os.getenv("MODEL_CONF_THRESHOLD", "0.20"))
    crack_conf_threshold: float = float(
        os.getenv("CRACK_CONF_THRESHOLD", "0.05")
    )
    imgsz: int = int(os.getenv("MODEL_IMGSZ", "640"))
    severity_moderate_percent: float = float(
        os.getenv("SEVERITY_MODERATE_PERCENT", "1.0")
    )
    severity_severe_percent: float = float(
        os.getenv("SEVERITY_SEVERE_PERCENT", "5.0")
    )
    duplicate_distance_meters: float = float(
        os.getenv("DUPLICATE_DISTANCE_METERS", "15.0")
    )
    duplicate_time_seconds: int = int(
        os.getenv("DUPLICATE_TIME_SECONDS", "120")
    )
    db_path: Path = _parse_db_path()
    evidence_dir: Path = _parse_evidence_dir()
    cors_origins: tuple[str, ...] = tuple(_parse_cors_origins())


settings = Settings()
