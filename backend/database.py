"""SQLite database layer for RoadWatch.

Manages connection lifecycle, table initialization, report persistence,
dashboard statistics, and spatial-temporal duplicate report detection.
Uses Python's built-in sqlite3 module and supports deployable DB paths via
environment configuration.
"""

from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
import math
from pathlib import Path
import sqlite3
from typing import Any, Iterator

try:
    from backend.config import settings
except ImportError:
    from config import settings

# ---------------------------------------------------------------------------
# Database Configuration
# ---------------------------------------------------------------------------
DB_PATH: Path = settings.db_path
VALID_DETECTION_TYPES: tuple[str, ...] = ("pothole", "crack")
VALID_SEVERITIES: tuple[str, ...] = ("minor", "moderate", "severe")

CREATE_DETECTIONS_TABLE_SQL = """
CREATE TABLE IF NOT EXISTS detections (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    detection_type TEXT NOT NULL CHECK (detection_type IN ('pothole', 'crack')),
    latitude REAL,
    longitude REAL,
    confidence REAL,
    image_path TEXT,
    detected_at TEXT NOT NULL
);
"""

CREATE_REPORTS_TABLE_SQL = """
CREATE TABLE IF NOT EXISTS reports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    report_id TEXT NOT NULL UNIQUE,
    detection_type TEXT NOT NULL CHECK (detection_type IN ('pothole', 'crack')),
    confidence REAL NOT NULL,
    severity TEXT NOT NULL CHECK (severity IN ('minor', 'moderate', 'severe')),
    mask_area_percent REAL NOT NULL DEFAULT 0.0,
    latitude REAL,
    longitude REAL,
    image_path TEXT,
    overlay_image_path TEXT,
    detected_at TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    source TEXT NOT NULL DEFAULT 'detected'
);
"""

CREATE_REPORTS_INDEX_SQL = """
CREATE INDEX IF NOT EXISTS idx_reports_type_time
ON reports (detection_type, detected_at);
"""


# ---------------------------------------------------------------------------
# Connection & Validation Helpers
# ---------------------------------------------------------------------------
@contextmanager
def get_connection(db_path: Path | str = DB_PATH) -> Iterator[sqlite3.Connection]:
    """Open a SQLite connection, manage transactions, and always close it."""
    resolved_path = Path(db_path)
    resolved_path.parent.mkdir(parents=True, exist_ok=True)

    conn = sqlite3.connect(str(resolved_path))
    conn.row_factory = sqlite3.Row
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def validate_detection_type(detection_type: str) -> str:
    """Ensure detection_type is strictly 'pothole' or 'crack'."""
    if not isinstance(detection_type, str) or detection_type not in VALID_DETECTION_TYPES:
        allowed = ", ".join(VALID_DETECTION_TYPES)
        raise ValueError(
            f"Invalid detection_type {detection_type!r}. Expected one of: {allowed}."
        )
    return detection_type


def validate_severity(severity: str) -> str:
    """Ensure severity is 'minor', 'moderate', or 'severe'."""
    if not isinstance(severity, str) or severity not in VALID_SEVERITIES:
        allowed = ", ".join(VALID_SEVERITIES)
        raise ValueError(
            f"Invalid severity {severity!r}. Expected one of: {allowed}."
        )
    return severity


def haversine_distance_meters(
    lat1: float,
    lon1: float,
    lat2: float,
    lon2: float,
) -> float:
    """Calculate great-circle distance in metres between two WGS84 coordinates."""
    earth_radius_m = 6_371_000.0
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    d_phi = math.radians(lat2 - lat1)
    d_lambda = math.radians(lon2 - lon1)

    a = (
        math.sin(d_phi / 2.0) ** 2
        + math.cos(phi1) * math.cos(phi2) * math.sin(d_lambda / 2.0) ** 2
    )
    return 2.0 * earth_radius_m * math.atan2(math.sqrt(a), math.sqrt(1.0 - a))


