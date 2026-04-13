import { useCallback, useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { AlertCircle, CalendarDays, ExternalLink, FileText, Upload } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/useAuth";
import { useRole } from "@/lib/useRole";
import { useOwnerProgram } from "@/hooks/useOwnerProgram";
import { getEffectiveAppRole } from "@/lib/accessRoles";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { useTenantActiveBooking } from "@/hooks/useTenantActiveBooking";

type ApplicationDetail = {
  id: string;
  tenant_id: string;
  owner_id: string;
  property_id: string;
  status: "submitted" | "under_review" | "accepted" | "fully_accepted" | "lease_signed" | "rejected" | string;
  created_at: string;
  entry_date: string | null;
  key_handover_date: string | null;
  lease_start_date: string | null;
  lease_end_date: string | null;
  notes: string | null;
};

type PropertyLite = {
  id: string;
  title: string | null;
  address: string | null;
  city: string | null;
};

type RentalDocumentRow = {
  id: string;
  application_id: string | null;
  tenant_user_id: string;
  doc_type: "identity" | "payslip" | "tax_notice" | "lease";
  status: "pending" | "verified" | "rejected";
  rejection_reason: string | null;
  file_path: string | null;
  owner_signed_at: string | null;
  tenant_signed_at: string | null;
  created_at: string;
};

const DOC_LABELS: Record<RentalDocumentRow["doc_type"], string> = {
  identity: "Piece d'identite",
  payslip: "Justificatif de revenus",
  tax_notice: "Quittance ou justificatif",
  lease: "Bail",
};

const DOC_STATUS_BADGE: Record<RentalDocumentRow["status"], string> = {
  pending: "bg-amber-100 text-amber-700",
  verified: "bg-emerald-100 text-emerald-700",
  rejected: "bg-rose-100 text-rose-700",
};

const DOC_STATUS_LABEL: Record<RentalDocumentRow["status"], string> = {
  pending: "En attente",
  verified: "Valide",
  rejected: "A remplacer",
};

function statusUi(status: ApplicationDetail["status"]) {
  if (status === "lease_signed") return { label: "Bail signe", className: "bg-emerald-100 text-emerald-700" };
  if (status === "fully_accepted") return { label: "Bail a signer", className: "bg-amber-100 text-amber-700" };
  if (status === "accepted") return { label: "Candidature acceptee", className: "bg-sky-100 text-sky-700" };
  if (status === "rejected") return { label: "Candidature refusee", className: "bg-rose-100 text-rose-700" };
  if (status === "under_review") return { label: "En etude", className: "bg-sky-100 text-sky-700" };
  return { label: "En attente", className: "bg-amber-100 text-amber-700" };
}

function sanitizeFileName(fileName: string) {
  const normalized = fileName
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

  const safe = normalized
    .replace(/\s+/g, "-")
    .replace(/[^a-z0-9._-]/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "");

  return safe || `document-${Date.now()}.pdf`;
}

function getUploadErrorMessage(message?: string) {
  const normalized = (message ?? "").toLowerCase();
  if (normalized.includes("bucket") && normalized.includes("not found")) {
    return "Le coffre de documents n'est pas encore configure cote Supabase.";
  }
  if (normalized.includes("row-level security") || normalized.includes("permission denied")) {
    return "Supabase refuse l'upload du fichier. Les regles Storage du bucket sont incompletes.";
  }
  return message ?? "Erreur d'upload inconnue.";
}

export default function TenantApplicationDetailPage() {
  const { applicationId } = useParams<{ applicationId: string }>();
  const { user, profile } = useAuth();
  const { selectedRole, canSwitchRole } = useRole();
  const { ownerProgramEnabled } = useOwnerProgram();
  const navigate = useNavigate();
  const tenantBooking = useTenantActiveBooking(user?.id);
  const [loading, setLoading] = useState(true);
  const [application, setApplication] = useState<ApplicationDetail | null>(null);
  const [property, setProperty] = useState<PropertyLite | null>(null);
  const [documents, setDocuments] = useState<RentalDocumentRow[]>([]);
  const [openingDocId, setOpeningDocId] = useState<string | null>(null);
  const [uploadingDocId, setUploadingDocId] = useState<string | null>(null);
  const [signingLease, setSigningLease] = useState(false);

  const activeRole = getEffectiveAppRole({ profile, user, selectedRole, canSwitchRole, ownerProgramEnabled });

  const loadData = useCallback(async () => {
    if (activeRole === "proprietaire" && applicationId) {
      navigate(`/owner/applications/${applicationId}`, { replace: true });
      return;
    }

    if (!applicationId || !user?.id) {
      setLoading(false);
      return;
    }

    setLoading(true);

    const { data: appData, error: appError } = await (supabase as any)
      .from("applications")
      .select("id, tenant_id, owner_id, property_id, status, created_at, entry_date, key_handover_date, lease_start_date, lease_end_date, notes")
      .eq("id", applicationId)
      .maybeSingle();

    if (appError || !appData) {
      toast.error("Candidature introuvable: " + (appError?.message ?? "id invalide"));
      setLoading(false);
      return;
    }

    if (appData.tenant_id !== user.id) {
      toast.error("Acces non autorise a cette candidature.");
      navigate("/tenant/applications", { replace: true });
      setLoading(false);
      return;
    }

    const nextApplication = appData as ApplicationDetail;
    setApplication(nextApplication);

    const [propertyRes, docsRes] = await Promise.all([
      supabase
        .from("properties")
        .select("id, title, address, city")
        .eq("id", nextApplication.property_id)
        .maybeSingle(),
      (supabase as any)
        .from("rental_documents")
        .select("id, application_id, tenant_user_id, doc_type, status, rejection_reason, file_path, owner_signed_at, tenant_signed_at, created_at")
        .eq("application_id", nextApplication.id)
        .order("created_at", { ascending: false }),
    ]);

    if (propertyRes.error) {
      toast.error("Impossible de charger le bien: " + propertyRes.error.message);
    }

    if (docsRes.error) {
      toast.error("Impossible de charger les documents: " + docsRes.error.message);
    }

    setProperty((propertyRes.data as PropertyLite | null) ?? null);
    setDocuments((docsRes.data ?? []) as RentalDocumentRow[]);
    setLoading(false);
  }, [activeRole, applicationId, navigate, user?.id]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const openSecureDocument = async (doc: RentalDocumentRow) => {
    if (!doc.file_path) {
      toast.error("Aucun fichier associe a ce document.");
      return;
    }

    if (doc.file_path.startsWith("generated://lease/")) {
      toast.info("Le bail est genere par la plateforme. Vous pouvez le signer directement depuis cette page.");
      return;
    }

    setOpeningDocId(doc.id);

    const { data, error } = await supabase.storage
      .from("rental-documents")
      .createSignedUrl(doc.file_path, 60, { download: false });

    if (error || !data?.signedUrl) {
      toast.error("Impossible d'ouvrir la piece securisee: " + (error?.message ?? "lien signe indisponible"));
      setOpeningDocId(null);
      return;
    }

    window.open(data.signedUrl, "_blank", "noopener,noreferrer");
    setOpeningDocId(null);
  };

  const replaceDocument = async (doc: RentalDocumentRow, file: File | null) => {
    if (!application || !user?.id || !file) return;

    const allowedMimeTypes = ["application/pdf", "image/png", "image/jpeg"];
    const lowerName = file.name.toLowerCase();
    const allowedExtension = [".pdf", ".png", ".jpg", ".jpeg"].some((ext) => lowerName.endsWith(ext));

    if (!allowedExtension || (file.type && !allowedMimeTypes.includes(file.type))) {
      toast.error("Format non supporte. Utilisez PDF, PNG, JPG ou JPEG.");
      return;
    }

    if (file.size > 10 * 1024 * 1024) {
      toast.error("Le fichier depasse la limite de 10 Mo.");
      return;
    }

    setUploadingDocId(doc.id);

    const safeFileName = sanitizeFileName(file.name);
    const path = `users/${user.id}/applications/${application.id}/${doc.doc_type}/${Date.now()}-${safeFileName}`;

    const { error: uploadError } = await supabase.storage.from("rental-documents").upload(path, file, {
      upsert: true,
      contentType: file.type || undefined,
    });

    if (uploadError) {
      toast.error("Upload impossible: " + getUploadErrorMessage(uploadError.message));
      setUploadingDocId(null);
      return;
    }

    const { error } = await (supabase as any).rpc("replace_application_rental_document", {
      p_document_id: doc.id,
      p_file_path: path,
    });

    if (error) {
      await supabase.storage.from("rental-documents").remove([path]);
      toast.error("Impossible de remplacer le document: " + error.message);
      setUploadingDocId(null);
      return;
    }

    await (supabase as any)
      .from("notifications")
      .insert({
        user_id: application.owner_id,
        title: "Document recadre par le locataire",
        message: `${DOC_LABELS[doc.doc_type]} a ete remplace pour ${property?.title ?? "la candidature"}.`,
        type: "document_status",
        link: `/owner/applications/${application.id}`,
        is_read: false,
      })
      .catch(() => {});

    toast.success("Document remplace pour cette candidature.");
    setUploadingDocId(null);
    await loadData();
  };

  const signLease = async () => {
    if (!application || application.status !== "fully_accepted") {
      return;
    }

    setSigningLease(true);
    const { error } = await (supabase as any).rpc("tenant_sign_application_lease", {
      p_application_id: application.id,
    });

    if (error) {
      toast.error("Impossible de signer le bail: " + error.message);
      setSigningLease(false);
      return;
    }

    toast.success("Bail signe. Reglez maintenant la caution pour activer le logement.");
    setSigningLease(false);
    await loadData();
  };

  if (loading) {
    return (
      <section className="space-y-6 p-4 md:p-8">
        <div className="h-48 animate-pulse rounded-3xl border border-border bg-muted/40" />
      </section>
    );
  }

  if (!application) {
    return (
      <section className="space-y-6 p-4 md:p-8">
        <Card className="rounded-3xl border border-rose-200 bg-rose-50 p-6">
          <h1 className="text-xl font-semibold text-slate-900">Candidature introuvable</h1>
          <p className="mt-2 text-sm text-slate-700">Cette candidature n'est plus disponible ou vous n'avez pas les droits requis.</p>
          <Button type="button" className="mt-4" onClick={() => navigate("/tenant/applications")}>
            Retour aux candidatures
          </Button>
        </Card>
      </section>
    );
  }

  const currentStatus = statusUi(application.status);
  const leaseDocument = documents.find((doc) => doc.doc_type === "lease") ?? null;
  const applicationDocuments = documents.filter((doc) => doc.doc_type !== "lease");

  return (
    <section className="space-y-6 p-4 md:p-8">
      <Card className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.24em] text-sky-600">Mes candidatures</p>
            <h1 className="mt-2 text-2xl font-semibold text-slate-900">Detail de ma candidature</h1>
            <p className="mt-1 inline-flex items-center gap-1 text-sm text-slate-600">
              <CalendarDays className="h-4 w-4" />
              Envoyee le {new Date(application.created_at).toLocaleDateString("fr-FR")}
            </p>
          </div>
          <Badge className={`rounded-full ${currentStatus.className}`}>{currentStatus.label}</Badge>
        </div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-700">Bien concerne</p>
          <h2 className="mt-2 text-lg font-semibold text-slate-900">{property?.title || "Bien non trouve"}</h2>
          <p className="mt-1 text-sm text-slate-600">{property?.city || property?.address || "Adresse indisponible"}</p>
          <p className="mt-3 text-xs text-slate-500">Entree souhaitee: {application.entry_date || "Non renseignee"}</p>
          {application.key_handover_date ? (
            <p className="mt-1 text-xs text-slate-500">Remise des cles prevue: {new Date(application.key_handover_date).toLocaleDateString("fr-FR")}</p>
          ) : null}
          {application.lease_end_date ? (
            <p className="mt-1 text-xs text-slate-500">Fin de bail: {new Date(application.lease_end_date).toLocaleDateString("fr-FR")}</p>
          ) : null}
          <Button type="button" variant="outline" className="mt-3 rounded-xl" onClick={() => navigate(`/properties/${application.property_id}`)}>
            Voir le bien
          </Button>
        </Card>

        <Card className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-700">Regle de remplacement</p>
          <div className="mt-3 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700">
            Les documents ci-dessous appartiennent uniquement a cette candidature. Si le proprietaire refuse une piece, vous la remplacez ici sans modifier votre coffre-fort numerique.
          </div>
          {application.notes?.trim() ? (
            <p className="mt-3 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700">{application.notes}</p>
          ) : null}
        </Card>
      </div>

      {leaseDocument ? (
        <Card className={`rounded-3xl border p-5 shadow-sm ${application.status === "lease_signed" ? "border-emerald-200 bg-emerald-50/60" : "border-amber-200 bg-amber-50/70"}`}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-700">Bail locatif</p>
              <h2 className="mt-2 text-lg font-semibold text-slate-900">Document de bail a signer</h2>
              <p className="mt-1 text-sm text-slate-600">
                {application.status === "lease_signed"
                  ? "Votre bail est signe. Le logement et les services associes restent actifs jusqu'a la fin du bail."
                  : "Le proprietaire a valide votre candidature. Signez ce bail pour activer votre logement et vos acces maintenance."}
              </p>
              {leaseDocument.owner_signed_at ? (
                <p className="mt-2 text-xs text-slate-500">
                  Proprietaire signe le {new Date(leaseDocument.owner_signed_at).toLocaleDateString("fr-FR")}
                  {leaseDocument.tenant_signed_at ? `, locataire signe le ${new Date(leaseDocument.tenant_signed_at).toLocaleDateString("fr-FR")}` : ", en attente de votre signature"}.
                </p>
              ) : (
                <p className="mt-2 text-xs text-slate-500">Le bail est en cours de preparation par le proprietaire.</p>
              )}
            </div>
            <Badge className={`rounded-full ${DOC_STATUS_BADGE[leaseDocument.status]}`}>{application.status === "lease_signed" ? "Signe" : "Pret a signer"}</Badge>
          </div>

          <div className="mt-4 flex flex-wrap gap-2">
            <Button type="button" variant="outline" className="rounded-xl" onClick={() => void openSecureDocument(leaseDocument)}>
              <ExternalLink className="mr-1.5 h-3.5 w-3.5" />
              Consulter le bail
            </Button>
            {application.status === "fully_accepted" ? (
              <Button type="button" className="rounded-xl bg-slate-900 text-white hover:bg-slate-800" onClick={() => void signLease()} disabled={signingLease}>
                <FileText className="mr-1.5 h-3.5 w-3.5" />
                {signingLease ? "Signature..." : "Signer le bail"}
              </Button>
            ) : null}
            {application.status === "lease_signed" && tenantBooking.hasPendingDepositPayment ? (
              <Button type="button" variant="outline" className="rounded-xl" onClick={() => navigate("/dashboard")}>
                Payer la caution
              </Button>
            ) : null}
          </div>
        </Card>
      ) : null}

      <Card className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-700">Documents de la candidature</h2>
          <Badge className="rounded-full bg-slate-100 text-slate-700">{applicationDocuments.length}</Badge>
        </div>

        <div className="space-y-3">
          {applicationDocuments.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 px-3 py-4 text-center text-xs text-slate-500">
              Aucun document charge pour cette candidature.
            </p>
          ) : (
            applicationDocuments.map((doc) => {
              const inputId = `replace-${doc.id}`;

              return (
                <div key={doc.id} className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="text-sm font-semibold text-slate-900">{DOC_LABELS[doc.doc_type]}</p>
                      <p className="mt-1 text-xs text-slate-500">Derniere mise a jour le {new Date(doc.created_at).toLocaleDateString("fr-FR")}</p>
                    </div>
                    <Badge className={`rounded-full ${DOC_STATUS_BADGE[doc.status]}`}>{DOC_STATUS_LABEL[doc.status]}</Badge>
                  </div>

                  {doc.rejection_reason ? (
                    <div className="mt-3 rounded-2xl bg-rose-50 px-3 py-2 text-sm text-rose-700">
                      <div className="inline-flex items-center gap-2 font-medium">
                        <AlertCircle className="h-4 w-4" />
                        Motif du refus
                      </div>
                      <p className="mt-1 text-xs">{doc.rejection_reason}</p>
                    </div>
                  ) : null}

                  <div className="mt-3 flex flex-wrap gap-2">
                    {doc.file_path ? (
                      <Button
                        type="button"
                        variant="outline"
                        className="rounded-xl"
                        onClick={() => void openSecureDocument(doc)}
                        disabled={openingDocId === doc.id}
                      >
                        <ExternalLink className="mr-1.5 h-3.5 w-3.5" />
                        {openingDocId === doc.id ? "Ouverture..." : "Ouvrir le document"}
                      </Button>
                    ) : (
                      <span className="inline-flex items-center gap-2 rounded-xl border border-dashed border-slate-300 px-3 py-2 text-xs text-slate-500">
                        <FileText className="h-3.5 w-3.5" />
                        Aucun fichier associe
                      </span>
                    )}

                    {doc.status === "rejected" ? (
                      <>
                        <label htmlFor={inputId}>
                          <Button type="button" className="rounded-xl bg-slate-900 text-white hover:bg-slate-800" asChild>
                            <span>
                              <Upload className="mr-1.5 h-3.5 w-3.5" />
                              {uploadingDocId === doc.id ? "Envoi..." : "Remplacer ce document"}
                            </span>
                          </Button>
                        </label>
                        <input
                          id={inputId}
                          type="file"
                          className="hidden"
                          accept=".pdf,.png,.jpg,.jpeg"
                          onChange={(event) => {
                            const file = event.target.files?.[0] ?? null;
                            void replaceDocument(doc, file);
                            event.currentTarget.value = "";
                          }}
                        />
                      </>
                    ) : null}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </Card>

      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" className="rounded-xl" onClick={() => navigate("/tenant/applications")}>
          Retour aux candidatures
        </Button>
        <Button type="button" variant="outline" className="rounded-xl" onClick={() => navigate("/tenant/dossier")}>
          Ouvrir mon coffre-fort
        </Button>
      </div>
    </section>
  );
}