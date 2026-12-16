"""SQLite database foundation for Real-Time Pothole & Crack Detection.

This module manages the local SQLite database at ``backend/pothole_detection.db``,
initializes the ``detections`` table, and provides validated helper functions to
insert and retrieve road damage detection records.
"""

from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
import sqlite3
from typing import Any, Iterator

# ---------------------------------------------------------------------------
# Database Configuration
# ---------------------------------------------------------------------------
DB_PATH: Path = Path(__file__).resolve().parent / "pothole_detection.db"
VALID_DETECTION_TYPES: tuple[str, ...] = ("pothole", "crack")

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


# ---------------------------------------------------------------------------
# Database Operations
# ---------------------------------------------------------------------------
def init_db(db_path: Path | str = DB_PATH) -> None:
    """Initialize the SQLite database and create the detections table if missing."""
    try:
        with get_connection(db_path) as conn:
            conn.execute(CREATE_DETECTIONS_TABLE_SQL)
    except sqlite3.Error as exc:
        raise RuntimeError(f"Failed to initialize database at {db_path}: {exc}") from exc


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
