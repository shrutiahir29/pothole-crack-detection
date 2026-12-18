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
- **Model Transparency**: Displays per-class held-out 640px test metrics, training and evaluation graphs, the training report, and a model-weights download when weights are present on the backend; explicitly flags weak crack segmentation performance for manual verification.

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
│   └── best_model_640px.pt  # Trained YOLOv8s-seg weights (23.8 MB)
├── confusion_matrix.png     # Validation confusion matrix
├── results.png              # Training/validation loss & mAP curves (50 epochs)
├── training_report.md       # Model, dataset, augmentation & mAP report
├── val_predictions.jpg      # Validation batch predicted segmentation masks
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
| `GET` | `/artifacts/{artifact_name}` | Serves the allow-listed training report and evaluation images (`training_report.md`, `results.png`, `confusion_matrix.png`, `val_predictions.jpg`). |
| `GET` | `/model/weights` | Downloads the configured production model weights when available. |
| `GET` | `/evidence/{filename}` | Serves saved original and segmentation overlay evidence JPEG images. |

---

## Model Performance & Transparency (640px Held-Out Test Set)

| Class | Mask mAP50 | Mask mAP50-95 |
| --- | --- | --- |
| Pothole | 0.931 | 0.649 |
| Crack | 0.0297 | 0.00808 |
| Overall | 0.481 | 0.328 |

- **Measured Inference FPS (Local 640px Benchmark):** **12.36 FPS** (`80.9 ms/frame` average across 5 frames via `POST /predict`).
- **Crack Segmentation Disclosure:** Held-out crack segmentation performance is weak (`Mask mAP50 = 0.0297`, `Mask mAP50-95 = 0.00808`). Crack predictions require manual human verification.
- **Severity Disclosure:** Mask-area severity (`Minor < 1%`, `Moderate 1%–5%`, `Severe >= 5%`) is a prototype image-area heuristic, not a certified civil-engineering assessment.

Full training details and charts: [training_report.md](training_report.md), [results.png](results.png), [confusion_matrix.png](confusion_matrix.png), and [val_predictions.jpg](val_predictions.jpg).

### Improved Training Recipe

The repository includes a dataset audit and a higher-resolution retraining recipe intended to improve thin-crack recall:

```bash
python3 scripts/audit_dataset.py
python3 scripts/train_improved.py --device 0 --imgsz 1280 --epochs 150 --batch 4
```

The improved recipe uses YOLOv8m-seg at 1280px, stronger long-run scheduling, mosaic/mixup/copy-paste regularization, and longer mosaic warmout. It is a GPU training workflow and should be evaluated on the held-out test split before replacing `weights/best_model_640px.pt`. Do not select a new production weight only because validation loss improves; compare test-mask mAP and review crack false positives/false negatives.

For a crack-focused experiment, oversample crack-containing training images and increase crack classification loss:

```bash
python3 scripts/train_crack_focused.py --device 0 --imgsz 1280 --epochs 150 --batch 2 --crack-repeat 2
```

The script creates a repeat-weighted train list in `Pothole_Crack_Project/training_results/_crack_focused_lists/`. It does not modify the combined dataset or automatically replace production weights. Evaluate precision, recall, and mask mAP on the untouched test split and inspect crack predictions visually.

Runtime inference can use separate thresholds. `CRACK_CONF_THRESHOLD=0.05` (default) lets low-confidence crack candidates reach post-filtering while `MODEL_CONF_THRESHOLD=0.20` remains the pothole threshold. Lower crack thresholds may improve recall but can reduce precision and add false positives.

---

## Datasets Used

Combined YOLO segmentation dataset (`980` images split `684 train / 196 val / 100 test`, ~70% / 20% / 10% prior to training):
- **Pothole Subset (`780` images):** Roboflow export (`pothole_pic-*_jpg.rf.*.jpg`) — *[TODO: Confirm exact Roboflow dataset name, URL, and licence (e.g., CC BY 4.0)]*.
- **Crack Subset (`200` images):** Crack images (`crack_2016*` / `crack_IMG_*`) — *[TODO: Confirm exact dataset source (e.g., CRACK500) and licence]*.
- **How Combined & Why:** Remapped into 2 unified classes (`0: pothole`, `1: crack`) in `data.yaml` so a single YOLOv8s-seg model detects both road defects in real time.

---

## Real Road Test (500m+ Walk)

> Complete this table after walking 500+ metres with your deployed HTTPS app on a real road (following footpath/passenger safety rules):

| Metric | Count / Value |
| --- | --- |
| Distance walked | *[TODO: e.g., 550 m]* |
| Actual potholes/cracks passed | *[TODO]* |
| Detected by RoadWatch | *[TODO]* |
| Missed | *[TODO]* |
| Wrong / false alerts | *[TODO]* |

- **Live Deployed App URL:** *[TODO: Add Render HTTPS URL after deployment]*
- **Demo Video (3–5 min):** *[TODO: Add repo video path or unlisted YouTube / Google Drive link]*

---

## Deploying to Render

This repository includes [render.yaml](render.yaml) defining two services:
1. **`roadwatch-api`** (Python Web Service): runs `uvicorn backend.main:app --host 0.0.0.0 --port $PORT` with health check at `/health`.
2. **`roadwatch-web`** (Static Site): builds `frontend/` via `npm ci && npm run build` and serves `frontend/dist` with SPA routing (`/* -> /index.html`).

### Deployment Steps
1. Push this repository to GitHub (`weights/best_model_640px.pt` is tracked at `23.8 MB` so Render can load `YOLO("weights/best_model_640px.pt")` directly).
2. In Render, choose **New + -> Blueprint** and select your GitHub repository (`render.yaml`).
3. *(Optional on paid Render plans)* Enable the `disk:` block in `render.yaml` to persist `/var/data/roadwatch.db` and `/var/data/evidence` across restarts.
4. Set `VITE_API_BASE_URL` on `roadwatch-web` to the HTTPS URL of your deployed `roadwatch-api` service, and set `CORS_ORIGINS` on `roadwatch-api` to your `roadwatch-web` HTTPS URL.
5. Open the deployed `roadwatch-web` HTTPS URL on an Android phone to grant camera and GPS permissions.
