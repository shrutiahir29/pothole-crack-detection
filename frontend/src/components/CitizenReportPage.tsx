import { FormEvent, useState } from "react";
import { Camera, CheckCircle2, MapPin, Upload } from "lucide-react";
import { submitCitizenReport } from "../api";
import type { DamageClass, SeverityLevel } from "../types";

export function CitizenReportPage({ onSubmitted }: { onSubmitted: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [damageClass, setDamageClass] = useState<DamageClass>("pothole");
  const [severity, setSeverity] = useState<SeverityLevel>("minor");
  const [latitude, setLatitude] = useState("");
  const [longitude, setLongitude] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  const locate = () => {
    setError(null);
    navigator.geolocation?.getCurrentPosition(
      (position) => {
        setLatitude(position.coords.latitude.toFixed(6));
        setLongitude(position.coords.longitude.toFixed(6));
      },
      () => setError("Location permission was not available. Enter coordinates manually.")
    );
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setSuccess(false);
    if (!file) {
      setError("Choose a photograph.");
      return;
    }
    const lat = Number(latitude);
    const lon = Number(longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      setError("Enter valid latitude and longitude.");
      return;
    }
    setBusy(true);
    try {
      await submitCitizenReport({
        file,
        detectionType: damageClass,
        severity,
        latitude: lat,
        longitude: lon,
      });
      setSuccess(true);
      setFile(null);
      onSubmitted();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid gap-4 lg:grid-cols-[1.35fr_0.65fr]">
      <form onSubmit={handleSubmit} className="rounded-2xl border border-slate-800 bg-[#0B1324] p-5 shadow-xl">
        <div className="mb-5">
          <h2 className="text-lg font-semibold text-white">Citizen Road Damage Report</h2>
          <p className="mt-1 text-xs text-slate-400">Submit a photograph and location even without AI detection.</p>
        </div>
        <label className="flex min-h-44 cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-700 bg-slate-900/50 p-6 text-center">
          {file ? <CheckCircle2 className="mb-2 h-8 w-8 text-teal-400" /> : <Upload className="mb-2 h-8 w-8 text-teal-400" />}
          <span className="text-sm font-semibold text-slate-100">{file?.name ?? "Choose road damage photograph"}</span>
          <input type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        </label>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <label className="text-xs text-slate-300">Damage type
            <select value={damageClass} onChange={(e) => setDamageClass(e.target.value as DamageClass)} className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2.5">
              <option value="pothole">Pothole</option><option value="crack">Crack</option>
            </select>
          </label>
          <label className="text-xs text-slate-300">Severity
            <select value={severity} onChange={(e) => setSeverity(e.target.value as SeverityLevel)} className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2.5">
              <option value="minor">Minor</option><option value="moderate">Moderate</option><option value="severe">Severe</option>
            </select>
          </label>
          <label className="text-xs text-slate-300">Latitude
            <input value={latitude} onChange={(e) => setLatitude(e.target.value)} inputMode="decimal" className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2.5" />
          </label>
          <label className="text-xs text-slate-300">Longitude
            <input value={longitude} onChange={(e) => setLongitude(e.target.value)} inputMode="decimal" className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2.5" />
          </label>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" onClick={locate} className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2.5 text-xs font-semibold text-slate-200"><MapPin className="h-4 w-4" />Use my location</button>
          <button type="submit" disabled={busy} className="inline-flex items-center gap-2 rounded-xl bg-teal-500 px-4 py-2.5 text-sm font-semibold text-slate-950 disabled:opacity-50"><Camera className="h-4 w-4" />{busy ? "Submitting..." : "Submit report"}</button>
        </div>
        {error && <p className="mt-3 text-xs text-red-400">{error}</p>}
        {success && <p className="mt-3 text-xs text-teal-300">Report submitted successfully.</p>}
      </form>
      <aside className="rounded-2xl border border-slate-800 bg-[#0B1324] p-5 text-sm text-slate-300">
        <h3 className="font-semibold text-white">Reporting tip</h3>
        <p className="mt-2 text-xs leading-5 text-slate-400">For a useful report, include the full hazard, its surroundings, and accurate GPS coordinates. Citizen reports remain visible for manual verification.</p>
      </aside>
    </div>
  );
}
