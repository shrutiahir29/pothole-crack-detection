# RoadWatch — Real-Time Pothole & Crack Detection System

**RoadWatch** is a full-stack road damage detection and reporting system built for live Android mobile camera inspection, GPS geotagging, automated severity estimation, duplicate-prevented report storage, and live map visualization.

## Features

- **Live Android Camera Detection**: Rear-facing camera capture via browser `MediaDevices` API, 640px frame scaling for mobile networks, live colored segmentation mask polygon overlays on `<canvas>`, non-overlapping request pipeline, and real measured inference FPS.
- **GPS Location Tagging**: Automatic `Geolocation` API tracking paired with every report, with graceful handling when GPS is denied or unavailable.
- **YOLOv8 Segmentation Backend**: FastAPI loads `weights/best_model_640px.pt` once at startup (no silent model substitution if missing) with configurable confidence threshold (default `0.20`).
- **Prototype Severity Classification**: Area-based severity (`Minor < 1%`, `Moderate 1%–5%`, `Severe >= 5%` of image area) with distinct visual indicators. *(Prototype heuristic only — not a certified civil-engineering assessment.)*
- **Duplicate Report Prevention**: Suppresses duplicate reports of the same class within **15 metres** and **120 seconds** (configurable via environment variables) and returns whether a detection created a new report or matched an existing one.
- **Live Dashboard & Interactive Map**: Summary statistics cards, Leaflet + OpenStreetMap severity-colored markers with evidence photo popups, 2.5-second auto-refresh, and missing-GPS safety.
- **Image Upload & Inspection**: Upload photos from phone or computer via `POST /upload-image` and view predicted mask overlays, confidence, severity, and report status.
- **Model Transparency**: Displays held-out 640px test evaluation metrics and explicitly flags weak crack segmentation performance for manual verification.

---

## Project Structure

```text
pothole-crack-detection/
├── backend/
│   ├── __init__.py
│   ├── config.py          # Environment-driven configuration & thresholds
│   ├── database.py        # SQLite schema, stats, & Haversine deduplication
│   ├── detector.py        # YOLOv8-seg inference, polygons, & overlay rendering
│   └── main.py            # FastAPI app, lifespan model load, & REST endpoints
├── frontend/
│   ├── .env.example
│   ├── index.html
│   ├── package.json
│   ├── tailwind.config.js
│   ├── vite.config.ts     # /api and /evidence dev/preview proxy
│   └── src/
│       ├── api.ts
│       ├── types.ts
│       ├── App.tsx
│       └── components/
│           ├── AboutPerformancePage.tsx
│           ├── DashboardPage.tsx
│           ├── ImageUploadPage.tsx
│           ├── LiveDetectionPage.tsx
│           ├── ReportsPage.tsx
│           └── SeverityBadge.tsx
├── docs/
│   └── TRAINING_AND_EVALUATION_REPORT.md
├── weights/
│   └── best_model_640px.pt  # Trained YOLOv8s-seg weights (gitignored)
├── .env.example
├── .gitignore
├── render.yaml              # Render Blueprint (API Web Service + Static Frontend)
└── requirements.txt
```

---

## Model Setup

RoadWatch requires your trained YOLOv8 segmentation weights at:

```text
weights/best_model_640px.pt
```

- Classes: `0: pothole`, `1: crack`
- Loaded via Ultralytics: `YOLO("weights/best_model_640px.pt")`
- If `weights/best_model_640px.pt` is missing, the backend will **not** substitute another model; `/health` reports `model_loaded: false` with setup instructions, and `/predict` / `/upload-image` return HTTP `503`.

---

## Local Setup & Run Commands

### 1. Backend (FastAPI + YOLOv8)

Using the existing `.venv` (or create a fresh Python 3.11+ virtual environment and install `requirements.txt`):

```bash
# Optional: create venv if not already present
# python3 -m venv .venv
# .venv/bin/pip install -r requirements.txt

# Run FastAPI backend from project root
.venv/bin/uvicorn backend.main:app --reload --host 0.0.0.0 --port 8000
```

Verify backend health at `http://127.0.0.1:8000/health` and interactive Swagger docs at `http://127.0.0.1:8000/docs`.

### 2. Frontend (React + Vite + Tailwind + Leaflet)

```bash
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173`. In local dev, Vite proxies `/api/*` and `/evidence/*` to `http://127.0.0.1:8000`.

### 3. Testing on an Android Phone Locally

Android Chrome requires a **secure context (HTTPS)** for `navigator.mediaDevices.getUserMedia` (camera) and `navigator.geolocation` (GPS) when accessed from another device on the network (`localhost` works on the same device, LAN HTTP IP addresses are blocked by Chrome).

To test on an Android phone before deploying:
- Deploy to Render (provides HTTPS automatically), **or**
- Use an HTTPS tunnel (e.g., `ngrok` / Cloudflare Tunnel) pointing to your frontend and backend URLs.

