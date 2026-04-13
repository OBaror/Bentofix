import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

type BentoScoreProps = {
  tenantUserId: string;
  refreshKey?: number;
};

export function BentoScore({ tenantUserId, refreshKey }: BentoScoreProps) {
  const [score, setScore] = useState<number | null>(null);
  const [reportCount, setReportCount] = useState(0);

  useEffect(() => {
    const loadScore = async () => {
      let nextScore = 60;

      const byIdRes = await supabase
        .from("profiles")
        .select("bento_score")
        .eq("id", tenantUserId)
        .maybeSingle();

      if (!byIdRes.error && byIdRes.data) {
        nextScore = Number(byIdRes.data.bento_score ?? 60);
      } else {
        const byUserIdRes = await supabase
          .from("profiles")
          .select("bento_score")
          .eq("user_id", tenantUserId)
          .maybeSingle();

        if (!byUserIdRes.error && byUserIdRes.data) {
          nextScore = Number(byUserIdRes.data.bento_score ?? 60);
        }
      }

      setScore(Number.isFinite(nextScore) ? nextScore : 60);

      const { count, error } = await supabase.from("tenant_reports")
        .select("id", { count: "exact", head: true })
        .eq("tenant_user_id", tenantUserId);

      if (error) {
        setReportCount(0);
        return;
      }

      setReportCount(count ?? 0);
    };

    if (tenantUserId) {
      loadScore();
    }
  }, [tenantUserId, refreshKey]);

  const status = useMemo(() => {
    if (score === null) return null;
    if (score >= 80) {
      return {
        label: "Locataire de confiance",
        badgeClass: "bg-green-50 text-green-700 border-green-200",
        ringClass: "stroke-green-500",
      };
    }

    if (score >= 50) {
      return {
        label: "Vigilance recommandée",
        badgeClass: "bg-orange-50 text-orange-700 border-orange-200",
        ringClass: "stroke-orange-500",
      };
    }

    return {
      label: "Profil à risque",
      badgeClass: "bg-red-50 text-red-700 border-red-200",
      ringClass: "stroke-red-500",
    };
  }, [score]);

  if (score === null) {
    return <p className="text-[11px] text-slate-500">BentoScore en cours de calcul...</p>;
  }

  const radius = 44;
  const circumference = 2 * Math.PI * radius;
  const progress = (score / 100) * circumference;

  return (
    <div className="mt-2 rounded-2xl border border-slate-100 bg-white p-4 shadow-sm">
      <div className="flex items-center justify-between">
        <span className="text-sm font-semibold text-slate-800">BentoScore</span>
        <span className="text-sm font-bold text-slate-900">{Math.round(score)}/100</span>
      </div>

      <div className="mt-3 flex items-center gap-4">
        <div className="relative h-24 w-24 shrink-0">
          <svg className="h-24 w-24 -rotate-90" viewBox="0 0 120 120" aria-hidden="true">
            <circle cx="60" cy="60" r={radius} className="fill-none stroke-slate-100" strokeWidth="10" />
            <circle
              cx="60"
              cy="60"
              r={radius}
              className={`fill-none transition-all ${status?.ringClass ?? "stroke-slate-400"}`}
              strokeWidth="10"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={circumference - progress}
            />
          </svg>
          <div className="absolute inset-0 flex items-center justify-center text-xl font-bold text-slate-900">
            {Math.round(score)}
          </div>
        </div>

        <div className="space-y-2">
          <span className={`inline-flex rounded-full border px-2.5 py-1 text-xs font-semibold ${status?.badgeClass}`}>
            {status?.label}
          </span>
          <p className="text-xs text-slate-500">
            {reportCount > 0 ? `Signalements pris en compte: ${reportCount}` : "Aucun signalement pris en compte pour le moment."}
          </p>
        </div>
      </div>
    </div>
  );
}
