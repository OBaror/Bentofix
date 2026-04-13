import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/lib/useAuth";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/StatusBadge";
import { BillingBadge } from "@/components/BillingBadge";
import {
  AlertCircle,
  CalendarClock,
  CheckCircle2,
  Clock3,
  Lock,
  Plus,
  Search,
  Wrench,
} from "lucide-react";
import { cn } from "@/lib/utils";

type Ticket = Database["public"]["Tables"]["tickets"]["Row"];
type TicketStatus = Database["public"]["Enums"]["ticket_status"];

// Statuses that indicate the ticket-driven workflow is "active" (not terminal)
const ACTIVE_STATUSES = [
  "reported",
  "rdv_proposed",
  "validation_required",
  "in_progress",
  "ouvert",
  "assigne",
  "en_cours",
  "waiting_validation",
  "pending_quote",
  "reschedule_requested",
];

function WorkflowStep({
  icon: Icon,
  label,
  active,
  done,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  active: boolean;
  done: boolean;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center gap-1.5 text-center min-w-[72px]",
        done
          ? "text-emerald-600 dark:text-emerald-400"
          : active
          ? "text-sky-600 dark:text-sky-300"
          : "text-slate-400 dark:text-slate-600",
      )}
    >
      <span
        className={cn(
          "flex h-9 w-9 items-center justify-center rounded-full ring-2",
          done
            ? "ring-emerald-500 bg-emerald-50 dark:bg-emerald-500/15"
            : active
            ? "ring-sky-500 bg-sky-50 dark:bg-sky-500/15 animate-pulse"
            : "ring-slate-200 bg-slate-50 dark:ring-slate-700 dark:bg-slate-800/40",
        )}
      >
        <Icon className="h-4 w-4" />
      </span>
      <span className="text-[10px] font-semibold uppercase tracking-wider leading-tight">
        {label}
      </span>
    </div>
  );
}

function ProgressConnector({ done }: { done: boolean }) {
  return (
    <div
      className={cn(
        "flex-1 h-0.5 mt-4 rounded-full transition-colors",
        done
          ? "bg-emerald-400 dark:bg-emerald-600"
          : "bg-slate-200 dark:bg-slate-700",
      )}
    />
  );
}

function getWorkflowState(status: string): {
  stepSignal: boolean;
  stepSignalDone: boolean;
  stepRdv: boolean;
  stepRdvDone: boolean;
  stepValidation: boolean;
  stepValidationDone: boolean;
  stepProgress: boolean;
  stepProgressDone: boolean;
} {
  const order = [
    "reported",
    "ouvert",
    "rdv_proposed",
    "assigne",
    "validation_required",
    "waiting_validation",
    "in_progress",
    "en_cours",
    "completed",
    "resolu",
  ];
  const idx = order.indexOf(status);
  const pastSignal = idx >= 0;
  const pastRdv = idx >= 2;
  const pastValidation = idx >= 4;
  const pastProgress = idx >= 6;
  const done = status === "completed" || status === "resolu";

  return {
    stepSignal: pastSignal && !done,
    stepSignalDone: pastSignal,
    stepRdv: pastRdv,
    stepRdvDone: pastRdv || done,
    stepValidation: pastValidation,
    stepValidationDone: pastValidation || done,
    stepProgress: pastProgress,
    stepProgressDone: done,
  };
}

