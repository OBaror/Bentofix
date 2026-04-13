import type { Database } from "@/integrations/supabase/types";
import { Badge } from "@/components/ui/badge";
import { CalendarClock, CircleDollarSign, FileCheck2, ShieldCheck, Wrench } from "lucide-react";

type MaintenanceTicket = Database["public"]["Tables"]["maintenance_tickets"]["Row"];

type Props = {
  ticket: MaintenanceTicket;
  isCurrentPayer: boolean;
};

function formatDateTime(value: string | null) {
  if (!value) return null;
  return new Date(value).toLocaleString("fr-FR", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function MaintenanceStatusBanner({ ticket, isCurrentPayer }: Props) {
  const payerLabel = ticket.responsibility === "tenant" ? "locataire" : "propriétaire";

  let title = "Ticket maintenance en cours";
  let description = "Le flux Bento-Flow continue en temps réel pour toutes les parties.";
  let tone = "border-sky-200 bg-sky-50 text-sky-900 dark:border-sky-500/20 dark:bg-sky-500/10 dark:text-sky-100";
  let icon = <Wrench className="mt-0.5 h-4 w-4 shrink-0" />;

  if (ticket.status === "Ouvert" || ticket.status === "Changement prestataire demandé") {
    title = "Marketplace active";
    description = "Choisissez un prestataire dans un rayon de 30 km pour relancer l'intervention.";
  } else if (ticket.status === "Prestataire assigné") {
    title = "Confirmation prestataire en attente";
    description = ticket.scheduled_at
      ? `Le créneau du ${formatDateTime(ticket.scheduled_at)} est réservé. Le prestataire doit encore accepter ou refuser la mission.`
      : "Le prestataire doit encore accepter ou refuser cette mission avant lancement du diagnostic.";
    tone = "border-sky-200 bg-sky-50 text-sky-900 dark:border-sky-500/20 dark:bg-sky-500/10 dark:text-sky-100";
    icon = <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />;
  } else if (ticket.status === "Assigné") {
    title = "Diagnostic confirmé";
    description = ticket.scheduled_at
      ? `Le premier passage est prévu le ${formatDateTime(ticket.scheduled_at)}. Le devis sera émis après diagnostic puis validé par le ${payerLabel} désigné.`
      : `Le prestataire a été affecté. Le devis sera émis après diagnostic puis validé par le ${payerLabel} désigné.`;
    tone = "border-indigo-200 bg-indigo-50 text-indigo-900 dark:border-indigo-500/20 dark:bg-indigo-500/10 dark:text-indigo-100";
    icon = <FileCheck2 className="mt-0.5 h-4 w-4 shrink-0" />;
  } else if (ticket.status === "Devis à Valider") {
    title = isCurrentPayer ? "Votre validation est requise" : "Validation payeur en attente";
    description = isCurrentPayer
      ? `Vous êtes le ${payerLabel} désigné. Validez le devis pour débloquer la seconde intervention.`
      : `Le devis doit être validé par le ${payerLabel} désigné avant de choisir la seconde intervention.`;
    tone = "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-100";
    icon = <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />;
  } else if (ticket.status === "RDV Fixé") {
    title = "Seconde intervention confirmée";
    description = ticket.scheduled_at
      ? `La seconde intervention est confirmée pour le ${formatDateTime(ticket.scheduled_at)}.`
      : "Le nouveau créneau d'intervention a été synchronisé avec le prestataire.";
    tone = "border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-100";
    icon = <CalendarClock className="mt-0.5 h-4 w-4 shrink-0" />;
  } else if (ticket.status === "Terminé") {
    title = "Intervention terminée";
    description = "La facture finale est envoyée automatiquement dans les espaces facturation des parties concernées.";
    tone = "border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-100";
    icon = <CircleDollarSign className="mt-0.5 h-4 w-4 shrink-0" />;
  }

  return (
    <div className={`rounded-xl border px-4 py-3 ${tone}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 gap-3">
          {icon}
          <div>
            <p className="text-sm font-semibold">{title}</p>
            <p className="mt-1 text-xs leading-5 opacity-90">{description}</p>
          </div>
        </div>
        <Badge variant="outline" className="border-current/20 bg-white/60 text-current dark:bg-black/10">
          Bento-Flow live
        </Badge>
      </div>
    </div>
  );
}