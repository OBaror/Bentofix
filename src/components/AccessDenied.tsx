import { ShieldAlert } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";

type AccessDeniedProps = {
  title?: string;
  description?: string;
  actionLabel?: string;
  actionTo?: string;
};

export default function AccessDenied({
  title = "Accès refusé",
  description = "Cette section est réservée à un autre rôle. Aucun contenu métier n'est affiché.",
  actionLabel = "Retour au dashboard",
  actionTo = "/dashboard",
}: AccessDeniedProps) {
  const navigate = useNavigate();

  return (
    <section className="p-4 md:p-8">
      <div className="mx-auto max-w-2xl rounded-3xl border border-rose-200 bg-white p-8 shadow-sm dark:border-rose-900/40 dark:bg-slate-950/70">
        <div className="inline-flex items-center gap-2 rounded-full border border-rose-200 bg-rose-50 px-3 py-1 text-xs font-semibold uppercase tracking-[0.18em] text-rose-700 dark:border-rose-800/40 dark:bg-rose-950/20 dark:text-rose-300">
          <ShieldAlert className="h-3.5 w-3.5" />
          Zone protégée
        </div>
        <h1 className="mt-4 text-2xl font-semibold text-slate-900 dark:text-slate-100">{title}</h1>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">{description}</p>
        <Button className="mt-6 rounded-xl" onClick={() => navigate(actionTo)}>
          {actionLabel}
        </Button>
      </div>
    </section>
  );
}