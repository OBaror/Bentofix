import { useCallback, useEffect, useMemo, useState } from "react";
import { format, parseISO } from "date-fns";
import { fr } from "date-fns/locale";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  ReferenceLine,
} from "recharts";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/useAuth";
import { BentoScoreBar } from "@/components/BentoScoreBar";
import { TrendingDown, TrendingUp, Minus, Star } from "lucide-react";
import { toast } from "sonner";

type HistoryRow = {
  id: string;
  change_amount: number;
  reason: string;
  source: string;
  created_at: string;
};

type OwnerReviewRow = {
  id: string;
  rating: number;
  comment: string | null;
  created_at: string;
  property_id: string;
  properties?: {
    name?: string | null;
    address?: string | null;
  } | null;
};

const SOURCE_LABELS: Record<string, string> = {
  transaction_paid:    "Paiement effectué",
  transaction_overdue: "Paiement en retard",
  subscription_paid:   "Abonnement confirmé",
  maintenance_paid:    "Maintenance réglée",
  payment_failed:      "Paiement échoué",
  payment_refunded:    "Paiement remboursé",
  admin_override:      "Ajustement admin",
  manual:              "Manuel",
};

function sourceBadgeClass(source: string): string {
  if (source === "transaction_paid")    return "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400";
  if (source === "transaction_overdue") return "bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-400";
  if (source === "subscription_paid")   return "bg-sky-100 text-sky-700 dark:bg-sky-950/60 dark:text-sky-400";
  if (source === "maintenance_paid")    return "bg-teal-100 text-teal-700 dark:bg-teal-950/60 dark:text-teal-400";
  if (source === "payment_failed" || source === "payment_refunded") return "bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-400";
  if (source === "admin_override")      return "bg-violet-100 text-violet-700 dark:bg-violet-950/60 dark:text-violet-400";
  return                                       "bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-300";
}

function ChartTooltip({ active, payload, label }: {
  active?: boolean;
  payload?: Array<{ value: number }>;
  label?: string;
}) {
  if (!active || !payload?.length) return null;
  const score = payload[0].value;
  const color = score < 30 ? "#ef4444" : score < 60 ? "#f97316" : score < 80 ? "#f59e0b" : "#10b981";
  return (
    <div className="rounded-2xl border border-slate-100 bg-white px-4 py-3 shadow-lg dark:border-slate-700 dark:bg-slate-800">
      <p className="mb-1 text-xs font-semibold text-slate-500 dark:text-slate-400">{label}</p>
      <p className="text-lg font-bold" style={{ color }}>{score}/100</p>
    </div>
  );
}

