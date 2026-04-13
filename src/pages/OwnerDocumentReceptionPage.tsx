import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/useAuth";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CalendarDays, CheckCircle2, ExternalLink, FileText, XCircle } from "lucide-react";
import { toast } from "sonner";
import { getUnseenOwnerApplicationIds, markOwnerApplicationSeen, markOwnerApplicationsListViewed } from "@/lib/ownerApplicationNotifications";

type RentalDocumentRow = {
  id: string;
  tenant_user_id: string;
  property_id: string | null;
  application_id: string | null;
  doc_type: "identity" | "payslip" | "tax_notice" | "lease";
  status: "pending" | "verified" | "rejected";
  rejection_reason: string | null;
  file_path: string | null;
  reviewed_at: string | null;
  created_at: string;
};

type PropertyRow = {
  id: string;
  title: string | null;
  address: string | null;
};

type ProfileLite = {
  id: string;
  full_name: string | null;
  email?: string | null;
};

type ApplicationLite = {
  id: string;
  tenant_id: string;
  property_id: string;
  owner_id: string;
  status: "submitted" | "under_review" | "lease_signed" | "rejected" | string;
  entry_date: string | null;
  notes: string | null;
  created_at: string;
};

type OwnerApplication = {
  id: string;
  tenant_id: string;
  property_id: string;
  status: "submitted" | "under_review" | "lease_signed" | "rejected" | string;
  created_at: string;
  entry_date: string | null;
};

const DOC_LABELS: Record<"identity" | "payslip" | "tax_notice" | "lease", string> = {
  identity: "Pièce d'identité",
  payslip: "Fiche de paie",
  tax_notice: "Avis d'imposition",
  lease: "Bail généré",
};

const DOC_STATUS_BADGE: Record<RentalDocumentRow["status"], string> = {
  pending: "bg-amber-100 text-amber-700",
  verified: "bg-emerald-100 text-emerald-700",
  rejected: "bg-rose-100 text-rose-700",
};

const DOC_STATUS_LABEL: Record<RentalDocumentRow["status"], string> = {
  pending: "En attente",
  verified: "Valide",
  rejected: "Refuse",
};

function docCardTone(status: RentalDocumentRow["status"]) {
  if (status === "verified") return "border-emerald-200 bg-emerald-50";
  if (status === "rejected") return "border-rose-200 bg-rose-50";
  return "border-amber-200 bg-amber-50";
}

export default function OwnerDocumentReceptionPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [docs, setDocs] = useState<RentalDocumentRow[]>([]);
  const [applications, setApplications] = useState<OwnerApplication[]>([]);
  const [properties, setProperties] = useState<Record<string, PropertyRow>>({});
  const [profiles, setProfiles] = useState<Record<string, ProfileLite>>({});
  const [applicationById, setApplicationById] = useState<Record<string, OwnerApplication>>({});
  const [loading, setLoading] = useState(true);
  const [docsTableUnavailable, setDocsTableUnavailable] = useState(false);
  const [applicationsTableUnavailable, setApplicationsTableUnavailable] = useState(false);
  const [rejectReasonById, setRejectReasonById] = useState<Record<string, string>>({});
  const [openingDocId, setOpeningDocId] = useState<string | null>(null);

  useEffect(() => {
    markOwnerApplicationsListViewed();
  }, []);

  const loadData = useCallback(async () => {
    if (!user?.id) {
      setLoading(false);
      return;
    }

    setLoading(true);

    const propertyRes = await supabase
      .from("properties")
      .select("id, title, address")
      .eq("owner_id", user.id);

    if (propertyRes.error) {
      toast.error("Impossible de charger vos biens: " + propertyRes.error.message);
      setLoading(false);
      return;
    }

    const propertyList = (propertyRes.data ?? []) as PropertyRow[];
    const propertyMap = Object.fromEntries(propertyList.map((p) => [p.id, p]));
    setProperties(propertyMap);

    if (propertyList.length === 0) {
      setDocs([]);
      setProfiles({});
      setApplicationById({});
      setLoading(false);
      return;
    }

    const applicationsRes = await (supabase as any)
      .from("applications")
      .select("id, tenant_id, property_id, owner_id, status, entry_date, notes, created_at")
      .in("property_id", propertyList.map((p) => p.id))
      .order("created_at", { ascending: false })
      .limit(15);

    const applicationRows = applicationsRes.error && applicationsRes.error.message.includes("applications")
      ? []
      : ((applicationsRes.data ?? []) as ApplicationLite[]);

    const missingApplicationsTable =
      Boolean(applicationsRes.error) &&
      applicationsRes.error.message.toLowerCase().includes("public.applications");
    setApplicationsTableUnavailable(missingApplicationsTable);

    const normalizedApplications: OwnerApplication[] = applicationRows.map((row) => ({
        id: row.id,
        tenant_id: row.tenant_id,
        property_id: row.property_id,
        status: row.status,
        created_at: row.created_at,
        entry_date: row.entry_date,
      }));
    setApplications(normalizedApplications);

    setApplicationById(Object.fromEntries(normalizedApplications.map((application) => [application.id, application])));

    const applicationIds = normalizedApplications.map((application) => application.id);

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let docsQuery = (supabase as any)
      .from("rental_documents")
      .select("id, tenant_user_id, property_id, application_id, doc_type, status, rejection_reason, file_path, reviewed_at, created_at")
      .neq("doc_type", "lease")
      .order("created_at", { ascending: false });

    if (applicationIds.length > 0) {
      docsQuery = docsQuery.in("application_id", applicationIds);
    } else {
      setDocs([]);
      setLoading(false);
      return;
    }

    const docsRes = await docsQuery;

    if (docsRes.error) {
      const isMissingTable =
        docsRes.error.message.includes("schema cache") && docsRes.error.message.includes("rental_documents");

      if (isMissingTable) {
        setDocsTableUnavailable(true);
        setDocs([]);
        setProfiles({});
        setLoading(false);
        return;
      }

      setDocsTableUnavailable(false);
      toast.error("Impossible de charger les dossiers candidats: " + docsRes.error.message);
      setLoading(false);
      return;
    }

    setDocsTableUnavailable(false);

    const documents = (docsRes.data ?? []) as RentalDocumentRow[];
    setDocs(documents);

    const tenantIds = Array.from(
      new Set([
        ...documents.map((d) => d.tenant_user_id),
        ...normalizedApplications.map((a) => a.tenant_id),
      ]),
    );
    if (tenantIds.length > 0) {
      // Profiles can be keyed by id or user_id depending on schema version.
      const primary = await supabase
        .from("profiles")
        .select("id, full_name")
        .in("id", tenantIds);

      if (!primary.error) {
        const profileRows = (primary.data ?? []) as ProfileLite[];
        setProfiles(Object.fromEntries(profileRows.map((p) => [p.id, p])));
      }
    }

    setLoading(false);
  }, [user?.id]);

  const unseenApplicationIds = useMemo(() => new Set(getUnseenOwnerApplicationIds(applications)), [applications]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (!user?.id || docsTableUnavailable) return;

    const channel = supabase
      .channel(`owner-doc-reception-${user.id}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "rental_documents" },
        () => {
          void loadData();
        },
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [user?.id, docsTableUnavailable, loadData]);

  const grouped = useMemo(() => {
    const columns: Record<RentalDocumentRow["status"], RentalDocumentRow[]> = {
      pending: [],
      verified: [],
      rejected: [],
    };

    for (const doc of docs) {
      columns[doc.status].push(doc);
    }

    return columns;
  }, [docs]);

  const updateStatus = async (doc: RentalDocumentRow, status: "verified" | "rejected") => {
    if (!user?.id) return;
    const linkedApplication = doc.application_id ? applicationById[doc.application_id] : undefined;

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const payload: Record<string, any> = {
      status,
      reviewed_by: user.id,
      reviewed_at: new Date().toISOString(),
    };

    if (status === "rejected") {
      payload.rejection_reason = rejectReasonById[doc.id]?.trim() || "Document non conforme";
    } else {
      payload.rejection_reason = null;
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { error } = await (supabase as any).from("rental_documents").update(payload).eq("id", doc.id);

    if (error) {
      toast.error("Mise à jour impossible: " + error.message);
      return;
    }

    if (linkedApplication?.status === "submitted") {
      await (supabase as any)
        .from("applications")
        .update({ status: "under_review" })
        .eq("id", linkedApplication.id)
        .catch(() => {});
    }

    if (status === "rejected" && linkedApplication) {
      await (supabase as any)
        .from("notifications")
        .insert({
          user_id: linkedApplication.tenant_id,
          title: "Document a corriger",
          message: `${DOC_LABELS[doc.doc_type]} a ete refuse pour ${properties[linkedApplication.property_id]?.title ?? "votre candidature"}. Motif: ${payload.rejection_reason}`,
          type: "document_status",
          link: `/tenant/applications/${linkedApplication.id}`,
          is_read: false,
        })
        .catch(() => {});
    }

    toast.success(status === "verified" ? "Document validé" : "Document refusé");
    await loadData();
  };

  const openSecureDocument = async (doc: RentalDocumentRow) => {
    if (!doc.file_path) {
      toast.error("Aucun fichier associe a ce dossier.");
      return;
    }

    setOpeningDocId(doc.id);

    const { data, error } = await supabase.storage
      .from("rental-documents")
      .createSignedUrl(doc.file_path, 60, {
        download: false,
      });

    if (error || !data?.signedUrl) {
      toast.error("Impossible d'ouvrir la piece securisee: " + (error?.message ?? "lien signe indisponible"));
      setOpeningDocId(null);
      return;
    }

    window.open(data.signedUrl, "_blank", "noopener,noreferrer");
    setOpeningDocId(null);
  };

  const renderColumn = (status: RentalDocumentRow["status"], title: string, tone: string) => (
    <Card className={`rounded-3xl border p-4 shadow-sm ${tone}`}>
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-700">{title}</h2>
        <Badge className="rounded-full border border-border bg-card text-foreground">{grouped[status].length}</Badge>
      </div>

      <div className="space-y-3">
        {grouped[status].length === 0 ? (
          <p className="rounded-2xl border border-dashed border-border bg-card/80 px-3 py-4 text-center text-xs text-muted-foreground">
            Aucune pièce dans cette colonne
          </p>
        ) : (
          grouped[status].map((doc) => {
            const linkedApplication = doc.application_id ? applicationById[doc.application_id] : undefined;
            const propertyId = linkedApplication?.property_id ?? doc.property_id ?? null;
            const property = propertyId ? properties[propertyId] : undefined;
            const tenant = profiles[doc.tenant_user_id];

            return (
              <div id={`doc-${doc.id}`} key={doc.id} className={`rounded-2xl border p-3 ${docCardTone(doc.status)}`}>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold text-foreground">{DOC_LABELS[doc.doc_type]}</p>
                    <p className="mt-1 text-xs text-slate-600">
                      Candidat: {tenant?.full_name || doc.tenant_user_id.slice(0, 8)}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      Bien: {property?.title || "Bien non trouvé"}
                    </p>
                    {linkedApplication ? (
                      <p className="mt-0.5 text-xs text-slate-500">Candidature: {linkedApplication.id.slice(0, 8)}</p>
                    ) : null}
                  </div>
                  <FileText className="h-4 w-4 text-slate-500" />
                </div>

                {doc.file_path ? <p className="mt-2 text-[11px] text-slate-600">Piece disponible dans le coffre numerique securise.</p> : null}

                {doc.file_path && (
                  <Button
                    type="button"
                    variant="outline"
                    className="mt-2 h-8 rounded-xl"
                    onClick={() => void openSecureDocument(doc)}
                    disabled={openingDocId === doc.id}
                  >
                    <ExternalLink className="mr-1.5 h-3.5 w-3.5" />
                    {openingDocId === doc.id ? "Ouverture..." : "Ouvrir (lien securise)"}
                  </Button>
                )}

                {doc.status === "rejected" && doc.rejection_reason && (
                  <p className="mt-2 rounded-xl bg-rose-100 px-2 py-1 text-xs text-rose-700">Motif: {doc.rejection_reason}</p>
                )}

                {doc.status === "pending" && (
                  <div className="mt-3 space-y-2">
                    <Input
                      placeholder="Motif de refus (optionnel)"
                      value={rejectReasonById[doc.id] ?? ""}
                      onChange={(event) =>
                        setRejectReasonById((prev) => ({
                          ...prev,
                          [doc.id]: event.target.value,
                        }))
                      }
                      className="rounded-xl"
                    />
                    <div className="flex gap-2">
                      <Button type="button" onClick={() => void updateStatus(doc, "verified")} className="h-9 rounded-xl bg-emerald-600 hover:bg-emerald-700">
                        <CheckCircle2 className="mr-1.5 h-4 w-4" /> Valider
                      </Button>
                      <Button type="button" variant="outline" onClick={() => void updateStatus(doc, "rejected")} className="h-9 rounded-xl border-rose-300 text-rose-700 hover:bg-rose-50">
                        <XCircle className="mr-1.5 h-4 w-4" /> Refuser
                      </Button>
                    </div>
                  </div>
                )}

                {linkedApplication ? (
                  <Button
                    type="button"
                    variant="outline"
                    className="mt-3 h-8 rounded-xl"
                    onClick={() => navigate(`/owner/applications/${linkedApplication.id}`)}
                  >
                    Voir la candidature
                  </Button>
                ) : null}
              </div>
            );
          })
        )}
      </div>
    </Card>
  );

  const getApplicationStatusUi = (status: string) => {
    if (status === "lease_signed") return { label: "Acceptee", className: "bg-emerald-100 text-emerald-700" };
    if (status === "rejected") return { label: "Refusee", className: "bg-rose-100 text-rose-700" };
    if (status === "under_review") return { label: "En etude", className: "bg-sky-100 text-sky-700" };
    return { label: "En attente", className: "bg-amber-100 text-amber-700" };
  };

  if (loading) {
    return (
      <div className="p-4 md:p-8">
        <div className="h-44 animate-pulse rounded-3xl border border-border bg-muted/40" />
      </div>
    );
  }

  if (docsTableUnavailable) {
    return (
      <section className="space-y-6 bg-background p-4 text-foreground md:p-8">
        <Card className="rounded-3xl border border-amber-200 bg-amber-50 p-6 shadow-sm dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-100">
          <p className="text-xs font-semibold uppercase tracking-[0.24em] text-amber-700">Réception Documents</p>
          <h1 className="mt-2 text-2xl font-semibold text-slate-900 dark:text-amber-100">Module en attente de synchronisation</h1>
          <p className="mt-1 text-sm text-slate-700">
            La table rental_documents n&apos;est pas encore disponible dans cette base. Appliquez les dernières migrations Supabase
            puis rechargez la page.
          </p>
        </Card>
      </section>
    );
  }

  return (
    <section className="space-y-6 bg-background p-4 text-foreground md:p-8">
      <Card className="rounded-3xl border border-border bg-card p-6 text-card-foreground shadow-sm">
        <p className="text-xs font-semibold uppercase tracking-[0.24em] text-indigo-600">Candidatures & Réception Documents</p>
        <h1 className="mt-2 text-2xl font-semibold text-foreground">Gestion des candidatures locataires</h1>
        <p className="mt-1 text-sm text-slate-600">Depuis un seul espace: candidature, statut, validation des pièces et accès au bien.</p>
      </Card>

      {applicationsTableUnavailable ? (
        <Card className="rounded-3xl border border-amber-200 bg-amber-50 p-5 text-amber-900 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-100">
          <p className="text-sm font-semibold">La table public.applications n&apos;est pas presente dans le schema actif.</p>
          <p className="mt-1 text-sm">Applique la migration de reparation puis recharge la page.</p>
        </Card>
      ) : (
        <Card className="rounded-3xl border border-border bg-card p-5 text-card-foreground shadow-sm">
          <div className="mb-3 flex items-center justify-between gap-3">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-700">Candidatures recues</h2>
            <div className="flex items-center gap-2">
              <Badge className="rounded-full bg-muted text-muted-foreground">{applications.length}</Badge>
              <span className="text-xs text-slate-500">15 max affichees</span>
            </div>
          </div>

          <div className="space-y-3">
            {applications.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-border bg-muted/35 px-3 py-4 text-center text-xs text-muted-foreground">
                Aucune candidature recue pour le moment.
              </p>
            ) : (
              applications.map((application) => {
                const statusUi = getApplicationStatusUi(application.status);
                const tenant = profiles[application.tenant_id];
                const property = properties[application.property_id];
                const isNewApplication = unseenApplicationIds.has(application.id);

                return (
                  <div key={application.id} className={`rounded-2xl border p-4 transition ${isNewApplication ? "border-red-200 bg-red-50/70 shadow-[0_0_0_1px_rgba(239,68,68,0.12)] dark:border-red-500/30 dark:bg-red-500/10" : "border-border bg-muted/35"}`}>
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-foreground">{tenant?.full_name || application.tenant_id.slice(0, 8)}</p>
                        <p className="mt-0.5 text-xs text-slate-600">Bien: {property?.title || "Bien non trouve"}</p>
                        <p className="mt-0.5 inline-flex items-center gap-1 text-xs text-slate-500">
                          <CalendarDays className="h-3.5 w-3.5" />
                          Demande du {new Date(application.created_at).toLocaleDateString("fr-FR")}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        {isNewApplication ? <span className="inline-flex h-2.5 w-2.5 rounded-full bg-red-500 shadow-[0_0_0_4px_rgba(239,68,68,0.14)]" /> : null}
                        <Badge className={`rounded-full ${statusUi.className}`}>{statusUi.label}</Badge>
                      </div>
                    </div>

                    <div className="mt-3 flex flex-wrap gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        className={`h-9 rounded-xl ${isNewApplication ? "border-red-200 bg-white text-red-700 hover:bg-red-50 dark:border-red-500/30 dark:bg-transparent dark:text-red-200 dark:hover:bg-red-500/10" : ""}`}
                        onClick={() => {
                          markOwnerApplicationSeen(application.id);
                          navigate(`/owner/applications/${application.id}`);
                        }}
                      >
                        Detail candidature
                      </Button>

                      <Button
                        type="button"
                        variant="outline"
                        className="h-9 rounded-xl"
                        onClick={() => navigate(`/properties/${application.property_id}`)}
                      >
                        Voir le bien
                      </Button>

                      <Button
                        type="button"
                        variant="outline"
                        className="h-9 rounded-xl"
                        onClick={() => navigate(`/u/${application.tenant_id}`)}
                      >
                        Voir le profil
                      </Button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </Card>
      )}

    </section>
  );
}
