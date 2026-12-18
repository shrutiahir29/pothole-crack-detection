import { Download, MapPin, RefreshCw } from "lucide-react";
import { resolveEvidenceUrl, reportsPdfUrl } from "../api";
import type { DamageClass, ReportRecord, SeverityLevel } from "../types";
import { ClassBadge, SeverityBadge, formatTimestamp } from "./SeverityBadge";

interface ReportsPageProps {
  reports: ReportRecord[];
  loading: boolean;
  classFilter: DamageClass | "";
  severityFilter: SeverityLevel | "";
  onClassFilterChange: (val: DamageClass | "") => void;
  onSeverityFilterChange: (val: SeverityLevel | "") => void;
  onRefresh: () => void;
}

export function ReportsPage({
  reports,
  loading,
  classFilter,
  severityFilter,
  onClassFilterChange,
  onSeverityFilterChange,
  onRefresh,
}: ReportsPageProps) {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-[#0B1324] p-4">
        <div>
          <h2 className="text-lg font-semibold text-white">Inspection Reports</h2>
          <p className="text-xs text-slate-400">
            Showing {reports.length} persisted road damage report{reports.length === 1 ? "" : "s"}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href={reportsPdfUrl()}
            download
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 hover:border-teal-500/60 hover:text-teal-300"
          >
            <Download className="h-3.5 w-3.5" />
            PDF Report
          </a>
          <select
            aria-label="Filter reports by class"
            value={classFilter}
            onChange={(e) => onClassFilterChange(e.target.value as DamageClass | "")}
            className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-200 focus:border-teal-500 focus:outline-none"
          >
            <option value="">All Classes</option>
            <option value="pothole">Pothole</option>
            <option value="crack">Crack</option>
          </select>

          <select
            aria-label="Filter reports by severity"
            value={severityFilter}
            onChange={(e) => onSeverityFilterChange(e.target.value as SeverityLevel | "")}
            className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-200 focus:border-teal-500 focus:outline-none"
          >
            <option value="">All Severities</option>
            <option value="minor">Minor</option>
            <option value="moderate">Moderate</option>
            <option value="severe">Severe</option>
          </select>

          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 hover:border-teal-500/60 hover:text-teal-300"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>
      </div>

      {reports.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-800 bg-[#0B1324] p-10 text-center text-sm text-slate-400">
          No reports found for the selected filters.
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {reports.map((report) => {
            const overlayUrl = resolveEvidenceUrl(report.overlay_image_path);
            const originalUrl = resolveEvidenceUrl(report.image_path);
            const primaryUrl = overlayUrl || originalUrl;
            return (
              <article
                key={report.report_id}
                className="overflow-hidden rounded-2xl border border-slate-800 bg-[#0B1324] shadow-lg flex flex-col"
              >
                <div className="roadwatch-report-image relative aspect-video bg-[#060B16]">
                  {primaryUrl ? (
                    <img
                      src={primaryUrl}
                      alt={`Evidence for ${report.report_id}`}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full items-center justify-center text-xs text-slate-500">
                      No evidence image saved
                    </div>
                  )}
                  <span className="absolute left-2.5 top-2.5 rounded-lg bg-slate-950/85 px-2 py-0.5 font-mono text-[11px] text-slate-200 border border-slate-700/80">
                    {report.report_id}
                  </span>
                </div>

                <div className="flex-1 p-4 space-y-3 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <ClassBadge damageClass={report.detection_type} />
                    <SeverityBadge severity={report.severity} />
                  </div>

                  <div className="grid grid-cols-2 gap-2 rounded-xl border border-slate-800 bg-slate-900/60 p-2.5">
                    <div>
                      <span className="block text-[11px] text-slate-400">Confidence</span>
                      <span className="font-semibold text-slate-100">
                        {(report.confidence * 100).toFixed(1)}%
                      </span>
                    </div>
                    <div>
                      <span className="block text-[11px] text-slate-400">Mask Area</span>
                      <span className="font-semibold text-slate-100">
                        {report.mask_area_percent.toFixed(2)}%
                      </span>
                    </div>
                  </div>

                  <div className="space-y-1 text-slate-300">
                    <div className="flex items-center gap-1.5">
                      <MapPin className="h-3.5 w-3.5 shrink-0 text-teal-400" />
                      <span className="truncate font-mono text-[11px]">
                        {report.latitude != null && report.longitude != null
                          ? `${report.latitude.toFixed(5)}, ${report.longitude.toFixed(5)}`
                          : "GPS coordinates unavailable"}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400">
                      {formatTimestamp(report.detected_at)}
                    </p>
                  </div>

                  {originalUrl && overlayUrl && (
                    <div className="flex gap-3 pt-1 text-[11px]">
                      <a
                        href={overlayUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="text-teal-400 hover:text-teal-300 underline-offset-2 hover:underline"
                      >
                        View Overlay
                      </a>
                      <a
                        href={originalUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="text-slate-400 hover:text-slate-200 underline-offset-2 hover:underline"
                      >
                        View Original
                      </a>
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
