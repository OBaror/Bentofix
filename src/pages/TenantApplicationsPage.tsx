import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AlertCircle, CalendarDays, CheckCircle2, FileText, MapPin, KeyRound } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/useAuth";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";

type ApplicationStatus = "submitted" | "under_review" | "accepted" | "fully_accepted" | "lease_signed" | "rejected" | string;

type TenantApplication = {
  id: string;
  property_id: string;
  status: ApplicationStatus;
  created_at: string;
  entry_date: string;
  key_handover_date: string | null;
  lease_end_date: string | null;
  property?: {
    id: string;
    title: string | null;
    city: string | null;
    formatted_address: string | null;
    address: string | null;
    images?: string[] | null;
  } | null;
};

type ApplicationDocumentRow = {
  application_id: string | null;
  status: "pending" | "verified" | "rejected";
};

function statusUi(status: ApplicationStatus) {
  if (status === "lease_signed")   return { label: "Bail signe — Occupe",     className: "bg-emerald-100 text-emerald-700" };
  if (status === "fully_accepted") return { label: "Bail a signer",            className: "bg-amber-100 text-amber-700" };
  if (status === "accepted")       return { label: "Candidature acceptee",    className: "bg-sky-100 text-sky-700" };
  if (status === "rejected")       return { label: "Refusee",                 className: "bg-rose-100 text-rose-700" };
  if (status === "under_review")   return { label: "En etude",                className: "bg-sky-100 text-sky-700" };
  return { label: "En attente", className: "bg-amber-100 text-amber-700" };
}

function dossierUi(summary?: { pending: number; verified: number; rejected: number; total: number }) {
  if (!summary || summary.total === 0) return { label: "Documents a joindre", className: "bg-muted text-muted-foreground" };
  if (summary.rejected > 0) return { label: `${summary.rejected} document(s) a corriger`, className: "bg-rose-100 text-rose-700" };
  if (summary.pending > 0) return { label: "Documents transmis", className: "bg-amber-100 text-amber-700" };
  return { label: "Documents valides", className: "bg-emerald-100 text-emerald-700" };
}

