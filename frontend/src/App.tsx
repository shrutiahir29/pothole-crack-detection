import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  BarChart3,
  Camera,
  FileText,
  Info,
  ShieldCheck,
  Upload,
} from "lucide-react";
import { fetchHealth, fetchMetrics, fetchReports } from "./api";
import { AboutPerformancePage } from "./components/AboutPerformancePage";
import { DashboardPage } from "./components/DashboardPage";
import { ImageUploadPage } from "./components/ImageUploadPage";
import { LiveDetectionPage } from "./components/LiveDetectionPage";
import { ReportsPage } from "./components/ReportsPage";
import type {
  DamageClass,
  HealthResponse,
  MetricsResponse,
  ReportRecord,
  ReportStats,
  SeverityLevel,
} from "./types";

type NavTab = "live" | "dashboard" | "reports" | "upload" | "about";

const EMPTY_STATS: ReportStats = {
  total: 0,
  pothole: 0,
  crack: 0,
  minor: 0,
  moderate: 0,
  severe: 0,
};

const TABS: { id: NavTab; label: string; icon: typeof Camera }[] = [
  { id: "live", label: "Live Detection", icon: Camera },
  { id: "dashboard", label: "Dashboard", icon: BarChart3 },
  { id: "reports", label: "Reports", icon: FileText },
  { id: "upload", label: "Image Upload", icon: Upload },
  { id: "about", label: "Model Info", icon: Info },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>("live");
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [metrics, setMetrics] = useState<MetricsResponse | null>(null);
  const [backendError, setBackendError] = useState<string | null>(null);

  const [reports, setReports] = useState<ReportRecord[]>([]);
  const [stats, setStats] = useState<ReportStats>(EMPTY_STATS);
  const [reportsLoading, setReportsLoading] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [classFilter, setClassFilter] = useState<DamageClass | "">("");
  const [severityFilter, setSeverityFilter] = useState<SeverityLevel | "">("");

  const loadHealthAndMetrics = useCallback(async () => {
    try {
      const [h, m] = await Promise.all([fetchHealth(), fetchMetrics()]);
      setHealth(h);
      setMetrics(m);
      setBackendError(null);
    } catch (err) {
      setBackendError(
        `Backend unreachable: ${(err as Error).message}. Ensure FastAPI is running.`
      );
    }
  }, []);

  const loadReports = useCallback(async () => {
    setReportsLoading(true);
    try {
      const res = await fetchReports({
        detection_type: classFilter,
        severity: severityFilter,
      });
      setReports(res.reports);
      setStats(res.stats);
      setLastUpdated(new Date());
      setBackendError(null);
    } catch (err) {
      setBackendError((err as Error).message);
    } finally {
      setReportsLoading(false);
    }
  }, [classFilter, severityFilter]);

  useEffect(() => {
    void loadHealthAndMetrics();
  }, [loadHealthAndMetrics]);

  useEffect(() => {
    void loadReports();
    // Refresh live report & map data every 2.5 seconds
    const interval = setInterval(() => {
      void loadReports();
    }, 2500);
    return () => clearInterval(interval);
  }, [loadReports]);

  const modelLoaded = health?.model_loaded ?? false;
  const modelError = health?.model_error ?? null;
  const defaultConf = health?.conf_threshold ?? 0.2;

  return (
    <div className="min-h-screen bg-[#070D1A] text-slate-100 flex flex-col">
      {/* Top Navigation Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-800/90 bg-[#070D1A]/90 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-teal-500/15 border border-teal-500/40 text-teal-400">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-bold tracking-tight text-white">RoadWatch</h1>
              <p className="text-[11px] text-slate-400 hidden sm:block">
                Real-Time Pothole &amp; Crack Detection
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 text-xs">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-medium border ${
                backendError
                  ? "border-red-500/40 bg-red-500/10 text-red-300"
                  : modelLoaded
                  ? "border-teal-500/40 bg-teal-500/10 text-teal-300"
                  : "border-amber-500/40 bg-amber-500/10 text-amber-300"
              }`}
            >
              <Activity className="h-3.5 w-3.5" />
              {backendError
                ? "API Offline"
                : modelLoaded
                ? "YOLOv8 Ready"
                : "Model Missing"}
            </span>
          </div>
        </div>

        {/* Navigation Tabs (Mobile-first scrollable) */}
        <nav
          aria-label="Primary navigation"
          className="mx-auto flex max-w-7xl gap-1.5 overflow-x-auto px-4 pb-2.5"
        >
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex shrink-0 items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                  active
                    ? "bg-teal-500 text-slate-950 shadow-md shadow-teal-500/20"
                    : "bg-[#0B1324] text-slate-300 border border-slate-800 hover:border-slate-700 hover:text-white"
                }`}
              >
                <Icon className="h-4 w-4" />
                {tab.label}
              </button>
            );
          })}
        </nav>
      </header>

      {/* Main Content */}
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-5 space-y-4">
        {backendError && (
          <div className="rounded-2xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-xs text-red-200">
            {backendError}
          </div>
        )}

        {activeTab === "live" && (
          <LiveDetectionPage
            modelLoaded={modelLoaded}
            modelError={modelError}
            defaultConfThreshold={defaultConf}
            onReportCreated={loadReports}
          />
        )}

        {activeTab === "dashboard" && (
          <DashboardPage
            reports={reports}
            stats={stats}
            loading={reportsLoading}
            lastUpdated={lastUpdated}
            classFilter={classFilter}
            severityFilter={severityFilter}
            onClassFilterChange={setClassFilter}
            onSeverityFilterChange={setSeverityFilter}
            onRefresh={() => void loadReports()}
          />
        )}

        {activeTab === "reports" && (
          <ReportsPage
            reports={reports}
            loading={reportsLoading}
            classFilter={classFilter}
            severityFilter={severityFilter}
            onClassFilterChange={setClassFilter}
            onSeverityFilterChange={setSeverityFilter}
            onRefresh={() => void loadReports()}
          />
        )}

        {activeTab === "upload" && (
          <ImageUploadPage
            modelLoaded={modelLoaded}
            defaultConfThreshold={defaultConf}
            onReportCreated={loadReports}
          />
        )}

        {activeTab === "about" && <AboutPerformancePage metrics={metrics} />}
      </main>
    </div>
  );
}
