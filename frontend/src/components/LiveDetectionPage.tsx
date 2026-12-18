import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Camera,
  CameraOff,
  CheckCircle2,
  CopyCheck,
  Gauge,
  MapPin,
  SlidersHorizontal,
} from "lucide-react";
import { predictFrame } from "../api";
import type { PredictResponse, ReportOutcome, SegmentationDetection } from "../types";
import { ClassBadge, SEVERITY_STYLES, SeverityBadge } from "./SeverityBadge";

interface GpsState {
  status: "idle" | "acquiring" | "locked" | "denied" | "unavailable";
  latitude: number | null;
  longitude: number | null;
  accuracy: number | null;
  message: string;
}

interface NotificationState {
  kind: "created" | "duplicate" | "error";
  title: string;
  detail: string;
}

interface LiveDetectionPageProps {
  modelLoaded: boolean;
  modelError: string | null;
  defaultConfThreshold: number;
  onReportCreated: () => void;
}

export function LiveDetectionPage({
  modelLoaded,
  modelError,
  defaultConfThreshold,
  onReportCreated,
}: LiveDetectionPageProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const captureCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const watchIdRef = useRef<number | null>(null);
  const runningRef = useRef(false);
  const inFlightRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const frameTimesRef = useRef<number[]>([]);
  const gpsRef = useRef<{ lat: number | null; lon: number | null }>({
    lat: null,
    lon: null,
  });

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [confThreshold, setConfThreshold] = useState(defaultConfThreshold);
  const [saveReports, setSaveReports] = useState(true);
  const [measuredFps, setMeasuredFps] = useState<number>(0);
  const [inferenceMs, setInferenceMs] = useState<number | null>(null);
  const [detections, setDetections] = useState<SegmentationDetection[]>([]);
  const [lastReportOutcome, setLastReportOutcome] = useState<ReportOutcome | null>(null);
  const [notification, setNotification] = useState<NotificationState | null>(null);
  const [gps, setGps] = useState<GpsState>({
    status: "idle",
    latitude: null,
    longitude: null,
    accuracy: null,
    message: "GPS starts automatically with camera",
  });

  useEffect(() => {
    setConfThreshold(defaultConfThreshold);
  }, [defaultConfThreshold]);

  const clearOverlayCanvas = useCallback(() => {
    const canvas = overlayCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
  }, []);

  const drawDetectionsOverlay = useCallback((items: SegmentationDetection[]) => {
    const video = videoRef.current;
    const canvas = overlayCanvasRef.current;
    if (!video || !canvas) return;

    const displayW = video.clientWidth;
    const displayH = video.clientHeight;
    if (displayW === 0 || displayH === 0) return;

    if (canvas.width !== displayW || canvas.height !== displayH) {
      canvas.width = displayW;
      canvas.height = displayH;
    }

    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, displayW, displayH);

    if (items.length === 0) return;

    const vw = video.videoWidth || displayW;
    const vh = video.videoHeight || displayH;
    const videoAspect = vw / vh;
    const boxAspect = displayW / displayH;

    // Match object-contain video letterbox bounds so polygons align accurately
    let drawW = displayW;
    let drawH = displayH;
    let offsetX = 0;
    let offsetY = 0;
    if (videoAspect > boxAspect) {
      drawH = displayW / videoAspect;
      offsetY = (displayH - drawH) / 2;
    } else {
      drawW = displayH * videoAspect;
      offsetX = (displayW - drawW) / 2;
    }

    for (const det of items) {
      const color = SEVERITY_STYLES[det.severity].hex;
      const poly = det.polygon_normalized;

      if (poly && poly.length >= 3) {
        ctx.beginPath();
        poly.forEach(([nx, ny], idx) => {
          const px = offsetX + nx * drawW;
          const py = offsetY + ny * drawH;
          if (idx === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        });
        ctx.closePath();
        ctx.fillStyle = `${color}55`;
        ctx.fill();
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = color;
        ctx.stroke();

        // Draw label near first polygon point or bounding box top-left
        const firstX = offsetX + poly[0][0] * drawW;
        const minY = Math.min(...poly.map((pt) => offsetY + pt[1] * drawH));
        const label = `${det.class_name.toUpperCase()} ${Math.round(
          det.confidence * 100
        )}% • ${det.severity.toUpperCase()}`;

        ctx.font = "600 12px Inter, system-ui, sans-serif";
        const textWidth = ctx.measureText(label).width;
        const lx = Math.max(6, Math.min(firstX, displayW - textWidth - 16));
        const ly = Math.max(24, minY - 6);

        ctx.fillStyle = "rgba(7, 13, 26, 0.88)";
        ctx.fillRect(lx - 4, ly - 16, textWidth + 10, 20);
        ctx.strokeStyle = color;
        ctx.lineWidth = 1;
        ctx.strokeRect(lx - 4, ly - 16, textWidth + 10, 20);
        ctx.fillStyle = "#F8FAFC";
        ctx.fillText(label, lx + 1, ly - 2);
      }
    }
  }, []);

  const stopGpsWatch = useCallback(() => {
    if (watchIdRef.current !== null && "geolocation" in navigator) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
  }, []);

  const startGpsWatch = useCallback(() => {
    if (!("geolocation" in navigator)) {
      setGps({
        status: "unavailable",
        latitude: null,
        longitude: null,
        accuracy: null,
        message: "Geolocation API unavailable in this browser",
      });
      return;
    }

    setGps((prev) => ({
      ...prev,
      status: "acquiring",
      message: "Requesting GPS lock...",
    }));

    watchIdRef.current = navigator.geolocation.watchPosition(
      (position) => {
        const { latitude, longitude, accuracy } = position.coords;
        gpsRef.current = { lat: latitude, lon: longitude };
        setGps({
          status: "locked",
          latitude,
          longitude,
          accuracy: Math.round(accuracy),
          message: `GPS locked (±${Math.round(accuracy)}m)`,
        });
      },
      (err) => {
        gpsRef.current = { lat: null, lon: null };
        const denied = err.code === err.PERMISSION_DENIED;
        setGps({
          status: denied ? "denied" : "unavailable",
          latitude: null,
          longitude: null,
          accuracy: null,
          message: denied
            ? "GPS permission denied — reports will save without coordinates"
            : `GPS unavailable (${err.message})`,
        });
      },
      {
        enableHighAccuracy: true,
        maximumAge: 5000,
        timeout: 12000,
      }
    );
  }, []);

  const stopCamera = useCallback(() => {
    runningRef.current = false;
    abortRef.current?.abort();
    abortRef.current = null;
    inFlightRef.current = false;

    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }

    stopGpsWatch();
    clearOverlayCanvas();
    setCameraActive(false);
    setMeasuredFps(0);
    setDetections([]);
    frameTimesRef.current = [];
  }, [clearOverlayCanvas, stopGpsWatch]);

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, [stopCamera]);

  const runDetectionLoop = useCallback(
    async (threshold: number, shouldSave: boolean) => {
      while (runningRef.current) {
        const video = videoRef.current;
        if (!video || video.readyState < 2 || video.videoWidth === 0 || inFlightRef.current) {
          await new Promise((resolve) => setTimeout(resolve, 60));
          continue;
        }

        // Capture scaled frame (max 640px wide) to optimize mobile upload bandwidth
        let captureCanvas = captureCanvasRef.current;
        if (!captureCanvas) {
          captureCanvas = document.createElement("canvas");
          captureCanvasRef.current = captureCanvas;
        }

        const scale = Math.min(1, 640 / video.videoWidth);
        const targetW = Math.max(1, Math.round(video.videoWidth * scale));
        const targetH = Math.max(1, Math.round(video.videoHeight * scale));
        captureCanvas.width = targetW;
        captureCanvas.height = targetH;

        const ctx = captureCanvas.getContext("2d");
        if (!ctx) {
          await new Promise((resolve) => setTimeout(resolve, 100));
          continue;
        }
        ctx.drawImage(video, 0, 0, targetW, targetH);

        const blob = await new Promise<Blob | null>((resolve) =>
          captureCanvas!.toBlob(resolve, "image/jpeg", 0.74)
        );
        if (!blob || !runningRef.current) {
          await new Promise((resolve) => setTimeout(resolve, 60));
          continue;
        }

        inFlightRef.current = true;
        const controller = new AbortController();
        abortRef.current = controller;
        const cycleStart = performance.now();

        try {
          const response: PredictResponse = await predictFrame({
            file: blob,
            latitude: gpsRef.current.lat,
            longitude: gpsRef.current.lon,
            confThreshold: threshold,
            saveReport: shouldSave,
            signal: controller.signal,
          });

          if (!runningRef.current) break;

          const now = performance.now();
          frameTimesRef.current.push(now);
          // Keep timestamps from the last 2 seconds to compute true measured FPS
          frameTimesRef.current = frameTimesRef.current.filter((t) => now - t <= 2000);
          if (frameTimesRef.current.length >= 2) {
            const spanSec =
              (frameTimesRef.current[frameTimesRef.current.length - 1] -
                frameTimesRef.current[0]) /
              1000;
            if (spanSec > 0) {
              setMeasuredFps(
                Number(((frameTimesRef.current.length - 1) / spanSec).toFixed(1))
              );
            }
          } else {
            const roundTripSec = (now - cycleStart) / 1000;
            if (roundTripSec > 0) {
              setMeasuredFps(Number((1 / roundTripSec).toFixed(1)));
            }
          }

          setInferenceMs(response.inference_ms);
          setDetections(response.detections);
          drawDetectionsOverlay(response.detections);

          if (response.reports.length > 0) {
            const primary = response.reports[0];
            setLastReportOutcome(primary);
            if (response.report_status === "created") {
              setNotification({
                kind: "created",
                title: `New ${primary.detection_type} report saved (${primary.report_id})`,
                detail: `Severity: ${primary.severity.toUpperCase()} • Confidence: ${Math.round(
                  primary.confidence * 100
                )}%`,
              });
              onReportCreated();
            } else if (response.report_status === "duplicate") {
              setNotification({
                kind: "duplicate",
                title: `Duplicate ${primary.detection_type} skipped`,
                detail: `Matches ${primary.duplicate_of} (${primary.distance_meters ?? "?"}m away, ${
                  primary.age_seconds ?? "?"
                }s ago)`,
              });
            }
          }
        } catch (err) {
          if ((err as Error).name !== "AbortError" && runningRef.current) {
            setNotification({
              kind: "error",
              title: "Inference request failed",
              detail: (err as Error).message,
            });
            await new Promise((resolve) => setTimeout(resolve, 500));
          }
        } finally {
          inFlightRef.current = false;
        }
      }
    },
    [drawDetectionsOverlay, onReportCreated]
  );

  const startCamera = useCallback(async () => {
    setCameraError(null);
    setNotification(null);

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError(
        "Camera API is unavailable. On mobile browsers, MediaDevices requires HTTPS (or localhost)."
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: "environment" },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      });

      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }

      startGpsWatch();
      runningRef.current = true;
      setCameraActive(true);
      void runDetectionLoop(confThreshold, saveReports);
    } catch (err) {
      const error = err as DOMException;
      if (error.name === "NotAllowedError" || error.name === "PermissionDeniedError") {
        setCameraError(
          "Camera permission was denied. Enable camera access in browser settings and retry."
        );
      } else if (error.name === "NotFoundError") {
        setCameraError("No camera device was detected on this device.");
      } else {
        setCameraError(`Failed to open rear camera: ${error.message}`);
      }
      stopCamera();
    }
  }, [confThreshold, runDetectionLoop, saveReports, startGpsWatch, stopCamera]);

  // Restart detection loop parameters cleanly if user adjusts threshold while running
  const handleThresholdChange = (nextVal: number) => {
    setConfThreshold(nextVal);
    if (runningRef.current) {
      runningRef.current = false;
      abortRef.current?.abort();
      setTimeout(() => {
        if (streamRef.current) {
          runningRef.current = true;
          void runDetectionLoop(nextVal, saveReports);
        }
      }, 80);
    }
  };

  const handleSaveToggle = (nextSave: boolean) => {
    setSaveReports(nextSave);
    if (runningRef.current) {
      runningRef.current = false;
      abortRef.current?.abort();
      setTimeout(() => {
        if (streamRef.current) {
          runningRef.current = true;
          void runDetectionLoop(confThreshold, nextSave);
        }
      }, 80);
    }
  };

  return (
    <div className="space-y-4">
      {!modelLoaded && (
        <div className="rounded-2xl border border-red-500/40 bg-red-500/10 p-4 text-sm text-red-200">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-red-400" />
            <div>
              <p className="font-semibold text-red-300">Model Weights Not Loaded</p>
              <p className="mt-1 text-red-200/90">
                {modelError || "Place trained weights at weights/best_model_640px.pt to run inference."}
              </p>
            </div>
          </div>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        {/* Live Camera Feed & Segmentation Canvas */}
        <div className="lg:col-span-2 rounded-2xl border border-slate-800 bg-[#0B1324] p-3 sm:p-4 shadow-xl">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-semibold text-white">Live Road Camera Feed</h2>
              <p className="text-xs text-slate-400">
                Rear camera default • 640px mobile-optimized frames • Polygon mask overlay
              </p>
            </div>
            <div className="flex items-center gap-2">
              {!cameraActive ? (
                <button
                  type="button"
                  onClick={startCamera}
                  disabled={!modelLoaded}
                  className="inline-flex items-center gap-2 rounded-xl bg-teal-500 px-4 py-2.5 text-sm font-semibold text-slate-950 shadow-lg shadow-teal-500/20 transition hover:bg-teal-400 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Camera className="h-4 w-4" />
                  Start Camera
                </button>
              ) : (
                <button
                  type="button"
                  onClick={stopCamera}
                  className="inline-flex items-center gap-2 rounded-xl bg-red-500/90 px-4 py-2.5 text-sm font-semibold text-white shadow-lg shadow-red-500/20 transition hover:bg-red-500"
                >
                  <CameraOff className="h-4 w-4" />
                  Stop Camera
                </button>
              )}
            </div>
          </div>

          <div className="camera-stage relative aspect-[4/3] sm:aspect-video w-full overflow-hidden rounded-xl border border-slate-800 bg-[#060B16]">
            <video
              ref={videoRef}
              playsInline
              muted
              autoPlay
              className="h-full w-full object-contain"
            />
            <canvas
              ref={overlayCanvasRef}
              className="pointer-events-none absolute inset-0 h-full w-full"
            />

            {/* Telemetry Overlay Badges */}
            <div className="pointer-events-none absolute left-3 top-3 flex flex-wrap gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-lg bg-slate-950/80 px-2.5 py-1 text-xs font-medium text-teal-300 backdrop-blur border border-slate-700/80">
                <Gauge className="h-3.5 w-3.5" />
                {cameraActive ? `${measuredFps.toFixed(1)} FPS` : "0.0 FPS"}
                {inferenceMs !== null && cameraActive ? ` (${Math.round(inferenceMs)} ms)` : ""}
              </span>
              <span
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium backdrop-blur border ${
                  gps.status === "locked"
                    ? "bg-teal-950/80 text-teal-300 border-teal-500/40"
                    : gps.status === "denied" || gps.status === "unavailable"
                    ? "bg-amber-950/80 text-amber-300 border-amber-500/40"
                    : "bg-slate-950/80 text-slate-300 border-slate-700/80"
                }`}
              >
                <MapPin className="h-3.5 w-3.5" />
                {gps.status === "locked" && gps.latitude !== null && gps.longitude !== null
                  ? `${gps.latitude.toFixed(5)}, ${gps.longitude.toFixed(5)}`
                  : gps.status === "acquiring"
                  ? "GPS Acquiring..."
                  : gps.status === "denied"
                  ? "GPS Denied"
                  : gps.status === "unavailable"
                  ? "GPS Unavailable"
                  : "GPS Idle"}
              </span>
            </div>

            {!cameraActive && (
              <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center">
                <div className="mb-3 rounded-2xl bg-slate-900/90 p-4 border border-slate-800">
                  <Camera className="h-8 w-8 text-teal-400" />
                </div>
                <p className="text-sm font-medium text-slate-200">
                  {cameraError ? "Camera Error" : "Ready for Live Road Inspection"}
                </p>
                <p className="mt-1 max-w-md text-xs text-slate-400">
                  {cameraError ??
                    "Tap Start Camera to open the rear Android camera, request GPS coordinates, and stream real-time YOLOv8 segmentation."}
                </p>
              </div>
            )}
          </div>

          {/* Notification Toast */}
          {notification && (
            <div
              className={`mt-3 flex items-start gap-2.5 rounded-xl border p-3 text-xs ${
                notification.kind === "created"
                  ? "border-teal-500/40 bg-teal-500/10 text-teal-200"
                  : notification.kind === "duplicate"
                  ? "border-amber-500/40 bg-amber-500/10 text-amber-200"
                  : "border-red-500/40 bg-red-500/10 text-red-200"
              }`}
            >
              {notification.kind === "created" ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-teal-400" />
              ) : notification.kind === "duplicate" ? (
                <CopyCheck className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
              ) : (
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
              )}
              <div>
                <p className="font-semibold">{notification.title}</p>
                <p className="mt-0.5 opacity-90">{notification.detail}</p>
              </div>
            </div>
          )}
        </div>

        {/* Controls, GPS & Current Frame Detections */}
        <div className="space-y-4">
          <div className="rounded-2xl border border-slate-800 bg-[#0B1324] p-4 space-y-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <SlidersHorizontal className="h-4 w-4 text-teal-400" />
              Detection Controls
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between text-xs">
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
                onChange={(e) => handleThresholdChange(parseFloat(e.target.value))}
                className="w-full accent-teal-500"
              />
              <p className="mt-1 text-[11px] text-slate-400">
                Default 0.20. Crack predictions require manual verification.
              </p>
            </div>

            <label className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-900/60 px-3 py-2.5 text-xs">
              <div>
                <p className="font-medium text-slate-200">Auto-Save Reports</p>
                <p className="text-[11px] text-slate-400">
                  Deduplicates within 15m &amp; 120s
                </p>
              </div>
              <input
                type="checkbox"
                checked={saveReports}
                onChange={(e) => handleSaveToggle(e.target.checked)}
                className="h-4 w-4 accent-teal-500"
              />
            </label>

            <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3 text-xs space-y-1">
              <div className="flex items-center gap-1.5 font-medium text-slate-200">
                <MapPin className="h-3.5 w-3.5 text-teal-400" />
                GPS Telemetry
              </div>
              <p className="text-slate-400">{gps.message}</p>
              {gps.latitude !== null && gps.longitude !== null && (
                <p className="font-mono text-[11px] text-teal-300">
                  Lat {gps.latitude.toFixed(6)} • Lon {gps.longitude.toFixed(6)}
                </p>
              )}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-[#0B1324] p-4">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white">
                Current Frame ({detections.length})
              </h3>
              {lastReportOutcome && (
                <span className="font-mono text-[11px] text-slate-400">
                  Last: {lastReportOutcome.report_id}
                </span>
              )}
            </div>

            {detections.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-800 p-4 text-center text-xs text-slate-400">
                {cameraActive
                  ? "No road damage detected in current frame."
                  : "Start camera to inspect frames."}
              </p>
            ) : (
              <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                {detections.map((det, i) => (
                  <div
                    key={`${det.class_name}-${i}`}
                    className="rounded-xl border border-slate-800 bg-slate-900/70 p-2.5 text-xs space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <ClassBadge damageClass={det.class_name} />
                      <SeverityBadge severity={det.severity} />
                    </div>
                    <div className="flex items-center justify-between text-slate-300">
                      <span>Confidence: {(det.confidence * 100).toFixed(1)}%</span>
                      <span>Mask Area: {det.mask_area_percent.toFixed(2)}%</span>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <p className="mt-3 text-[11px] text-slate-400">
              Prototype area heuristic: Minor &lt;1%, Moderate 1–5%, Severe &gt;=5% of frame.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