export default function MaintenanceHub() {
  const { session } = useAuth();
  const navigate = useNavigate();
  const [activeTicket, setActiveTicket] = useState<Ticket | null | undefined>(
    undefined, // undefined = loading
  );

  // ── Initial load ────────────────────────────────────────────────────────
  useEffect(() => {
    if (!session?.user?.id) {
      setActiveTicket(null);
      return;
    }
    supabase
      .from("tickets")
      .select("*")
      .eq("user_id", session.user.id)
      .in("status", ACTIVE_STATUSES as unknown as TicketStatus[])
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle()
      .then(({ data }) => {
        setActiveTicket(data ?? null);
      });
  }, [session?.user?.id]);

  // ── Realtime subscription ────────────────────────────────────────────────
  useEffect(() => {
    if (!session?.user?.id) return;

    const channel = supabase
      .channel(`maintenance-hub-${session.user.id}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "tickets",
          filter: `user_id=eq.${session.user.id}`,
        },
        ({ eventType, new: newRow }) => {
          if (eventType === "INSERT" || eventType === "UPDATE") {
            const t = newRow as Ticket;
            if (ACTIVE_STATUSES.includes(t.status)) {
              setActiveTicket(t);
            } else {
              // ticket moved to terminal state (completed / cancelled)
              setActiveTicket(null);
            }
          }
        },
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [session?.user?.id]);

  const loading = activeTicket === undefined;
  const hasActiveTicket = !!activeTicket;
  const canSearchProviders = activeTicket?.status === "reported" || activeTicket?.status === "ouvert";

  if (loading) {
    return (
      <div className="rounded-2xl border border-primary/20 bg-card p-5">
        <div className="h-6 w-40 animate-pulse rounded-lg bg-muted" />
        <div className="mt-3 h-10 animate-pulse rounded-xl bg-muted" />
      </div>
    );
  }

  const ws = activeTicket ? getWorkflowState(activeTicket.status) : null;

  return (
    <div className="rounded-2xl border border-primary/20 bg-card p-5 space-y-5 text-foreground">
      {/* Header */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Wrench className="h-5 w-5 text-sky-500" />
          <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
            Centre de Maintenance
          </h2>
        </div>
        {activeTicket && (
          <div className="flex items-center gap-2 flex-wrap justify-end">
            <StatusBadge status={activeTicket.status} />
            {activeTicket.responsibility && (
              <BillingBadge responsibility={activeTicket.responsibility} />
            )}
          </div>
        )}
      </div>

      {/* Active ticket info */}
      {activeTicket && (
        <div className="rounded-xl border border-border bg-muted/30 px-4 py-3">
          <p className="text-xs text-muted-foreground font-medium">Incident en cours</p>
          <p className="mt-0.5 text-sm font-semibold text-foreground line-clamp-2">
            {activeTicket.title}
          </p>
          <p className="mt-1 text-[11px] text-muted-foreground">
            Catégorie :{" "}
            <span className="font-medium capitalize">
              {activeTicket.category?.replace(/_/g, " ")}
            </span>
          </p>
        </div>
      )}

      {/* Workflow progress */}
      {ws && (
        <div className="flex items-start gap-2">
          <WorkflowStep
            icon={AlertCircle}
            label="Signalé"
            active={ws.stepSignal && !ws.stepSignalDone}
            done={ws.stepSignalDone}
          />
          <ProgressConnector done={ws.stepRdvDone} />
          <WorkflowStep
            icon={CalendarClock}
            label="RDV"
            active={ws.stepRdv && !ws.stepRdvDone}
            done={ws.stepRdvDone}
          />
          <ProgressConnector done={ws.stepValidationDone} />
          <WorkflowStep
            icon={Clock3}
            label="Validation"
            active={ws.stepValidation && !ws.stepValidationDone}
            done={ws.stepValidationDone}
          />
          <ProgressConnector done={ws.stepProgressDone} />
          <WorkflowStep
            icon={CheckCircle2}
            label="Résolu"
            active={ws.stepProgress && !ws.stepProgressDone}
            done={ws.stepProgressDone}
          />
        </div>
      )}

      {/* Validation required notice */}
      {activeTicket?.status === "validation_required" && (
        <div className="rounded-xl border border-orange-200 bg-orange-50 px-4 py-3 flex items-start gap-3 dark:border-orange-400/25 dark:bg-orange-500/10">
          <Clock3 className="mt-0.5 h-4 w-4 shrink-0 text-orange-500" />
          <p className="text-xs text-orange-700 dark:text-orange-300">
            Un devis est en attente de votre approbation par le propriétaire.
            Aucune action de votre part n&apos;est requise pour l&apos;instant.
          </p>
        </div>
      )}

      {/* CTA area */}
      <div className="flex flex-col gap-3 sm:flex-row">
        {/* Create ticket CTA (only when no active ticket) */}
        {!hasActiveTicket && (
          <Button
            onClick={() => navigate("/tickets/new")}
            className="flex-1 rounded-2xl h-11 gap-2 text-sm font-semibold bg-sky-600 hover:bg-sky-700 text-white shadow-md shadow-sky-600/20"
          >
            <Plus className="h-4 w-4" />
            Signaler un incident
          </Button>
        )}

        {/* Marketplace CTA — disabled until status is 'reported' */}
        <Button
          disabled={!canSearchProviders}
          onClick={() => navigate("/providers/search")}
          variant={canSearchProviders ? "default" : "outline"}
          className={cn(
            "flex-1 rounded-2xl h-11 gap-2 text-sm font-semibold transition-all",
            canSearchProviders
              ? "bg-emerald-600 hover:bg-emerald-700 text-white shadow-md shadow-emerald-600/20"
              : "opacity-60 cursor-not-allowed",
          )}
          title={
            !canSearchProviders
              ? "Signalez d'abord un incident pour accéder à la marketplace"
              : "Trouver un prestataire disponible"
          }
        >
          {canSearchProviders ? (
            <Search className="h-4 w-4" />
          ) : (
            <Lock className="h-4 w-4" />
          )}
          Trouver un Prestataire
        </Button>
      </div>

      {/* Hint when locked */}
      {!canSearchProviders && !hasActiveTicket && (
        <p className="text-[11px] text-muted-foreground text-center">
          La recherche de prestataires se déverrouille automatiquement dès qu&apos;un incident est signalé.
        </p>
      )}
    </div>
  );
}