---

## Environment Variables

### Backend (`.env.example`)

| Variable | Default | Description |
| --- | --- | --- |
| `MODEL_PATH` | `weights/best_model_640px.pt` | Path to trained YOLOv8 segmentation `.pt` file |
| `MODEL_CONF_THRESHOLD` | `0.20` | Default prediction confidence threshold |
| `MODEL_IMGSZ` | `640` | YOLO inference input size |
| `SEVERITY_MODERATE_PERCENT` | `1.0` | Mask area % threshold for Moderate severity |
| `SEVERITY_SEVERE_PERCENT` | `5.0` | Mask area % threshold for Severe severity |
| `DUPLICATE_DISTANCE_METERS` | `15.0` | Spatial radius (metres) for duplicate detection |
| `DUPLICATE_TIME_SECONDS` | `120` | Time window (seconds) for duplicate detection |
| `ROADWATCH_DB_PATH` | `backend/pothole_detection.db` | SQLite database file path (override for Render persistent disk) |
| `ROADWATCH_EVIDENCE_DIR` | `backend/evidence` | Directory where original & overlay evidence JPEGs are stored |
| `CORS_ORIGINS` | `*` | Comma-separated allowed frontend origins |

### Frontend (`frontend/.env.example`)

| Variable | Default | Description |
| --- | --- | --- |
| `VITE_API_BASE_URL` | *(empty — uses `/api` proxy)* | Full backend base URL for production builds (e.g. `https://your-api.onrender.com`) |

---

## API Documentation

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/` | API status and model readiness summary |
| `GET` | `/health` | Backend health, model load status, error details (if missing), and active thresholds |
| `POST` | `/predict` | Accepts `multipart/form-data` (`file`, optional `latitude`, `longitude`, `conf_threshold`, `save_report`). Returns polygons, normalized polygons, severity, `inference_ms`, and report status (`created` / `duplicate` / `no_detections`). |
| `POST` | `/upload-image` | Accepts `multipart/form-data` image upload and returns inference results plus base64 original & overlay preview data URLs. |
| `GET` | `/reports` | Returns aggregate dashboard statistics and filtered reports (`?detection_type=pothole\|crack&severity=minor\|moderate\|severe`). |
| `GET` | `/metrics` | Returns held-out 640px evaluation metrics, crack & severity disclosures, and live report counts. |
| `GET` | `/evidence/{filename}` | Serves saved original and segmentation overlay evidence JPEG images. |

---

## Model Performance & Transparency (640px Held-Out Test Set)

| Class | Mask mAP50 | Mask mAP50-95 |
| --- | --- | --- |
| Pothole | 0.931 | 0.649 |
| Crack | 0.0297 | 0.00808 |
| Overall | 0.481 | 0.328 |

- **Crack Segmentation Disclosure:** Held-out crack segmentation performance is weak (`Mask mAP50 = 0.0297`, `Mask mAP50-95 = 0.00808`). Crack predictions require manual human verification.
- **Severity Disclosure:** Mask-area severity (`Minor < 1%`, `Moderate 1%–5%`, `Severe >= 5%`) is a prototype image-area heuristic, not a certified civil-engineering assessment.

See [docs/TRAINING_AND_EVALUATION_REPORT.md](docs/TRAINING_AND_EVALUATION_REPORT.md) for full training details and dataset attribution/license placeholders.

---

## Deploying to Render

This repository includes [render.yaml](render.yaml) defining two services:
1. **`roadwatch-api`** (Python Web Service): runs `uvicorn backend.main:app --host 0.0.0.0 --port $PORT` with health check at `/health`.
2. **`roadwatch-web`** (Static Site): builds `frontend/` via `npm ci && npm run build` and serves `frontend/dist` with SPA routing (`/* -> /index.html`).

### Deployment Steps
1. Push this repository to GitHub (confirm `weights/*.pt`, `.env`, `*.db`, `node_modules/`, and `Pothole_Crack_Project/` remain gitignored).
2. In Render, choose **New + -> Blueprint** and select your GitHub repository (`render.yaml`).
3. Make `weights/best_model_640px.pt` available to `roadwatch-api` (for example, via a Render Persistent Disk mounted at `/var/data` with `MODEL_PATH=/var/data/best_model_640px.pt`, or fetching weights during build/startup from your artifact store). Enable the `disk:` block in `render.yaml` on a paid Render plan to persist `/var/data/roadwatch.db` and `/var/data/evidence`.
4. Set `VITE_API_BASE_URL` on `roadwatch-web` to the HTTPS URL of your deployed `roadwatch-api` service, and set `CORS_ORIGINS` on `roadwatch-api` to your `roadwatch-web` HTTPS URL.
5. Open the deployed `roadwatch-web` HTTPS URL on an Android phone to grant camera and GPS permissions.
