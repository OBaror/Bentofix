import { useEffect, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/useAuth";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { ArrowLeft, AlertTriangle, MessageCircle, Download } from "lucide-react";
import { getStatusConfig } from "@/lib/ticketStatus";
import TicketChat from "@/components/TicketChat";
import { getOrCreateDirectConversation } from "@/lib/directMessages";
import { Button } from "@/components/ui/button";

type TicketRow = {
  id: string;
  title: string;
  description: string | null;
  category: string;
  status: string;
  is_emergency: boolean;
  user_id: string;
  owner_id: string | null;
  provider_id: string | null;
  created_at: string;
};

export default function TicketDetail() {
  const { id: ticketId } = useParams<{ id: string }>();
  const { user } = useAuth();
  const navigate = useNavigate();

  const [ticket, setTicket] = useState<TicketRow | null>(null);
  const [invoiceId, setInvoiceId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  // Initial load
  useEffect(() => {
    if (!ticketId || !user) return;

    const load = async () => {
      const [ticketRes, msgRes] = await Promise.all([
        supabase
          .from("tickets")
          .select("id, title, description, category, status, is_emergency, user_id, owner_id, provider_id, created_at")
          .eq("id", ticketId)
          .single(),
        supabase.from("ticket_messages" as never).select("id").eq("ticket_id", ticketId).limit(1),
      ]);

      if (ticketRes.error) {
        toast.error("Ticket introuvable.");
        navigate("/tickets");
        return;
      }

      setTicket(ticketRes.data as TicketRow);

      const { data: quoteRows } = await supabase
        .from("quotes")
        .select("id")
        .eq("ticket_id", ticketId)
        .order("created_at", { ascending: false });

      const quoteIds = ((quoteRows ?? []) as Array<{ id: string }>).map((q) => q.id);
      if (quoteIds.length > 0) {
        const { data: invoiceRow } = await supabase
          .from("invoices")
          .select("id")
          .in("quote_id", quoteIds)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        setInvoiceId(invoiceRow?.id ?? null);
      } else {
        setInvoiceId(null);
      }

      if (msgRes.error && msgRes.error.code !== "42P01") {
        toast.error("Impossible de charger les messages : " + msgRes.error.message);
      }

      setLoading(false);
    };

    load();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ticketId, user]);

  if (loading) {
    return (
      <div className="p-6 space-y-3 max-w-3xl mx-auto">
        {[1, 2, 3].map((i) => (
          <div key={i} className="h-16 rounded-xl bg-muted animate-pulse" />
        ))}
      </div>
    );
  }

  if (!ticket) return null;

  const cfg = getStatusConfig(ticket.status);

  const targetMessageUserId = (() => {
    if (!user?.id) return null;

    if (user.id === ticket.user_id) {
      return ticket.owner_id || ticket.provider_id || null;
    }

    if (user.id === ticket.owner_id) {
      return ticket.provider_id || ticket.user_id || null;
    }

    if (user.id === ticket.provider_id) {
      return ticket.owner_id || ticket.user_id || null;
    }

    return null;
  })();

  const openPrivateConversation = async () => {
    if (!user?.id || !targetMessageUserId) return;

    try {
      const conversationId = await getOrCreateDirectConversation(user.id, targetMessageUserId);
      navigate(`/messages?conversation=${conversationId}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Impossible d'ouvrir la conversation.";
      toast.error(message);
    }
  };

  return (
    <div className="flex flex-col h-[calc(100vh-4rem)] max-w-3xl mx-auto p-4 md:p-6">
      {/* Header */}
      <div className="mb-4 space-y-3">
        <button
          onClick={() => navigate(-1)}
          className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors"
        >
          <ArrowLeft className="h-4 w-4" />
          Retour
        </button>

        <div className="rounded-2xl border border-primary/25 bg-card p-4">
          <div className="flex items-start justify-between gap-3 flex-wrap">
            <div>
              <h1 className="text-lg font-bold">{ticket.title}</h1>
              <p className="mt-1 text-sm text-muted-foreground">{ticket.description || "Aucune description"}</p>
              <p className="mt-1 text-xs text-muted-foreground capitalize">Catégorie : {ticket.category}</p>
            </div>
            <div className="flex items-center gap-2">
              {ticket.is_emergency && (
                <span className="flex items-center gap-1 text-xs font-bold text-red-400 rounded-full border border-red-500/30 bg-red-500/10 px-2 py-0.5">
                  <AlertTriangle className="h-3 w-3" /> Urgence
                </span>
              )}
              <Badge className={`${cfg.className} border text-xs`}>{cfg.label}</Badge>
              {targetMessageUserId ? (
                <Button size="sm" variant="outline" onClick={() => void openPrivateConversation()}>
                  <MessageCircle className="mr-1 h-3.5 w-3.5" />
                  Envoyer un message
                </Button>
              ) : null}
              {(ticket.status === "resolu" || ticket.status === "completed") && invoiceId ? (
                <a href={`/invoices/${invoiceId}/print`} target="_blank" rel="noreferrer">
                  <Button size="sm" variant="outline">
                    <Download className="mr-1 h-3.5 w-3.5" />
                    Télécharger la facture
                  </Button>
                </a>
              ) : null}
            </div>
          </div>
        </div>
      </div>

      {ticketId && user?.id ? (
        <TicketChat
          ticketId={ticketId}
          currentUserId={user.id}
          ownerUserId={ticket.owner_id}
          providerUserId={ticket.provider_id}
        />
      ) : null}
    </div>
  );
}
