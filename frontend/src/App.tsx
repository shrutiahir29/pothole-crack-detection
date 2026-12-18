import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  BarChart3,
  Camera,
  FileText,
  Info,
  Route,
  Upload,
  Users,
} from "lucide-react";
import { fetchHealth, fetchMetrics, fetchReports } from "./api";
import { AboutPerformancePage } from "./components/AboutPerformancePage";
import { DashboardPage } from "./components/DashboardPage";
import { ImageUploadPage } from "./components/ImageUploadPage";
import { LiveDetectionPage } from "./components/LiveDetectionPage";
import { ReportsPage } from "./components/ReportsPage";
import { CitizenReportPage } from "./components/CitizenReportPage";
import type {
  DamageClass,
  HealthResponse,
  MetricsResponse,
  ReportRecord,
  ReportStats,
  SeverityLevel,
} from "./types";

type NavTab = "live" | "dashboard" | "reports" | "upload" | "citizen" | "about";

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
  { id: "citizen", label: "Citizen Report", icon: Users },
  { id: "about", label: "Model Info", icon: Info },
];

const PAGE_COPY: Record<NavTab, { title: string; description: string }> = {
  live: {
    title: "Street conditions, seen in real time.",
    description: "Live segmentation and GPS reporting from the road ahead.",
  },
  dashboard: {
    title: "A live map of the road ahead.",
    description: "Track newly reported potholes and cracks as field observations arrive.",
  },
  reports: {
    title: "Every observation, accounted for.",
    description: "Review captured evidence, location, confidence, and severity in one place.",
  },
  upload: {
    title: "Inspect a road image.",
    description: "Run the same segmentation model on a photo before heading into the field.",
  },
  citizen: {
    title: "Report road damage.",
    description: "Submit a photograph and GPS location for manual verification.",
  },
  about: {
    title: "Evidence behind the model.",
    description: "Review the training artifacts, held-out results, and operating limits.",
  },
};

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
  const pageCopy = PAGE_COPY[activeTab];

  return (
    <div className="roadwatch-app flex min-h-screen flex-col">
      <header className="roadwatch-header sticky top-0 z-30 border-b">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-2.5">
            <div className="roadwatch-brandmark">
              <Route className="h-5 w-5" strokeWidth={2.2} />
            </div>
            <div>
              <h1 className="roadwatch-brand-name text-base font-extrabold">RoadWatch</h1>
              <p className="roadwatch-brand-caption hidden text-[9px] font-bold sm:block">
                ROAD SURFACE INTELLIGENCE
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 text-xs">
            <span
              className={`roadwatch-status-pill ${
                backendError
                  ? "is-error"
                  : modelLoaded
                  ? "is-ready"
                  : "is-missing"
              }`}
            >
              <Activity className="h-3.5 w-3.5" aria-hidden="true" />
              {backendError
                ? "API Offline"
                : modelLoaded
                ? "YOLOv8 Ready"
                : "Model Missing"}
            </span>
            <span className="roadwatch-status-detail hidden md:inline">
              FIELD NETWORK / 640PX
            </span>
          </div>
        </div>

        <nav
          aria-label="Primary navigation"
          className="roadwatch-nav mx-auto flex max-w-7xl gap-1.5 overflow-x-auto px-4 pb-2.5"
        >
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                aria-current={active ? "page" : undefined}
                onClick={() => setActiveTab(tab.id)}
                className={`roadwatch-tab inline-flex shrink-0 items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-bold ${
                  active ? "is-active" : ""
                }`}
              >
                <Icon className="h-4 w-4" />
                {tab.label}
              </button>
            );
          })}
        </nav>
      </header>

      <main className="roadwatch-main mx-auto w-full max-w-7xl flex-1 space-y-4 px-4 pb-8">
        <section className="roadwatch-intro" aria-labelledby="page-title">
          <div className="roadwatch-intro-copy">
            <p className="roadwatch-kicker">RoadWatch / Field intelligence</p>
            <h2 id="page-title" className="roadwatch-intro-title">
              {pageCopy.title}
            </h2>
            <p className="roadwatch-intro-description">{pageCopy.description}</p>
          </div>
          <div className="roadwatch-route-art" aria-hidden="true">
            <div className="roadwatch-route-ribbon" />
            <div className="roadwatch-route-meta">
              <span />
              LIVE FIELD SYSTEM
            </div>
          </div>
        </section>

        {backendError && (
          <div className="roadwatch-error-banner px-4 py-3 text-xs">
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

        {activeTab === "citizen" && <CitizenReportPage onSubmitted={() => void loadReports()} />}

        {activeTab === "about" && <AboutPerformancePage metrics={metrics} />}
      </main>
    </div>
  );
}
