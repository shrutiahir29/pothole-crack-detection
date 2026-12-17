import { useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  CopyCheck,
  ImagePlus,
  Loader2,
  MapPin,
  UploadCloud,
} from "lucide-react";
import { uploadImageForPrediction } from "../api";
import type { UploadImageResponse } from "../types";
import { ClassBadge, SeverityBadge } from "./SeverityBadge";

interface ImageUploadPageProps {
  modelLoaded: boolean;
  defaultConfThreshold: number;
  onReportCreated: () => void;
}

export function ImageUploadPage({
  modelLoaded,
  defaultConfThreshold,
  onReportCreated,
}: ImageUploadPageProps) {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [confThreshold, setConfThreshold] = useState(defaultConfThreshold);
  const [saveReport, setSaveReport] = useState(true);
  const [useGps, setUseGps] = useState(false);
  const [coords, setCoords] = useState<{ lat: number | null; lon: number | null }>({
    lat: null,
    lon: null,
  });
  const [gpsMessage, setGpsMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<UploadImageResponse | null>(null);

  const handleFileChange = (file: File | null) => {
    setError(null);
    setResult(null);
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setSelectedFile(file);
    setPreviewUrl(file ? URL.createObjectURL(file) : null);
  };

  const handleAttachGps = () => {
    if (!("geolocation" in navigator)) {
      setGpsMessage("Geolocation API is not supported in this browser.");
      return;
    }
    setGpsMessage("Acquiring GPS coordinates...");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCoords({ lat: pos.coords.latitude, lon: pos.coords.longitude });
        setUseGps(true);
        setGpsMessage(
          `Attached: ${pos.coords.latitude.toFixed(5)}, ${pos.coords.longitude.toFixed(5)}`
        );
      },
      (err) => {
        setUseGps(false);
        setCoords({ lat: null, lon: null });
        setGpsMessage(`GPS unavailable (${err.message})`);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile) {
      setError("Please select an image first.");
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      const response = await uploadImageForPrediction({
        file: selectedFile,
        latitude: useGps ? coords.lat : null,
        longitude: useGps ? coords.lon : null,
        confThreshold,
        saveReport,
      });
      setResult(response);
      if (response.report_status === "created") {
        onReportCreated();
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="grid gap-4 lg:grid-cols-5">
      {/* Upload Form */}
      <form
        onSubmit={handleSubmit}
        className="lg:col-span-2 rounded-2xl border border-slate-800 bg-[#0B1324] p-4 space-y-4 shadow-xl"
      >
        <div>
          <h2 className="text-lg font-semibold text-white">Upload Road Image</h2>
          <p className="text-xs text-slate-400">
            Select a photo from your Android phone or computer for YOLOv8 segmentation.
          </p>
        </div>

        <label className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-700 bg-slate-900/50 p-6 text-center transition hover:border-teal-500/60">
          <UploadCloud className="mb-2 h-8 w-8 text-teal-400" />
          <span className="text-sm font-medium text-slate-200">
            {selectedFile ? selectedFile.name : "Choose image file"}
          </span>
          <span className="mt-1 text-xs text-slate-400">JPEG, PNG, or WebP</span>
          <input
            type="file"
            accept="image/*"
            onChange={(e) => handleFileChange(e.target.files?.[0] ?? null)}
            className="hidden"
          />
        </label>

        <div>
          <div className="mb-1 flex items-center justify-between text-xs">
            <span className="text-slate-300">Confidence Threshold</span>
            <span className="font-mono font-semibold text-teal-300">
              {confThreshold.toFixed(2)}
            </span>
          </div>
          <input
            type="range"
            min={0.1}
            max={0.85}
            step={0.05}
            value={confThreshold}
            onChange={(e) => setConfThreshold(parseFloat(e.target.value))}
            className="w-full accent-teal-500"
          />
        </div>

        <div className="space-y-2 rounded-xl border border-slate-800 bg-slate-900/60 p-3 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="font-medium text-slate-200">Attach Current GPS</span>
            <button
              type="button"
              onClick={handleAttachGps}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] font-medium text-teal-300 hover:border-teal-500/60"
            >
              <MapPin className="h-3 w-3" />
              Get Location
            </button>
          </div>
          {gpsMessage && <p className="text-[11px] text-slate-400">{gpsMessage}</p>}
        </div>

        <label className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-900/60 px-3 py-2.5 text-xs">
          <span className="font-medium text-slate-200">Save report if damage detected</span>
          <input
            type="checkbox"
            checked={saveReport}
            onChange={(e) => setSaveReport(e.target.checked)}
            className="h-4 w-4 accent-teal-500"
          />
        </label>

        {error && (
          <div className="flex items-start gap-2 rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
            <span>{error}</span>
          </div>
        )}

        <button
          type="submit"
          disabled={!selectedFile || !modelLoaded || submitting}
          className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-teal-500 px-4 py-2.5 text-sm font-semibold text-slate-950 shadow-lg shadow-teal-500/20 transition hover:bg-teal-400 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {submitting ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Running Segmentation...
            </>
          ) : (
            <>
              <ImagePlus className="h-4 w-4" />
              Analyze Image
            </>
          )}
        </button>
      </form>

      {/* Prediction Output */}
      <div className="lg:col-span-3 rounded-2xl border border-slate-800 bg-[#0B1324] p-4 space-y-4 shadow-xl">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-base font-semibold text-white">Segmentation Result</h3>
          {result && (
            <span className="font-mono text-xs text-teal-300">
              {result.inference_ms.toFixed(1)} ms • {result.detections.length} detection
              {result.detections.length === 1 ? "" : "s"}
            </span>
          )}
        </div>

        <div className="overflow-hidden rounded-xl border border-slate-800 bg-[#060B16] aspect-video flex items-center justify-center">
          {result ? (
            <img
              src={result.overlay_image_data_url}
              alt="Predicted segmentation overlay"
              className="h-full w-full object-contain"
            />
          ) : previewUrl ? (
            <img
              src={previewUrl}
              alt="Selected preview"
              className="h-full w-full object-contain"
            />
          ) : (
            <p className="text-xs text-slate-500">
              Upload an image to preview segmentation masks, labels, and severity.
            </p>
          )}
        </div>

        {result && (
          <div className="space-y-3">
            {result.report_status === "created" && result.reports[0] && (
              <div className="flex items-start gap-2.5 rounded-xl border border-teal-500/40 bg-teal-500/10 p-3 text-xs text-teal-200">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-teal-400" />
                <div>
                  <p className="font-semibold">
                    Report saved: {result.reports.map((r) => r.report_id).join(", ")}
                  </p>
                </div>
              </div>
            )}
            {result.report_status === "duplicate" && result.reports[0] && (
              <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-200">
                <CopyCheck className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                <div>
                  <p className="font-semibold">
                    Duplicate report prevented (matches {result.reports[0].duplicate_of})
                  </p>
                </div>
              </div>
            )}
            {result.report_status === "no_detections" && (
              <div className="rounded-xl border border-slate-700 bg-slate-900/70 p-3 text-xs text-slate-300">
                No potholes or cracks detected above confidence {result.conf_threshold.toFixed(2)}.
                No report was created.
              </div>
            )}

            {result.detections.length > 0 && (
              <div className="grid gap-2 sm:grid-cols-2">
                {result.detections.map((det, idx) => (
                  <div
                    key={`${det.class_name}-${idx}`}
                    className="rounded-xl border border-slate-800 bg-slate-900/60 p-3 text-xs space-y-1.5"
                  >
                    <div className="flex items-center justify-between">
                      <ClassBadge damageClass={det.class_name} />
                      <SeverityBadge severity={det.severity} />
                    </div>
                    <div className="flex justify-between text-slate-300">
                      <span>Confidence: {(det.confidence * 100).toFixed(1)}%</span>
                      <span>Mask Area: {det.mask_area_percent.toFixed(2)}%</span>
                    </div>
                    <p className="text-[11px] text-slate-400">
                      Polygon points: {det.polygon.length}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
