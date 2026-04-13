import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/lib/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import ProviderCalendar from "@/components/ProviderCalendar";
import { toast } from "sonner";
import type { Database } from "@/integrations/supabase/types";
import { CheckCircle2, XCircle, CalendarCheck2, Wallet, Zap, PlayCircle } from "lucide-react";
import { getOrCreateDirectConversation } from "@/lib/directMessages";
import AgendaMaster from "@/components/provider/AgendaMaster";
import ProviderZoneSettings from "@/components/provider/ProviderZoneSettings";
import InterventionReportPanel from "@/components/provider/InterventionReportPanel";
import ProviderMissionQueue from "@/components/provider/ProviderMissionQueue";

type Ticket = Database["public"]["Tables"]["tickets"]["Row"];
type TicketStatus = Database["public"]["Enums"]["ticket_status"];
type FinancialDocument = Database["public"]["Tables"]["provider_financial_documents"]["Row"];
type Quote = Database["public"]["Tables"]["quotes"]["Row"];
type Invoice = Database["public"]["Tables"]["invoices"]["Row"];

type FinancialKind = "devis" | "facture";

const STATUS_LABELS: Partial<Record<TicketStatus, string>> = {
  ouvert: "Ouvert",
  assigne: "Assigné",
  en_cours: "En cours",
  resolu: "Résolu",
  completed: "Terminé",
  waiting_validation: "Validation client",
  pending_quote: "En attente devis",
  cancelled: "Annulé",
  reschedule_requested: "Report demandé",
};

const STATUS_COLORS: Partial<Record<TicketStatus, string>> = {
  ouvert: "border-amber-500/40 bg-amber-500/10 text-amber-600",
  assigne: "border-blue-500/40 bg-blue-500/10 text-blue-600",
  en_cours: "border-purple-500/40 bg-purple-500/10 text-purple-600",
  resolu: "border-emerald-500/40 bg-emerald-500/10 text-emerald-600",
  completed: "border-emerald-500/40 bg-emerald-500/10 text-emerald-600",
  waiting_validation: "border-blue-500/40 bg-blue-500/10 text-blue-600",
  pending_quote: "border-orange-500/40 bg-orange-500/10 text-orange-600",
  cancelled: "border-rose-500/40 bg-rose-500/10 text-rose-600",
  reschedule_requested: "border-amber-500/40 bg-amber-500/10 text-amber-600",
};

const isNewTicket = (ticket: Ticket) => {
  const updatedAt = new Date(ticket.updated_at).getTime();
  return Date.now() - updatedAt < 48 * 60 * 60 * 1000;
};

function ProviderTicketCard({
  ticket,
  onFinish,
  onStart,
  onContactOrderer,
  starting,
  contacting,
  finishing,
}: {
  ticket: Ticket;
  onFinish: (id: string) => void;
  onStart: (id: string) => void;
  onContactOrderer: (ticket: Ticket) => void;
  starting: boolean;
  contacting: boolean;
  finishing: boolean;
}) {
  const navigate = useNavigate();
  const hasStarted = !!ticket.intervention_started_at;
  return (
    <Card className="rounded-3xl border border-slate-100 bg-white p-4 shadow-sm transition-shadow hover:shadow-lg dark:border-slate-700 dark:bg-slate-900/70">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-semibold text-foreground truncate">{ticket.title}</h3>
                    {isNewTicket(ticket) && ticket.status !== "resolu" && ticket.status !== "completed" && (
                      <span className="shrink-0 rounded-full border border-orange-200 bg-orange-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-orange-600">
                        Nouveau
                      </span>
                    )}
            <Badge variant="outline" className={STATUS_COLORS[ticket.status] ?? STATUS_COLORS.ouvert}>
              {STATUS_LABELS[ticket.status] ?? ticket.status}
            </Badge>
            {ticket.is_emergency && (
              <Badge variant="destructive" className="text-xs">Urgent</Badge>
            )}
          </div>
          <p className="mt-1 text-sm text-muted-foreground line-clamp-2">
            {ticket.description || "Aucune description"}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Catégorie : {ticket.category} · Assigné le{" "}
            {new Date(ticket.updated_at).toLocaleDateString("fr-FR")}
            {hasStarted ? ` · Démarré le ${new Date(ticket.intervention_started_at as string).toLocaleString("fr-FR")}` : ""}
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          <Button
            size="sm"
            variant={hasStarted ? "secondary" : "default"}
            disabled={starting || hasStarted}
            onClick={() => onStart(ticket.id)}
          >
            <PlayCircle className="mr-1.5 h-4 w-4" />
            {hasStarted ? "Intervention démarrée" : starting ? "Démarrage..." : "Démarrer l'intervention"}
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => navigate(`/tickets/${ticket.id}`)}
          >
            Accéder au Chat
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={contacting}
            onClick={() => onContactOrderer(ticket)}
          >
            {contacting ? "..." : "Contacter le donneur d'ordre"}
          </Button>
          <Button
            size="sm"
            disabled={finishing}
            onClick={() => onFinish(ticket.id)}
          >
            {finishing ? "..." : "Marquer comme terminé"}
          </Button>
        </div>
      </div>
    </Card>
  );
}

