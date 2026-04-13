import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/useAuth";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { CreditCard, ExternalLink, FileText, Receipt, Trash2, Upload, Wallet } from "lucide-react";
import { toast } from "sonner";
import { payTransaction } from "@/lib/payTransaction";

const PERMANENT_DOC_SPECS = [
  { key: "identite", label: "Pièce d'identité", legacyDocType: "identity" },
  { key: "revenus", label: "Justificatif de revenus", legacyDocType: "payslip" },
  { key: "quittance", label: "Quittance ou justificatif", legacyDocType: "tax_notice" },
] as const;

type PermanentDocKey = (typeof PERMANENT_DOC_SPECS)[number]["key"];
type LegacyDocType = (typeof PERMANENT_DOC_SPECS)[number]["legacyDocType"];

type RentalDocumentRow = {
  id: string;
  tenant_user_id: string;
  property_id: string | null;
  application_id?: string | null;
  doc_type: string;
  document_type: string | null;
  file_path: string | null;
  status: "pending" | "verified" | "rejected";
  rejection_reason: string | null;
  reviewed_at: string | null;
  created_at: string;
};

type TransactionRow = {
  id: string;
  booking_id: string;
  type: "loyer" | "acompte" | "caution";
  amount: number;
  status: "pending" | "paid";
  due_date: string;
  created_at: string;
};

type InvoiceRow = {
  id: string;
  amount: number;
  status: "awaiting_payment" | "unpaid" | "paid";
  due_date: string | null;
  property_id: string | null;
  pdf_url: string | null;
  final_pdf_url: string | null;
  quote_pdf_url: string | null;
  created_at: string;
};

type MaintenanceQuoteRow = {
  id: string;
  title: string;
  property_id: string;
  responsibility: "owner" | "tenant" | null;
  status: string;
  quote_amount: number | null;
  quote_pdf_url: string | null;
  created_at: string;
};

type PropertyLite = {
  id: string;
  title: string | null;
  address: string | null;
};

function isSchemaCompatError(message?: string) {
  const normalized = (message ?? "").toLowerCase();
  return normalized.includes("relation") || normalized.includes("schema cache") || normalized.includes("42p01");
}

function isPolicyOrRlsError(message?: string) {
  const normalized = (message ?? "").toLowerCase();
  return normalized.includes("row-level security") || normalized.includes("permission denied") || normalized.includes("42501");
}

function isLegacyPropertiesPolicyError(error: { message?: string; hint?: string; code?: string } | null | undefined) {
  const message = (error?.message ?? "").toLowerCase();
  const hint = (error?.hint ?? "").toLowerCase();
  const code = (error?.code ?? "").toUpperCase();

  return code === "42703" && message.includes("p.user_id") && hint.includes("p.owner_id");
}

function getUploadErrorMessage(message?: string) {
  const normalized = (message ?? "").toLowerCase();
  if (normalized.includes("bucket") && normalized.includes("not found")) {
    return "Le coffre de documents n'est pas encore configuré côté Supabase.";
  }
  if (normalized.includes("row-level security") || normalized.includes("permission denied")) {
    return "Supabase refuse l'upload du fichier. Les règles Storage du bucket sont incomplètes.";
  }
  if (normalized.includes("invalid key") || normalized.includes("invalid object") || normalized.includes("status code 400")) {
    return "Nom de fichier non supporté par le coffre. Renommez le fichier (lettres/chiffres uniquement) puis réessayez.";
  }
  return message ?? "Erreur d'upload inconnue.";
}

