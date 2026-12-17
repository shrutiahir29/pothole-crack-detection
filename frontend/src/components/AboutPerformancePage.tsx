import { AlertTriangle, Cpu, Info, ShieldAlert } from "lucide-react";
import type { HeldOutMetricRow, MetricsResponse } from "../types";

const FALLBACK_METRICS: HeldOutMetricRow[] = [
  { class_name: "Pothole", mask_map50: 0.931, mask_map50_95: 0.649 },
  { class_name: "Crack", mask_map50: 0.0297, mask_map50_95: 0.00808 },
  { class_name: "Overall", mask_map50: 0.481, mask_map50_95: 0.328 },
];

export function AboutPerformancePage({ metrics }: { metrics: MetricsResponse | null }) {
  const rows = metrics?.held_out_test_metrics ?? FALLBACK_METRICS;

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-slate-800 bg-[#0B1324] p-5 shadow-xl">
        <div className="flex items-start gap-3">
          <div className="rounded-xl bg-teal-500/15 p-2.5 text-teal-400 border border-teal-500/30">
            <Cpu className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-lg font-semibold text-white">
              Model Performance &amp; Transparency
            </h2>
            <p className="mt-1 text-xs text-slate-300">
              RoadWatch uses the custom-trained 640px YOLOv8s-seg segmentation model (
              <code className="text-teal-300">weights/best_model_640px.pt</code>) with classes{" "}
              <code className="text-teal-300">0: pothole</code> and{" "}
              <code className="text-teal-300">1: crack</code>.
            </p>
          </div>
        </div>

        {/* Held-Out Test Results Table */}
        <div className="mt-5 overflow-x-auto rounded-xl border border-slate-800">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-900/90 text-xs uppercase tracking-wider text-slate-400">
              <tr>
                <th className="px-4 py-3">Class</th>
                <th className="px-4 py-3">Mask mAP50</th>
                <th className="px-4 py-3">Mask mAP50-95</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800 bg-slate-950/40 text-slate-200">
              {rows.map((row) => (
                <tr key={row.class_name} className="hover:bg-slate-900/40">
                  <td className="px-4 py-3 font-semibold">{row.class_name}</td>
                  <td className="px-4 py-3 font-mono">{row.mask_map50}</td>
                  <td className="px-4 py-3 font-mono">{row.mask_map50_95}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Mandatory Disclosures */}
      <div className="grid gap-4 md:grid-cols-2">
        <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 text-xs text-amber-100">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
            <div>
              <h3 className="text-sm font-semibold text-amber-300">
                Crack Segmentation Limitation
              </h3>
              <p className="mt-1.5 leading-relaxed text-amber-100/90">
                {metrics?.disclosures.crack_limitation ??
                  "Crack segmentation performance on the held-out 640px test set is weak (Mask mAP50 = 0.0297, Mask mAP50-95 = 0.00808). Crack predictions must undergo manual verification before maintenance action."}
              </p>
            </div>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-700 bg-[#0B1324] p-4 text-xs text-slate-200">
          <div className="flex items-start gap-2.5">
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-teal-400" />
            <div>
              <h3 className="text-sm font-semibold text-white">
                Prototype Severity Heuristic Notice
              </h3>
              <p className="mt-1.5 leading-relaxed text-slate-300">
                {metrics?.disclosures.severity_heuristic ??
                  "Severity classification (Minor < 1%, Moderate 1% to < 5%, Severe >= 5% of image area) is a prototype image-area heuristic, not a certified civil-engineering structural assessment."}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* System Configuration Summary */}
      <div className="rounded-2xl border border-slate-800 bg-[#0B1324] p-4 text-xs text-slate-300">
        <div className="mb-2 flex items-center gap-2 font-semibold text-white text-sm">
          <Info className="h-4 w-4 text-teal-400" />
          Active Backend Parameters
        </div>
        <div className="grid gap-2 sm:grid-cols-3">
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3">
            <span className="block text-slate-400">Default Confidence</span>
            <span className="font-mono text-teal-300 font-semibold">
              {metrics?.thresholds.confidence ?? 0.2}
            </span>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3">
            <span className="block text-slate-400">Severity Thresholds</span>
            <span className="font-mono text-slate-100">
              &lt;{metrics?.thresholds.severity_moderate_percent ?? 1}% / &lt;
              {metrics?.thresholds.severity_severe_percent ?? 5}% / &gt;=
              {metrics?.thresholds.severity_severe_percent ?? 5}%
            </span>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3">
            <span className="block text-slate-400">Duplicate Prevention Window</span>
            <span className="font-mono text-slate-100">
              {metrics?.thresholds.duplicate_distance_meters ?? 15}m &amp;{" "}
              {metrics?.thresholds.duplicate_time_seconds ?? 120}s
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
