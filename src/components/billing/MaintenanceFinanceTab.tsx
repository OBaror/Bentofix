import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { CheckCircle2, CreditCard, ExternalLink, FileBadge2, FileText, Loader2, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { invokeAuthedFunction } from "@/lib/invokeAuthedFunction";
import { generateBillingPdfBlob, type BillingPdfPayload, uploadBillingPdf } from "@/lib/bentoBillingPdf";
import {
  ensureMaintenanceQuoteDocument,
  MAINTENANCE_BILLING_LEGAL_MENTIONS,
  MAINTENANCE_BILLING_TVA_RATE,
} from "@/lib/maintenanceBilling";
import { writeMaintenanceTicketDraft } from "@/lib/maintenanceTicketDraft";

type MaintenanceTicket = Database["public"]["Tables"]["maintenance_tickets"]["Row"];
type Invoice = Database["public"]["Tables"]["invoices"]["Row"];
type CalendarEvent = Database["public"]["Tables"]["calendar_events"]["Row"];

type ProfileLite = {
  id: string;
  user_id: string | null;
  full_name: string | null;
  business_name: string | null;
};

type Role = "locataire" | "proprietaire" | "provider" | "admin";

type Props = {
  ticket: MaintenanceTicket;
  currentUserId: string;
  currentRole: Role;
  propertyLabel: string;
};

function roundMoney(value: number) {
  return Math.round(value * 100) / 100;
}

function formatEur(value: number | null | undefined) {
  return new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" }).format(Number(value ?? 0));
}

function formatDate(dateString: string | null | undefined) {
  if (!dateString) return "-";
  return new Date(dateString).toLocaleDateString("fr-FR", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export default function MaintenanceFinanceTab({ ticket, currentUserId, currentRole, propertyLabel }: Props) {
  const navigate = useNavigate();
  const [invoice, setInvoice] = useState<Invoice | null>(null);
  const [calendarEvent, setCalendarEvent] = useState<CalendarEvent | null>(null);
  const [profiles, setProfiles] = useState<Record<string, ProfileLite>>({});
  const [propertyOwnerId, setPropertyOwnerId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const loadFinanceContext = useCallback(async () => {
    setLoading(true);

    const [invoiceRes, eventRes, propertyRes] = await Promise.all([
      supabase
        .from("invoices")
        .select("*")
        .eq("maintenance_ticket_id", ticket.id)
        .maybeSingle(),
      supabase
        .from("calendar_events")
        .select("*")
        .eq("ticket_id", ticket.id)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
      supabase
        .from("properties")
        .select("owner_id")
        .eq("id", ticket.property_id)
        .maybeSingle(),
    ]);

    if (invoiceRes.error) {
      toast.error("Finance: " + invoiceRes.error.message);
    }

    if (eventRes.error) {
      toast.error("Planning: " + eventRes.error.message);
    }

    if (propertyRes.error) {
      toast.error("Bien: " + propertyRes.error.message);
    }

    setInvoice(invoiceRes.data ?? null);
    setCalendarEvent(eventRes.data ?? null);
    setPropertyOwnerId(propertyRes.data?.owner_id ?? null);

    const userIds = Array.from(new Set([
      ticket.tenant_id,
      ticket.provider_id,
      invoiceRes.data?.recipient_id,
      invoiceRes.data?.issuer_id,
      eventRes.data?.provider_id,
      propertyRes.data?.owner_id,
    ].filter((value): value is string => Boolean(value))));

    if (userIds.length > 0) {
      const { data: profileRows } = await supabase
        .from("profiles")
        .select("id, user_id, full_name, business_name")
        .in("user_id", userIds);

      const nextProfiles: Record<string, ProfileLite> = {};
      (profileRows ?? []).forEach((row) => {
        const typedRow = row as ProfileLite;
        if (typedRow.user_id) {
          nextProfiles[typedRow.user_id] = typedRow;
        }
        nextProfiles[typedRow.id] = typedRow;
      });
      setProfiles(nextProfiles);
    }

    setLoading(false);
  }, [ticket.id, ticket.property_id, ticket.provider_id, ticket.tenant_id]);

  useEffect(() => {
    void loadFinanceContext();
  }, [loadFinanceContext]);

  const providerId = ticket.provider_id ?? calendarEvent?.provider_id ?? invoice?.issuer_id ?? invoice?.provider_id ?? null;
  const ownerId = propertyOwnerId ?? calendarEvent?.owner_id ?? invoice?.owner_id ?? null;
  const recipientId = invoice?.recipient_id ?? (ticket.responsibility === "tenant" ? ticket.tenant_id : ownerId);
  const amountHt = roundMoney(Number(ticket.quote_amount ?? invoice?.amount_ht ?? 0));
  const tva = roundMoney(invoice?.tva ?? amountHt * MAINTENANCE_BILLING_TVA_RATE);
  const totalTtc = roundMoney(invoice?.total_ttc ?? amountHt + tva);

  const issuerLabel = useMemo(() => {
    if (!providerId) return "Prestataire non assigné";
    const provider = profiles[providerId];
    return provider?.business_name || provider?.full_name || "Prestataire BentoFix";
  }, [profiles, providerId]);

  const recipientLabel = useMemo(() => {
    if (!recipientId) return "Destinataire non déterminé";
    const recipient = profiles[recipientId];
    return recipient?.business_name || recipient?.full_name || (ticket.responsibility === "tenant" ? "Locataire" : "Propriétaire");
  }, [profiles, recipientId, ticket.responsibility]);

  const payerLabel = ticket.responsibility === "tenant" ? "Locataire" : "Propriétaire";
  const canPrepareQuote = Boolean(providerId && ownerId && ticket.quote_amount && ticket.quote_amount > 0);
  const canGenerateQuoteManually = canPrepareQuote && (currentRole === "provider" || currentRole === "admin");
  const isRecipient = recipientId === currentUserId;
  const canApproveQuote = Boolean(invoice?.quote_pdf_url) && isRecipient && ticket.quote_status !== "accepted";
  const canRejectQuote = Boolean(invoice?.quote_pdf_url) && isRecipient && ticket.quote_status !== "accepted" && invoice?.status !== "paid";
  const canPay = Boolean(invoice?.quote_pdf_url) && isRecipient && ticket.quote_status === "accepted" && ticket.status === "Terminé" && invoice?.status !== "paid";
  const canGenerateFinalInvoiceManually = Boolean(
    invoice &&
    (currentRole === "provider" || currentRole === "admin") &&
    ticket.quote_status === "accepted" &&
    ticket.status === "Terminé" &&
    !invoice.final_pdf_url,
  );

  const timeline = [
    {
      key: "quote",
      label: "Devis (PDF)",
      icon: FileText,
      url: invoice?.quote_pdf_url || ticket.quote_pdf_url,
      status: invoice?.quote_pdf_url || ticket.quote_pdf_url ? "Disponible" : canPrepareQuote ? "À générer" : "En attente du prestataire",
    },
    {
      key: "receipt",
      label: "Preuve de Paiement (Stripe Receipt)",
      icon: CreditCard,
      url: invoice?.stripe_receipt_url,
      status: invoice?.stripe_receipt_url ? "Disponible" : invoice?.status === "paid" ? "Archivée" : "Non disponible",
    },
    {
      key: "invoice",
      label: "Facture Finale (PDF)",
      icon: FileBadge2,
      url: invoice?.final_pdf_url || invoice?.pdf_url,
      status: invoice?.final_pdf_url || invoice?.pdf_url ? "Disponible" : ticket.status === "Terminé" ? "À générer" : "Après seconde intervention",
    },
  ];

  async function generateFinalInvoicePdf(showToast = true) {
    if (!invoice) return;

    const finalBlob = await generateBillingPdfBlob(
      buildPdfPayload("invoice", {
        ...invoice,
        status: invoice.status,
      }),
    );

    const finalPdfUrl = await uploadBillingPdf(`${ticket.id}/invoice-${invoice.id}.pdf`, finalBlob);

    const { data: updatedInvoice, error } = await supabase
      .from("invoices")
      .update({
        final_pdf_url: finalPdfUrl,
        pdf_url: finalPdfUrl,
      })
      .eq("id", invoice.id)
      .select("*")
      .single();

    if (error) throw error;

    setInvoice(updatedInvoice);

    if (showToast) {
      toast.success("Facture finale PDF générée.");
    }
  }

  useEffect(() => {
    if (!invoice || invoice.final_pdf_url || ticket.status !== "Terminé" || busyAction) {
      return;
    }

    setBusyAction("final-auto");
    void generateFinalInvoicePdf(false)
      .catch((error) => {
        const message = error instanceof Error ? error.message : "Impossible de générer la facture finale.";
        toast.error(message);
      })
      .finally(() => {
        setBusyAction(null);
      });
  }, [busyAction, invoice, ticket.status]);

  function buildPdfPayload(kind: BillingPdfPayload["kind"], currentInvoice: Invoice): BillingPdfPayload {
    return {
      kind,
      documentNumber: `${kind.toUpperCase()}-${currentInvoice.id.slice(0, 8)}`,
      issuedAt: kind === "receipt" ? currentInvoice.paid_at ?? new Date().toISOString() : currentInvoice.created_at,
      payerLabel,
      issuerLabel,
      recipientLabel,
      propertyLabel,
      interventionTitle: ticket.title,
      interventionDescription: ticket.description,
      amountHt: roundMoney(Number(currentInvoice.amount_ht ?? amountHt)),
      tva: roundMoney(Number(currentInvoice.tva ?? tva)),
      totalTtc: roundMoney(Number(currentInvoice.total_ttc ?? totalTtc)),
      legalMentions: MAINTENANCE_BILLING_LEGAL_MENTIONS,
      statusLabel:
        kind === "quote"
          ? ticket.quote_status === "accepted"
            ? "Validé"
            : "Validation requise"
          : kind === "receipt"
          ? "Paiement confirmé"
          : currentInvoice.status === "paid"
          ? "Payée"
          : "En attente",
    };
  }

  async function handlePrepareQuote() {
    if (!canGenerateQuoteManually || !providerId || !ownerId || !recipientId) {
      toast.error("Aucun devis fixe disponible pour ce ticket.");
      return;
    }

    setBusyAction("quote");

    try {
      const updatedInvoice = await ensureMaintenanceQuoteDocument({
        ticket,
        providerId,
        ownerId,
        recipientId,
        issuerLabel,
        recipientLabel,
        propertyLabel,
        existingInvoice: invoice,
      });
      setInvoice(updatedInvoice);
      toast.success("Devis PDF généré et historisé.");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Impossible de générer le devis.";
      toast.error(message);
    } finally {
      setBusyAction(null);
    }
  }

  async function handleApproveQuote() {
    if (!invoice) return;

    setBusyAction("approve");

    try {
      const rpcClient = supabase as unknown as {
        rpc: (
          fn: string,
          args: Record<string, unknown>,
        ) => Promise<{ error: { message: string } | null }>;
      };

      const { error } = await rpcClient.rpc("accept_maintenance_quote", {
        p_ticket_id: ticket.id,
        p_invoice_id: invoice.id,
      });

      if (error) {
        throw error;
      }

      await loadFinanceContext();
      if (providerId) {
        writeMaintenanceTicketDraft({
          tenantId: currentUserId,
          propertyId: ticket.property_id,
          title: ticket.title,
          description: ticket.description,
          category: ticket.category,
          priority: ticket.priority,
          imageUrl: ticket.image_url,
          createdAt: new Date().toISOString(),
          selectedProviderId: providerId,
          selectedProviderName: issuerLabel,
          selectedProviderCategory: ticket.category,
          selectedSlotId: null,
          selectedSlotStartAt: null,
          selectedSlotEndAt: null,
          selectedServiceId: null,
          selectedServiceLabel: "Seconde intervention",
          selectedQuoteAmount: ticket.quote_amount,
          selectedCustomDescription: null,
        });
        sessionStorage.setItem("activeMaintenanceTicketId", ticket.id);
        toast.success("Devis validé. Choisissez maintenant le créneau de seconde intervention.");
        navigate(`/providers/${providerId}`);
        return;
      }

      toast.success("Devis validé.");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Impossible de valider le devis.";
      toast.error(message);
    } finally {
      setBusyAction(null);
    }
  }

  async function handleRejectQuote() {
    if (!invoice) return;

    setBusyAction("reject");

    try {
      const rpcClient = supabase as unknown as {
        rpc: (
          fn: string,
          args: Record<string, unknown>,
        ) => Promise<{ error: { message: string } | null }>;
      };

      const { error } = await rpcClient.rpc("reject_maintenance_quote", {
        p_ticket_id: ticket.id,
        p_reason: "Devis refusé pour prix abusif",
      });

      if (error) {
        throw error;
      }

      await loadFinanceContext();
      toast.success("Devis refusé. Vous pouvez sélectionner un autre prestataire.");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Impossible de refuser le devis.";
      toast.error(message);
    } finally {
      setBusyAction(null);
    }
  }

  async function handleStartStripePayment() {
    if (!invoice) return;

    setBusyAction("payment");

    try {
      const data = await invokeAuthedFunction<{ url?: string }>("create-invoice-checkout", {
        invoiceId: invoice.id,
        returnPath: `${window.location.pathname}${window.location.search}`,
      });

      if (!data?.url) {
        throw new Error("Aucune URL Stripe n'a été retournée pour cette facture.");
      }

      window.location.assign(data.url);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Impossible de lancer le paiement Stripe.";
      toast.error(message);
      setBusyAction(null);
    } finally {
      setBusyAction((current) => (current === "payment" ? current : null));
    }
  }

  async function handleGenerateFinalInvoice() {
    if (!invoice) return;

    setBusyAction("final");

    try {
      await generateFinalInvoicePdf(true);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Impossible de générer la facture finale.";
      toast.error(message);
    } finally {
      setBusyAction(null);
    }
  }

  if (loading) {
    return (
      <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-600 dark:border-white/10 dark:bg-white/5 dark:text-slate-300">
        <Loader2 className="h-4 w-4 animate-spin" />
        Chargement du dossier financier...
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <Card className="rounded-2xl border-slate-200 shadow-none dark:border-white/10 dark:bg-white/5">
        <CardContent className="p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400">Routage financier</p>
              <p className="mt-1 text-sm font-semibold text-slate-900 dark:text-white">
                {ticket.responsibility === "tenant" ? "Le locataire règle l'intervention." : "Le propriétaire valide puis règle l'intervention."}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Émetteur : {issuerLabel} • Destinataire : {recipientLabel}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="outline" className="border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300">
                HT {formatEur(amountHt)}
              </Badge>
              <Badge variant="outline" className="border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-500/30 dark:bg-sky-500/10 dark:text-sky-300">
                TTC {formatEur(totalTtc)}
              </Badge>
            </div>
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-3 md:grid-cols-3">
        {timeline.map((item) => {
          const Icon = item.icon;
          return (
            <div key={item.key} className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-white/5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="inline-flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                    <Icon className="h-4 w-4 text-sky-500" />
                    {item.label}
                  </p>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{item.status}</p>
                </div>
                {item.url ? (
                  <button
                    type="button"
                    onClick={() => window.open(item.url ?? undefined, "_blank", "noopener,noreferrer")}
                    className="inline-flex items-center gap-1 rounded-full border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-white/10 dark:text-slate-200 dark:hover:bg-white/10"
                  >
                    Ouvrir
                    <ExternalLink className="h-3 w-3" />
                  </button>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>

      {ticket.quote_status !== "accepted" ? (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-200">
          Le devis doit être validé par le payeur désigné avant injection dans le planning partagé.
        </div>
      ) : null}

      <div className="flex flex-wrap gap-3">
        {canGenerateQuoteManually ? (
          <Button
            type="button"
            variant="outline"
            disabled={busyAction !== null}
            onClick={() => void handlePrepareQuote()}
          >
            {busyAction === "quote" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <FileText className="mr-2 h-4 w-4" />}
            Générer le devis PDF
          </Button>
        ) : null}

        {canApproveQuote ? (
          <Button type="button" disabled={busyAction !== null} onClick={() => void handleApproveQuote()}>
            {busyAction === "approve" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <ShieldCheck className="mr-2 h-4 w-4" />}
            Valider le devis
          </Button>
        ) : null}

        {canRejectQuote ? (
          <Button type="button" variant="outline" disabled={busyAction !== null} onClick={() => void handleRejectQuote()}>
            {busyAction === "reject" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <ShieldCheck className="mr-2 h-4 w-4" />}
            Refuser le devis
          </Button>
        ) : null}

        {canPay ? (
          <Button type="button" disabled={busyAction !== null} onClick={() => void handleStartStripePayment()}>
            {busyAction === "payment" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <CheckCircle2 className="mr-2 h-4 w-4" />}
            Payer avec Stripe
          </Button>
        ) : null}

        {canGenerateFinalInvoiceManually ? (
          <Button type="button" variant="outline" disabled={busyAction !== null} onClick={() => void handleGenerateFinalInvoice()}>
            {busyAction === "final" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <FileBadge2 className="mr-2 h-4 w-4" />}
            Générer la facture finale
          </Button>
        ) : null}
      </div>

      {invoice ? (
        <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-600 dark:border-white/10 dark:bg-white/5 dark:text-slate-300">
          Statut actuel : <span className="font-semibold">{invoice.status === "paid" ? "Payée" : ticket.quote_status === "accepted" ? "Validée, en attente de paiement" : "En préparation"}</span>
          {invoice.owner_approved_at ? <span> • Validée le {formatDate(invoice.owner_approved_at)}</span> : null}
          {invoice.paid_at ? <span> • Payée le {formatDate(invoice.paid_at)}</span> : null}
        </div>
      ) : null}

      {canPay ? (
        <div className="rounded-2xl border border-sky-200 bg-sky-50 px-4 py-3 text-xs text-sky-800 dark:border-sky-500/20 dark:bg-sky-500/10 dark:text-sky-200">
          Seul le payeur désigné peut ouvrir le checkout Stripe et déclencher la clôture automatique du ticket après paiement confirmé.
        </div>
      ) : null}
    </div>
  );
}