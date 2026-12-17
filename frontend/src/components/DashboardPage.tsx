import { useEffect, useMemo, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { MapPin, RefreshCw } from "lucide-react";
import { resolveEvidenceUrl } from "../api";
import type { DamageClass, ReportRecord, ReportStats, SeverityLevel } from "../types";
import { ClassBadge, SEVERITY_STYLES, SeverityBadge, formatTimestamp } from "./SeverityBadge";

interface DashboardPageProps {
  reports: ReportRecord[];
  stats: ReportStats;
  loading: boolean;
  lastUpdated: Date | null;
  classFilter: DamageClass | "";
  severityFilter: SeverityLevel | "";
  onClassFilterChange: (val: DamageClass | "") => void;
  onSeverityFilterChange: (val: SeverityLevel | "") => void;
  onRefresh: () => void;
}

function escapeHtml(raw: string): string {
  return raw
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function DashboardPage({
  reports,
  stats,
  loading,
  lastUpdated,
  classFilter,
  severityFilter,
  onClassFilterChange,
  onSeverityFilterChange,
  onRefresh,
}: DashboardPageProps) {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);
  const hasCenteredRef = useRef(false);

  const gpsReports = useMemo(
    () =>
      reports.filter(
        (r) =>
          typeof r.latitude === "number" &&
          typeof r.longitude === "number" &&
          Number.isFinite(r.latitude) &&
          Number.isFinite(r.longitude)
      ),
    [reports]
  );

  // Initialize Leaflet map once
  useEffect(() => {
    const container = mapContainerRef.current;
    if (!container || mapInstanceRef.current) return;

    const map = L.map(container, {
      center: [20.5937, 78.9629],
      zoom: 5,
      zoomControl: true,
    });

    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OpenStreetMap contributors",
      maxZoom: 19,
    }).addTo(map);

    const layerGroup = L.layerGroup().addTo(map);
    mapInstanceRef.current = map;
    markersLayerRef.current = layerGroup;

    // Ensure proper layout sizing after mount
    const timer = setTimeout(() => {
      map.invalidateSize();
    }, 150);

    return () => {
      clearTimeout(timer);
      map.remove();
      mapInstanceRef.current = null;
      markersLayerRef.current = null;
      hasCenteredRef.current = false;
    };
  }, []);

  // Update markers whenever reports change
  useEffect(() => {
    const map = mapInstanceRef.current;
    const layer = markersLayerRef.current;
    if (!map || !layer) return;

    layer.clearLayers();
    const bounds: L.LatLngTuple[] = [];

    for (const report of gpsReports) {
      const lat = report.latitude as number;
      const lon = report.longitude as number;
      const color = SEVERITY_STYLES[report.severity]?.hex ?? "#2DD4BF";
      bounds.push([lat, lon]);

      const marker = L.circleMarker([lat, lon], {
        radius: report.severity === "severe" ? 10 : report.severity === "moderate" ? 8.5 : 7,
        fillColor: color,
        color: "#070D1A",
        weight: 2,
        opacity: 1,
        fillOpacity: 0.9,
      });

      const imgSrc = resolveEvidenceUrl(report.overlay_image_path || report.image_path);
      const imgHtml = imgSrc
        ? `<img src="${escapeHtml(
            imgSrc
          )}" alt="Detection evidence" style="width:100%;max-height:150px;object-fit:cover;border-radius:8px;margin-top:8px;border:1px solid #334155;" />`
        : "";

      const popupHtml = `
        <div style="min-width:210px;max-width:250px;font-size:12px;line-height:1.45;">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:4px;">
            <strong style="text-transform:uppercase;color:#F8FAFC;">${escapeHtml(
              report.detection_type
            )}</strong>
            <span style="padding:2px 8px;border-radius:9999px;font-size:10px;font-weight:700;text-transform:uppercase;background:${color}22;color:${color};border:1px solid ${color}66;">
              ${escapeHtml(report.severity)}
            </span>
          </div>
          <div style="color:#CBD5E1;">Confidence: <strong>${(
            report.confidence * 100
          ).toFixed(1)}%</strong></div>
          <div style="color:#94A3B8;">Lat/Lon: ${lat.toFixed(5)}, ${lon.toFixed(5)}</div>
          <div style="color:#94A3B8;">ID: ${escapeHtml(report.report_id)}</div>
          <div style="color:#94A3B8;">Time: ${escapeHtml(
            formatTimestamp(report.detected_at)
          )}</div>
          ${imgHtml}
        </div>
      `;

      marker.bindPopup(popupHtml, { className: "roadwatch-popup", maxWidth: 270 });
      marker.addTo(layer);
    }

    if (bounds.length > 0 && !hasCenteredRef.current) {
      map.fitBounds(bounds, { padding: [36, 36], maxZoom: 16 });
      hasCenteredRef.current = true;
    }
  }, [gpsReports]);

  const statCards = [
    { label: "Total Reports", value: stats.total, accent: "text-white" },
    { label: "Pothole Reports", value: stats.pothole, accent: "text-sky-300" },
    { label: "Crack Reports", value: stats.crack, accent: "text-violet-300" },
    { label: "Minor", value: stats.minor, accent: "text-teal-300" },
    { label: "Moderate", value: stats.moderate, accent: "text-amber-300" },
    { label: "Severe", value: stats.severe, accent: "text-red-400" },
  ];

  return (
    <div className="space-y-4">
      {/* Statistics Row */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {statCards.map((card) => (
          <div
            key={card.label}
            className="rounded-2xl border border-slate-800 bg-[#0B1324] p-4 shadow-md"
          >
            <p className="text-xs font-medium text-slate-400">{card.label}</p>
            <p className={`mt-1.5 text-2xl font-bold tracking-tight ${card.accent}`}>
              {card.value}
            </p>
          </div>
        ))}
      </div>

      {/* Live Map + Recent Reports */}
      <div className="grid gap-4 lg:grid-cols-5">
        <div className="lg:col-span-3 rounded-2xl border border-slate-800 bg-[#0B1324] p-4 shadow-xl">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-white">
                Live Road Damage Map
              </h2>
              <p className="text-xs text-slate-400">
                Auto-refreshes every 2.5s • {gpsReports.length} pinned •{" "}
                {reports.length - gpsReports.length} without GPS
              </p>
            </div>
            <div className="flex items-center gap-2 text-xs text-slate-400">
              {lastUpdated && (
                <span>Updated {lastUpdated.toLocaleTimeString()}</span>
              )}
              <button
                type="button"
                onClick={onRefresh}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:border-teal-500/60 hover:text-teal-300"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
                Refresh
              </button>
            </div>
          </div>

          <div
            ref={mapContainerRef}
            className="h-[360px] sm:h-[420px] w-full overflow-hidden rounded-xl border border-slate-800"
          />

          <div className="mt-3 flex flex-wrap items-center gap-4 text-xs text-slate-300">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-teal-400" />
              Minor (&lt;1%)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
              Moderate (1–5%)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-red-500" />
              Severe (&gt;=5%)
            </span>
          </div>
        </div>

        {/* Recent Reports Panel */}
        <div className="lg:col-span-2 rounded-2xl border border-slate-800 bg-[#0B1324] p-4 shadow-xl flex flex-col">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-white">Recent Reports</h2>
            <div className="flex gap-2">
              <select
                aria-label="Filter by damage class"
                value={classFilter}
                onChange={(e) => onClassFilterChange(e.target.value as DamageClass | "")}
                className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-200 focus:border-teal-500 focus:outline-none"
              >
                <option value="">All Classes</option>
                <option value="pothole">Pothole</option>
                <option value="crack">Crack</option>
              </select>
              <select
                aria-label="Filter by severity"
                value={severityFilter}
                onChange={(e) =>
                  onSeverityFilterChange(e.target.value as SeverityLevel | "")
                }
                className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-200 focus:border-teal-500 focus:outline-none"
              >
                <option value="">All Severities</option>
                <option value="minor">Minor</option>
                <option value="moderate">Moderate</option>
                <option value="severe">Severe</option>
              </select>
            </div>
          </div>

          <div className="flex-1 space-y-2.5 overflow-y-auto max-h-[430px] pr-1">
            {reports.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-800 p-6 text-center text-xs text-slate-400">
                No reports match the current filter yet. Capture frames in Live Detection or
                upload an image.
              </div>
            ) : (
              reports.slice(0, 12).map((report) => {
                const thumb = resolveEvidenceUrl(
                  report.overlay_image_path || report.image_path
                );
                return (
                  <div
                    key={report.report_id}
                    className="flex gap-3 rounded-xl border border-slate-800 bg-slate-900/60 p-2.5"
                  >
                    {thumb ? (
                      <img
                        src={thumb}
                        alt={report.report_id}
                        className="h-16 w-20 shrink-0 rounded-lg object-cover border border-slate-800"
                      />
                    ) : (
                      <div className="flex h-16 w-20 shrink-0 items-center justify-center rounded-lg border border-slate-800 bg-slate-950 text-[10px] text-slate-500">
                        No image
                      </div>
                    )}
                    <div className="min-w-0 flex-1 space-y-1 text-xs">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <ClassBadge damageClass={report.detection_type} />
                        <SeverityBadge severity={report.severity} />
                      </div>
                      <p className="truncate font-mono text-[11px] text-slate-300">
                        {report.report_id} • {(report.confidence * 100).toFixed(1)}%
                      </p>
                      <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400">
                        <span className="inline-flex items-center gap-1 truncate">
                          <MapPin className="h-3 w-3 shrink-0 text-teal-400" />
                          {report.latitude != null && report.longitude != null
                            ? `${report.latitude.toFixed(4)}, ${report.longitude.toFixed(4)}`
                            : "No GPS"}
                        </span>
                        <span className="shrink-0">{formatTimestamp(report.detected_at)}</span>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
