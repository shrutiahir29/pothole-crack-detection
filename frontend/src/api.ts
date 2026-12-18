import type {
  DamageClass,
  HealthResponse,
  MetricsResponse,
  PredictResponse,
  RepairStatus,
  ReportRecord,
  ReportsListResponse,
  SeverityLevel,
  UploadImageResponse,
} from "./types";

const rawBase = (import.meta.env.VITE_API_BASE_URL ?? "").trim().replace(/\/+$/, "");

/**
 * In local dev/preview (VITE_API_BASE_URL unset), requests go through Vite's `/api` proxy.
 * In deployed environments, VITE_API_BASE_URL points directly to the FastAPI backend URL.
 */
const API_PREFIX = rawBase ? rawBase : "/api";

export function resolveApiUrl(path: string): string {
  return `${API_PREFIX}${path.startsWith("/") ? path : `/${path}`}`;
}

export function resolveEvidenceUrl(path: string | null | undefined): string | null {
  if (!path) return null;
  if (path.startsWith("http://") || path.startsWith("https://") || path.startsWith("data:")) {
    return path;
  }
  return rawBase ? `${rawBase}${path}` : path;
}

async function parseJsonOrThrow<T>(response: Response): Promise<T> {
  if (!response.ok) {
    let message = `Request failed with HTTP ${response.status}`;
    try {
      const errBody = await response.json();
      if (typeof errBody?.detail === "string") {
        message = errBody.detail;
      } else if (Array.isArray(errBody?.detail) && errBody.detail[0]?.msg) {
        message = errBody.detail[0].msg;
      }
    } catch {
      // Ignore non-JSON error body
    }
    throw new Error(message);
  }
  return (await response.json()) as T;
}

export async function fetchHealth(): Promise<HealthResponse> {
  const res = await fetch(`${API_PREFIX}/health`);
  return parseJsonOrThrow<HealthResponse>(res);
}

export async function fetchMetrics(): Promise<MetricsResponse> {
  const res = await fetch(`${API_PREFIX}/metrics`);
  return parseJsonOrThrow<MetricsResponse>(res);
}

export async function fetchReports(filters?: {
  detection_type?: DamageClass | "";
  severity?: SeverityLevel | "";
  limit?: number;
}): Promise<ReportsListResponse> {
  const params = new URLSearchParams();
  if (filters?.detection_type) params.set("detection_type", filters.detection_type);
  if (filters?.severity) params.set("severity", filters.severity);
  if (filters?.limit) params.set("limit", String(filters.limit));
  const query = params.toString();
  const res = await fetch(`${API_PREFIX}/reports${query ? `?${query}` : ""}`);
  return parseJsonOrThrow<ReportsListResponse>(res);
}

function buildPredictFormData(params: {
  file: Blob;
  filename?: string;
  latitude?: number | null;
  longitude?: number | null;
  confThreshold?: number;
  saveReport?: boolean;
}): FormData {
  const formData = new FormData();
  formData.append("file", params.file, params.filename ?? "frame.jpg");
  if (params.latitude != null && params.longitude != null) {
    formData.append("latitude", String(params.latitude));
    formData.append("longitude", String(params.longitude));
  }
  if (params.confThreshold != null) {
    formData.append("conf_threshold", String(params.confThreshold));
  }
  formData.append("save_report", String(params.saveReport ?? true));
  return formData;
}

export async function predictFrame(params: {
  file: Blob;
  latitude?: number | null;
  longitude?: number | null;
  confThreshold?: number;
  saveReport?: boolean;
  signal?: AbortSignal;
}): Promise<PredictResponse> {
  const formData = buildPredictFormData(params);
  const res = await fetch(`${API_PREFIX}/predict`, {
    method: "POST",
    body: formData,
    signal: params.signal,
  });
  return parseJsonOrThrow<PredictResponse>(res);
}

export async function uploadImageForPrediction(params: {
  file: File;
  latitude?: number | null;
  longitude?: number | null;
  confThreshold?: number;
  saveReport?: boolean;
}): Promise<UploadImageResponse> {
  const formData = buildPredictFormData({
    ...params,
    filename: params.file.name,
  });
  const res = await fetch(`${API_PREFIX}/upload-image`, {
    method: "POST",
    body: formData,
  });
  return parseJsonOrThrow<UploadImageResponse>(res);
}

export async function updateReportStatus(
  reportId: string,
  statusValue: RepairStatus
): Promise<ReportRecord> {
  const res = await fetch(`${API_PREFIX}/reports/${encodeURIComponent(reportId)}/status`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ status: statusValue }),
  });
  return parseJsonOrThrow<ReportRecord>(res);
}

export async function submitCitizenReport(params: {
  file: File;
  detectionType: "pothole" | "crack";
  severity: SeverityLevel;
  latitude: number;
  longitude: number;
}): Promise<ReportRecord> {
  const formData = new FormData();
  formData.append("file", params.file);
  formData.append("detection_type", params.detectionType);
  formData.append("severity", params.severity);
  formData.append("latitude", String(params.latitude));
  formData.append("longitude", String(params.longitude));
  const res = await fetch(`${API_PREFIX}/reports/citizen`, {
    method: "POST",
    body: formData,
  });
  return parseJsonOrThrow<ReportRecord>(res);
}

export function reportsPdfUrl(): string {
  return `${API_PREFIX}/reports/pdf`;
}
