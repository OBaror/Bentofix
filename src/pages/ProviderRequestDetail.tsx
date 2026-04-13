import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { CheckCircle2, MessageCircle, FileText, XCircle, CalendarClock, Sparkles } from "lucide-react";
import { useAuth } from "@/lib/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import type { Database } from "@/integrations/supabase/types";
import { Button } from "@/components/ui/button";
import { getOrCreateDirectConversation } from "@/lib/directMessages";

type Ticket = Database["public"]["Tables"]["tickets"]["Row"];

export default function ProviderRequestDetailPage() {
  const { ticketId } = useParams();
  const navigate = useNavigate();
  const { session, profile } = useAuth();

  const [loading, setLoading] = useState(true);
  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [accepting, setAccepting] = useState(false);
  const [declining, setDeclining] = useState(false);
  const [rescheduling, setRescheduling] = useState(false);
  const [messaging, setMessaging] = useState(false);
  const [sendingQuote, setSendingQuote] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [quoteAmount, setQuoteAmount] = useState("");
  const [quoteDescription, setQuoteDescription] = useState("");

  useEffect(() => {
    const load = async () => {
      if (!ticketId || !session?.user?.id) {
        setLoading(false);
        return;
      }

      const { data, error } = await supabase
        .from("tickets")
        .select("*")
        .eq("id", ticketId)
        .eq("provider_id", session.user.id)
        .single();

      if (error) {
        toast.error("Demande introuvable: " + error.message);
      }

      setTicket((data as Ticket) ?? null);
      setLoading(false);
    };

    void load();
  }, [ticketId, session?.user?.id]);

  const handleAccept = async () => {
    if (!ticketId || !ticket) return;
    setAccepting(true);

    const { error } = await supabase
      .from("tickets")
      .update({ assignment_status: "accepted", status: "en_cours" } as Database["public"]["Tables"]["tickets"]["Update"])
      .eq("id", ticketId);

    if (error) {
      toast.error("Impossible d'accepter la mission: " + error.message);
      setAccepting(false);
      return;
    }

    await supabase.from("notifications").insert({
      user_id: ticket.owner_id,
      title: "Intervention acceptee",
      message: `${profile?.full_name ?? "Le prestataire"} a accepte votre intervention « ${ticket.title} ».`,
      type: "ticket",
      link: "/planning",
    } as never);

    toast.success("Mission acceptee. Creez maintenant votre devis pour la valider.");
    navigate(`/provider/finance?ticketId=${ticketId}`);
    setAccepting(false);
  };

  const handleDecline = async () => {
    if (!ticketId || !ticket) return;
    setDeclining(true);

    const { error } = await supabase
      .from("tickets")
      .update({ assignment_status: "declined", status: "cancelled" } as Database["public"]["Tables"]["tickets"]["Update"])
      .eq("id", ticketId);

    if (error) {
      toast.error("Impossible d'annuler la mission: " + error.message);
      setDeclining(false);
      return;
    }

    await supabase.from("notifications").insert({
      user_id: ticket.owner_id,
      title: "Intervention annulee",
      message: `${profile?.full_name ?? "Le prestataire"} a refuse la mission « ${ticket.title} ».`,
      type: "ticket",
      link: "/planning",
    } as never);

    setTicket((prev) => (prev ? { ...prev, assignment_status: "declined", status: "cancelled" } : prev));
    toast.info("Mission annulee.");
    setDeclining(false);
  };

  const handleRescheduleRequest = async () => {
    if (!ticketId || !ticket) return;
    setRescheduling(true);

    const { error } = await supabase
      .from("tickets")
      .update({ status: "reschedule_requested" } as Database["public"]["Tables"]["tickets"]["Update"])
      .eq("id", ticketId);

    if (error) {
      toast.error("Impossible de demander un report: " + error.message);
      setRescheduling(false);
      return;
    }

    await supabase.from("notifications").insert({
      user_id: ticket.owner_id,
      title: "Demande de report",
      message: `${profile?.full_name ?? "Le prestataire"} demande un changement de date pour « ${ticket.title} ».`,
      type: "ticket",
      link: "/planning",
    } as never);

    setTicket((prev) => (prev ? { ...prev, status: "reschedule_requested" } : prev));
    toast.success("Demande de report envoyee.");
    setRescheduling(false);
  };

  const handleSendManualQuote = async () => {
    if (!ticket || !session?.user?.id) return;
    const amountNum = Number(quoteAmount.replace(",", "."));

    if (Number.isNaN(amountNum) || amountNum <= 0) {
      toast.error("Montant invalide.");
      return;
    }

    setSendingQuote(true);

    const { data: existingQuote } = await supabase
      .from("quotes")
      .select("id")
      .eq("ticket_id", ticket.id)
      .eq("provider_id", session.user.id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (existingQuote?.id) {
      const { error: updateQuoteError } = await supabase
        .from("quotes")
        .update({ amount: amountNum, description: quoteDescription || ticket.description, status: "pending" })
        .eq("id", existingQuote.id);

      if (updateQuoteError) {
        toast.error("Impossible de mettre a jour le devis: " + updateQuoteError.message);
        setSendingQuote(false);
        return;
      }
    } else {
      const { error: createQuoteError } = await supabase
        .from("quotes")
        .insert({
          ticket_id: ticket.id,
          provider_id: session.user.id,
          owner_id: ticket.owner_id,
          amount: amountNum,
          description: quoteDescription || ticket.description,
          status: "pending",
        });

      if (createQuoteError) {
        toast.error("Impossible d'envoyer le devis: " + createQuoteError.message);
        setSendingQuote(false);
        return;
      }
    }

    await supabase
      .from("tickets")
      .update({ status: "waiting_validation", assignment_status: "pending" } as Database["public"]["Tables"]["tickets"]["Update"])
      .eq("id", ticket.id);

    await supabase.from("notifications").insert({
      user_id: ticket.owner_id,
      title: "Nouveau Devis Recu",
      message: `${profile?.full_name ?? "Le prestataire"} vous a envoye un devis de ${amountNum.toFixed(2)} EUR pour « ${ticket.title} ».`,
      type: "ticket",
      link: "/owner/finance",
    } as never);

    setTicket((prev) => (prev ? { ...prev, status: "waiting_validation" } : prev));
    setQuoteAmount("");
    setQuoteDescription("");
    setSendingQuote(false);
    toast.success("Devis manuel envoye.");
  };

  const handleMessage = async () => {
    if (!ticket?.owner_id || !session?.user?.id) return;
    setMessaging(true);
    try {
      const conversationId = await getOrCreateDirectConversation(session.user.id, ticket.owner_id);
      navigate(`/messages?conversation=${conversationId}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Impossible d'ouvrir la conversation.";
      toast.error(message);
    } finally {
      setMessaging(false);
    }
  };

  const handleMarkCompleted = async () => {
    if (!ticket || !session?.user?.id) return;

    setFinishing(true);

    const { data: acceptedQuote } = await supabase
      .from("quotes")
      .select("*")
      .eq("ticket_id", ticket.id)
      .eq("provider_id", session.user.id)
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
      toast.error("Montant convenu introuvable. Validez d'abord un devis ou un prix fixe.");
      setFinishing(false);
      return;
    }

    let quoteId = acceptedQuote?.id ?? null;
    if (!quoteId) {
      const { data: createdQuote, error: createQuoteError } = await supabase
        .from("quotes")
        .insert({
          ticket_id: ticket.id,
          provider_id: session.user.id,
          owner_id: ticket.owner_id,
          amount: agreedAmount,
          description: ticket.description,
          status: "accepted",
        })
        .select("id")
        .single();

      if (createQuoteError) {
        toast.error("Impossible de préparer la facture: " + createQuoteError.message);
        setFinishing(false);
        return;
      }

      quoteId = createdQuote.id;
    }

    const { data: existingInvoice } = await supabase
      .from("invoices")
      .select("id")
      .eq("quote_id", quoteId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    let finalInvoiceId = existingInvoice?.id ?? null;

    if (existingInvoice?.id) {
      const { error: invoiceUpdateError } = await supabase
        .from("invoices")
        .update({ amount: agreedAmount, status: "awaiting_payment", paid_at: null })
        .eq("id", existingInvoice.id);

      if (invoiceUpdateError) {
        toast.error("Impossible de mettre à jour la facture: " + invoiceUpdateError.message);
        setFinishing(false);
        return;
      }
    } else {
      const { data: createdInvoice, error: invoiceCreateError } = await supabase
        .from("invoices")
        .insert({
          quote_id: quoteId,
          owner_id: ticket.owner_id,
          provider_id: session.user.id,
          amount: agreedAmount,
          status: "awaiting_payment",
          property_id: ticket.property_id,
        })
        .select("id")
        .single();

      if (invoiceCreateError) {
        toast.error("Impossible de créer la facture: " + invoiceCreateError.message);
        setFinishing(false);
        return;
      }

      finalInvoiceId = createdInvoice.id;
    }

    const { error: updateTicketError } = await supabase
      .from("tickets")
      .update({ status: "completed" } as Database["public"]["Tables"]["tickets"]["Update"])
      .eq("id", ticket.id);

    if (updateTicketError) {
      toast.error("Impossible de finaliser la mission: " + updateTicketError.message);
      setFinishing(false);
      return;
    }

    const { data: property } = await supabase
      .from("properties")
      .select("title, address")
      .eq("id", ticket.property_id ?? "")
      .maybeSingle();

    const logementLabel = property?.title || property?.address || ticket.title;

    await supabase.from("notifications").insert({
      user_id: ticket.owner_id,
      title: "Intervention terminée",
      message: `L'intervention pour ${logementLabel} est terminée. Vous pouvez consulter la facture et noter le prestataire.`,
      type: "ticket",
      link: finalInvoiceId ? `/owner/finance?invoiceId=${finalInvoiceId}` : "/owner/finance",
    } as never);

    setTicket((prev) => (prev ? { ...prev, status: "completed" } : prev));
    toast.success("Mission finalisée, facture prête au paiement.");
    setFinishing(false);
  };

  if (loading) {
    return (
      <section className="p-4 md:p-8">
        <div className="h-40 animate-pulse rounded-3xl bg-slate-100 dark:bg-slate-800" />
      </section>
    );
  }

  if (!ticket) {
    return (
      <section className="p-4 md:p-8">
        <div className="rounded-3xl border border-slate-200 bg-white p-6 text-sm text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
          Demande introuvable.
        </div>
      </section>
    );
  }

  return (
    <section className="min-h-[calc(100vh-3.5rem)] space-y-5 bg-slate-50 p-4 dark:bg-slate-900 md:p-8">
      <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-700 dark:bg-slate-800">
        <h1 className="text-2xl font-semibold text-slate-900 dark:text-white">Demande d'intervention</h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-300">Ticket #{ticket.id.slice(0, 8)}</p>

        <div className="mt-4 space-y-2">
          <h2 className="text-lg font-semibold text-slate-900 dark:text-white">{ticket.title}</h2>
          <p className="text-sm text-slate-600 dark:text-slate-300">{ticket.description || "Aucune description"}</p>
          <p className="text-xs text-slate-500 dark:text-slate-400">Categorie: {ticket.category} · Urgence: {ticket.is_emergency ? "Oui" : "Non"}</p>
        </div>

        <div className="mt-6 grid gap-3 sm:grid-cols-2">
          <Button variant="outline" onClick={() => void handleMessage()} disabled={messaging}>
            <MessageCircle className="mr-1.5 h-4 w-4" />
            {messaging ? "Ouverture..." : "Message"}
          </Button>

          <Button
            onClick={() => void handleAccept()}
            disabled={accepting}
            className="bg-emerald-600 text-white hover:bg-emerald-700"
          >
            {accepting ? (
              "..."
            ) : (
              <>
                <CheckCircle2 className="mr-1.5 h-4 w-4" />
                Accepter
              </>
            )}
          </Button>

          <Button
            variant="outline"
            onClick={() => void handleDecline()}
            disabled={declining}
            className="border-rose-200 text-rose-700 hover:bg-rose-50"
          >
            {declining ? "..." : (
              <>
                <XCircle className="mr-1.5 h-4 w-4" />
                Refuser
              </>
            )}
          </Button>

          <Button
            variant="outline"
            onClick={() => void handleRescheduleRequest()}
            disabled={rescheduling}
            className="border-amber-200 text-amber-700 hover:bg-amber-50"
          >
            {rescheduling ? "..." : (
              <>
                <CalendarClock className="mr-1.5 h-4 w-4" />
                Demander un report
              </>
            )}
          </Button>
        </div>

        {ticket.status === "en_cours" ? (
          <div className="mt-5 rounded-2xl border-2 border-emerald-200 bg-emerald-50 p-4 dark:border-emerald-700 dark:bg-emerald-950/30">
            <p className="text-sm font-semibold text-emerald-800 dark:text-emerald-300">Clôturer l'intervention</p>
            <p className="mt-1 text-xs text-emerald-700 dark:text-emerald-200">
              Cette action marque le ticket comme terminé et génère automatiquement la facture finale.
            </p>
            <Button
              onClick={() => void handleMarkCompleted()}
              disabled={finishing}
              className="mt-3 h-11 w-full bg-emerald-600 text-white hover:bg-emerald-700"
            >
              <Sparkles className="mr-1.5 h-4 w-4" />
              {finishing ? "Finalisation..." : "Marquer comme terminé"}
            </Button>
          </div>
        ) : null}

        <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-700 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
          La mission est finalisee une fois le devis cree et envoye au proprietaire.
          <Button
            variant="link"
            className="ml-2 h-auto p-0 text-amber-700 dark:text-amber-300"
            onClick={() => navigate(`/provider/finance?ticketId=${ticket.id}`)}
          >
            <FileText className="mr-1 h-3.5 w-3.5" />
            Ouvrir Devis
          </Button>
        </div>

        {ticket.status === "pending_quote" ? (
          <div className="mt-4 rounded-xl border border-indigo-200 bg-indigo-50 p-4 dark:border-indigo-700 dark:bg-indigo-950/30">
            <h3 className="text-sm font-semibold text-indigo-800 dark:text-indigo-300">Devis manuel requis</h3>
            <p className="mt-1 text-xs text-indigo-700 dark:text-indigo-200">
              Ce ticket est un probleme specifique. Saisissez un montant pour envoyer votre devis au proprietaire.
            </p>

            <div className="mt-3 grid gap-3">
              <input
                type="number"
                min="0"
                step="0.01"
                value={quoteAmount}
                onChange={(e) => setQuoteAmount(e.target.value)}
                placeholder="Montant du devis (EUR)"
                className="w-full rounded-lg border border-indigo-200 bg-white px-3 py-2 text-sm text-slate-900"
              />
              <textarea
                value={quoteDescription}
                onChange={(e) => setQuoteDescription(e.target.value)}
                rows={3}
                placeholder="Details du devis (optionnel)"
                className="w-full rounded-lg border border-indigo-200 bg-white px-3 py-2 text-sm text-slate-900"
              />
              <Button
                onClick={() => void handleSendManualQuote()}
                disabled={sendingQuote || !quoteAmount}
                className="bg-indigo-600 text-white hover:bg-indigo-700"
              >
                {sendingQuote ? "Envoi..." : "Envoyer le devis manuel"}
              </Button>
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
}
