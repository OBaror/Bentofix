import { useMemo, useState } from "react";
import { FileCheck2, Camera, PackageCheck } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";

type Ticket = Database["public"]["Tables"]["tickets"]["Row"];

type Props = {
  providerId: string;
  tickets: Ticket[];
};

export default function InterventionReportPanel({ providerId, tickets }: Props) {
  const [ticketId, setTicketId] = useState("");
  const [beforeUrls, setBeforeUrls] = useState("");
  const [afterUrls, setAfterUrls] = useState("");
  const [observations, setObservations] = useState("");
  const [partsUsed, setPartsUsed] = useState("");
  const [billingAmount, setBillingAmount] = useState("");
  const [saving, setSaving] = useState(false);

  const completedTickets = useMemo(
    () => tickets.filter((t) => t.status === "completed" || t.status === "resolu"),
    [tickets],
  );

  const submitReport = async () => {
    const selected = tickets.find((t) => t.id === ticketId);
    if (!selected) {
      toast.error("Selectionnez un ticket termine.");
      return;
    }
    if (!observations.trim()) {
      toast.error("Ajoutez vos observations.");
      return;
    }

    const amount = Number(billingAmount.replace(",", "."));
    if (!Number.isFinite(amount) || amount <= 0) {
      toast.error("Montant de facturation invalide.");
      return;
    }

    const before = beforeUrls
      .split("\n")
      .map((v) => v.trim())
      .filter(Boolean);
    const after = afterUrls
      .split("\n")
      .map((v) => v.trim())
      .filter(Boolean);

    const parts = partsUsed
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean)
      .map((name) => ({ name, quantity: 1 }));

    setSaving(true);

    const reportsClient = supabase as unknown as {
      from: (table: string) => {
        insert: (payload: Record<string, unknown>) => Promise<{ error: { message: string } | null }>;
      };
    };

    const { error: reportError } = await reportsClient
      .from("intervention_reports")
      .insert({
        ticket_id: selected.id,
        provider_id: providerId,
        owner_id: selected.owner_id,
        tenant_id: selected.user_id,
        before_photos: before,
        after_photos: after,
        observations: observations.trim(),
        parts_used: parts,
        report_status: "submitted",
      });

    if (reportError) {
      toast.error("Rapport impossible: " + reportError.message);
      setSaving(false);
      return;
    }

    const payerId = selected.responsibility === "Tenant" ? selected.user_id : selected.owner_id;

    const { data: existingInvoice } = await supabase
      .from("invoices")
      .select("id")
      .eq("provider_id", providerId)
      .eq("property_id", selected.property_id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (existingInvoice?.id) {
      await supabase
        .from("invoices")
        .update({ amount, status: "awaiting_payment", paid_at: null } as never)
        .eq("id", existingInvoice.id);
    } else {
      await supabase.from("invoices").insert({
        owner_id: selected.owner_id,
        provider_id: providerId,
        amount,
        status: "awaiting_payment",
        property_id: selected.property_id,
      } as never);
    }

    await supabase.from("notifications").insert({
      user_id: payerId,
      title: "Rapport valide - Facturation Stripe declenchee",
      message: `Le rapport d'intervention du ticket « ${selected.title} » est soumis. Facturation en attente de paiement Stripe (${amount.toFixed(2)} EUR).`,
      type: "ticket",
      link: "/owner/finance",
    } as never);

    toast.success("Rapport soumis. Facturation Stripe declenchee.");

    setTicketId("");
    setBeforeUrls("");
    setAfterUrls("");
    setObservations("");
    setPartsUsed("");
    setBillingAmount("");
    setSaving(false);
  };

  return (
    <Card className="rounded-3xl border border-slate-100 bg-white p-5 shadow-sm dark:border-slate-700 dark:bg-slate-900/70">
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide text-emerald-700">
            <FileCheck2 className="h-3.5 w-3.5" />
            Rapport & Resolution
          </p>
          <h3 className="mt-2 text-base font-semibold text-slate-900 dark:text-slate-100">Rapport d'intervention</h3>
        </div>
        <Badge className="border-emerald-200 bg-emerald-50 text-emerald-700">Auto Billing</Badge>
      </div>

      <div className="mt-3 space-y-3">
        <select
          className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm"
          value={ticketId}
          onChange={(e) => setTicketId(e.target.value)}
        >
          <option value="">Ticket termine...</option>
          {completedTickets.map((ticket) => (
            <option key={ticket.id} value={ticket.id}>{ticket.title}</option>
          ))}
        </select>

        <div className="grid gap-2 sm:grid-cols-2">
          <div>
            <label className="mb-1 inline-flex items-center gap-1 text-xs text-slate-600"><Camera className="h-3.5 w-3.5" />Photos avant (URL / ligne)</label>
            <Textarea rows={3} value={beforeUrls} onChange={(e) => setBeforeUrls(e.target.value)} placeholder="https://..." />
          </div>
          <div>
            <label className="mb-1 inline-flex items-center gap-1 text-xs text-slate-600"><Camera className="h-3.5 w-3.5" />Photos apres (URL / ligne)</label>
            <Textarea rows={3} value={afterUrls} onChange={(e) => setAfterUrls(e.target.value)} placeholder="https://..." />
          </div>
        </div>

        <Textarea rows={3} value={observations} onChange={(e) => setObservations(e.target.value)} placeholder="Observations techniques..." />

        <div>
          <label className="mb-1 inline-flex items-center gap-1 text-xs text-slate-600"><PackageCheck className="h-3.5 w-3.5" />Pieces utilisees (1 ligne = 1 piece)</label>
          <Textarea rows={3} value={partsUsed} onChange={(e) => setPartsUsed(e.target.value)} placeholder="Joint silicone\nRobinet mitigeur..." />
        </div>

        <Input type="number" min="0" step="0.01" value={billingAmount} onChange={(e) => setBillingAmount(e.target.value)} placeholder="Montant a facturer (EUR)" />

        <Button onClick={() => void submitReport()} disabled={saving} className="w-full">
          {saving ? "Validation..." : "Valider rapport & declencher facturation Stripe"}
        </Button>
      </div>
    </Card>
  );
}
