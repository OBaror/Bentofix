import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, CalendarClock, Euro, FileText, Loader2, MapPin, MessageSquareText, UserRound } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import MaintenanceFinanceTab from "@/components/billing/MaintenanceFinanceTab";
import MaintenanceStatusBanner from "@/components/maintenance/MaintenanceStatusBanner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { getOrCreateDirectConversation } from "@/lib/directMessages";
import { acceptMaintenanceAssignment, isMaintenanceAssignmentPending, rejectMaintenanceAssignment } from "@/lib/maintenanceAssignments";
import { ensureMaintenanceQuoteDocument } from "@/lib/maintenanceBilling";
import { useAuth } from "@/lib/useAuth";

type MaintenanceTicket = Database["public"]["Tables"]["maintenance_tickets"]["Row"];
type Invoice = Database["public"]["Tables"]["invoices"]["Row"];

type PropertyLite = {
  id: string;
  title: string | null;
  address: string | null;
  owner_id: string;
};

type ProfileLite = {
  id: string;
  user_id: string | null;
  full_name: string | null;
  business_name: string | null;
};

function formatCurrency(value: number | null | undefined) {
  if (!value || value <= 0) return "En attente de devis";
  return new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" }).format(Number(value));
}

function formatDateTime(value: string | null | undefined) {
  if (!value) return "À planifier";
  return new Date(value).toLocaleString("fr-FR", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

export default function ProviderMaintenanceTicketPage() {
  const { ticketId } = useParams<{ ticketId: string }>();
  const navigate = useNavigate();
  const { user, profile, loading } = useAuth();
  const [ticket, setTicket] = useState<MaintenanceTicket | null>(null);
  const [invoice, setInvoice] = useState<Invoice | null>(null);
  const [property, setProperty] = useState<PropertyLite | null>(null);
  const [tenantProfile, setTenantProfile] = useState<ProfileLite | null>(null);
  const [providerProfile, setProviderProfile] = useState<ProfileLite | null>(null);
  const [ownerProfile, setOwnerProfile] = useState<ProfileLite | null>(null);
  const [pageLoading, setPageLoading] = useState(true);
  const [creatingQuote, setCreatingQuote] = useState(false);
  const [openingChat, setOpeningChat] = useState(false);
  const [quoteAmountInput, setQuoteAmountInput] = useState("");
  const [quoteDescriptionInput, setQuoteDescriptionInput] = useState("");
  const [completingIntervention, setCompletingIntervention] = useState(false);
  const [respondingAssignment, setRespondingAssignment] = useState<"accept" | "reject" | null>(null);

  const loadTicketContext = useCallback(async () => {
    if (!ticketId || !user?.id) {
      setPageLoading(false);
      return;
    }

    setPageLoading(true);

    const [{ data: ticketRow, error: ticketError }, { data: invoiceRow, error: invoiceError }] = await Promise.all([
      supabase.from("maintenance_tickets").select("*").eq("id", ticketId).maybeSingle(),
      supabase.from("invoices").select("*").eq("maintenance_ticket_id", ticketId).maybeSingle(),
    ]);

    if (ticketError) {
      toast.error("Impossible de charger le ticket maintenance : " + ticketError.message);
      setPageLoading(false);
      return;
    }

    if (invoiceError) {
      toast.error("Impossible de charger le dossier financier : " + invoiceError.message);
    }

    const typedTicket = (ticketRow ?? null) as MaintenanceTicket | null;
    setTicket(typedTicket);
    setInvoice((invoiceRow ?? null) as Invoice | null);

    if (!typedTicket) {
      setPageLoading(false);
      return;
    }

    if (typedTicket.provider_id && typedTicket.provider_id !== user.id) {
      toast.error("Ce ticket n'est pas affecté à votre compte prestataire.");
      navigate("/provider", { replace: true });
      return;
    }

    const [{ data: propertyRow }, { data: tenantRows }, { data: providerRows }] = await Promise.all([
      supabase.from("properties").select("id, title, address, owner_id").eq("id", typedTicket.property_id).maybeSingle(),
      supabase.from("profiles").select("id, user_id, full_name, business_name").eq("user_id", typedTicket.tenant_id),
      supabase.from("profiles").select("id, user_id, full_name, business_name").eq("user_id", user.id),
    ]);

    const typedProperty = (propertyRow ?? null) as PropertyLite | null;
    setProperty(typedProperty);
    setTenantProfile(((tenantRows ?? [])[0] ?? null) as ProfileLite | null);
    setProviderProfile(((providerRows ?? [])[0] ?? null) as ProfileLite | null);

    if (typedProperty?.owner_id) {
      const { data: ownerRows } = await supabase
        .from("profiles")
        .select("id, user_id, full_name, business_name")
        .eq("user_id", typedProperty.owner_id);

      setOwnerProfile(((ownerRows ?? [])[0] ?? null) as ProfileLite | null);
    } else {
      setOwnerProfile(null);
    }

    setQuoteAmountInput(typedTicket.quote_amount ? String(typedTicket.quote_amount) : "");
    setQuoteDescriptionInput(typedTicket.description ?? "");
    setPageLoading(false);
  }, [navigate, ticketId, user?.id]);

  useEffect(() => {
    void loadTicketContext();
  }, [loadTicketContext]);

  useEffect(() => {
    if (!ticketId) return;

    const channel = supabase
      .channel(`provider-maintenance-ticket-${ticketId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "maintenance_tickets", filter: `id=eq.${ticketId}` }, () => {
        void loadTicketContext();
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "invoices", filter: `maintenance_ticket_id=eq.${ticketId}` }, () => {
        void loadTicketContext();
      })
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [loadTicketContext, ticketId]);

  const isCurrentPayer = useMemo(() => {
    if (!ticket || !user?.id || !property?.owner_id) return false;
    return ticket.responsibility === "tenant" ? ticket.tenant_id === user.id : property.owner_id === user.id;
  }, [property?.owner_id, ticket, user?.id]);

  const recipientId = useMemo(() => {
    if (!ticket || !property?.owner_id) return null;
    return ticket.responsibility === "tenant" ? ticket.tenant_id : property.owner_id;
  }, [property?.owner_id, ticket]);

  const recipientLabel = useMemo(() => {
    if (!ticket) return "Payeur";
    return ticket.responsibility === "tenant"
      ? tenantProfile?.full_name || "Locataire"
      : ownerProfile?.business_name || ownerProfile?.full_name || property?.title || property?.address || "Propriétaire";
  }, [ownerProfile?.business_name, ownerProfile?.full_name, property?.address, property?.title, tenantProfile?.full_name, ticket]);

  const issuerLabel = providerProfile?.business_name || providerProfile?.full_name || profile?.business_name || profile?.full_name || "Prestataire BentoFix";
  const propertyLabel = property?.title || property?.address || "Bien";
  const assignmentPending = isMaintenanceAssignmentPending(ticket);
  const canCreateQuote = Boolean(ticket && property?.owner_id && recipientId && ticket.presta_accepts && (!invoice?.quote_pdf_url || ticket.quote_status !== "accepted"));
  const canCompleteIntervention = ticket.quote_status === "accepted" && ticket.status !== "Terminé";

  const handleOpenConversation = async () => {
    if (!recipientId || !user?.id) {
      toast.error("Contact indisponible pour ce ticket.");
      return;
    }

    setOpeningChat(true);
    try {
      const conversationId = await getOrCreateDirectConversation(user.id, recipientId);
      navigate(`/messages?conversation=${conversationId}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Impossible d'ouvrir la conversation.";
      toast.error(message);
    } finally {
      setOpeningChat(false);
    }
  };

  const handleCreateQuote = async () => {
    if (!ticket || !property?.owner_id || !recipientId || !user?.id) {
      toast.error("Contexte incomplet pour créer le devis.");
      return;
    }

    const amountNumber = Number(quoteAmountInput.replace(",", "."));
    if (!Number.isFinite(amountNumber) || amountNumber <= 0) {
      toast.error("Saisissez un montant de devis valide.");
      return;
    }

    setCreatingQuote(true);

    try {
      const nextDescription = quoteDescriptionInput.trim() || ticket.description;

      const { data: updatedTicket, error: ticketError } = await supabase
        .from("maintenance_tickets")
        .update({
          quote_amount: amountNumber,
          description: nextDescription,
          quote_status: "pending",
          status: "Devis à Valider",
          finance_updated_at: new Date().toISOString(),
        })
        .eq("id", ticket.id)
        .select("*")
        .single();

      if (ticketError) {
        throw ticketError;
      }

      const generatedInvoice = await ensureMaintenanceQuoteDocument({
        ticket: updatedTicket as MaintenanceTicket,
        providerId: user.id,
        ownerId: property.owner_id,
        recipientId,
        issuerLabel,
        recipientLabel,
        propertyLabel,
        existingInvoice: invoice,
      });

      await supabase.from("notifications").insert({
        user_id: recipientId,
        title: "Devis maintenance à valider",
        message: `Le devis de ${issuerLabel} est disponible pour validation sur le ticket « ${updatedTicket.title} ».`,
        type: "ticket",
        link: "/tickets/new",
      } as never);

      setTicket(updatedTicket as MaintenanceTicket);
      setInvoice(generatedInvoice);
      toast.success("Devis maintenance généré et envoyé au payeur.");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Impossible de créer le devis.";
      toast.error(message);
    } finally {
      setCreatingQuote(false);
    }
  };

  const handleAcceptAssignment = async () => {
    if (!ticket) return;

    setRespondingAssignment("accept");
    try {
      const updatedTicket = await acceptMaintenanceAssignment(ticket.id);
      setTicket(updatedTicket);
      toast.success("Mission confirmée. Vous pouvez maintenant préparer le diagnostic.");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Impossible de confirmer la mission.";
      toast.error(message);
    } finally {
      setRespondingAssignment(null);
    }
  };

  const handleRejectAssignment = async () => {
    if (!ticket) return;

    setRespondingAssignment("reject");
    try {
      await rejectMaintenanceAssignment(ticket.id);
      toast.success("Mission refusée. Le locataire peut choisir un autre prestataire.");
      navigate("/provider", { replace: true });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Impossible de refuser la mission.";
      toast.error(message);
    } finally {
      setRespondingAssignment(null);
    }
  };

  const handleCompleteIntervention = async () => {
    if (!ticket || !recipientId) {
      toast.error("Impossible de clôturer ce ticket.");
      return;
    }

    setCompletingIntervention(true);

    try {
      const { data: updatedTicket, error: ticketError } = await supabase
        .from("maintenance_tickets")
        .update({ status: "Terminé", finance_updated_at: new Date().toISOString() })
        .eq("id", ticket.id)
        .select("*")
        .single();

      if (ticketError) {
        throw ticketError;
      }

      await supabase.from("notifications").insert({
        user_id: recipientId,
        title: "Intervention terminée",
        message: `La seconde intervention de ${issuerLabel} est terminée. La facture finale est en cours de génération.`,
        type: "ticket",
        link: "/tickets/new",
      } as never);

      setTicket(updatedTicket as MaintenanceTicket);
      toast.success("Intervention terminée. La facture finale va être générée automatiquement.");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Impossible de terminer l'intervention.";
      toast.error(message);
    } finally {
      setCompletingIntervention(false);
    }
  };

  if (loading || pageLoading) {
    return (
      <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-600 dark:border-white/10 dark:bg-white/5 dark:text-slate-300">
        <Loader2 className="h-4 w-4 animate-spin" />
        Chargement du ticket maintenance...
      </div>
    );
  }

  if (!user?.id || !ticket) {
    return (
      <div className="rounded-2xl border border-dashed border-slate-300 p-6 text-sm text-slate-500 dark:border-slate-700 dark:text-slate-400">
        Ticket maintenance introuvable.
      </div>
    );
  }

  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" variant="outline" onClick={() => navigate("/provider")}>
          <ArrowLeft className="mr-1.5 h-4 w-4" />
          Retour aux missions
        </Button>
        <Badge variant="outline" className="border-sky-200 bg-sky-50 text-sky-700">
          Ticket maintenance prestataire
        </Badge>
      </div>

      <MaintenanceStatusBanner ticket={ticket} isCurrentPayer={isCurrentPayer} />

      <Card className="rounded-3xl border-slate-200 shadow-none dark:border-white/10 dark:bg-white/5">
        <CardContent className="space-y-4 p-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h1 className="text-2xl font-semibold text-slate-900 dark:text-white">{ticket.title}</h1>
              <p className="mt-2 max-w-3xl text-sm text-slate-600 dark:text-slate-300">{ticket.description}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Badge variant="outline">{ticket.status}</Badge>
              <Badge className="bg-slate-100 text-slate-700">{ticket.priority}</Badge>
            </div>
          </div>

          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-950/50">
              <p className="text-xs uppercase tracking-[0.18em] text-slate-400">Bien</p>
              <p className="mt-2 text-sm font-medium text-slate-900 dark:text-white">{propertyLabel}</p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-950/50">
              <p className="text-xs uppercase tracking-[0.18em] text-slate-400">Créneau</p>
              <p className="mt-2 inline-flex items-center gap-2 text-sm font-medium text-slate-900 dark:text-white">
                <CalendarClock className="h-4 w-4 text-sky-500" />
                {formatDateTime(ticket.scheduled_at)}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-950/50">
              <p className="text-xs uppercase tracking-[0.18em] text-slate-400">Payeur</p>
              <p className="mt-2 inline-flex items-center gap-2 text-sm font-medium text-slate-900 dark:text-white">
                <UserRound className="h-4 w-4 text-violet-500" />
                {recipientLabel}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-950/50">
              <p className="text-xs uppercase tracking-[0.18em] text-slate-400">Montant</p>
              <p className="mt-2 inline-flex items-center gap-2 text-sm font-medium text-slate-900 dark:text-white">
                <Euro className="h-4 w-4 text-emerald-500" />
                {formatCurrency(ticket.quote_amount)}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={() => navigate("/provider/schedule")}>
              <MapPin className="mr-1.5 h-4 w-4" />
              Voir mon planning
            </Button>
            <Button type="button" variant="outline" disabled={openingChat} onClick={() => void handleOpenConversation()}>
              <MessageSquareText className="mr-1.5 h-4 w-4" />
              {openingChat ? "Ouverture..." : "Contacter le payeur"}
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card className="rounded-3xl border-slate-200 shadow-none dark:border-white/10 dark:bg-white/5">
        <CardContent className="space-y-4 p-5">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-500 dark:text-slate-400">Action prestataire</p>
            <h2 className="mt-1 text-lg font-semibold text-slate-900 dark:text-white">
              {assignmentPending ? "Confirmer ou refuser la mission" : "Créer le devis depuis le ticket"}
            </h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
              {assignmentPending
                ? "Le créneau est réservé, mais votre accord explicite est encore requis avant le premier diagnostic."
                : "Renseignez le montant et, si besoin, ajustez le détail avant d’émettre le devis au payeur désigné."}
            </p>
          </div>

          {assignmentPending ? (
            <div className="flex flex-wrap gap-2">
              <Button type="button" disabled={respondingAssignment !== null} onClick={() => void handleAcceptAssignment()}>
                {respondingAssignment === "accept" ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <CalendarClock className="mr-1.5 h-4 w-4" />}
                Accepter la mission
              </Button>
              <Button type="button" variant="outline" disabled={respondingAssignment !== null} onClick={() => void handleRejectAssignment()}>
                {respondingAssignment === "reject" ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <ArrowLeft className="mr-1.5 h-4 w-4" />}
                Refuser la mission
              </Button>
            </div>
          ) : null}

          {!assignmentPending ? (
            <>
              <div className="grid gap-3 md:grid-cols-[220px_1fr]">
                <div>
                  <label className="mb-2 block text-sm font-medium text-slate-700 dark:text-slate-200">Montant HT du devis</label>
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    value={quoteAmountInput}
                    onChange={(event) => setQuoteAmountInput(event.target.value)}
                    placeholder="Ex. 145"
                  />
                </div>
                <div>
                  <label className="mb-2 block text-sm font-medium text-slate-700 dark:text-slate-200">Détail du devis</label>
                  <Textarea
                    rows={4}
                    value={quoteDescriptionInput}
                    onChange={(event) => setQuoteDescriptionInput(event.target.value)}
                    placeholder="Précisez le périmètre de l’intervention, les pièces et la main d’œuvre."
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <Button type="button" disabled={!canCreateQuote || creatingQuote} onClick={() => void handleCreateQuote()}>
                  <FileText className="mr-1.5 h-4 w-4" />
                  {creatingQuote ? "Création du devis..." : invoice?.quote_pdf_url ? "Régénérer le devis" : "Créer le devis"}
                </Button>
                <Button type="button" variant="outline" disabled={!canCompleteIntervention || completingIntervention} onClick={() => void handleCompleteIntervention()}>
                  <FileText className="mr-1.5 h-4 w-4" />
                  {completingIntervention ? "Clôture..." : "Marquer la seconde intervention terminée"}
                </Button>
              </div>
            </>
          ) : null}
        </CardContent>
      </Card>

      <MaintenanceFinanceTab
        ticket={ticket}
        currentUserId={user.id}
        currentRole="provider"
        propertyLabel={propertyLabel}
      />
    </section>
  );
}