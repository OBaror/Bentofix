import { useEffect, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { AlertTriangle, CheckCircle2, TrendingUp } from "lucide-react";

export type BentoScoreSize = "sm" | "md" | "lg";

type Props = {
  score: number;
  prevScore?: number;
  showBadge?: boolean;
  showLabel?: boolean;
  size?: BentoScoreSize;
};

function scoreColors(score: number) {
  if (score < 30) return { bar: "bg-red-500",     text: "text-red-600 dark:text-red-400",     light: "bg-red-50 dark:bg-red-950/40" };
  if (score < 60) return { bar: "bg-orange-500",  text: "text-orange-600 dark:text-orange-400", light: "bg-orange-50 dark:bg-orange-950/40" };
  if (score < 80) return { bar: "bg-amber-400",   text: "text-amber-600 dark:text-amber-400",   light: "bg-amber-50 dark:bg-amber-950/40" };
  return             { bar: "bg-emerald-500",  text: "text-emerald-600 dark:text-emerald-400", light: "bg-emerald-50 dark:bg-emerald-950/40" };
}

/**
 * BentoScoreBar — coloured progress bar (red→orange→green).
 * Animates on mount; fires a spark ✨ when score increases.
 *
 * Threshold badges:
 *   < 30 → ⚠️  "Attention"
 *   > 80 → ✅  "Top Fiabilité"
 */
export function BentoScoreBar({
  score,
  prevScore,
  showBadge = true,
  showLabel = true,
  size = "md",
}: Props) {
  const colors = scoreColors(score);
  const [showSpark, setShowSpark] = useState(false);
  const mounted = useRef(false);

  useEffect(() => {
    if (!mounted.current) { mounted.current = true; return; }
    if (prevScore !== undefined && score > prevScore) {
      setShowSpark(true);
      const t = setTimeout(() => setShowSpark(false), 1800);
      return () => clearTimeout(t);
    }
  }, [score, prevScore]);

  const barH   = size === "sm" ? "h-1.5" : size === "lg" ? "h-4" : "h-2.5";
  const textSz = size === "sm" ? "text-xs" : size === "lg" ? "text-base" : "text-sm";

  return (
    <div className="w-full space-y-1.5">
      {showLabel && (
        <div className="flex items-center justify-between">
          <span className={`font-semibold text-slate-700 dark:text-slate-200 ${textSz}`}>
            BentoScore
          </span>

          {/* Score number with spring animation */}
          <div className="relative flex items-center gap-1">
            <AnimatePresence>
              {showSpark && (
                <motion.span
                  key="spark"
                  initial={{ opacity: 0, y: 4, scale: 0.6 }}
                  animate={{ opacity: 1, y: -18, scale: 1.4 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 1 }}
                  className="pointer-events-none absolute right-10 select-none text-base"
                >
                  ✨
                </motion.span>
              )}
            </AnimatePresence>

            {showSpark && (
              <TrendingUp className={`h-3.5 w-3.5 ${colors.text}`} />
            )}

            <motion.span
              key={score}
              initial={{ scale: 1.25, opacity: 0.6 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ type: "spring", stiffness: 380, damping: 20 }}
              className={`tabular-nums font-bold ${colors.text} ${textSz}`}
            >
              {score}/100
            </motion.span>
          </div>
        </div>
      )}

      {/* Progress bar */}
      <div className={`w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-700 ${barH}`}>
        <motion.div
          className={`h-full rounded-full ${colors.bar}`}
          initial={{ width: 0 }}
          animate={{ width: `${Math.min(100, Math.max(0, score))}%` }}
          transition={{ duration: 0.75, ease: "easeOut" }}
        />
      </div>

      {/* Threshold labels (skip for sm size) */}
      {size !== "sm" && (
        <div className="relative h-3 w-full">
          <span className="absolute left-[30%] -translate-x-1/2 text-[9px] text-slate-300 dark:text-slate-600">30</span>
          <span className="absolute left-[80%] -translate-x-1/2 text-[9px] text-slate-300 dark:text-slate-600">80</span>
        </div>
      )}

      {/* Threshold badges */}
      {showBadge && score < 30 && (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-red-200 bg-red-50 px-2.5 py-0.5 text-[11px] font-semibold text-red-700 dark:border-red-800 dark:bg-red-950/60 dark:text-red-400">
          <AlertTriangle className="h-3 w-3" />
          Attention — profil à risque
        </span>
      )}
      {showBadge && score > 80 && (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-400">
          <CheckCircle2 className="h-3 w-3" />
          Top Fiabilité — utilisateur de confiance
        </span>
      )}
    </div>
  );
}
