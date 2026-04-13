import { Navigate } from "react-router-dom";
import { useEffect, useState } from "react";
import { TicketGatekeeper } from "@/components/TicketGatekeeper";
import ProviderSearchPage from "./ProviderSearch";
import { useAuth } from "@/lib/useAuth";
import { supabase } from "@/integrations/supabase/client";

export default function Reservations() {
  const { loading, profile, user } = useAuth();
  const [activeTicketId, setActiveTicketId] = useState<string | null>(null);

  useEffect(() => {
    const bootstrapActiveTicketId = async () => {
      if (profile?.role !== "locataire" || !user?.id) {
        setActiveTicketId(null);
        return;
      }

      const cached = sessionStorage.getItem("activeMaintenanceTicketId");
      if (cached) {
        setActiveTicketId(cached);
        return;
      }

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data } = await (supabase as any)
        .from("maintenance_tickets")
        .select("id")
        .eq("tenant_id", user.id)
        .in("status", ["Ouvert", "RDV Fixé", "Devis à Valider"])
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      const id = (data as { id?: string } | null)?.id ?? null;
      if (id) {
        sessionStorage.setItem("activeMaintenanceTicketId", id);
      }
      setActiveTicketId(id);
    };

    void bootstrapActiveTicketId();
  }, [profile?.role, user?.id]);

  if (loading) {
    return <div className="p-6 text-sm text-muted-foreground">Chargement...</div>;
  }

  if (profile?.role !== "locataire") {
    return <Navigate to="/dashboard" replace />;
  }

  return (
    <div className="space-y-6 p-4 md:p-8">
      <div className="rounded-3xl border border-indigo-200 bg-white p-6 shadow-sm dark:border-slate-700 dark:bg-slate-900/70">
        <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">Reservation de prestataire</h1>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
          ID ticket requis: créez d'abord un Bento-Ticket, puis comparez les artisans disponibles.
        </p>
        {activeTicketId ? (
          <p className="mt-3 inline-flex rounded-full border border-sky-300 bg-sky-50 px-3 py-1 text-xs font-semibold text-sky-700 dark:border-sky-700 dark:bg-sky-950 dark:text-sky-300">
            Ticket actif: {activeTicketId}
          </p>
        ) : (
          <p className="mt-3 inline-flex rounded-full border border-amber-300 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-700 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-300">
            Aucun ticket actif trouvé. Rendez-vous dans Support pour créer un ticket.
          </p>
        )}
      </div>

      <TicketGatekeeper>
        <ProviderSearchPage />
      </TicketGatekeeper>
    </div>
  );
}