export default function ScoreHistoryPage() {
  const { user, profile } = useAuth();

  const [history, setHistory] = useState<HistoryRow[]>([]);
  const [ownerReviews, setOwnerReviews] = useState<OwnerReviewRow[]>([]);
  const [currentScore, setCurrentScore] = useState(0);
  const [prevScore, setPrevScore]       = useState<number | undefined>(undefined);
  const [loading, setLoading]           = useState(true);
  const isOwner = profile?.role === "proprietaire";

  const ownerReviewDelta = useCallback((rating: number) => {
    if (rating === 5) return 10;
    if (rating === 4) return 5;
    if (rating === 2) return -10;
    if (rating === 1) return -20;
    return 0;
  }, []);

  const isMissingScoreHistoryError = (message: string) => {
    const normalized = message.toLowerCase();
    return normalized.includes("public.score_history")
      || normalized.includes("relation \"public.score_history\" does not exist")
      || normalized.includes("relation \"score_history\" does not exist")
      || normalized.includes("schema cache");
  };

  const loadHistory = useCallback(async () => {
    if (!user?.id) return;
    setLoading(true);
    setOwnerReviews([]);

    // Get current profile id with schema-compat fallback.
    let profileData: { id: string; bento_score: number | null } | null = null;

    const byIdRes = await supabase
      .from("profiles")
      .select("id, bento_score")
      .eq("id", user.id)
      .maybeSingle();

    if (!byIdRes.error && byIdRes.data) {
      profileData = byIdRes.data as { id: string; bento_score: number | null };
    } else {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const byUserIdRes = await (supabase as any)
        .from("profiles")
        .select("id, bento_score")
        .eq("user_id", user.id)
        .maybeSingle();

      if (!byUserIdRes.error && byUserIdRes.data) {
        profileData = byUserIdRes.data as { id: string; bento_score: number | null };
      }
    }

    if (profileData) {
      const nextScore = Number(profileData.bento_score ?? 60);
      setCurrentScore(nextScore);
      setPrevScore(nextScore);
    }

    const resolvedProfileId = (profileData?.id ?? "").trim();
    if (!resolvedProfileId) {
      setHistory([]);
      setLoading(false);
      return;
    }

    if (isOwner) {
      const { data: propertyRows, error: propertiesError } = await (supabase as unknown as {
        from: (table: string) => {
          select: (columns: string) => {
            eq: (column: string, value: string) => Promise<{ data: Array<{ id: string }> | null; error: { message: string } | null }>;
          };
        };
      })
        .from("properties")
        .select("id")
        .eq("owner_id", user.id);

      if (propertiesError) {
        toast.error("Impossible de charger vos biens : " + propertiesError.message);
        setHistory([]);
        setLoading(false);
        return;
      }

      const propertyIds = (propertyRows ?? []).map((row) => row.id).filter(Boolean);
      if (propertyIds.length === 0) {
        setOwnerReviews([]);
        setHistory([]);
        setLoading(false);
        return;
      }

      const { data: reviewsData, error: reviewsError } = await (supabase as unknown as {
        from: (table: string) => {
          select: (columns: string) => {
            in: (column: string, values: string[]) => {
              order: (column: string, opts: { ascending: boolean }) => Promise<{ data: unknown[] | null; error: { message: string } | null }>;
            };
          };
        };
      })
        .from("reviews")
        .select("id, rating, comment, created_at, property_id, properties(name, address)")
        .in("property_id", propertyIds)
        .order("created_at", { ascending: false });

      if (reviewsError) {
        toast.error("Impossible de charger les avis propriétaires : " + reviewsError.message);
        setOwnerReviews([]);
        setHistory([]);
      } else {
        setOwnerReviews((reviewsData ?? []) as OwnerReviewRow[]);
        setHistory([]);
      }

      setLoading(false);
      return;
    }

    // Load history from score_history
    const { data, error } = await (supabase as unknown as {
      from: (t: string) => {
        select: (cols: string) => {
          eq: (col: string, val: string) => {
            order: (col: string, opts: object) => {
              limit: (n: number) => Promise<{ data: unknown[] | null; error: { message: string } | null }>;
            };
          };
        };
      };
    })
      .from("score_history")
      .select("id, change_amount, reason, source, created_at")
      .eq("user_id", resolvedProfileId)
      .order("created_at", { ascending: false })
      .limit(50);

    if (error) {
      const message = (error as { message: string }).message;
      if (isMissingScoreHistoryError(message)) {
        setHistory([]);
      } else {
        toast.error("Impossible de charger l'historique : " + message);
      }
    } else {
      setHistory((data ?? []) as HistoryRow[]);
    }

    setLoading(false);
  }, [isOwner, user?.id]);

  useEffect(() => { void loadHistory(); }, [loadHistory]);

  // Build chart data: reconstruct score over time (oldest → newest)
  const tenantChartData = useMemo(() => {
    const rows = [...history].reverse(); // oldest first
    let running = currentScore - history.reduce((s, r) => s + r.change_amount, 0);
    return rows.map((r) => {
      running += r.change_amount;
      return {
        date:  format(parseISO(r.created_at), "dd MMM", { locale: fr }),
        score: Math.max(0, Math.min(100, running)),
      };
    });
  }, [history, currentScore]);

  const ownerChartData = useMemo(() => {
    const rows = [...ownerReviews].reverse();
    let running = currentScore - ownerReviews.reduce((sum, review) => sum + ownerReviewDelta(review.rating), 0);

    return rows.map((review) => {
      running += ownerReviewDelta(review.rating);
      return {
        date: format(parseISO(review.created_at), "dd MMM", { locale: fr }),
        score: Math.max(0, Math.min(100, running)),
      };
    });
  }, [currentScore, ownerReviews, ownerReviewDelta]);

  const chartData = isOwner ? ownerChartData : tenantChartData;

  const totalGain = useMemo(
    () => history.filter((r) => r.change_amount > 0).reduce((s, r) => s + r.change_amount, 0),
    [history],
  );
  const totalLoss = useMemo(
    () => history.filter((r) => r.change_amount < 0).reduce((s, r) => s + r.change_amount, 0),
    [history],
  );

  const ownerPositiveDelta = useMemo(
    () => ownerReviews.filter((review) => ownerReviewDelta(review.rating) > 0).reduce((sum, review) => sum + ownerReviewDelta(review.rating), 0),
    [ownerReviewDelta, ownerReviews],
  );

  const ownerNegativeDelta = useMemo(
    () => ownerReviews.filter((review) => ownerReviewDelta(review.rating) < 0).reduce((sum, review) => sum + ownerReviewDelta(review.rating), 0),
    [ownerReviewDelta, ownerReviews],
  );

  const summaryGain = isOwner ? ownerPositiveDelta : totalGain;
  const summaryLoss = isOwner ? ownerNegativeDelta : totalLoss;
  const summaryEvents = isOwner ? ownerReviews.length : history.length;

  return (
    <section className="min-h-[calc(100vh-3.5rem)] space-y-5 bg-slate-50 p-4 text-slate-900 dark:bg-slate-900 dark:text-slate-100 md:p-8">

      {/* Header */}
      <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-700 dark:bg-slate-800">
        <div className="inline-flex items-center gap-2 rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-semibold uppercase tracking-wide text-amber-700 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-300">
          <Star className="h-3.5 w-3.5" />
          Mon BentoScore
        </div>
        <h1 className="mt-3 text-2xl font-semibold">Évolution de votre score</h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          {isOwner
            ? "Votre score propriétaire évolue selon les avis laissés sur vos biens et la qualité perçue de l'expérience locataire."
            : "Comprenez pourquoi votre score a évolué et comment l'améliorer."}
        </p>

        <div className="mt-5 max-w-sm">
          <BentoScoreBar score={currentScore} prevScore={prevScore} size="lg" />
        </div>

        {/* KPI mini-row */}
        <div className="mt-4 flex flex-wrap gap-3">
          <div className="rounded-2xl border border-emerald-100 bg-emerald-50 px-4 py-2 dark:border-emerald-900 dark:bg-emerald-950/40">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Points gagnés</p>
            <p className="text-lg font-bold text-emerald-700 dark:text-emerald-400">+{summaryGain}</p>
          </div>
          <div className="rounded-2xl border border-red-100 bg-red-50 px-4 py-2 dark:border-red-900 dark:bg-red-950/40">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Points perdus</p>
            <p className="text-lg font-bold text-red-700 dark:text-red-400">{summaryLoss}</p>
          </div>
          <div className="rounded-2xl border border-slate-100 bg-slate-50 px-4 py-2 dark:border-slate-700 dark:bg-slate-700/50">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Événements</p>
            <p className="text-lg font-bold">{summaryEvents}</p>
          </div>
        </div>
      </div>

      {/* Chart */}
      {chartData.length > 1 && (
        <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-700 dark:bg-slate-800">
          <h2 className="mb-4 text-sm font-semibold dark:text-slate-200">Courbe d'évolution</h2>
          <ResponsiveContainer width="100%" height={220}>
            <LineChart data={chartData} margin={{ top: 5, right: 10, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
              <XAxis dataKey="date" tick={{ fontSize: 10, fill: "#94a3b8" }} axisLine={false} tickLine={false} />
              <YAxis domain={[0, 100]} tick={{ fontSize: 10, fill: "#94a3b8" }} axisLine={false} tickLine={false} />
              <Tooltip content={<ChartTooltip />} />
              <ReferenceLine y={80} stroke="#10b981" strokeDasharray="4 4" strokeOpacity={0.5} />
              <ReferenceLine y={30} stroke="#ef4444" strokeDasharray="4 4" strokeOpacity={0.5} />
              <Line
                type="monotone"
                dataKey="score"
                stroke="#6366f1"
                strokeWidth={2.5}
                dot={{ r: 3, fill: "#6366f1", strokeWidth: 0 }}
                activeDot={{ r: 5 }}
              />
            </LineChart>
          </ResponsiveContainer>
          <div className="mt-2 flex gap-4 text-[10px] text-slate-400">
            <span className="flex items-center gap-1"><span className="inline-block h-0.5 w-4 bg-emerald-500" />Seuil Top Fiabilité (80)</span>
            <span className="flex items-center gap-1"><span className="inline-block h-0.5 w-4 bg-red-500" />Seuil Attention (30)</span>
          </div>
        </div>
      )}

      {isOwner && ownerReviews.length === 0 && !loading ? (
        <div className="rounded-3xl border border-slate-200 bg-white p-5 text-sm text-slate-600 shadow-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
          Aucun avis propriétaire n'a encore été enregistré. Le score reste visible ci-dessus, et cette page se remplira dès les premières évaluations locataires.
        </div>
      ) : null}

      {/* History list */}
      <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-700 dark:bg-slate-800">
        <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-slate-700 dark:text-slate-300">
          {isOwner ? "Derniers avis pris en compte" : "Détail des événements"}
        </h2>

        {loading ? (
          <div className="space-y-2">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-14 animate-pulse rounded-2xl bg-slate-100 dark:bg-slate-700" />
            ))}
          </div>
        ) : isOwner ? (
          ownerReviews.length === 0 ? (
            <p className="py-10 text-center text-sm text-slate-400">
              Aucun avis exploitable pour le moment.
            </p>
          ) : (
            <div className="space-y-2">
              {ownerReviews.map((review) => {
                const delta = ownerReviewDelta(review.rating);
                const propertyLabel = review.properties?.name?.trim() || review.properties?.address?.trim() || "Bien sans nom";

                return (
                  <div
                    key={review.id}
                    className="flex items-start justify-between gap-3 rounded-2xl bg-slate-50 px-4 py-3 dark:bg-slate-700/40"
                  >
                    <div className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${
                      delta > 0
                        ? "bg-emerald-100 dark:bg-emerald-950/50"
                        : delta < 0
                        ? "bg-red-100 dark:bg-red-950/50"
                        : "bg-slate-100 dark:bg-slate-700"
                    }`}>
                      {delta > 0 ? (
                        <TrendingUp className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                      ) : delta < 0 ? (
                        <TrendingDown className="h-4 w-4 text-red-600 dark:text-red-400" />
                      ) : (
                        <Minus className="h-4 w-4 text-slate-400" />
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-slate-800 dark:text-slate-200">
                        Avis {review.rating}/5 sur {propertyLabel}
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-2">
                        <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${delta >= 0 ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300" : "bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300"}`}>
                          {delta >= 0 ? `Impact positif +${delta}` : `Impact ${delta}`}
                        </span>
                        <span className="text-[10px] text-slate-400">
                          {format(parseISO(review.created_at), "dd MMM yyyy", { locale: fr })}
                        </span>
                      </div>
                      {review.comment ? (
                        <p className="mt-2 line-clamp-2 text-sm text-slate-500 dark:text-slate-400">{review.comment}</p>
                      ) : null}
                    </div>

                    <span className={`text-sm font-bold tabular-nums ${
                      delta > 0
                        ? "text-emerald-600 dark:text-emerald-400"
                        : delta < 0
                        ? "text-red-600 dark:text-red-400"
                        : "text-slate-400"
                    }`}>
                      {delta > 0 ? "+" : ""}{delta}
                    </span>
                  </div>
                );
              })}
            </div>
          )
        ) : history.length === 0 ? (
          <p className="py-10 text-center text-sm text-slate-400">
            Aucun événement enregistré pour l'instant. Si l'historique vient d'être activé, rechargez la page après la migration.
          </p>
        ) : (
          <div className="space-y-2">
            {history.map((row) => (
              <div
                key={row.id}
                className="flex items-center justify-between gap-3 rounded-2xl bg-slate-50 px-4 py-3 dark:bg-slate-700/40"
              >
                {/* Icon */}
                <div className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${
                  row.change_amount > 0
                    ? "bg-emerald-100 dark:bg-emerald-950/50"
                    : row.change_amount < 0
                    ? "bg-red-100 dark:bg-red-950/50"
                    : "bg-slate-100 dark:bg-slate-700"
                }`}>
                  {row.change_amount > 0
                    ? <TrendingUp  className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                    : row.change_amount < 0
                    ? <TrendingDown className="h-4 w-4 text-red-600 dark:text-red-400" />
                    : <Minus className="h-4 w-4 text-slate-400" />
                  }
                </div>

                {/* Reason + source */}
                <div className="flex-1 min-w-0">
                  <p className="truncate text-sm font-medium text-slate-800 dark:text-slate-200">{row.reason}</p>
                  <div className="flex items-center gap-2 mt-0.5">
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${sourceBadgeClass(row.source)}`}>
                      {SOURCE_LABELS[row.source] ?? row.source}
                    </span>
                    <span className="text-[10px] text-slate-400">
                      {format(parseISO(row.created_at), "dd MMM yyyy", { locale: fr })}
                    </span>
                  </div>
                </div>

                {/* Delta */}
                <span className={`text-sm font-bold tabular-nums ${
                  row.change_amount > 0
                    ? "text-emerald-600 dark:text-emerald-400"
                    : row.change_amount < 0
                    ? "text-red-600 dark:text-red-400"
                    : "text-slate-400"
                }`}>
                  {row.change_amount > 0 ? "+" : ""}{row.change_amount}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