export default function ProviderDashboardView() {
  const { profile, session } = useAuth();
  const navigate = useNavigate();
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [documents, setDocuments] = useState<FinancialDocument[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [loading, setLoading] = useState(true);
  const [finishingId, setFinishingId] = useState<string | null>(null);
  const [startingId, setStartingId] = useState<string | null>(null);
  const [contactingId, setContactingId] = useState<string | null>(null);
  const [acceptingId, setAcceptingId] = useState<string | null>(null);
  const [decliningId, setDecliningId] = useState<string | null>(null);
  const [declineReason, setDeclineReason] = useState<Record<string, string>>({});
  const [showDeclineInput, setShowDeclineInput] = useState<string | null>(null);
  const [creatingQuickQuote, setCreatingQuickQuote] = useState(false);
  const [quickQuote, setQuickQuote] = useState<{ ticketId: string; amountEur: string }>({
    ticketId: "",
    amountEur: "",
  });
  const [creatingDocument, setCreatingDocument] = useState(false);
  const [documentForm, setDocumentForm] = useState<{
    ticketId: string;
    kind: FinancialKind;
    title: string;
    description: string;
    amountEur: string;
  }>({
    ticketId: "",
    kind: "devis",
    title: "",
    description: "",
    amountEur: "",
  });

  const isAffiliated = !!profile?.owner_id;

  const loadProviderData = useCallback(async () => {
    if (!isAffiliated || !session?.user?.id) {
      setLoading(false);
      return;
    }

    const [ticketsRes, docsRes, invoicesRes] = await Promise.all([
      supabase
        .from("tickets")
        .select("*")
        .eq("provider_id", session.user.id)
        .order("created_at", { ascending: false }),
      supabase
        .from("provider_financial_documents")
        .select("*")
        .eq("provider_id", session.user.id)
        .order("created_at", { ascending: false }),
      supabase
        .from("invoices")
        .select("*")
        .eq("provider_id", session.user.id)
        .order("created_at", { ascending: false }),
    ]);

    if (ticketsRes.error) {
      toast.error("Impossible de charger les interventions : " + ticketsRes.error.message);
    }

    if (docsRes.error) {
      toast.error("Impossible de charger les devis/factures : " + docsRes.error.message);
    }

    if (invoicesRes.error) {
      toast.error("Impossible de charger les paiements : " + invoicesRes.error.message);
    }

    const nextTickets = ticketsRes.data || [];
    setTickets(nextTickets);
    setDocuments(docsRes.data || []);
    setInvoices((invoicesRes.data ?? []) as Invoice[]);
    if (nextTickets.length > 0) {
      setDocumentForm((prev) => ({
        ...prev,
        ticketId: prev.ticketId || nextTickets[0].id,
      }));
      setQuickQuote((prev) => ({
        ...prev,
        ticketId: prev.ticketId || nextTickets[0].id,
      }));
    }
    setLoading(false);
  }, [isAffiliated, session?.user?.id]);

  useEffect(() => {
    void loadProviderData();
  }, [loadProviderData]);

  useEffect(() => {
    if (!isAffiliated || !session?.user?.id) {
      return;
    }

    const channel = supabase
      .channel(`provider-dashboard-sync:${session.user.id}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "invoices", filter: `provider_id=eq.${session.user.id}` },
        () => {
          void loadProviderData();
        },
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "provider_financial_documents", filter: `provider_id=eq.${session.user.id}` },
        () => {
          void loadProviderData();
        },
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "tickets", filter: `provider_id=eq.${session.user.id}` },
        () => {
          void loadProviderData();
        },
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [isAffiliated, loadProviderData, session?.user?.id]);

  const resolveTicketOwnerId = async (ticket: Ticket): Promise<string | null> => {
    if (ticket.owner_id) return ticket.owner_id;
    if (!ticket.property_id) return null;

    const { data: property } = await supabase
      .from("properties")
      .select("owner_id")
      .eq("id", ticket.property_id)
      .maybeSingle();

    return (property?.owner_id as string | null) ?? null;
  };

  const handleQuickQuote = async () => {
    if (!session?.user?.id) return;
    if (!quickQuote.ticketId || !quickQuote.amountEur.trim()) {
      toast.error("Choisissez un ticket puis un montant.");
      return;
    }

    const ticket = tickets.find((t) => t.id === quickQuote.ticketId);
    if (!ticket) {
      toast.error("Ticket introuvable.");
      return;
    }

    const ownerId = await resolveTicketOwnerId(ticket);
    if (!ownerId) {
      toast.error("Propriétaire introuvable pour ce ticket. Impossible de créer un devis.");
      return;
    }

    const amountNumber = Number(quickQuote.amountEur.replace(",", "."));
    if (Number.isNaN(amountNumber) || amountNumber <= 0) {
      toast.error("Montant invalide.");
      return;
    }

    setCreatingQuickQuote(true);

    const payload: Database["public"]["Tables"]["provider_financial_documents"]["Insert"] = {
      ticket_id: ticket.id,
      owner_id: ownerId,
      provider_id: session.user.id,
      kind: "devis",
      title: `Devis rapide - ${ticket.title}`,
      amount_cents: Math.round(amountNumber * 100),
      currency: "eur",
      status: "envoye",
    };

    const { data, error } = await supabase
      .from("provider_financial_documents")
      .insert(payload)
      .select("*")
      .single();

    if (error) {
      toast.error("Impossible de générer le devis: " + error.message);
      setCreatingQuickQuote(false);
      return;
    }

    await supabase.from("notifications").insert({
      user_id: ownerId,
      title: "Nouveau devis express",
      message: `Un devis de ${amountNumber.toFixed(2)} EUR a ete genere pour le ticket « ${ticket.title} ».`,
      type: "ticket",
      link: "/owner/finance",
    } as never);

    setDocuments((prev) => [data as FinancialDocument, ...prev]);
    setQuickQuote((prev) => ({ ...prev, amountEur: "" }));
    toast.success("Devis genere en 3 clics.");
    setCreatingQuickQuote(false);
  };

  const handleStartIntervention = async (ticketId: string) => {
    const ticket = tickets.find((t) => t.id === ticketId);
    if (!ticket || ticket.intervention_started_at) {
      return;
    }

    setStartingId(ticketId);

    const startedAt = new Date().toISOString();
    const { error } = await supabase
      .from("tickets")
      .update({
        intervention_started_at: startedAt,
        status: ticket.status === "assigne" ? "en_cours" : ticket.status,
      } as Database["public"]["Tables"]["tickets"]["Update"])
      .eq("id", ticketId);

    if (error) {
      toast.error("Impossible d'horodater le debut: " + error.message);
      setStartingId(null);
      return;
    }

    setTickets((prev) =>
      prev.map((t) => (t.id === ticketId ? { ...t, intervention_started_at: startedAt, status: t.status === "assigne" ? "en_cours" : t.status } : t))
    );
    toast.success("Intervention demarree et horodatee.");
    setStartingId(null);
  };

  const handleCreateDocument = async () => {
    if (!session?.user?.id) return;
    if (!documentForm.ticketId || !documentForm.title.trim() || !documentForm.amountEur.trim()) {
      toast.error("Merci de compléter ticket, titre et montant.");
      return;
    }

    const ticket = tickets.find((t) => t.id === documentForm.ticketId);
    if (!ticket) {
      toast.error("Ticket introuvable.");
      return;
    }

    const ownerId = await resolveTicketOwnerId(ticket);
    if (!ownerId) {
      toast.error("Propriétaire introuvable pour ce ticket. Impossible de créer ce document.");
      return;
    }

    const amountNumber = Number(documentForm.amountEur.replace(",", "."));
    if (Number.isNaN(amountNumber) || amountNumber < 0) {
      toast.error("Montant invalide.");
      return;
    }

    setCreatingDocument(true);

    const payload: Database["public"]["Tables"]["provider_financial_documents"]["Insert"] = {
      ticket_id: ticket.id,
      owner_id: ownerId,
      provider_id: session.user.id,
      kind: documentForm.kind,
      title: documentForm.title.trim(),
      description: documentForm.description.trim() || null,
      amount_cents: Math.round(amountNumber * 100),
      currency: "eur",
      status: "envoye",
    };

    const { data, error } = await supabase
      .from("provider_financial_documents")
      .insert(payload)
      .select("*")
      .single();

    if (error) {
      toast.error("Impossible de créer le document: " + error.message);
      setCreatingDocument(false);
      return;
    }

    setDocuments((prev) => [data as FinancialDocument, ...prev]);

    await supabase.from("notifications").insert({
      user_id: ownerId,
      title: documentForm.kind === "facture" ? "Nouvelle facture recue" : "Nouveau devis recu",
      message:
        documentForm.kind === "facture"
          ? `Une facture de ${amountNumber.toFixed(2)} EUR a ete deposee pour le ticket « ${ticket.title} ».`
          : `Un devis de ${amountNumber.toFixed(2)} EUR a ete depose pour le ticket « ${ticket.title} ».`,
      type: "finance",
      link: "/owner/finance",
    } as never);

    toast.success(`${documentForm.kind === "devis" ? "Devis" : "Facture"} envoyé(e) au propriétaire.`);
    setDocumentForm((prev) => ({
      ...prev,
      title: "",
      description: "",
      amountEur: "",
    }));
    setCreatingDocument(false);
  };

  const handleContactOrderer = async (ticket: Ticket) => {
    if (!session?.user?.id) return;

    const payerId = ticket.responsibility === "Tenant" ? ticket.user_id : ticket.owner_id;
    if (!payerId) {
      toast.error("Impossible d'identifier le donneur d'ordre.");
      return;
    }

    setContactingId(ticket.id);
    try {
      const conversationId = await getOrCreateDirectConversation(session.user.id, payerId);
      navigate(`/messages?conversation=${conversationId}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Erreur de messagerie.";
      toast.error("Messagerie indisponible: " + message);
    } finally {
      setContactingId(null);
    }
  };

  const handleAccept = async (ticketId: string) => {
    setAcceptingId(ticketId);
    const { error } = await supabase
      .from("tickets")
      .update({ assignment_status: "accepted", status: "en_cours" } as Database["public"]["Tables"]["tickets"]["Update"])
      .eq("id", ticketId);

    if (error) {
      toast.error("Impossible d'accepter la mission : " + error.message);
      setAcceptingId(null);
      return;
    }

    // Notify owner + tenant
    const ticket = tickets.find((t) => t.id === ticketId);
    const providerName = profile?.full_name ?? profile?.business_name ?? "Le prestataire";
    if (ticket) {
      const notifPayload = {
        title: "Mission acceptée ✅",
        message: `${providerName} a accepté la mission : « ${ticket.title} ». L'intervention est en cours.`,
        type: "ticket",
        link: `/tickets/${ticketId}`,
      };
      const targets = [ticket.owner_id, ticket.user_id].filter(Boolean) as string[];
      await Promise.all(
        targets.map((uid) =>
          supabase.from("notifications").insert({ ...notifPayload, user_id: uid } as never)
        )
      );
    }

    toast.success("Mission acceptée ! Bonne intervention 🎯");
    setTickets((prev) =>
      prev.map((t) =>
        t.id === ticketId
          ? { ...t, assignment_status: "accepted" as const, status: "en_cours" as const }
          : t
      )
    );
    setAcceptingId(null);
  };

  const handleDecline = async (ticketId: string) => {
    setDecliningId(ticketId);
    const reason = declineReason[ticketId] ?? "";

    const { error } = await supabase
      .from("tickets")
      .update({ assignment_status: "none", provider_id: null, status: "ouvert", scheduled_at: null } as Database["public"]["Tables"]["tickets"]["Update"])
      .eq("id", ticketId);

    if (error) {
      toast.error("Impossible de refuser la mission : " + error.message);
      setDecliningId(null);
      return;
    }

    // Notify owner
    const ticket = tickets.find((t) => t.id === ticketId);
    const providerName = profile?.full_name ?? profile?.business_name ?? "Le prestataire";
    if (ticket) {
      const reasonText = reason.trim() ? ` Raison : ${reason.trim()}` : "";
      await supabase.from("notifications").insert({
        user_id: ticket.owner_id,
        title: "Mission refusée",
        message: `${providerName} a décliné la mission : « ${ticket.title} ». Le ticket est à nouveau disponible.${reasonText}`,
        type: "ticket",
        link: `/tickets/${ticketId}`,
      } as never);
    }

    toast.info("Mission refusée. Le ticket est à nouveau ouvert pour le propriétaire.");
    setTickets((prev) => prev.filter((t) => t.id !== ticketId));
    setShowDeclineInput(null);
    setDeclineReason((prev) => { const next = { ...prev }; delete next[ticketId]; return next; });
    setDecliningId(null);
  };

  const handleFinish = async (ticketId: string) => {
    const ticket = tickets.find((t) => t.id === ticketId);
    if (!ticket) {
      toast.error("Intervention introuvable.");
      return;
    }

    const ownerId = await resolveTicketOwnerId(ticket);
    if (!ownerId) {
      toast.error("Propriétaire introuvable pour ce ticket.");
      return;
    }

    setFinishingId(ticketId);
    const { data: acceptedQuote } = await supabase
      .from("quotes")
      .select("*")
      .eq("ticket_id", ticketId)
      .eq("provider_id", session?.user?.id ?? "")
      .eq("status", "accepted")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    const amountFromDescription = (() => {
      const text = ticket.description ?? "";
      const match = text.match(/tarif fixe de\s*(\d+(?:[.,]\d+)?)\s*EUR/i);
      if (!match) return null;
      const parsed = Number(match[1].replace(",", "."));
      return Number.isFinite(parsed) ? parsed : null;
    })();

    const agreedAmount = Number(acceptedQuote?.amount ?? amountFromDescription ?? NaN);
    if (!Number.isFinite(agreedAmount) || agreedAmount <= 0) {
      toast.error("Montant convenu introuvable. Validez d'abord un devis ou utilisez un service à prix fixe.");
      setFinishingId(null);
      return;
    }

    let quoteForInvoice: Quote | null = acceptedQuote as Quote | null;

    if (!quoteForInvoice) {
      const { data: createdQuote, error: createQuoteError } = await supabase
        .from("quotes")
        .insert({
          ticket_id: ticketId,
          provider_id: ticket.provider_id ?? (session?.user?.id ?? ""),
          owner_id: ownerId,
          amount: agreedAmount,
          description: ticket.description,
          status: "accepted",
        })
        .select("*")
        .single();

      if (createQuoteError) {
        toast.error("Impossible de préparer le devis final: " + createQuoteError.message);
        setFinishingId(null);
        return;
      }

      quoteForInvoice = createdQuote as Quote;
    }

    const { data: existingInvoice } = await supabase
      .from("invoices")
      .select("*")
      .eq("quote_id", quoteForInvoice.id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    let finalInvoice: Invoice | null = existingInvoice as Invoice | null;

    if (existingInvoice?.id) {
      const { data: updatedInvoice, error: invoiceUpdateError } = await supabase
        .from("invoices")
        .update({ amount: agreedAmount, status: "awaiting_payment", paid_at: null })
        .eq("id", existingInvoice.id)
        .select("*")
        .single();

      if (invoiceUpdateError) {
        toast.error("Impossible de mettre a jour la facture: " + invoiceUpdateError.message);
        setFinishingId(null);
        return;
      }

      finalInvoice = updatedInvoice as Invoice;
    } else {
      const { data: createdInvoice, error: invoiceCreateError } = await supabase
        .from("invoices")
        .insert({
          quote_id: quoteForInvoice.id,
          owner_id: ownerId,
          provider_id: ticket.provider_id ?? (session?.user?.id ?? ""),
          amount: agreedAmount,
          status: "awaiting_payment",
          property_id: ticket.property_id,
        })
        .select("*")
        .single();

      if (invoiceCreateError) {
        toast.error("Impossible de créer la facture finale: " + invoiceCreateError.message);
        setFinishingId(null);
        return;
      }

      finalInvoice = createdInvoice as Invoice;
    }

    const { error } = await supabase
      .from("tickets")
      .update({ status: "completed" })
      .eq("id", ticketId);

    if (error) {
      toast.error("Impossible de marquer comme terminé : " + error.message);
      setFinishingId(null);
      return;
    }

    const { data: property } = await supabase
      .from("properties")
      .select("title, address")
      .eq("id", ticket.property_id ?? "")
      .maybeSingle();

    const logementLabel = property?.title || property?.address || ticket.title;

    await supabase.from("notifications").insert({
      user_id: ownerId,
      title: "Intervention terminée",
      message: `L'intervention pour ${logementLabel} est terminée. Vous pouvez consulter la facture et noter le prestataire.`,
      type: "ticket",
      link: finalInvoice?.id ? `/owner/finance?invoiceId=${finalInvoice.id}` : "/owner/finance",
    } as never);

    toast.success("Intervention terminée et facture finale générée.");
    setTickets((prev) =>
      prev.map((t) => (t.id === ticketId ? { ...t, status: "completed" } : t))
    );
    setFinishingId(null);
  };

  // Si le prestataire n'a pas d'owner_id, conserver un accueil simple avec agenda
  if (!isAffiliated) {
    return (
      <section className="space-y-6">
        <div className="rounded-3xl border border-slate-100 bg-white p-6 shadow-sm transition-shadow hover:shadow-lg dark:border-slate-700 dark:bg-slate-900/70">
          <div className="inline-flex rounded-full border border-amber-500/30 bg-amber-500/10 px-3 py-1 text-xs font-semibold uppercase tracking-[0.24em] text-amber-600">
            Vue provider
          </div>
          <h1 className="mt-4 text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Espace Prestataire
          </h1>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
            Gérez vos disponibilités depuis l'accueil, puis finalisez votre affiliation BentoFix.
          </p>
        </div>

        <ProviderCalendar />
      </section>
    );
  }

  const pendingTickets = tickets.filter((t) => (t as unknown as { assignment_status?: string }).assignment_status === "pending");
  const activeTickets = tickets.filter((t) => {
    const as = (t as unknown as { assignment_status?: string }).assignment_status;
    return t.status !== "resolu" && t.status !== "completed" && as !== "pending";
  });
  const doneTickets = tickets.filter((t) => t.status === "resolu" || t.status === "completed");
  const recentDocuments = documents.slice(0, 8);
  const inTransferInvoices = invoices.filter((invoice) => invoice.status === "paid" && invoice.paid_at);
  const transferAmount = inTransferInvoices.reduce((sum, invoice) => sum + Number(invoice.amount || 0), 0);
  const transferCount = inTransferInvoices.length;

  return (
    <section className="space-y-6">
      {/* Header */}
      <div className="rounded-3xl border border-slate-100 bg-white p-6 shadow-sm transition-shadow hover:shadow-lg dark:border-slate-700 dark:bg-slate-900/70">
        <div className="inline-flex rounded-full border border-amber-500/30 bg-amber-500/10 px-3 py-1 text-xs font-semibold uppercase tracking-[0.24em] text-amber-600">
          Vue provider
        </div>
        <h1 className="mt-4 text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
          Espace Prestataire
        </h1>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
          Gérez vos interventions et communiquez avec les locataires et propriétaires.
        </p>
      </div>

      <ProviderCalendar />

      {session?.user?.id ? <ProviderMissionQueue providerId={session.user.id} /> : null}

      {session?.user?.id ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <AgendaMaster providerId={session.user.id} />
          <ProviderZoneSettings providerId={session.user.id} />
          <InterventionReportPanel providerId={session.user.id} tickets={tickets} />
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <Card className="rounded-3xl border border-slate-100 bg-white p-5 shadow-sm md:col-span-2 dark:border-slate-700 dark:bg-slate-900/70">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide text-emerald-700">
                <Wallet className="h-3.5 w-3.5" />
                Stripe Connect
              </p>
              <h2 className="mt-2 text-lg font-semibold text-slate-900 dark:text-slate-100">Finances - Payouts en cours de transfert</h2>
              <p className="text-sm text-slate-600 dark:text-slate-300">Suivi des fonds valides et prets a etre verses sur votre compte Stripe.</p>
            </div>
            <Badge className="border-emerald-200 bg-emerald-50 text-emerald-700">{transferCount} payout(s)</Badge>
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <div className="rounded-2xl border border-slate-100 bg-slate-50 p-4">
              <p className="text-xs uppercase tracking-wide text-slate-500">Fonds en transfert</p>
              <p className="mt-1 text-2xl font-bold text-slate-900">{transferAmount.toFixed(2)} EUR</p>
            </div>
            <div className="rounded-2xl border border-slate-100 bg-slate-50 p-4">
              <p className="text-xs uppercase tracking-wide text-slate-500">Statut connecteur</p>
              <p className="mt-1 text-sm font-semibold text-emerald-700">Connecte</p>
            </div>
          </div>

          <div className="mt-3 space-y-2">
            {inTransferInvoices.slice(0, 3).map((invoice) => (
              <div key={invoice.id} className="flex items-center justify-between rounded-xl border border-slate-100 bg-white px-3 py-2">
                <span className="text-sm text-slate-700">Facture payee le {invoice.paid_at ? new Date(invoice.paid_at).toLocaleDateString("fr-FR") : "-"}</span>
                <span className="text-sm font-semibold text-slate-900">{Number(invoice.amount).toFixed(2)} EUR</span>
              </div>
            ))}
            {inTransferInvoices.length === 0 ? <p className="text-sm text-slate-500">Aucun payout en transfert pour le moment.</p> : null}
          </div>
        </Card>

        <Card className="rounded-3xl border border-slate-100 bg-white p-5 shadow-sm dark:border-slate-700 dark:bg-slate-900/70">
          <div className="inline-flex items-center gap-1 rounded-full border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide text-blue-700">
            <Zap className="h-3.5 w-3.5" />
            Devis en 3 clics
          </div>
          <h2 className="mt-2 text-base font-semibold text-slate-900 dark:text-slate-100">Generer un devis express</h2>
          <p className="mt-1 text-xs text-slate-500">1) Ticket 2) Montant 3) Generer</p>

          <div className="mt-3 space-y-3">
            <select
              className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm"
              value={quickQuote.ticketId}
              onChange={(e) => setQuickQuote((prev) => ({ ...prev, ticketId: e.target.value }))}
            >
              {tickets.map((ticket) => (
                <option key={ticket.id} value={ticket.id}>{ticket.title}</option>
              ))}
            </select>

            <Input
              type="number"
              min="0"
              step="0.01"
              placeholder="Montant EUR"
              value={quickQuote.amountEur}
              onChange={(e) => setQuickQuote((prev) => ({ ...prev, amountEur: e.target.value }))}
            />

            <Button className="w-full rounded-xl" onClick={handleQuickQuote} disabled={creatingQuickQuote}>
              {creatingQuickQuote ? "Generation..." : "Generer le devis"}
            </Button>
          </div>
        </Card>
      </div>

      {/* ═══ NOUVELLES MISSIONS (pending) ═══ */}
      {pendingTickets.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <CalendarCheck2 className="h-5 w-5 text-amber-500" />
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              Nouvelles Missions
            </h2>
            <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-bold text-amber-700">
              {pendingTickets.length}
            </span>
          </div>

          {pendingTickets.map((ticket) => (
            <Card
              key={ticket.id}
              className="rounded-3xl border-2 border-amber-200 bg-amber-50/60 p-5 shadow-sm dark:border-amber-700/40 dark:bg-amber-900/10"
            >
              <div className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-semibold text-slate-900 dark:text-slate-100">{ticket.title}</h3>
                  {ticket.is_emergency && (
                    <Badge variant="destructive" className="text-xs">Urgent</Badge>
                  )}
                  <Badge variant="outline" className="border-amber-300 bg-amber-100 text-amber-700 text-xs">
                    En attente de votre réponse
                  </Badge>
                </div>

                <p className="text-sm text-slate-600 dark:text-slate-300 line-clamp-2">
                  {ticket.description || "Aucune description"}
                </p>

                <p className="text-xs text-slate-500">
                  Catégorie : {ticket.category}
                  {ticket.scheduled_at && (
                    <> · Créneau proposé : {new Date(ticket.scheduled_at).toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short" })}</>
                  )}
                </p>

                {/* Decline reason input */}
                {showDeclineInput === ticket.id && (
                  <div className="mt-1">
                    <Textarea
                      placeholder="Raison du refus (optionnel)..."
                      className="resize-none rounded-xl border-rose-200 bg-white text-sm"
                      rows={2}
                      value={declineReason[ticket.id] ?? ""}
                      onChange={(e) =>
                        setDeclineReason((prev) => ({ ...prev, [ticket.id]: e.target.value }))
                      }
                    />
                  </div>
                )}

                <div className="flex flex-wrap gap-2 pt-1">
                  <Button
                    size="sm"
                    disabled={acceptingId === ticket.id}
                    onClick={() => void handleAccept(ticket.id)}
                    className="rounded-full bg-emerald-500 text-white hover:bg-emerald-600 disabled:opacity-60"
                  >
                    <CheckCircle2 className="mr-1.5 h-4 w-4" />
                    {acceptingId === ticket.id ? "Acceptation..." : "Accepter la mission"}
                  </Button>

                  {showDeclineInput === ticket.id ? (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={decliningId === ticket.id}
                      onClick={() => void handleDecline(ticket.id)}
                      className="rounded-full border-rose-300 text-rose-600 hover:bg-rose-50"
                    >
                      <XCircle className="mr-1.5 h-4 w-4" />
                      {decliningId === ticket.id ? "Refus..." : "Confirmer le refus"}
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setShowDeclineInput(ticket.id)}
                      className="rounded-full border-rose-200 text-rose-500 hover:bg-rose-50"
                    >
                      <XCircle className="mr-1.5 h-4 w-4" />
                      Refuser
                    </Button>
                  )}

                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => navigate(`/tickets/${ticket.id}`)}
                    className="rounded-full text-slate-600"
                  >
                    Voir les détails
                  </Button>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Card className="rounded-3xl border border-slate-100 bg-white p-5 shadow-sm transition-shadow hover:shadow-lg dark:border-slate-700 dark:bg-slate-900/70">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">Créer un devis / une facture</h2>
          <Badge variant="outline" className="border-blue-200 bg-blue-50 text-blue-700">Prestataire</Badge>
        </div>

        <div className="mt-4 grid gap-3 md:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">Ticket</label>
            <select
              className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm"
              value={documentForm.ticketId}
              onChange={(e) => setDocumentForm((prev) => ({ ...prev, ticketId: e.target.value }))}
            >
              {tickets.map((ticket) => (
                <option key={ticket.id} value={ticket.id}>{ticket.title}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">Type</label>
            <div className="flex gap-2">
              <Button
                type="button"
                variant={documentForm.kind === "devis" ? "default" : "outline"}
                className="rounded-full"
                onClick={() => setDocumentForm((prev) => ({ ...prev, kind: "devis" }))}
              >
                Devis
              </Button>
              <Button
                type="button"
                variant={documentForm.kind === "facture" ? "default" : "outline"}
                className="rounded-full"
                onClick={() => setDocumentForm((prev) => ({ ...prev, kind: "facture" }))}
              >
                Facture
              </Button>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">Titre</label>
            <Input
              placeholder="Ex: Remplacement robinet cuisine"
              value={documentForm.title}
              onChange={(e) => setDocumentForm((prev) => ({ ...prev, title: e.target.value }))}
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">Montant (EUR)</label>
            <Input
              type="number"
              min="0"
              step="0.01"
              placeholder="0.00"
              value={documentForm.amountEur}
              onChange={(e) => setDocumentForm((prev) => ({ ...prev, amountEur: e.target.value }))}
            />
          </div>
        </div>

        <div className="mt-3">
          <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">Détails</label>
          <Textarea
            placeholder="Détails de l'intervention, matériaux, délais..."
            value={documentForm.description}
            onChange={(e) => setDocumentForm((prev) => ({ ...prev, description: e.target.value }))}
          />
        </div>

        <div className="mt-4 flex justify-end">
          <Button onClick={handleCreateDocument} disabled={creatingDocument}>
            {creatingDocument ? "Envoi..." : "Envoyer au propriétaire"}
          </Button>
        </div>
      </Card>

      {/* Mes Interventions en cours */}
      <div className="space-y-3">
        <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
          Mes Interventions en cours{" "}
          {activeTickets.length > 0 && (
            <span className="ml-2 rounded-full bg-amber-500/20 px-2 py-0.5 text-xs text-amber-600">
              {activeTickets.length}
            </span>
          )}
        </h2>

        {loading ? (
          <div className="space-y-2">
            {[1, 2].map((i) => (
              <div key={i} className="h-20 w-full animate-pulse rounded-2xl bg-muted" />
            ))}
          </div>
        ) : activeTickets.length === 0 ? (
          <Card className="rounded-3xl border border-slate-100 bg-white p-6 text-center shadow-sm transition-shadow hover:shadow-lg dark:border-slate-700 dark:bg-slate-900/70">
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Aucune intervention en cours. Attendez qu'un propriétaire vous assigne un ticket.
            </p>
          </Card>
        ) : (
          <div className="space-y-3">
            {activeTickets.map((ticket) => (
              <ProviderTicketCard
                key={ticket.id}
                ticket={ticket}
                onFinish={handleFinish}
                onStart={handleStartIntervention}
                onContactOrderer={handleContactOrderer}
                starting={startingId === ticket.id}
                contacting={contactingId === ticket.id}
                finishing={finishingId === ticket.id}
              />
            ))}
          </div>
        )}
      </div>

      {/* Historique */}
      {doneTickets.length > 0 && (
        <div className="space-y-3">
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            Historique{" "}
            <span className="ml-2 rounded-full bg-emerald-500/20 px-2 py-0.5 text-xs text-emerald-600">
              {doneTickets.length}
            </span>
          </h2>
          <div className="space-y-3">
            {doneTickets.map((ticket) => (
              <Card key={ticket.id} className="rounded-3xl border border-slate-100 bg-white p-4 opacity-75 shadow-sm transition-shadow hover:shadow-lg dark:border-slate-700 dark:bg-slate-900/70">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-medium text-slate-900 truncate dark:text-slate-100">{ticket.title}</h3>
                      <Badge variant="outline" className={STATUS_COLORS[ticket.status] ?? STATUS_COLORS.resolu}>
                        {STATUS_LABELS[ticket.status] ?? "Terminé"}
                      </Badge>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Catégorie : {ticket.category} · Terminé le{" "}
                      {new Date(ticket.updated_at).toLocaleDateString("fr-FR")}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => navigate(`/tickets/${ticket.id}`)}
                  >
                    Voir le chat
                  </Button>
                </div>
              </Card>
            ))}
          </div>
        </div>
      )}

      <Card className="rounded-3xl border border-slate-100 bg-white p-5 shadow-sm transition-shadow hover:shadow-lg dark:border-slate-700 dark:bg-slate-900/70">
        <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">Derniers devis / factures envoyés</h2>
        <div className="mt-3 space-y-2">
          {recentDocuments.map((doc) => (
            <div key={doc.id} className="rounded-xl border border-slate-100 bg-slate-50 px-3 py-2">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-medium text-slate-900">{doc.title}</p>
                <Badge variant="outline" className="border-slate-200 bg-white text-slate-700">{doc.kind}</Badge>
              </div>
              <p className="mt-1 text-xs text-slate-600">
                {(doc.amount_cents / 100).toFixed(2)} EUR · statut: {doc.status}
              </p>
            </div>
          ))}
          {recentDocuments.length === 0 ? (
            <p className="text-sm text-slate-500">Aucun document envoyé pour le moment.</p>
          ) : null}
        </div>
      </Card>
    </section>
  );
}