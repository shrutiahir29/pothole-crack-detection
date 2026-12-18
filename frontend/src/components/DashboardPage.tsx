import { useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { MapPin, RefreshCw } from "lucide-react";
import { resolveEvidenceUrl, updateReportStatus } from "../api";
import type { DamageClass, RepairStatus, ReportRecord, ReportStats, SeverityLevel } from "../types";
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
  const [hazardAlert, setHazardAlert] = useState<string | null>(null);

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

  useEffect(() => {
    if (!navigator.geolocation) return;
    const watchId = navigator.geolocation.watchPosition(
      (position) => {
        const nearby = gpsReports.find((report) => {
          if (report.severity !== "severe" || report.latitude == null || report.longitude == null) return false;
          const toRad = (value: number) => (value * Math.PI) / 180;
          const dLat = toRad(report.latitude - position.coords.latitude);
          const dLon = toRad(report.longitude - position.coords.longitude);
          const lat1 = toRad(position.coords.latitude);
          const lat2 = toRad(report.latitude);
          const a =
            Math.sin(dLat / 2) ** 2 +
            Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
          const distance = 6371000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
          return distance <= 750;
        });
        setHazardAlert(
          nearby ? `Nearby severe hazard: ${nearby.report_id} is within 750 m.` : null
        );
      },
      () => setHazardAlert(null),
      { enableHighAccuracy: true, maximumAge: 10000 }
    );
    return () => navigator.geolocation.clearWatch(watchId);
  }, [gpsReports]);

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

    const clusters = new Map<string, { lat: number; lon: number; count: number }>();
    for (const report of gpsReports) {
      const lat = report.latitude as number;
      const lon = report.longitude as number;
      const key = `${lat.toFixed(2)},${lon.toFixed(2)}`;
      const cluster = clusters.get(key);
      if (cluster) {
        cluster.lat = (cluster.lat * cluster.count + lat) / (cluster.count + 1);
        cluster.lon = (cluster.lon * cluster.count + lon) / (cluster.count + 1);
        cluster.count += 1;
      } else {
        clusters.set(key, { lat, lon, count: 1 });
      }
    }
    for (const cluster of clusters.values()) {
      L.circle([cluster.lat, cluster.lon], {
        radius: 180 + cluster.count * 90,
        color: "transparent",
        fillColor: cluster.count >= 3 ? "#ef4444" : cluster.count === 2 ? "#f59e0b" : "#6366f1",
        fillOpacity: Math.min(0.42, 0.16 + cluster.count * 0.07),
      }).bindTooltip(`${cluster.count} nearby report${cluster.count === 1 ? "" : "s"}`).addTo(layer);
    }

    for (const report of gpsReports) {
      const lat = report.latitude as number;
      const lon = report.longitude as number;
      const color = SEVERITY_STYLES[report.severity]?.hex ?? "#6366f1";
      const statusColor: Record<string, string> = {
        pending: "#94a3b8",
        verified: "#38bdf8",
        in_progress: "#f59e0b",
        resolved: "#a78bfa",
      };
      bounds.push([lat, lon]);

      const marker = L.circleMarker([lat, lon], {
        radius: report.severity === "severe" ? 10 : report.severity === "moderate" ? 8.5 : 7,
        fillColor: color,
        color: statusColor[report.status ?? "pending"] ?? "#94a3b8",
        weight: 3,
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
          <div style="color:#94A3B8;">Status: ${escapeHtml(report.status ?? "pending")}</div>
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

  const analytics = useMemo(() => {
    const areas = new Map<string, number>();
    const byDay = new Map<string, number>();
    for (const report of reports) {
      if (report.latitude != null && report.longitude != null) {
        const key = `${report.latitude.toFixed(2)}, ${report.longitude.toFixed(2)}`;
        areas.set(key, (areas.get(key) ?? 0) + 1);
      }
      const day = report.detected_at.slice(0, 10);
      byDay.set(day, (byDay.get(day) ?? 0) + 1);
    }
    return {
      areas: [...areas.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5),
      byDay: [...byDay.entries()].sort((a, b) => a[0].localeCompare(b[0])).slice(-7),
    };
  }, [reports]);

  return (
    <div className="space-y-4">
      {hazardAlert && (
        <div className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm font-semibold text-red-300">
          Hazard alert: {hazardAlert}
        </div>
      )}
      {/* Statistics Row */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {statCards.map((card) => (
          <div
            key={card.label}
            className="roadwatch-stat-card rounded-2xl border border-slate-800 bg-[#0B1324] p-4 shadow-md"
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
                      <select
                        aria-label={`Repair status for ${report.report_id}`}
                        value={report.status ?? "pending"}
                        onChange={async (event) => {
                          await updateReportStatus(report.report_id, event.target.value as RepairStatus);
                          onRefresh();
                        }}
                        className="rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-[10px] capitalize text-slate-200"
                      >
                        <option value="pending">Pending</option>
                        <option value="verified">Verified</option>
                        <option value="in_progress">In Progress</option>
                        <option value="resolved">Resolved</option>
                      </select>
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
      <div className="grid gap-4 md:grid-cols-3">
        <section className="rounded-2xl border border-slate-800 bg-[#0B1324] p-4">
          <h3 className="text-sm font-semibold text-white">Most affected areas</h3>
          <div className="mt-3 space-y-2">
            {analytics.areas.length ? analytics.areas.map(([area, count]) => (
              <div key={area} className="flex items-center justify-between text-xs text-slate-300">
                <span className="font-mono">{area}</span><span className="font-bold text-sky-300">{count}</span>
              </div>
            )) : <p className="text-xs text-slate-400">No GPS reports yet.</p>}
          </div>
        </section>
        <section className="rounded-2xl border border-slate-800 bg-[#0B1324] p-4">
          <h3 className="text-sm font-semibold text-white">Damage & severity distribution</h3>
          <div className="mt-3 space-y-2 text-xs text-slate-300">
            {[["Potholes", stats.pothole, "bg-sky-400"], ["Cracks", stats.crack, "bg-violet-400"], ["Minor", stats.minor, "bg-teal-400"], ["Moderate", stats.moderate, "bg-amber-400"], ["Severe", stats.severe, "bg-red-400"]].map(([label, value, color]) => (
              <div key={String(label)} className="flex items-center gap-2">
                <span className="w-16">{label}</span><span className={`h-2 rounded ${color}`} style={{ width: `${Math.max(3, stats.total ? (Number(value) / stats.total) * 100 : 0)}%` }} /><b>{String(value)}</b>
              </div>
            ))}
          </div>
        </section>
        <section className="rounded-2xl border border-slate-800 bg-[#0B1324] p-4">
          <h3 className="text-sm font-semibold text-white">Reports over time</h3>
          <div className="mt-3 flex h-24 items-end gap-2">
            {analytics.byDay.map(([day, count]) => (
              <div key={day} className="flex flex-1 flex-col items-center gap-1 text-[9px] text-slate-400">
                <span>{count}</span><span className="w-full rounded-t bg-indigo-400/70" style={{ height: `${Math.max(8, count * 12)}px` }} /><span>{day.slice(5)}</span>
              </div>
            ))}
            {!analytics.byDay.length && <p className="text-xs text-slate-400">No report history.</p>}
          </div>
        </section>
      </div>
    </div>
  );
}
