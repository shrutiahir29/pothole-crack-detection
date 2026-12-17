# RoadWatch Training & Evaluation Report

## 1. Model Overview

- **Architecture:** Ultralytics YOLOv8s-seg (`yolov8s-seg.pt`, instance segmentation)
- **Input Resolution (`imgsz`):** 640 × 640 (`retina_masks: true`)
- **Classes (`nc: 2`):**
  - `0`: `pothole`
  - `1`: `crack`
- **Training Schedule:** 50 epochs, batch size 8, `lr0: 0.01`, `patience: 15`, mosaic augmentation enabled (`close_mosaic: 10`), deterministic seed `0`
- **Exported Production Weights:** `weights/best_model_640px.pt` (copied from `Pothole_Crack_Project/training_results/pothole_crack_yolov8s_seg/weights/best.pt`)

## 2. Held-Out Test Set Evaluation (640px Model)

| Class | Mask mAP50 | Mask mAP50-95 |
| --- | --- | --- |
| Pothole | 0.931 | 0.649 |
| Crack | 0.0297 | 0.00808 |
| Overall | 0.481 | 0.328 |

## 3. Critical Limitations & Transparency Disclosures

1. **Weak Crack Segmentation Performance:**
   Crack mask metrics on the held-out 640px test set (`Mask mAP50 = 0.0297`, `Mask mAP50-95 = 0.00808`) are significantly weaker than pothole metrics (`Mask mAP50 = 0.931`, `Mask mAP50-95 = 0.649`). Thin, low-contrast linear cracks lose fine pixel detail at 640px and produce substantially lower recall and IoU. **All crack predictions displayed by RoadWatch must undergo manual human verification before maintenance scheduling.**

2. **Prototype Severity Heuristic:**
   RoadWatch classifies severity using segmentation mask area as a percentage of total frame area:
   - **Minor:** `< 1%`
   - **Moderate:** `1%` to `< 5%`
   - **Severe:** `>= 5%`

   This is a **prototype image-area heuristic**, not a certified civil-engineering assessment (it does not measure physical depth, camera-to-ground distance, or sub-base structural failure).

## 4. Dataset Attribution & License Placeholders

- **Combined Dataset Location (Local):** `Pothole_Crack_Project/combined_yolo/` (`train`: 684 images, `val`: 196 images, `test`: 100 images — excluded from Git via `.gitignore`)
- **Dataset Source Attribution:** `[TODO: Insert exact source dataset names, authors, and Roboflow/Kaggle/academic URLs used to construct combined_yolo]`
- **Dataset License:** `[TODO: Insert dataset license(s), e.g., CC BY 4.0 / Public Domain, and verify redistribution terms]`
- **Model Weights License:** `[TODO: Specify project license and Ultralytics AGPL-3.0 / enterprise licensing compliance note]`