export default function TenantApplicationsPage() {
  const { user } = useAuth();
  const navigate = useNavigate();

  const [loading, setLoading] = useState(true);
  const [items, setItems] = useState<TenantApplication[]>([]);
  const [documentSummaryByApplicationId, setDocumentSummaryByApplicationId] = useState<Record<string, { pending: number; verified: number; rejected: number; total: number }>>({});

  useEffect(() => {
    const load = async () => {
      if (!user?.id) {
        setLoading(false);
        return;
      }

      setLoading(true);

      // Query only columns guaranteed by older schemas to avoid 400s on remote projects
      // that have not yet received the latest applications migration.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const joinedRes = await (supabase as any)
        .from("applications")
        .select(
          `
            id,
            property_id,
            status,
            created_at,
            entry_date,
            property:properties(id,title,city,formatted_address,address,images)
          `,
        )
        .eq("tenant_id", user.id)
        .order("created_at", { ascending: false });

      if (joinedRes.error) {
        const msg = joinedRes.error.message ?? "";
        if (msg.toLowerCase().includes("public.applications")) {
          setItems([]);
          setLoading(false);
          return;
        }

        toast.error("Impossible de charger vos candidatures: " + joinedRes.error.message);
        setItems([]);
        setLoading(false);
        return;
      }

      const applications = ((joinedRes.data ?? []) as Array<Partial<TenantApplication>>).map((application) => ({
        id: application.id ?? "",
        property_id: application.property_id ?? "",
        status: application.status ?? "submitted",
        created_at: application.created_at ?? new Date().toISOString(),
        entry_date: application.entry_date ?? "",
        key_handover_date: application.key_handover_date ?? null,
        lease_end_date: application.lease_end_date ?? null,
        property: application.property ?? null,
      }));
      setItems(applications);

      const applicationIds = applications.map((application) => application.id);
      if (applicationIds.length === 0) {
        setDocumentSummaryByApplicationId({});
        setLoading(false);
        return;
      }

      const docsRes = await (supabase as any)
        .from("rental_documents")
        .select("application_id, status")
        .in("application_id", applicationIds);

      if (docsRes.error) {
        toast.error("Impossible de charger l'etat des documents: " + docsRes.error.message);
        setDocumentSummaryByApplicationId({});
        setLoading(false);
        return;
      }

      const nextSummary: Record<string, { pending: number; verified: number; rejected: number; total: number }> = {};
      for (const doc of (docsRes.data ?? []) as ApplicationDocumentRow[]) {
        if (!doc.application_id) continue;
        if (!nextSummary[doc.application_id]) {
          nextSummary[doc.application_id] = { pending: 0, verified: 0, rejected: 0, total: 0 };
        }

        nextSummary[doc.application_id].total += 1;
        nextSummary[doc.application_id][doc.status] += 1;
      }

      setDocumentSummaryByApplicationId(nextSummary);
      setLoading(false);
    };

    void load();
  }, [user?.id]);

  if (loading) {
    return (
      <section className="space-y-6 bg-background p-4 text-foreground md:p-8">
        <div className="h-24 animate-pulse rounded-3xl bg-muted" />
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="h-60 animate-pulse rounded-3xl bg-muted" />
          <div className="h-60 animate-pulse rounded-3xl bg-muted" />
        </div>
      </section>
    );
  }

  return (
    <section className="space-y-6 bg-background p-4 text-foreground md:p-8">
      <Card className="rounded-3xl border border-sky-200/50 bg-[radial-gradient(125%_125%_at_10%_10%,#dbeafe_0%,#f8fafc_45%,#f8fafc_100%)] p-6 shadow-sm dark:border-sky-500/20 dark:bg-[radial-gradient(125%_125%_at_10%_10%,#10203a_0%,#0b1422_52%,#08101b_100%)]">
        <p className="text-xs font-semibold uppercase tracking-[0.22em] text-sky-700">Espace Locataire</p>
        <h1 className="mt-2 text-3xl font-semibold text-slate-900 dark:text-slate-100">Mes Candidatures</h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">Suivez le statut de vos demandes et retournez rapidement sur le bien concerne.</p>
      </Card>

      {items.length === 0 ? (
        <Card className="rounded-3xl border border-dashed border-border bg-card p-10 text-center text-muted-foreground">
          Aucune candidature envoyee pour le moment.
        </Card>
      ) : (
        <div className="grid items-start gap-5 lg:grid-cols-2">
          {items.map((item) => {
            const appStatus = statusUi(item.status);
            const dossierBadge = dossierUi(documentSummaryByApplicationId[item.id]);
            const propertyName = item.property?.title || item.property?.formatted_address || item.property?.address || "Bien sans titre";
            const location = item.property?.city || item.property?.formatted_address || item.property?.address || "Adresse non renseignee";
            const image = item.property?.images?.[0];

            return (
              <Card key={item.id} className={`overflow-hidden rounded-3xl border bg-card p-4 text-card-foreground shadow-sm ${
                item.status === "fully_accepted" || item.status === "lease_signed"
                  ? item.status === "lease_signed"
                    ? "border-teal-200 ring-2 ring-teal-300"
                    : "border-amber-200 ring-2 ring-amber-300"
                    : "border-border"
              }`}>
                {/* Congrats banner */}
                {(item.status === "fully_accepted" || item.status === "lease_signed") && (
                  <div className={`mb-3 flex items-start gap-2 rounded-2xl px-3 py-2.5 ${item.status === "lease_signed" ? "bg-teal-50" : "bg-amber-50"}`}>
                    <CheckCircle2 className={`mt-0.5 h-4 w-4 shrink-0 ${item.status === "lease_signed" ? "text-teal-700" : "text-amber-700"}`} />
                    <div>
                      <p className={`text-sm font-semibold ${item.status === "lease_signed" ? "text-teal-900" : "text-amber-900"}`}>
                        {item.status === "lease_signed" ? "Felicitations — Bail signe !" : "Le proprietaire a valide votre dossier. Il reste le bail a signer."}
                      </p>
                      {item.key_handover_date ? (
                        <p className={`mt-0.5 flex items-center gap-1 text-xs ${item.status === "lease_signed" ? "text-teal-800" : "text-amber-800"}`}>
                          <KeyRound className="h-3.5 w-3.5" />
                          Remise des cles le <strong>{new Date(item.key_handover_date).toLocaleDateString("fr-FR")}</strong>
                          {item.lease_end_date ? (
                            <> — fin de bail le <strong>{new Date(item.lease_end_date).toLocaleDateString("fr-FR")}</strong></>
                          ) : null}
                        </p>
                      ) : null}
                    </div>
                  </div>
                )}
                <div className="grid gap-4 sm:grid-cols-[130px_minmax(0,1fr)]">
                  <div className="h-28 overflow-hidden rounded-2xl bg-muted">
                    {image ? (
                      <img src={image} alt={propertyName} className="h-full w-full object-cover" />
                    ) : (
                      <div className="flex h-full items-center justify-center text-slate-400">
                        <FileText className="h-6 w-6" />
                      </div>
                    )}
                  </div>

                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate text-base font-semibold text-foreground">{propertyName}</p>
                      <Badge className={`rounded-full ${appStatus.className}`}>{appStatus.label}</Badge>
                    </div>

                    <p className="mt-1 flex items-center gap-1.5 text-sm text-slate-600">
                      <MapPin className="h-3.5 w-3.5" />
                      {location}
                    </p>

                    <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span className="inline-flex items-center gap-1">
                        <CalendarDays className="h-3.5 w-3.5" />
                        Envoyee le {new Date(item.created_at).toLocaleDateString("fr-FR")}
                      </span>
                      <Badge className={`rounded-full ${dossierBadge.className}`}>{dossierBadge.label}</Badge>
                      {documentSummaryByApplicationId[item.id]?.rejected ? (
                        <span className="inline-flex items-center gap-1 text-rose-600">
                          <AlertCircle className="h-3.5 w-3.5" />
                          Action demandee
                        </span>
                      ) : null}
                    </div>

                    <div className="mt-4 flex flex-wrap gap-2">
                      <Button
                        type="button"
                        variant={item.status === "fully_accepted" ? "default" : "outline"}
                        className="rounded-xl"
                        onClick={() => navigate(`/tenant/applications/${item.id}`)}
                      >
                        {item.status === "fully_accepted" ? "Signer le bail" : "Voir le detail"}
                      </Button>
                      <Button
                        type="button"
                        className="rounded-xl bg-primary text-primary-foreground hover:bg-primary/90"
                        onClick={() => navigate(`/properties/${item.property_id}`)}
                      >
                        Voir le bien
                      </Button>
                    </div>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </section>
  );
}