# ---------------------------------------------------------------------------
# Initialization
# ---------------------------------------------------------------------------
def init_db(db_path: Path | str = DB_PATH) -> None:
    """Initialize SQLite tables and indexes if they do not exist."""
    try:
        with get_connection(db_path) as conn:
            conn.execute(CREATE_DETECTIONS_TABLE_SQL)
            conn.execute(CREATE_REPORTS_TABLE_SQL)
            conn.execute(CREATE_REPORTS_INDEX_SQL)
            report_columns = {
                row["name"] for row in conn.execute("PRAGMA table_info(reports)").fetchall()
            }
            if "status" not in report_columns:
                conn.execute(
                    "ALTER TABLE reports ADD COLUMN status TEXT NOT NULL DEFAULT 'pending'"
                )
            if "source" not in report_columns:
                conn.execute(
                    "ALTER TABLE reports ADD COLUMN source TEXT NOT NULL DEFAULT 'detected'"
                )
    except sqlite3.Error as exc:
        raise RuntimeError(f"Failed to initialize database at {db_path}: {exc}") from exc


# ---------------------------------------------------------------------------
# RoadWatch Report Operations
# ---------------------------------------------------------------------------
def find_duplicate_report(
    detection_type: str,
    latitude: float | None,
    longitude: float | None,
    reference_time: datetime | None = None,
    distance_meters: float = settings.duplicate_distance_meters,
    time_seconds: int = settings.duplicate_time_seconds,
    db_path: Path | str = DB_PATH,
) -> dict[str, Any] | None:
    """Find an existing report of the same class within distance and time thresholds.

    Spatial-temporal deduplication requires valid GPS coordinates on both the
    incoming detection and the stored candidate report.
    """
    if latitude is None or longitude is None:
        return None

    validated_type = validate_detection_type(detection_type)
    now_dt = reference_time or datetime.now(timezone.utc)
    if now_dt.tzinfo is None:
        now_dt = now_dt.replace(tzinfo=timezone.utc)

    window_start = (now_dt - timedelta(seconds=time_seconds)).isoformat()

    query_sql = """
    SELECT
        id,
        report_id,
        detection_type,
        confidence,
        severity,
        mask_area_percent,
        latitude,
        longitude,
        image_path,
        overlay_image_path,
        detected_at,
        status,
        source
    FROM reports
    WHERE detection_type = ?
      AND latitude IS NOT NULL
      AND longitude IS NOT NULL
      AND detected_at >= ?
    ORDER BY id DESC;
    """

    try:
        with get_connection(db_path) as conn:
            candidates = conn.execute(query_sql, (validated_type, window_start)).fetchall()
    except sqlite3.Error as exc:
        raise RuntimeError(f"Failed to query duplicate reports: {exc}") from exc

    for row in candidates:
        record = dict(row)
        try:
            existing_dt = datetime.fromisoformat(record["detected_at"])
            if existing_dt.tzinfo is None:
                existing_dt = existing_dt.replace(tzinfo=timezone.utc)
        except ValueError:
            continue

        age_seconds = abs((now_dt - existing_dt).total_seconds())
        if age_seconds > time_seconds:
            continue

        dist_m = haversine_distance_meters(
            latitude,
            longitude,
            float(record["latitude"]),
            float(record["longitude"]),
        )
        if dist_m <= distance_meters:
            record["distance_meters"] = round(dist_m, 2)
            record["age_seconds"] = round(age_seconds, 1)
            return record

    return None


