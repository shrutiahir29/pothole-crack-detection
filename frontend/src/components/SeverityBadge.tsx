import type { DamageClass, SeverityLevel } from "../types";

export const SEVERITY_STYLES: Record<
  SeverityLevel,
  { badge: string; dot: string; hex: string; label: string }
> = {
  minor: {
    badge: "bg-teal-500/15 text-teal-300 border border-teal-500/40",
    dot: "bg-teal-400",
    hex: "#2DD4BF",
    label: "Minor (<1%)",
  },
  moderate: {
    badge: "bg-amber-500/15 text-amber-300 border border-amber-500/40",
    dot: "bg-amber-400",
    hex: "#F59E0B",
    label: "Moderate (1–5%)",
  },
  severe: {
    badge: "bg-red-500/15 text-red-300 border border-red-500/40",
    dot: "bg-red-500",
    hex: "#EF4444",
    label: "Severe (>=5%)",
  },
};

export function SeverityBadge({ severity }: { severity: SeverityLevel }) {
  const style = SEVERITY_STYLES[severity];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold uppercase tracking-wide ${style.badge}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${style.dot}`} />
      {severity}
    </span>
  );
}

export function ClassBadge({ damageClass }: { damageClass: DamageClass }) {
  const isPothole = damageClass === "pothole";
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold uppercase tracking-wide border ${
        isPothole
          ? "bg-sky-500/15 text-sky-300 border-sky-500/40"
          : "bg-violet-500/15 text-violet-300 border-violet-500/40"
      }`}
    >
      {damageClass}
    </span>
  );
}

export function formatTimestamp(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return isoString;
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).format(date);
}
