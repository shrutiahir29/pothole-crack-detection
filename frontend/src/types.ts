export type DamageClass = "pothole" | "crack";
export type SeverityLevel = "minor" | "moderate" | "severe";
export type ReportStatus = "created" | "duplicate" | "no_detections" | "skipped";
export type RepairStatus = "pending" | "verified" | "in_progress" | "resolved";
export type ReportSource = "detected" | "citizen";

export interface HealthResponse {
  status: string;
  service: string;
  version: string;
  model_loaded: boolean;
  model_path: string;
  model_error: string | null;
  classes: Record<string, string>;
  conf_threshold: number;
  severity_thresholds: {
    minor_max_percent: number;
    moderate_max_percent: number;
  };
  duplicate_thresholds: {
    distance_meters: number;
    time_seconds: number;
  };
}

export interface SegmentationDetection {
  class_id: number;
  class_name: DamageClass;
  confidence: number;
  severity: SeverityLevel;
  mask_area_percent: number;
  bbox: number[];
  polygon: number[][];
  polygon_normalized: number[][];
}

export interface ReportOutcome {
  report_id: string;
  detection_type: DamageClass;
  confidence: number;
  severity: SeverityLevel;
  mask_area_percent: number;
  latitude: number | null;
  longitude: number | null;
  image_path: string | null;
  overlay_image_path: string | null;
  detected_at: string;
  is_duplicate: boolean;
  duplicate_of: string | null;
  distance_meters: number | null;
  age_seconds: number | null;
}

export interface PredictResponse {
  image_width: number;
  image_height: number;
  inference_ms: number;
  conf_threshold: number;
  detections: SegmentationDetection[];
  report_status: ReportStatus;
  reports: ReportOutcome[];
}

export interface UploadImageResponse extends PredictResponse {
  original_image_data_url: string;
  overlay_image_data_url: string;
}

export interface ReportRecord {
  id: number;
  report_id: string;
  detection_type: DamageClass;
  confidence: number;
  severity: SeverityLevel;
  mask_area_percent: number;
  latitude: number | null;
  longitude: number | null;
  image_path: string | null;
  overlay_image_path: string | null;
  detected_at: string;
  status: RepairStatus;
  source: ReportSource;
}

export interface ReportStats {
  total: number;
  pothole: number;
  crack: number;
  minor: number;
  moderate: number;
  severe: number;
}

export interface ReportsListResponse {
  total: number;
  filtered_count: number;
  stats: ReportStats;
  reports: ReportRecord[];
}

export interface HeldOutMetricRow {
  class_name: string;
  test_images: number;
  mask_map50: number;
  mask_map50_95: number;
}

export interface MetricsResponse {
  model: {
    name: string;
    weights_path: string;
    loaded: boolean;
    error: string | null;
    weights_available: boolean;
    input_size: number;
    default_conf_threshold: number;
    classes: Record<string, string>;
  };
  held_out_test_metrics: HeldOutMetricRow[];
  disclosures: {
    crack_limitation: string;
    severity_heuristic: string;
  };
  thresholds: {
    confidence: number;
    severity_moderate_percent: number;
    severity_severe_percent: number;
    duplicate_distance_meters: number;
    duplicate_time_seconds: number;
  };
  live_stats: ReportStats;
}