function formatDbError(error: { message?: string; code?: string; details?: string; hint?: string } | null | undefined) {
  if (!error) return "Erreur inconnue.";
  const parts = [
    error.message,
    error.code ? `(code ${error.code})` : "",
    error.hint ? `hint: ${error.hint}` : "",
    error.details ? `details: ${error.details}` : "",
  ].filter(Boolean);

  return parts.join(" | ") || "Erreur inconnue.";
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

function normalizePermanentDocKey(doc: RentalDocumentRow): PermanentDocKey | null {
  const documentType = (doc.document_type ?? "").toLowerCase();
  const legacyType = (doc.doc_type ?? "").toLowerCase();

  if (documentType === "identite" || legacyType === "identity") return "identite";
  if (documentType === "revenus" || legacyType === "payslip") return "revenus";
  if (documentType === "quittance" || legacyType === "tax_notice") return "quittance";

  return null;
}

function txTone(status: TransactionRow["status"], dueDate: string) {
  if (status === "paid") return "bg-emerald-100 text-emerald-700";
  return new Date(dueDate) < new Date() ? "bg-rose-100 text-rose-700" : "bg-amber-100 text-amber-700";
}

function invoiceTone(status: InvoiceRow["status"]) {
  if (status === "paid") return "bg-emerald-100 text-emerald-700";
  if (status === "awaiting_payment") return "bg-amber-100 text-amber-700";
  return "bg-rose-100 text-rose-700";
}

export default function TenantDossierPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { user, loading } = useAuth();
  const [docs, setDocs] = useState<RentalDocumentRow[]>([]);
  const [transactions, setTransactions] = useState<TransactionRow[]>([]);
  const [invoices, setInvoices] = useState<InvoiceRow[]>([]);
  const [maintenanceQuotes, setMaintenanceQuotes] = useState<MaintenanceQuoteRow[]>([]);
  const [propertiesById, setPropertiesById] = useState<Record<string, PropertyLite>>({});
  const [pageLoading, setPageLoading] = useState(true);
  const [uploadingDocKey, setUploadingDocKey] = useState<PermanentDocKey | null>(null);
  const [deletingDocId, setDeletingDocId] = useState<string | null>(null);
  const [openingDocId, setOpeningDocId] = useState<string | null>(null);
  const [paymentsUnavailable, setPaymentsUnavailable] = useState(false);

  const latestByType = useMemo(() => {
    const map = new Map<PermanentDocKey, RentalDocumentRow>();

    for (const spec of PERMANENT_DOC_SPECS) {
      const row = docs
        .filter((doc) => normalizePermanentDocKey(doc) === spec.key)
        .sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at))[0];

      if (row) {
        map.set(spec.key, row);
      }
    }

    return map;
  }, [docs]);

  const uploadedPermanentCount = PERMANENT_DOC_SPECS.filter((spec) => Boolean(latestByType.get(spec.key)?.file_path)).length;
  const returnToPropertyId = searchParams.get("returnToPropertyId");
  const returnMode = searchParams.get("returnTo");
  const returnToApplication = Boolean(returnToPropertyId) && returnMode === "apply";
  const returnTarget = returnToPropertyId
    ? returnToApplication
      ? `/properties/${returnToPropertyId}/apply`
      : `/properties/${returnToPropertyId}`
    : null;

  const loadDocuments = useCallback(async () => {
    if (!user?.id) {
      setDocs([]);
      return;
    }

    const { data, error } = await (supabase as any)
      .from("rental_documents")
      .select("id, tenant_user_id, property_id, application_id, doc_type, document_type, file_path, status, rejection_reason, reviewed_at, created_at")
      .eq("tenant_user_id", user.id)
      .is("property_id", null)
      .order("created_at", { ascending: false });

    if (error) {
      const missingDocumentType = error.message?.toLowerCase().includes("document_type") && isSchemaCompatError(error.message);

      if (missingDocumentType) {
        const legacyRes = await (supabase as any)
          .from("rental_documents")
          .select("id, tenant_user_id, property_id, application_id, doc_type, file_path, status, rejection_reason, reviewed_at, created_at")
          .eq("tenant_user_id", user.id)
          .is("property_id", null)
          .order("created_at", { ascending: false });

        if (legacyRes.error) {
          if (!isSchemaCompatError(legacyRes.error.message)) {
            toast.error("Impossible de charger votre dossier: " + legacyRes.error.message);
          }
          setDocs([]);
          return;
        }

        const mapped = ((legacyRes.data ?? []) as Array<Record<string, unknown>>).map((row) => ({
          ...(row as RentalDocumentRow),
          document_type: null,
        })) as RentalDocumentRow[];

        setDocs(mapped);
        return;
      }

      if (!isSchemaCompatError(error.message)) {
        toast.error("Impossible de charger votre dossier: " + error.message);
      }
      setDocs([]);
      return;
    }

    setDocs((data ?? []) as RentalDocumentRow[]);
  }, [user?.id]);

  const loadPaymentsAndFees = useCallback(async () => {
    if (!user?.id) {
      setTransactions([]);
      setInvoices([]);
      setMaintenanceQuotes([]);
      return;
    }

    const [txRes, quoteRes] = await Promise.all([
      (supabase as any)
        .from("transactions")
        .select("id, booking_id, type, amount, status, due_date, created_at")
        .order("due_date", { ascending: true }),
      (supabase as any)
        .from("maintenance_tickets")
        .select("id, title, property_id, responsibility, status, quote_amount, quote_pdf_url, created_at")
        .eq("tenant_id", user.id)
        .order("created_at", { ascending: false }),
    ]);

    const compatFailure = [txRes.error, quoteRes.error]
      .filter(Boolean)
      .every((err) => isSchemaCompatError(err.message));

    if (compatFailure) {
      setPaymentsUnavailable(true);
      setTransactions([]);
      setInvoices([]);
      setMaintenanceQuotes([]);
      return;
    }

    setPaymentsUnavailable(false);

    if (txRes.error && !isSchemaCompatError(txRes.error.message)) {
      toast.error("Impossible de charger les transactions: " + txRes.error.message);
    }
    if (quoteRes.error && !isSchemaCompatError(quoteRes.error.message)) {
      toast.error("Impossible de charger les devis: " + quoteRes.error.message);
    }

    const nextTransactions = ((txRes.data ?? []) as TransactionRow[]).filter(Boolean);
    const nextInvoices: InvoiceRow[] = [];
    const nextQuotes = ((quoteRes.data ?? []) as MaintenanceQuoteRow[])
      .filter((quote) => quote.responsibility === "tenant" && Number(quote.quote_amount ?? 0) > 0);

    setTransactions(nextTransactions);
    setInvoices(nextInvoices);
    setMaintenanceQuotes(nextQuotes);

    const propertyIds = Array.from(new Set([
      ...nextInvoices.map((invoice) => invoice.property_id).filter(Boolean),
      ...nextQuotes.map((quote) => quote.property_id).filter(Boolean),
    ])) as string[];

    if (propertyIds.length === 0) {
      setPropertiesById({});
      return;
    }

    const propertyRes = await supabase
      .from("properties")
      .select("id, title, address")
      .in("id", propertyIds);

    if (!propertyRes.error) {
      const map = Object.fromEntries(((propertyRes.data ?? []) as PropertyLite[]).map((property) => [property.id, property]));
      setPropertiesById(map);
    }
  }, [user?.id]);

  useEffect(() => {
    if (loading) {
      return;
    }

    if (!user?.id) {
      setPageLoading(false);
      return;
    }

    const bootstrap = async () => {
      setPageLoading(true);
      await Promise.all([loadDocuments(), loadPaymentsAndFees()]);
      setPageLoading(false);
    };

    void bootstrap();
  }, [loading, user?.id, loadDocuments, loadPaymentsAndFees]);

  useEffect(() => {
    if (!user?.id) return;

    const channel = supabase
      .channel(`tenant-dossier-${user.id}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "rental_documents",
          filter: `tenant_user_id=eq.${user.id}`,
        },
        () => {
          void loadDocuments();
        },
      )
      .on("postgres_changes", { event: "*", schema: "public", table: "transactions" }, () => {
        void loadPaymentsAndFees();
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "invoices" }, () => {
        void loadPaymentsAndFees();
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "maintenance_tickets" }, () => {
        void loadPaymentsAndFees();
      })
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [user?.id, loadDocuments, loadPaymentsAndFees]);

  const handleUpload = async (spec: (typeof PERMANENT_DOC_SPECS)[number], file: File | null) => {
    if (!user?.id || !file) return;

    const allowedMimeTypes = ["application/pdf", "image/png", "image/jpeg"];
    const lowerName = file.name.toLowerCase();
    const allowedExtension = [".pdf", ".png", ".jpg", ".jpeg"].some((ext) => lowerName.endsWith(ext));

    if (!allowedExtension || (file.type && !allowedMimeTypes.includes(file.type))) {
      toast.error("Format non supporte. Utilisez PDF, PNG, JPG ou JPEG.");
      return;
    }

    if (file.size > 10 * 1024 * 1024) {
      toast.error("Le fichier dépasse la limite de 10 Mo.");
      return;
    }

    setUploadingDocKey(spec.key);

    const safeFileName = sanitizeFileName(file.name);
    const path = `users/${user.id}/dossier/${spec.key}/${Date.now()}-${safeFileName}`;

    const { error: uploadError } = await supabase.storage.from("rental-documents").upload(path, file, {
      upsert: true,
      contentType: file.type || undefined,
    });

    if (uploadError) {
      toast.error("Upload impossible: " + getUploadErrorMessage(uploadError.message));
      setUploadingDocKey(null);
      return;
    }

    // Prefer RPC insert (security definer) to reduce failures from stale table policies.
    const rpcRes = await (supabase as any).rpc("create_rental_document_entry", {
      p_doc_type: spec.legacyDocType,
      p_document_type: spec.key,
      p_file_path: path,
      p_property_id: null,
    });

    let insertError = rpcRes.error;

    if (insertError) {
      const rpcMissing = ["PGRST202", "42883"].includes(insertError.code ?? "")
        || /create_rental_document_entry|function .* does not exist|schema cache/i.test(insertError.message ?? "");

      if (rpcMissing) {
        const insertRes = await (supabase as any)
          .from("rental_documents")
          .insert({
            tenant_user_id: user.id,
            property_id: null,
            doc_type: spec.legacyDocType,
            file_path: path,
            status: "pending",
            rejection_reason: null,
            reviewed_at: null,
          });

        insertError = insertRes.error;
      }
    }

    if (insertError) {
      await supabase.storage.from("rental-documents").remove([path]);
      const dbErrorDetails = formatDbError(insertError);
      console.error("[TenantDossierPage] rental_documents insert error", insertError);

      if (isLegacyPropertiesPolicyError(insertError)) {
        toast.error("Le document est uploadé mais la base utilise encore une ancienne policy properties (p.user_id). Appliquez la migration de correction owner_id. " + dbErrorDetails);
      } else if (isSchemaCompatError(insertError.message)) {
        toast.error("Le fichier a été envoyé mais la table des dossiers n'est pas encore prête côté base. " + dbErrorDetails);
      } else if (isPolicyOrRlsError(insertError.message)) {
        toast.error("Le fichier a été envoyé mais les policies RLS de rental_documents ne sont pas encore appliquées. " + dbErrorDetails);
      } else {
        toast.error("Impossible d'enregistrer le document: " + dbErrorDetails);
      }

      setUploadingDocKey(null);
      return;
    }

    toast.success("Document envoyé dans votre dossier permanent.");
    setUploadingDocKey(null);
    await loadDocuments();
  };

  const handleOpenSecureDocument = async (doc: RentalDocumentRow) => {
    if (!doc.file_path) {
      toast.error("Fichier introuvable dans le coffre.");
      return;
    }

    setOpeningDocId(doc.id);

    const { data, error } = await supabase.storage
      .from("rental-documents")
      .createSignedUrl(doc.file_path, 60, {
        download: false,
      });

    if (error || !data?.signedUrl) {
      toast.error("Impossible d'ouvrir le document securise: " + (error?.message ?? "lien signe indisponible"));
      setOpeningDocId(null);
      return;
    }

    window.open(data.signedUrl, "_blank", "noopener,noreferrer");
    setOpeningDocId(null);
  };

  const handleDeleteDocument = async (doc: RentalDocumentRow) => {
    if (!user?.id) return;

    setDeletingDocId(doc.id);

    const { error: deleteError } = await (supabase as any)
      .from("rental_documents")
      .delete()
      .eq("id", doc.id)
      .eq("tenant_user_id", user.id);

    if (deleteError) {
      toast.error("Impossible de supprimer le document: " + deleteError.message);
      setDeletingDocId(null);
      return;
    }

    if (doc.file_path) {
      const { error: storageError } = await supabase.storage.from("rental-documents").remove([doc.file_path]);
      if (storageError) {
        toast.error("Document supprimé en base, mais impossible de retirer le fichier du coffre: " + storageError.message);
      }
    }

    toast.success("Document supprimé.");
    setDeletingDocId(null);
    await loadDocuments();
  };

  const handlePayTransaction = async (transactionId: string) => {
    const { error } = await payTransaction(transactionId);

    if (error) {
      toast.error("Paiement impossible: " + error.message);
      return;
    }

    toast.success("Paiement enregistré.");
    await loadPaymentsAndFees();
  };

  const pendingInvoices = invoices.filter((invoice) => invoice.status === "awaiting_payment" || invoice.status === "unpaid");
  const paidInvoices = invoices.filter((invoice) => invoice.status === "paid");
  const pendingTransactions = transactions.filter((transaction) => transaction.status === "pending");

  if (pageLoading) {
    return (
      <div className="p-4 md:p-8">
        <div className="h-40 animate-pulse rounded-3xl border border-border bg-muted/40" />
      </div>
    );
  }

  return (
    <section className="space-y-6 bg-background p-4 text-foreground md:p-8">
      <Card className="rounded-3xl border border-border bg-card p-6 text-card-foreground shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.24em] text-sky-600">Mes Documents & Factures</p>
            <h1 className="mt-2 text-2xl font-semibold text-foreground">Coffre-fort numerique et frais locataire</h1>
            <p className="mt-1 text-sm text-slate-600">
              Vos documents reutilisables restent stockes ici sans validation globale. Les refus et demandes de remplacement se gerent depuis chaque candidature.
            </p>
          </div>
          <div className="flex items-center gap-2 rounded-2xl border border-border bg-muted/35 px-3 py-2">
            <span className="text-sm font-medium text-foreground">{uploadedPermanentCount}/{PERMANENT_DOC_SPECS.length} document(s) reutilisable(s)</span>
          </div>
        </div>

        {returnTarget ? (
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-sky-200 bg-sky-50 px-4 py-3">
            <div>
              <p className="text-sm font-semibold text-sky-900">
                {uploadedPermanentCount === PERMANENT_DOC_SPECS.length ? "Coffre complet, vous pouvez reprendre votre candidature." : "Complétez votre coffre puis revenez directement sur l'annonce."}
              </p>
              <p className="text-xs text-sky-700">
                Le retour vous renvoie sans repasser par la recherche des biens.
              </p>
            </div>
            <Button type="button" variant="outline" className="rounded-xl border-sky-300 text-sky-800" onClick={() => navigate(returnTarget)}>
              {returnToApplication ? "Retour à la candidature" : "Retour à l'annonce"}
            </Button>
          </div>
        ) : null}
      </Card>

      <Card className="rounded-3xl border border-border bg-card p-6 text-card-foreground shadow-sm">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.24em] text-indigo-600">Mon Dossier Permanent</p>
            <h2 className="mt-2 text-xl font-semibold text-foreground">Pièces d'identité et justificatifs</h2>
            <p className="mt-1 text-sm text-slate-600">
              Ces documents servent de base reutilisable pour vos prochaines candidatures. Ils ne sont pas refuses ni valides depuis ce coffre.
            </p>
          </div>
          {uploadingDocKey && (
            <Badge className="rounded-full bg-indigo-100 text-indigo-700">Upload en cours...</Badge>
          )}
        </div>

        <div className="mt-6 grid gap-4 md:grid-cols-3">
          {PERMANENT_DOC_SPECS.map((spec) => {
            const current = latestByType.get(spec.key);
            const inputId = `upload-${spec.key}`;

            return (
              <Card key={spec.key} className="rounded-3xl border border-border bg-muted/35 p-5 shadow-none">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <FileText className="h-4 w-4 text-slate-500" />
                    <h3 className="text-sm font-semibold text-slate-800">{spec.label}</h3>
                  </div>
                  <Badge className="rounded-full bg-muted text-muted-foreground">{current?.file_path ? "Disponible" : "Manquant"}</Badge>
                </div>

                {current?.file_path ? <p className="mt-3 text-xs text-slate-500">Fichier stocke dans le coffre numerique securise.</p> : null}
                <p className="mt-3 text-xs text-slate-500">Lors d'une candidature, une copie sera jointe au dossier du bien sans modifier ce document source.</p>

                <div className="mt-4 flex flex-col gap-2">
                  <label htmlFor={inputId}>
                    <Button
                      type="button"
                      variant="outline"
                      className="w-full rounded-2xl"
                      disabled={uploadingDocKey === spec.key}
                      asChild
                    >
                      <span>
                        <Upload className="mr-2 h-4 w-4" />
                        {uploadingDocKey === spec.key ? "Envoi en cours..." : "Ajouter / remplacer"}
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
                      void handleUpload(spec, file);
                      event.currentTarget.value = "";
                    }}
                  />

                  {current && (
                    <Button
                      type="button"
                      variant="outline"
                      className="w-full rounded-2xl"
                      disabled={openingDocId === current.id}
                      onClick={() => void handleOpenSecureDocument(current)}
                    >
                      <ExternalLink className="mr-2 h-4 w-4" />
                      {openingDocId === current.id ? "Ouverture..." : "Ouvrir (lien securise)"}
                    </Button>
                  )}

                  {current && (
                    <Button
                      type="button"
                      variant="outline"
                      className="w-full rounded-2xl border-rose-200 text-rose-700 hover:bg-rose-50 hover:text-rose-800"
                      disabled={deletingDocId === current.id}
                      onClick={() => void handleDeleteDocument(current)}
                    >
                      <Trash2 className="mr-2 h-4 w-4" />
                      {deletingDocId === current.id ? "Suppression..." : "Supprimer"}
                    </Button>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      </Card>

      <Card className="rounded-3xl border border-border bg-card p-6 text-card-foreground shadow-sm">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.24em] text-emerald-600">Mes Paiements & Frais</p>
          <h2 className="mt-2 text-xl font-semibold text-foreground">Devis à valider et factures à payer</h2>
          <p className="mt-1 text-sm text-slate-600">
            Retrouvez ici vos devis de maintenance, vos factures et les paiements locatifs associés à vos réservations.
          </p>
        </div>

        {paymentsUnavailable ? (
          <div className="mt-5 rounded-2xl border border-dashed border-slate-300 p-5 text-sm text-slate-500">
            Les modules paiements ne sont pas disponibles sur cette base pour le moment. La section documents reste utilisable.
          </div>
        ) : (
          <div className="mt-6 grid gap-5 xl:grid-cols-3">
            <Card className="rounded-3xl border border-border bg-muted/35 p-5 shadow-none">
              <div className="flex items-center justify-between gap-3">
                <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
                  <Receipt className="h-4 w-4 text-indigo-600" />
                  Devis maintenance
                </h3>
                <Badge className="rounded-full border border-border bg-card text-foreground">{maintenanceQuotes.length}</Badge>
              </div>

              <div className="mt-4 space-y-3">
                {maintenanceQuotes.length === 0 ? (
                  <p className="rounded-2xl border border-dashed border-border bg-card px-3 py-4 text-center text-xs text-muted-foreground">
                    Aucun devis à votre charge pour le moment.
                  </p>
                ) : (
                  maintenanceQuotes.map((quote) => {
                    const property = propertiesById[quote.property_id];
                    return (
                      <div key={quote.id} className="rounded-2xl border border-border bg-card p-4">
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <p className="text-sm font-semibold text-foreground">{quote.title}</p>
                            <p className="mt-1 text-xs text-slate-500">{property?.title || property?.address || "Bien lié"}</p>
                          </div>
                          <Badge className="rounded-full bg-amber-100 text-amber-700">{quote.status}</Badge>
                        </div>
                        <p className="mt-3 text-sm font-semibold text-foreground">
                          {Number(quote.quote_amount ?? 0).toFixed(2)} EUR
                        </p>
                        {quote.quote_pdf_url && (
                          <a href={quote.quote_pdf_url} target="_blank" rel="noreferrer" className="mt-3 inline-flex items-center gap-2 text-sm text-indigo-600 hover:text-indigo-700">
                            <ExternalLink className="h-4 w-4" />
                            Ouvrir le devis
                          </a>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </Card>

            <Card className="rounded-3xl border border-border bg-muted/35 p-5 shadow-none">
              <div className="flex items-center justify-between gap-3">
                <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
                  <CreditCard className="h-4 w-4 text-emerald-600" />
                  Factures
                </h3>
                <Badge className="rounded-full border border-border bg-card text-foreground">{pendingInvoices.length}</Badge>
              </div>

              <div className="mt-4 space-y-3">
                {pendingInvoices.length === 0 && paidInvoices.length === 0 ? (
                  <p className="rounded-2xl border border-dashed border-border bg-card px-3 py-4 text-center text-xs text-muted-foreground">
                    Aucune facture disponible.
                  </p>
                ) : (
                  [...pendingInvoices, ...paidInvoices.slice(0, 3)].map((invoice) => {
                    const property = invoice.property_id ? propertiesById[invoice.property_id] : undefined;
                    const pdfLink = invoice.final_pdf_url || invoice.pdf_url || invoice.quote_pdf_url;
                    return (
                      <div key={invoice.id} className="rounded-2xl border border-border bg-card p-4">
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <p className="text-sm font-semibold text-foreground">Facture</p>
                            <p className="mt-1 text-xs text-slate-500">{property?.title || property?.address || "Bien lié"}</p>
                          </div>
                          <Badge className={`rounded-full ${invoiceTone(invoice.status)}`}>{invoice.status}</Badge>
                        </div>
                        <p className="mt-3 text-sm font-semibold text-foreground">{Number(invoice.amount).toFixed(2)} EUR</p>
                        <p className="mt-1 text-xs text-slate-500">Émise le {new Date(invoice.created_at).toLocaleDateString("fr-FR")}</p>
                        {invoice.due_date && (
                          <p className="mt-1 text-xs text-slate-500">Échéance: {new Date(invoice.due_date).toLocaleDateString("fr-FR")}</p>
                        )}
                        {pdfLink && (
                          <a href={pdfLink} target="_blank" rel="noreferrer" className="mt-3 inline-flex items-center gap-2 text-sm text-indigo-600 hover:text-indigo-700">
                            <ExternalLink className="h-4 w-4" />
                            Ouvrir la facture
                          </a>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </Card>

            <Card className="rounded-3xl border border-border bg-muted/35 p-5 shadow-none">
              <div className="flex items-center justify-between gap-3">
                <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
                  <Wallet className="h-4 w-4 text-amber-600" />
                  Paiements réservation
                </h3>
                <Badge className="rounded-full border border-border bg-card text-foreground">{pendingTransactions.length}</Badge>
              </div>

              <div className="mt-4 space-y-3">
                {transactions.length === 0 ? (
                  <p className="rounded-2xl border border-dashed border-border bg-card px-3 py-4 text-center text-xs text-muted-foreground">
                    Aucun paiement locatif à afficher.
                  </p>
                ) : (
                  transactions.map((transaction) => (
                    <div key={transaction.id} className="rounded-2xl border border-border bg-card p-4">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="text-sm font-semibold capitalize text-foreground">{transaction.type}</p>
                          <p className="mt-1 text-xs text-slate-500">Échéance: {new Date(transaction.due_date).toLocaleDateString("fr-FR")}</p>
                        </div>
                        <Badge className={`rounded-full ${txTone(transaction.status, transaction.due_date)}`}>{transaction.status}</Badge>
                      </div>
                      <p className="mt-3 text-sm font-semibold text-foreground">{Number(transaction.amount).toFixed(2)} EUR</p>
                      {transaction.status === "pending" && (
                        <Button className="mt-3 w-full rounded-2xl bg-primary text-primary-foreground hover:bg-primary/90" onClick={() => void handlePayTransaction(transaction.id)}>
                          Payer maintenant
                        </Button>
                      )}
                    </div>
                  ))
                )}
              </div>
            </Card>
          </div>
        )}
      </Card>
    </section>
  );
}