def insert_report(
    report_id: str,
    detection_type: str,
    confidence: float,
    severity: str,
    mask_area_percent: float,
    latitude: float | None = None,
    longitude: float | None = None,
    image_path: str | None = None,
    overlay_image_path: str | None = None,
    detected_at: str | None = None,
    status_value: str = "pending",
    source: str = "detected",
    db_path: Path | str = DB_PATH,
) -> dict[str, Any]:
    """Insert a new RoadWatch report and return the stored row dictionary."""
    validated_type = validate_detection_type(detection_type)
    validated_severity = validate_severity(severity)
    timestamp = detected_at or datetime.now(timezone.utc).isoformat()

    insert_sql = """
    INSERT INTO reports (
        report_id,
        detection_type,
        confidence,
        severity,
        mask_area_percent,
        latitude,
        longitude,
        image_path,
        overlay_image_path,
        detected_at,
        status,
        source
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);
    """

    try:
        with get_connection(db_path) as conn:
            cursor = conn.execute(
                insert_sql,
                (
                    report_id,
                    validated_type,
                    float(confidence),
                    validated_severity,
                    float(mask_area_percent),
                    latitude,
                    longitude,
                    image_path,
                    overlay_image_path,
                    timestamp,
                    status_value,
                    source,
                ),
            )
            row_id = cursor.lastrowid
            row = conn.execute(
                "SELECT * FROM reports WHERE id = ?;", (row_id,)
            ).fetchone()
            return dict(row)
    except sqlite3.Error as exc:
        raise RuntimeError(f"Failed to insert report {report_id}: {exc}") from exc


def get_reports(
    detection_type: str | None = None,
    severity: str | None = None,
    limit: int = 200,
    db_path: Path | str = DB_PATH,
) -> list[dict[str, Any]]:
    """Retrieve saved reports filtered optionally by detection_type and severity."""
    clauses: list[str] = []
    params: list[Any] = []

    if detection_type is not None:
        clauses.append("detection_type = ?")
        params.append(validate_detection_type(detection_type))

    if severity is not None:
        clauses.append("severity = ?")
        params.append(validate_severity(severity))

    where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    params.append(max(1, min(int(limit), 1000)))

    select_sql = f"""
    SELECT
        id,
        report_id,
        detection_type,
        confidence,
        severity,
        mask_area_percent,
        latitude,
        longitude,
        image_path,
        overlay_image_path,
        detected_at
    FROM reports
    {where_sql}
    ORDER BY id DESC
    LIMIT ?;
    """

    try:
        with get_connection(db_path) as conn:
            rows = conn.execute(select_sql, params).fetchall()
            return [dict(row) for row in rows]
    except sqlite3.Error as exc:
        raise RuntimeError(f"Failed to retrieve reports: {exc}") from exc


def get_report_by_report_id(
    report_id: str,
    db_path: Path | str = DB_PATH,
) -> dict[str, Any] | None:
    """Retrieve a single report by its public report_id."""
    try:
        with get_connection(db_path) as conn:
            row = conn.execute(
                "SELECT * FROM reports WHERE report_id = ?;", (report_id,)
            ).fetchone()
            return dict(row) if row is not None else None
    except sqlite3.Error as exc:
        raise RuntimeError(f"Failed to retrieve report {report_id}: {exc}") from exc


def get_report_stats(db_path: Path | str = DB_PATH) -> dict[str, int]:
    """Compute aggregate report counts by damage class and severity."""
    stats_sql = """
    SELECT
        COUNT(*) AS total,
        COALESCE(SUM(CASE WHEN detection_type = 'pothole' THEN 1 ELSE 0 END), 0) AS pothole,
        COALESCE(SUM(CASE WHEN detection_type = 'crack' THEN 1 ELSE 0 END), 0) AS crack,
        COALESCE(SUM(CASE WHEN severity = 'minor' THEN 1 ELSE 0 END), 0) AS minor,
        COALESCE(SUM(CASE WHEN severity = 'moderate' THEN 1 ELSE 0 END), 0) AS moderate,
        COALESCE(SUM(CASE WHEN severity = 'severe' THEN 1 ELSE 0 END), 0) AS severe
    FROM reports;
    """

    try:
        with get_connection(db_path) as conn:
            row = conn.execute(stats_sql).fetchone()
            if row is None:
                return {
                    "total": 0,
                    "pothole": 0,
                    "crack": 0,
                    "minor": 0,
                    "moderate": 0,
                    "severe": 0,
                }
            return {key: int(row[key]) for key in row.keys()}
    except sqlite3.Error as exc:
        raise RuntimeError(f"Failed to compute report statistics: {exc}") from exc


