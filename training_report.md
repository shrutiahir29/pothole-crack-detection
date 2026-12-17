# RoadWatch Model Training & Evaluation Report

## 1. Model Choice & Architecture

- **Model:** Ultralytics **YOLOv8s-seg** (instance segmentation, initialized from COCO pretrained weights `yolov8s-seg.pt`, not trained from scratch).
- **Why YOLOv8s-seg:** Outputs pixel-level segmentation masks and polygon coordinates (required for estimating damage area % and severity), while remaining compact (`23.8 MB` stripped weights) enough for real-time inference (`>= 5 FPS`) over a FastAPI backend.
- **Input Resolution (`imgsz`):** `640 × 640` with `retina_masks: true` for full-resolution mask alignment.
- **Classes (`nc: 2`):**
  - `0`: `pothole`
  - `1`: `crack`
- **Saved Weights:** [`weights/best_model_640px.pt`](weights/best_model_640px.pt) (exported from `best.pt` of the 50-epoch run).

---

## 2. Training Environment & Data Split

- **Where Trained:** Google Colab (`T4 GPU`, `device: "0"`, Google Drive workspace `/content/drive/MyDrive/Pothole_Crack_Project`).
- **Dataset Split (Split Before Training):** `70% train / 20% validation / 10% test` (`980` total images in `combined_yolo`):
  - **Train:** `684` images (`544` pothole-prefixed, `140` crack-prefixed) — `69.8%`
  - **Validation:** `196` images (`156` pothole-prefixed, `40` crack-prefixed) — `20.0%`
  - **Test:** `100` images (`80` pothole-prefixed, `20` crack-prefixed) — `10.2%`
- **Dataset Composition Notes:**
  - Pothole images use Roboflow export naming (`pothole_pic-*_jpg.rf.*.jpg`, `780` images total across splits).
  - Crack images use `crack_2016*` / `crack_IMG_*` naming consistent with CRACK500 (`200` images total across splits).
  - Exact dataset titles, URLs, and licences should be confirmed in [README.md](README.md#datasets-used) prior to final submission.

---

## 3. Training Schedule, Augmentations & Stopping Rationale

- **Epochs:** `50` epochs completed (`1859.51 s` / ~31 minutes total, `batch: 8`, `lr0: 0.01`, `patience: 15`, deterministic `seed: 0`).
- **Why Training Stopped at 50 Epochs:** The full 50-epoch schedule completed without triggering early stopping (`patience: 15`). Validation segmentation loss converged smoothly from `4.5506` (epoch 1) to `2.1548` (epoch 50), and validation `metrics/mAP50(M)` plateaued around `0.4687–0.4748` across epochs 46–50 (peaking at `0.4748` at epoch 49).
- **Augmentations Used (`args.yaml`) and Why:**
  - **Horizontal Flip (`fliplr: 0.5`):** Doubles directional road perspective variety (left/right road shoulders) without changing road orientation upward/downward (`flipud: 0.0`).
  - **Mosaic (`mosaic: 1.0`, disabled for final 10 epochs via `close_mosaic: 10`):** Improves detection of small/off-center defects across varied asphalt backgrounds, then disables mosaic near convergence so final mask refinement matches single-frame camera images.
  - **Scale & Translation (`scale: 0.5`, `translate: 0.1`):** Simulates varying walking distances and phone camera angles relative to the pavement.
  - **HSV Color / Brightness Jitter (`hsv_h: 0.015`, `hsv_s: 0.7`, `hsv_v: 0.4`):** Accounts for shadows, overcast skies, and sunlit glare during outdoor walking tests.
  - **Random Erasing (`erasing: 0.4`) & `randaugment`:** Improves robustness to partial occlusions (leaves, shoes, road markings).
  - **Motion Blur Note:** Ultralytics' default `args.yaml` pipeline above did **not** include synthetic motion blur; adding explicit motion-blur augmentation (e.g., via Albumentations) is recommended in future iterations to further harden handheld walking video.

---

## 4. Results (Held-Out Test Set & Validation Artifacts)

### Held-Out Test Set Metrics (`640px` Model)

| Class | Mask mAP@50 | Mask mAP@50-95 | Interpretation |
| --- | --- | --- | --- |
| **Pothole** | **0.931** | **0.649** | Strong segmentation performance (`93.1%` mAP@50, well above the `65%` strong-result threshold). |
| **Crack** | **0.0297** | **0.00808** | Weak performance (`2.97%` mAP@50); crack predictions require manual verification. |
| **Overall** | **0.481** | **0.328** | Slightly below the `50%` overall target solely due to the crack class metrics. |

### Per-Class Result Explanation
1. **Why Pothole Performs Strongly (`0.931` Mask mAP@50):** Potholes occupy distinct, contiguous regions (`780` images, 80% of the combined dataset) with strong depth/edge contrast against surrounding asphalt, enabling crisp polygon boundaries at 640px.
2. **Why Crack Performance Is Weak (`0.0297` Mask mAP@50):** Cracks represent only `20%` of the dataset (`200` images total) and consist of thin, hairline 1–3 pixel linear structures that fragment when downscaled to `640 × 640` and evaluated under pixel-overlap mask IoU thresholds.

### Measured Inference Speed (FPS)
- **Measured Backend Benchmark (5 frames, 640px JPEG through `POST /predict`):** **12.36 FPS** (`80.9 ms/frame` average on local CPU after startup warmup). Real mobile network latency will vary depending on cellular/Wi-Fi upload bandwidth.

### Submitted Training Artifacts
- **Loss & mAP Curves:** [`results.png`](results.png)
- **Validation Confusion Matrix:** [`confusion_matrix.png`](confusion_matrix.png)
- **Validation Predicted Masks (Pothole + Crack):** [`val_predictions.jpg`](val_predictions.jpg)
- **Trained Model Weights:** [`weights/best_model_640px.pt`](weights/best_model_640px.pt)
