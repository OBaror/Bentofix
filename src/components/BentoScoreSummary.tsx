import { BentoScoreBar } from "@/components/BentoScoreBar";

type BentoScoreSummaryProps = {
  score: number | null | undefined;
  label: string;
  subtitle?: string | null;
  compact?: boolean;
  className?: string;
};

function clampScore(score: number | null | undefined) {
  const value = Number(score ?? 60);
  if (!Number.isFinite(value)) return 60;
  return Math.max(0, Math.min(100, Math.round(value)));
}

function getScoreTone(score: number) {
  if (score >= 80) {
    return { badge: "bg-emerald-100 text-emerald-700 border-emerald-200", label: "Tres fiable" };
  }

  if (score >= 60) {
    return { badge: "bg-sky-100 text-sky-700 border-sky-200", label: "Fiable" };
  }

  if (score >= 40) {
    return { badge: "bg-amber-100 text-amber-700 border-amber-200", label: "A verifier" };
  }

  return { badge: "bg-rose-100 text-rose-700 border-rose-200", label: "Risque eleve" };
}

export function BentoScoreSummary({ score, label, subtitle, compact = false, className = "" }: BentoScoreSummaryProps) {
  const safeScore = clampScore(score);
  const tone = getScoreTone(safeScore);

  return (
    <div className={`rounded-2xl border border-slate-200 bg-white p-3 shadow-sm ${className}`.trim()}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-500">{label}</p>
          {subtitle ? <p className="mt-1 text-sm font-medium text-slate-800">{subtitle}</p> : null}
        </div>
        <span className={`inline-flex rounded-full border px-2.5 py-1 text-[11px] font-semibold ${tone.badge}`}>
          {tone.label}
        </span>
      </div>

      <div className="mt-3">
        <BentoScoreBar score={safeScore} size={compact ? "sm" : "md"} showBadge={!compact} />
      </div>
    </div>
  );
}