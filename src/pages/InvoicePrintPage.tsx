import { useEffect, useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import { Printer } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";

type Invoice = Database["public"]["Tables"]["invoices"]["Row"];
type Quote = Database["public"]["Tables"]["quotes"]["Row"];
type Ticket = Pick<Database["public"]["Tables"]["tickets"]["Row"], "id" | "title" | "description">;
type MaintenanceTicket = Pick<Database["public"]["Tables"]["maintenance_tickets"]["Row"], "id" | "title" | "description" | "quote_amount" | "responsibility">;
type Profile = Pick<Database["public"]["Tables"]["profiles"]["Row"], "id" | "user_id" | "full_name" | "business_name">;
type Property = Pick<Database["public"]["Tables"]["properties"]["Row"], "id" | "title" | "address">;

function formatEur(value: number) {
  return new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" }).format(value || 0);
}

export default function InvoicePrintPage() {
  const { invoiceId } = useParams<{ invoiceId: string }>();
  const [loading, setLoading] = useState(true);
  const [invoice, setInvoice] = useState<Invoice | null>(null);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [maintenanceTicket, setMaintenanceTicket] = useState<MaintenanceTicket | null>(null);
  const [provider, setProvider] = useState<Profile | null>(null);
  const [owner, setOwner] = useState<Profile | null>(null);
  const [recipient, setRecipient] = useState<Profile | null>(null);
  const [property, setProperty] = useState<Property | null>(null);

  useEffect(() => {
    const load = async () => {
      if (!invoiceId) {
        setLoading(false);
        return;
      }

      const { data: inv, error: invError } = await supabase
        .from("invoices")
        .select("*")
        .eq("id", invoiceId)
        .single();

      if (invError || !inv) {
        toast.error("Facture introuvable.");
        setLoading(false);
        return;
      }

      setInvoice(inv as Invoice);

      const [quoteRes, providerRes, ownerRes, recipientRes, propertyRes] = await Promise.all([
        inv.quote_id ? supabase.from("quotes").select("*").eq("id", inv.quote_id).maybeSingle() : Promise.resolve({ data: null, error: null }),
        supabase.from("profiles").select("id, user_id, full_name, business_name").eq("user_id", inv.issuer_id ?? inv.provider_id).maybeSingle(),
        supabase.from("profiles").select("id, user_id, full_name, business_name").eq("user_id", inv.owner_id).maybeSingle(),
        inv.recipient_id
          ? supabase.from("profiles").select("id, user_id, full_name, business_name").eq("user_id", inv.recipient_id).maybeSingle()
          : Promise.resolve({ data: null, error: null }),
        inv.property_id
          ? supabase.from("properties").select("id, title, address").eq("id", inv.property_id).maybeSingle()
          : Promise.resolve({ data: null, error: null }),
      ]);

      if (quoteRes.data) {
        const quoteRow = quoteRes.data as Quote;
        setQuote(quoteRow);

        const { data: ticketRes } = await supabase
          .from("tickets")
          .select("id, title, description")
          .eq("id", quoteRow.ticket_id)
          .maybeSingle();
        setTicket((ticketRes as Ticket) ?? null);
      } else if (inv.maintenance_ticket_id) {
        const { data: maintenanceTicketRes } = await supabase
          .from("maintenance_tickets")
          .select("id, title, description, quote_amount, responsibility")
          .eq("id", inv.maintenance_ticket_id)
          .maybeSingle();
        setMaintenanceTicket((maintenanceTicketRes as MaintenanceTicket) ?? null);
      }

      setProvider((providerRes.data as Profile) ?? null);
      setOwner((ownerRes.data as Profile) ?? null);
      setRecipient((recipientRes.data as Profile) ?? null);
      setProperty((propertyRes.data as Property) ?? null);
      setLoading(false);
    };

    void load();
  }, [invoiceId]);

  const statusLabel = useMemo(() => {
    if (!invoice) return "-";
    if (invoice.status === "paid") return "Payée";
    if (invoice.status === "awaiting_payment") return "En attente de paiement";
    return "À payer";
  }, [invoice]);

  const serviceTitle = ticket?.title || maintenanceTicket?.title || "Intervention";
  const serviceDescription = quote?.description || ticket?.description || maintenanceTicket?.description || "Intervention de maintenance";
  const recipientLabel = recipient?.business_name || recipient?.full_name || (maintenanceTicket?.responsibility === "tenant" ? "Locataire" : "Destinataire");
  const totalHt = Number(invoice?.amount_ht ?? maintenanceTicket?.quote_amount ?? invoice?.amount ?? 0);
  const totalTva = Number(invoice?.tva ?? 0);
  const totalTtc = Number(invoice?.total_ttc ?? invoice?.amount ?? totalHt + totalTva);

  if (loading) {
    return (
      <div className="p-6">
        <div className="h-40 animate-pulse rounded-3xl bg-slate-100 dark:bg-slate-800" />
      </div>
    );
  }

  if (!invoice) {
    return (
      <div className="p-6 text-sm text-slate-600 dark:text-slate-300">Facture introuvable.</div>
    );
  }

  return (
    <section className="min-h-screen bg-[#f3f4f6] p-4 dark:bg-[#020617] md:p-8">
      <div className="mx-auto max-w-3xl space-y-4">
        <div className="flex items-center justify-between">
          <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100">Facture</h1>
          <Button onClick={() => window.print()} className="bg-slate-900 text-white hover:bg-slate-700 dark:bg-emerald-600 dark:hover:bg-emerald-500">
            <Printer className="mr-1.5 h-4 w-4" />
            Imprimer / Télécharger
          </Button>
        </div>

        <article className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-700 dark:bg-slate-900 dark:shadow-[0_0_0_1px_rgba(16,185,129,0.15)]">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-xs uppercase tracking-wide text-slate-500 dark:text-slate-400">Facture #{invoice.id.slice(0, 8)}</p>
              <h2 className="mt-1 text-2xl font-bold text-slate-900 dark:text-slate-100">BentoFix</h2>
            </div>
            <div className="text-right">
              <p className="text-xs text-slate-500 dark:text-slate-400">Date d'émission</p>
              <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">{new Date(invoice.created_at).toLocaleDateString("fr-FR")}</p>
              <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">Statut</p>
              <p className="text-sm font-semibold text-slate-800 dark:text-emerald-300">{statusLabel}</p>
            </div>
          </div>

          <div className="mt-6 grid gap-4 md:grid-cols-2">
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-800/60">
              <p className="text-xs uppercase tracking-wide text-slate-500">Prestataire</p>
              <p className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100">{provider?.business_name || provider?.full_name || "Prestataire"}</p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-800/60">
              <p className="text-xs uppercase tracking-wide text-slate-500">Destinataire</p>
              <p className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100">{recipientLabel || owner?.business_name || owner?.full_name || "Propriétaire"}</p>
            </div>
          </div>

          <div className="mt-6 overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-700">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 dark:bg-slate-800/80">
                <tr>
                  <th className="px-4 py-2 text-left font-semibold text-slate-700 dark:text-slate-200">Service</th>
                  <th className="px-4 py-2 text-left font-semibold text-slate-700 dark:text-slate-200">Description</th>
                  <th className="px-4 py-2 text-right font-semibold text-slate-700 dark:text-slate-200">Montant HT</th>
                </tr>
              </thead>
              <tbody>
                <tr className="border-t border-slate-200 dark:border-slate-700">
                  <td className="px-4 py-3 text-slate-800 dark:text-slate-100">{serviceTitle}</td>
                  <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{serviceDescription}</td>
                  <td className="px-4 py-3 text-right font-semibold text-slate-900 dark:text-emerald-300">{formatEur(totalHt)}</td>
                </tr>
              </tbody>
            </table>
          </div>

          <div className="mt-6 flex flex-wrap items-start justify-between gap-3">
            <div className="text-xs text-slate-500 dark:text-slate-400">
              <p>Logement: {property?.title || property?.address || "-"}</p>
              <p className="mt-1">Responsable paiement: {recipientLabel}</p>
              {invoice.paid_at ? <p className="mt-1">Payée le {new Date(invoice.paid_at).toLocaleDateString("fr-FR")}</p> : null}
            </div>
            <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-right dark:border-slate-700 dark:bg-slate-800/60">
              <p className="text-xs uppercase tracking-wide text-slate-500">Synthèse</p>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">HT: {formatEur(totalHt)}</p>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">TVA: {formatEur(totalTva)}</p>
              <p className="mt-1 text-2xl font-bold text-slate-900 dark:text-emerald-300">{formatEur(totalTtc)}</p>
            </div>
          </div>

          <div className="mt-6 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-500 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300">
            <p>Mentions légales: document généré électroniquement via BentoFix.</p>
            <p className="mt-1">Toute validation du devis vaut accord numérique préalable avant démarrage de l'intervention.</p>
            <p className="mt-1">La preuve de paiement et la facture finale sont archivées dans l'historique financier du ticket.</p>
          </div>
        </article>
      </div>
    </section>
  );
}
