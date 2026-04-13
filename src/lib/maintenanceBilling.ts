import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { generateBillingPdfBlob, uploadBillingPdf, type BillingPdfPayload } from "@/lib/bentoBillingPdf";

type MaintenanceTicket = Database["public"]["Tables"]["maintenance_tickets"]["Row"];
type Invoice = Database["public"]["Tables"]["invoices"]["Row"];

export const MAINTENANCE_BILLING_TVA_RATE = 0.2;

export const MAINTENANCE_BILLING_LEGAL_MENTIONS = [
  "Document généré électroniquement via BentoFix. Conservation numérique autorisée.",
  "TVA calculée au taux standard de 20,00 % sauf convention particulière contractuelle.",
  "Le paiement déclenche l'archivage de la preuve et de la facture finale dans le dossier de maintenance.",
];

function roundMoney(value: number) {
  return Math.round(value * 100) / 100;
}

type EnsureQuoteParams = {
  ticket: MaintenanceTicket;
  providerId: string;
  ownerId: string;
  recipientId: string;
  issuerLabel: string;
  recipientLabel: string;
  propertyLabel: string;
  existingInvoice?: Invoice | null;
};

export async function ensureMaintenanceQuoteDocument({
  ticket,
  providerId,
  ownerId,
  recipientId,
  issuerLabel,
  recipientLabel,
  propertyLabel,
  existingInvoice = null,
}: EnsureQuoteParams): Promise<Invoice> {
  if (!ticket.quote_amount || ticket.quote_amount <= 0) {
    throw new Error("Aucun montant de devis disponible pour ce ticket.");
  }

  const amountHt = roundMoney(Number(ticket.quote_amount));
  const tva = roundMoney(amountHt * MAINTENANCE_BILLING_TVA_RATE);
  const totalTtc = roundMoney(amountHt + tva);
  const payerLabel = ticket.responsibility === "tenant" ? "Locataire" : "Propriétaire";

  let currentInvoice = existingInvoice;

  if (!currentInvoice) {
    const payload: Database["public"]["Tables"]["invoices"]["Insert"] = {
      quote_id: null,
      owner_id: ownerId,
      provider_id: providerId,
      issuer_id: providerId,
      recipient_id: recipientId,
      maintenance_ticket_id: ticket.id,
      property_id: ticket.property_id,
      amount: totalTtc,
      amount_ht: amountHt,
      tva,
      total_ttc: totalTtc,
      status: "awaiting_payment",
    };

    const { data, error } = await supabase
      .from("invoices")
      .insert(payload)
      .select("*")
      .single();

    if (error) {
      throw error;
    }

    currentInvoice = data;
  }

  const pdfPayload: BillingPdfPayload = {
    kind: "quote",
    documentNumber: `QUOTE-${currentInvoice.id.slice(0, 8)}`,
    issuedAt: currentInvoice.created_at,
    payerLabel,
    issuerLabel,
    recipientLabel,
    propertyLabel,
    interventionTitle: ticket.title,
    interventionDescription: ticket.description,
    amountHt,
    tva,
    totalTtc,
    legalMentions: MAINTENANCE_BILLING_LEGAL_MENTIONS,
    statusLabel: ticket.responsibility === "owner" ? "Validation requise" : "Prêt à payer",
  };

  const quoteBlob = await generateBillingPdfBlob(pdfPayload);
  const quotePdfUrl = await uploadBillingPdf(`${ticket.id}/quote-${currentInvoice.id}.pdf`, quoteBlob);

  const nextTicketStatus = ticket.responsibility === "owner" ? "Devis à Valider" : ticket.status;

  const [{ data: updatedInvoice, error: invoiceError }, { error: ticketError }] = await Promise.all([
    supabase
      .from("invoices")
      .update({ quote_pdf_url: quotePdfUrl })
      .eq("id", currentInvoice.id)
      .select("*")
      .single(),
    supabase
      .from("maintenance_tickets")
      .update({ quote_pdf_url: quotePdfUrl, status: nextTicketStatus })
      .eq("id", ticket.id),
  ]);

  if (invoiceError) {
    throw invoiceError;
  }

  if (ticketError) {
    throw ticketError;
  }

  return updatedInvoice;
}