def update_report_status(
    report_id: str,
    status_value: str,
    db_path: Path | str = DB_PATH,
) -> dict[str, Any] | None:
    valid_statuses = ("pending", "verified", "in_progress", "resolved")
    if status_value not in valid_statuses:
        raise ValueError(f"status must be one of: {', '.join(valid_statuses)}")
    try:
        with get_connection(db_path) as conn:
            conn.execute(
                "UPDATE reports SET status = ? WHERE report_id = ?;",
                (status_value, report_id),
            )
            row = conn.execute(
                "SELECT * FROM reports WHERE report_id = ?;", (report_id,)
            ).fetchone()
            return dict(row) if row is not None else None
    except sqlite3.Error as exc:
        raise RuntimeError(f"Failed to update report {report_id}: {exc}") from exc


# ---------------------------------------------------------------------------
# Legacy Detection Helpers (retained for backward compatibility)
# ---------------------------------------------------------------------------
def insert_detection(
    detection_type: str,
    latitude: float | None = None,
    longitude: float | None = None,
    confidence: float | None = None,
    image_path: str | None = None,
    detected_at: str | None = None,
    db_path: Path | str = DB_PATH,
) -> int:
    """Validate and insert a detection record, returning its generated row ID."""
    validated_type = validate_detection_type(detection_type)

    if detected_at is None:
        timestamp = datetime.now(timezone.utc).isoformat()
    elif isinstance(detected_at, str) and detected_at.strip():
        timestamp = detected_at
    else:
        raise ValueError("detected_at must be a non-empty ISO-8601 string when provided.")

    insert_sql = """
    INSERT INTO detections (
        detection_type,
        latitude,
        longitude,
        confidence,
        image_path,
        detected_at
    )
    VALUES (?, ?, ?, ?, ?, ?);
    """

    try:
        with get_connection(db_path) as conn:
            cursor = conn.execute(
                insert_sql,
                (validated_type, latitude, longitude, confidence, image_path, timestamp),
            )
            if cursor.lastrowid is None:
                raise RuntimeError("SQLite insert did not return a row ID.")
            return int(cursor.lastrowid)
    except sqlite3.Error as exc:
        raise RuntimeError(f"Failed to insert detection record: {exc}") from exc


def get_all_detections(db_path: Path | str = DB_PATH) -> list[dict[str, Any]]:
    """Retrieve all detection records ordered from newest to oldest."""
    select_sql = """
    SELECT
        id,
        detection_type,
        latitude,
        longitude,
        confidence,
        image_path,
        detected_at
    FROM detections
    ORDER BY id DESC;
    """

    try:
        with get_connection(db_path) as conn:
            rows = conn.execute(select_sql).fetchall()
            return [dict(row) for row in rows]
    except sqlite3.Error as exc:
        raise RuntimeError(f"Failed to retrieve detections: {exc}") from exc


def get_detection_by_id(
    detection_id: int,
    db_path: Path | str = DB_PATH,
) -> dict[str, Any] | None:
    """Retrieve a single detection record by its ID, or None if not found."""
    select_sql = """
    SELECT
        id,
        detection_type,
        latitude,
        longitude,
        confidence,
        image_path,
        detected_at
    FROM detections
    WHERE id = ?;
    """

    try:
        with get_connection(db_path) as conn:
            row = conn.execute(select_sql, (detection_id,)).fetchone()
            return dict(row) if row is not None else None
    except sqlite3.Error as exc:
        raise RuntimeError(
            f"Failed to retrieve detection with ID {detection_id}: {exc}"
        ) from exc
