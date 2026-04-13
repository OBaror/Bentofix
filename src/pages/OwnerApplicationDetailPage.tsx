import { useCallback, useEffect, useState } from "react";
import { addMonths } from "date-fns";
import { useNavigate, useParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/useAuth";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { BentoScoreSummary } from "@/components/BentoScoreSummary";
import { CalendarDays, CheckCircle2, ExternalLink, FileText, KeyRound, RotateCcw, XCircle } from "lucide-react";
import { toast } from "sonner";
import { markOwnerApplicationSeen } from "@/lib/ownerApplicationNotifications";

type ApplicationDetail = {
  id: string;
  tenant_id: string;
  property_id: string;
  owner_id: string;
  status: "submitted" | "under_review" | "accepted" | "fully_accepted" | "lease_signed" | "rejected" | string;
  entry_date: string | null;
  notes: string | null;
  created_at: string;
  key_handover_date: string | null;
  retraction_deadline: string | null;
  fully_accepted_at: string | null;
  lease_start_date: string | null;
  lease_end_date: string | null;
  lease_terminated_at: string | null;
  lease_termination_reason: string | null;
  duration_months: number | null;
};

type PropertyLite = {
  id: string;
  title: string | null;
  address: string | null;
};

type ProfileLite = {
  id: string;
  full_name: string | null;
  bento_score: number | null;
};

type RentalDocumentRow = {
  id: string;
  tenant_user_id: string;
  property_id: string | null;
  application_id: string | null;
  doc_type: "identity" | "payslip" | "tax_notice" | "lease";
  status: "pending" | "verified" | "rejected";
  rejection_reason: string | null;
  file_path: string | null;
  owner_signed_at: string | null;
  tenant_signed_at: string | null;
  created_at: string;
};

type OwnerLeaseTerminationRpcClient = {
  rpc: (
    fn: "owner_terminate_application_lease",
    args: {
      p_application_id: string;
      p_exit_date: string;
      p_reason: string | null;
    },
  ) => Promise<{ error: { message?: string } | null }>;
};

const DOC_LABELS: Record<"identity" | "payslip" | "tax_notice" | "lease", string> = {
  identity: "Piece d'identite",
  payslip: "Fiche de paie",
  tax_notice: "Avis d'imposition",
  lease: "Bail genere",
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

function getApplicationStatusUi(status: string, leaseTerminatedAt?: string | null) {
  if (status === "lease_signed")    return { label: "Bail signe — Occupe",                       className: "bg-emerald-100 text-emerald-700" };
  if (status === "fully_accepted")  return { label: "Acceptation totale — retractation possible",  className: "bg-teal-100 text-teal-700" };
  if (status === "accepted")        return { label: "Candidature acceptee (etape 1)",               className: "bg-sky-100 text-sky-700" };
  if (status === "rejected" && leaseTerminatedAt) return { label: "Bail resilie — logement libere", className: "bg-orange-100 text-orange-700" };
  if (status === "rejected")        return { label: "Refusee",                                      className: "bg-rose-100 text-rose-700" };
  if (status === "under_review")    return { label: "En etude",                                    className: "bg-sky-100 text-sky-700" };
  return { label: "En attente", className: "bg-amber-100 text-amber-700" };
}

export default function OwnerApplicationDetailPage() {
  const { applicationId } = useParams<{ applicationId: string }>();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [application, setApplication] = useState<ApplicationDetail | null>(null);
  const [property, setProperty] = useState<PropertyLite | null>(null);
  const [profile, setProfile] = useState<ProfileLite | null>(null);
  const [documents, setDocuments] = useState<RentalDocumentRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [actionBusy, setActionBusy] = useState(false);
  const [openingDocId, setOpeningDocId] = useState<string | null>(null);
  const [updatingDocumentId, setUpdatingDocumentId] = useState<string | null>(null);
  const [rejectReasonById, setRejectReasonById] = useState<Record<string, string>>({});
  const [showFullAcceptModal, setShowFullAcceptModal] = useState(false);
  const [keyHandoverDateInput, setKeyHandoverDateInput] = useState("");
  const [durationMonthsInput, setDurationMonthsInput] = useState("");
  const [showTerminateLeaseModal, setShowTerminateLeaseModal] = useState(false);
  const [terminationReasonInput, setTerminationReasonInput] = useState("");
  const [terminationExitDateInput, setTerminationExitDateInput] = useState(new Date().toISOString().slice(0, 10));

  const computeLeaseEndDate = (leaseStartDate: string | null, durationMonths: number) => {
    if (!leaseStartDate || durationMonths < 1) {
      return null;
    }

    return addMonths(new Date(`${leaseStartDate}T00:00:00`), durationMonths).toISOString().slice(0, 10);
  };

  useEffect(() => {
    if (applicationId) {
      markOwnerApplicationSeen(applicationId);
    }
  }, [applicationId]);

  const loadData = useCallback(async () => {
    if (!applicationId || !user?.id) {
      setLoading(false);
      return;
    }

    setLoading(true);

    // Auto-resolve any expired retraction deadlines before loading
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { error: resolveRetractionsError } = await (supabase as any).rpc("resolve_expired_retractions");
    if (resolveRetractionsError) {
      console.warn("resolve_expired_retractions failed:", resolveRetractionsError.message);
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: appData, error: appError } = await (supabase as any)
      .from("applications")
      .select("id, tenant_id, property_id, owner_id, status, entry_date, notes, created_at, key_handover_date, retraction_deadline, fully_accepted_at, lease_start_date, lease_end_date, lease_terminated_at, lease_termination_reason, duration_months")
      .eq("id", applicationId)
      .maybeSingle();

    if (appError || !appData) {
      toast.error("Candidature introuvable: " + (appError?.message ?? "id invalide"));
      setLoading(false);
      return;
    }

    if (appData.owner_id !== user.id) {
      toast.error("Acces non autorise a cette candidature.");
      navigate("/owner/applications", { replace: true });
      setLoading(false);
      return;
    }

    const applicationRow = appData as ApplicationDetail;
    setApplication(applicationRow);
    setDurationMonthsInput(applicationRow.duration_months ? String(applicationRow.duration_months) : "");

    const [propertyRes, profileRes, docsRes] = await Promise.all([
      supabase
        .from("properties")
        .select("id, title, address")
        .eq("id", applicationRow.property_id)
        .maybeSingle(),
      supabase
        .from("profiles")
        .select("id, full_name, bento_score")
        .eq("id", applicationRow.tenant_id)
        .maybeSingle(),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (supabase as any)
        .from("rental_documents")
        .select("id, tenant_user_id, property_id, application_id, doc_type, status, rejection_reason, file_path, owner_signed_at, tenant_signed_at, created_at")
        .eq("application_id", applicationRow.id)
        .order("created_at", { ascending: false }),
    ]);

    if (propertyRes.error) {
      toast.error("Impossible de charger le bien: " + propertyRes.error.message);
    }

    if (profileRes.error) {
      toast.error("Impossible de charger le profil candidat: " + profileRes.error.message);
    }

    if (docsRes.error) {
      toast.error("Impossible de charger les documents: " + docsRes.error.message);
    }

    setProperty((propertyRes.data as PropertyLite | null) ?? null);
    setProfile((profileRes.data as ProfileLite | null) ?? null);
    setDocuments(((docsRes.data ?? []) as RentalDocumentRow[]).sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at)));
    setLoading(false);
  }, [applicationId, navigate, user?.id]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const openSecureDocument = async (doc: RentalDocumentRow) => {
    if (!doc.file_path) {
      toast.error("Aucun fichier associe a ce document.");
      return;
    }

    if (doc.file_path.startsWith("generated://lease/")) {
      toast.info("Le bail est genere par la plateforme et envoye au locataire au moment de l'acceptation totale.");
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

  const updateDocumentStatus = async (doc: RentalDocumentRow, status: "verified" | "rejected") => {
    if (!application || !user?.id) return;

    setUpdatingDocumentId(doc.id);

    const payload: Record<string, string | null> = {
      status,
      reviewed_by: user.id,
      reviewed_at: new Date().toISOString(),
      rejection_reason: status === "rejected" ? rejectReasonById[doc.id]?.trim() || "Document non conforme" : null,
    };

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { error } = await (supabase as any).from("rental_documents").update(payload).eq("id", doc.id);
    if (error) {
      toast.error("Mise a jour impossible: " + error.message);
      setUpdatingDocumentId(null);
      return;
    }

    if (application.status === "submitted") {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error: underReviewError } = await (supabase as any)
        .from("applications")
        .update({ status: "under_review" })
        .eq("id", application.id);

      if (underReviewError) {
        console.warn("Failed to mark application under review:", underReviewError.message);
      }
    }

    if (status === "rejected") {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error: notificationError } = await (supabase as any)
        .from("notifications")
        .insert({
          user_id: application.tenant_id,
          title: "Document a corriger",
          message: `${DOC_LABELS[doc.doc_type]} a ete refuse pour ${property?.title ?? "votre candidature"}. Motif: ${payload.rejection_reason}`,
          type: "document_status",
          link: `/tenant/applications/${application.id}`,
          is_read: false,
        });

      if (notificationError) {
        console.warn("Failed to notify tenant about rejected document:", notificationError.message);
      }
    }

    toast.success(status === "verified" ? "Document valide" : "Document refuse et locataire notifie");
    setUpdatingDocumentId(null);
    await loadData();
  };

  const rejectApplication = async () => {
    if (!application || !property) return;

    setActionBusy(true);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { error } = await (supabase as any)
      .from("applications")
      .update({ status: "rejected" })
      .eq("id", application.id);

    if (error) {
      toast.error("Impossible de refuser la candidature: " + error.message);
      setActionBusy(false);
      return;
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { error: notificationError } = await (supabase as any)
      .from("notifications")
      .insert({
        user_id: application.tenant_id,
        title: "Candidature refusée",
        message: `Votre candidature pour "${property.title ?? "ce bien"}" a ete refusee pour le moment. Le proprietaire pourra toutefois la remettre en etude.`,
        type: "application",
        link: `/tenant/applications/${application.id}`,
        is_read: false,
      });

    if (notificationError) {
      console.warn("Failed to notify tenant about rejected application:", notificationError.message);
    }

    toast.success("Candidature refusee. Le locataire a ete notifie.");
    setActionBusy(false);
    await loadData();
  };

  const reopenRejectedApplication = async () => {
    if (!application) return;

    setActionBusy(true);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const availabilityRes = await (supabase as any).rpc("property_accepts_candidature", {
      p_property_id: application.property_id,
      p_desired_date: application.entry_date ?? new Date().toISOString().slice(0, 10),
    });

    if (availabilityRes.error) {
      toast.error("Impossible de verifier la disponibilite du bien: " + availabilityRes.error.message);
      setActionBusy(false);
      return;
    }

    if (!availabilityRes.data) {
      toast.error("Ce bien est deja reserve. Cette candidature ne peut plus etre relancee.");
      setActionBusy(false);
      return;
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { error } = await (supabase as any)
      .from("applications")
      .update({ status: "under_review" })
      .eq("id", application.id)
      .eq("owner_id", user?.id);

    if (error) {
      const message = error.message ?? "";
      if (message.includes("APPLICATION_NOT_REJECTED")) {
        toast.error("Seules les candidatures refusees peuvent etre remises en etude.");
      } else {
        toast.error("Impossible d'annuler le refus: " + error.message);
      }
      setActionBusy(false);
      return;
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { error: notificationError } = await (supabase as any)
      .from("notifications")
      .insert({
        user_id: application.tenant_id,
        title: "Votre candidature est relancee",
        message: `Bonne nouvelle: votre candidature pour "${property?.title ?? "ce bien"}" est de nouveau en etude.`,
        type: "application",
        link: `/tenant/applications/${application.id}`,
        is_read: false,
      });

    if (notificationError) {
      console.warn("Failed to notify tenant about reopened application:", notificationError.message);
    }

    toast.success("Le refus a ete annule. Le locataire voit de nouveau sa candidature en etude.");
    setActionBusy(false);
    await loadData();
  };

  const acceptCandidature = async () => {
    if (!application) return;
    setActionBusy(true);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { error } = await (supabase as any)
      .from("applications")
      .update({ status: "accepted" })
      .eq("id", application.id);
    if (error) {
      toast.error("Impossible d'accepter la candidature: " + error.message);
      setActionBusy(false);
      return;
    }
    toast.success("Candidature acceptee (etape 1). Poursuivez avec l'acceptation totale pour finaliser.");
    setActionBusy(false);
    await loadData();
  };

  const fullyAcceptCandidature = async () => {
    const nextDurationMonths = Number.parseInt(durationMonthsInput, 10);

    if (!application || !keyHandoverDateInput) {
      toast.error("Veuillez saisir la date de remise des cles.");
      return;
    }
    if (!Number.isFinite(nextDurationMonths) || nextDurationMonths < 1) {
      toast.error("Veuillez renseigner une durée de bail en mois.");
      return;
    }
    setActionBusy(true);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { error: durationError } = await (supabase as any)
      .from("applications")
      .update({ duration_months: nextDurationMonths })
      .eq("id", application.id)
      .eq("owner_id", user?.id);

    if (durationError) {
      toast.error("Impossible d'enregistrer la durée du bail: " + durationError.message);
      setActionBusy(false);
      return;
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { error } = await (supabase as any).rpc("owner_finalize_application_acceptance", {
      p_application_id: application.id,
      p_key_handover_date: keyHandoverDateInput,
    });

    if (error) {
      const message = error.message ?? "";
      if (message.includes("APPLICATION_DOCUMENTS_NOT_VERIFIED")) {
        toast.error("Tous les documents doivent etre verifies avant l'acceptation totale.");
      } else if (message.includes("PROPERTY_ALREADY_RESERVED")) {
        toast.error("Ce bien est deja engage sur une autre candidature active.");
      } else if (message.includes("KEY_HANDOVER_DATE_IN_PAST")) {
        toast.error("La date de remise des cles ne peut pas etre dans le passe.");
      } else {
        toast.error("Impossible de valider l'acceptation totale: " + error.message);
      }
      setActionBusy(false);
      return;
    }

    toast.success("Acceptation totale confirmee ! Locataire notifie. Periode de retractation de 7 jours demarree.");
    setShowFullAcceptModal(false);
    setActionBusy(false);
    await loadData();
  };

  const updateLeaseDuration = async () => {
    if (!application) return;

    const nextDurationMonths = Number.parseInt(durationMonthsInput, 10);
    if (!Number.isFinite(nextDurationMonths) || nextDurationMonths < 1) {
      toast.error("La durée doit être un nombre de mois supérieur à 0.");
      return;
    }

    setActionBusy(true);
    const nextLeaseStartDate = application.lease_start_date ?? application.key_handover_date ?? null;
    const nextLeaseEndDate = computeLeaseEndDate(nextLeaseStartDate, nextDurationMonths);

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { error } = await (supabase as any)
      .from("applications")
      .update({
        duration_months: nextDurationMonths,
        lease_end_date: nextLeaseEndDate,
      })
      .eq("id", application.id)
      .eq("owner_id", user?.id);

    if (error) {
      toast.error("Impossible de mettre à jour la durée du bail: " + error.message);
      setActionBusy(false);
      return;
    }

    toast.success("Durée du bail mise à jour.");
    setActionBusy(false);
    await loadData();
  };

  const retractAcceptance = async () => {
    if (!application) return;
    setActionBusy(true);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { error } = await (supabase as any)
      .from("applications")
      .update({
        status: "rejected",
        key_handover_date: null,
        retraction_deadline: null,
        fully_accepted_at: null,
        lease_start_date: null,
        lease_end_date: null,
      })
      .eq("id", application.id);
    if (error) {
      toast.error("Impossible de retracter l'acceptation: " + error.message);
      setActionBusy(false);
      return;
    }
    // Notify tenant of retraction
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { error: notificationError } = await (supabase as any)
      .from("notifications")
      .insert({
        user_id: application.tenant_id,
        title: "Mise a jour de votre candidature",
        message: `Votre candidature pour "${property?.title ?? "le bien"}" a finalement ete retiree par le proprietaire.`,
        type: "systeme",
        link: "/tenant/applications",
        is_read: false,
      });

    if (notificationError) {
      console.warn("Failed to notify tenant about retracted acceptance:", notificationError.message);
    }
    toast.success("Acceptation retractee.");
    setActionBusy(false);
    await loadData();
  };

  const terminateLease = async () => {
    if (!application || !terminationExitDateInput) {
      toast.error("Veuillez saisir une date de sortie.");
      return;
    }

    setActionBusy(true);
    const terminationClient = supabase as unknown as OwnerLeaseTerminationRpcClient;
    const { error } = await terminationClient.rpc("owner_terminate_application_lease", {
      p_application_id: application.id,
      p_exit_date: terminationExitDateInput,
      p_reason: terminationReasonInput.trim() || null,
    });

    if (error) {
      const message = error.message ?? "";
      if (message.includes("LEASE_NOT_ACTIVE")) {
        toast.error("Seul un bail actif peut être clôturé.");
      } else if (message.includes("EXIT_DATE_BEFORE_LEASE_START")) {
        toast.error("La date de sortie doit être postérieure au début d'occupation.");
      } else {
        toast.error("Impossible de clôturer le bail: " + error.message);
      }
      setActionBusy(false);
      return;
    }

    toast.success("Le locataire a été sorti du logement et l'occupation a été clôturée.");
    setShowTerminateLeaseModal(false);
    setTerminationReasonInput("");
    setTerminationExitDateInput(new Date().toISOString().slice(0, 10));
    setActionBusy(false);
    await loadData();
  };

  const redirectToMessages = () => {
    if (!application) return;
    navigate(`/messages?user=${application.tenant_id}`);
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
          <Button type="button" className="mt-4" onClick={() => navigate("/owner/applications")}>
            Retour aux candidatures
          </Button>
        </Card>
      </section>
    );
  }

  const leaseDocument = documents.find((doc) => doc.doc_type === "lease") ?? null;
  const applicationDocuments = documents.filter((doc) => doc.doc_type !== "lease");

  const statusUi = getApplicationStatusUi(application.status, application.lease_terminated_at ?? null);

  return (
    <section className="space-y-6 p-4 md:p-8">
      <Card className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.24em] text-indigo-600">Detail candidature</p>
            <h1 className="mt-2 text-2xl font-semibold text-slate-900">{profile?.full_name || application.tenant_id.slice(0, 8)}</h1>
            <p className="mt-1 inline-flex items-center gap-1 text-sm text-slate-600">
              <CalendarDays className="h-4 w-4" />
              Demande du {new Date(application.created_at).toLocaleDateString("fr-FR")}
            </p>
          </div>
          <Badge className={`rounded-full ${statusUi.className}`}>{statusUi.label}</Badge>
        </div>

        <BentoScoreSummary
          score={profile?.bento_score}
          label="BentoScore locataire"
          subtitle="Visible avant toute acceptation"
          className="mt-4"
        />
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-700">Bien cible</p>
          <h2 className="mt-2 text-lg font-semibold text-slate-900">{property?.title || "Bien non trouve"}</h2>
          <p className="mt-1 text-sm text-slate-600">{property?.address || "Adresse indisponible"}</p>
          <p className="mt-3 text-xs text-slate-500">Entree souhaitee: {application.entry_date || "Non renseignee"}</p>
          <div className="mt-4 rounded-2xl border border-slate-200 bg-slate-50 p-4">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-500">Durée du bail</p>
            <div className="mt-3 flex flex-wrap items-end gap-3">
              <div className="min-w-[180px] flex-1">
                <label htmlFor="lease-duration-months" className="text-xs font-medium text-slate-600">Nombre de mois</label>
                <Input
                  id="lease-duration-months"
                  type="number"
                  min={1}
                  step={1}
                  value={durationMonthsInput}
                  onChange={(event) => setDurationMonthsInput(event.target.value)}
                  className="mt-2 rounded-xl bg-white"
                />
              </div>
              <Button
                type="button"
                variant="outline"
                className="rounded-xl"
                onClick={() => void updateLeaseDuration()}
                disabled={actionBusy || !durationMonthsInput || application.status === "rejected"}
              >
                Enregistrer la durée
              </Button>
            </div>
            <p className="mt-3 text-xs text-slate-500">
              {application.lease_start_date
                ? `Occupation en cours depuis le ${new Date(application.lease_start_date).toLocaleDateString("fr-FR")}${application.lease_end_date ? ` · fin prévue le ${new Date(application.lease_end_date).toLocaleDateString("fr-FR")}` : ""}.`
                : "La fin de bail sera recalculée automatiquement dès que la date de remise des clés sera connue."}
            </p>
          </div>
          <Button type="button" variant="outline" className="mt-3 rounded-xl" onClick={() => navigate(`/properties/${application.property_id}`)}>
            Voir le bien
          </Button>
        </Card>

        <Card className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-700">Motivation du candidat</p>
          <p className="mt-2 rounded-2xl border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700">
            {application.notes?.trim() || "Aucune motivation renseignee"}
          </p>

          {/* ── Workflow actions ── */}
          <div className="mt-4 flex flex-wrap gap-2">
            {/* Always available: message */}
            <Button
              type="button"
              className="rounded-xl bg-sky-600 hover:bg-sky-700"
              onClick={redirectToMessages}
            >
              Envoyer un message
            </Button>

            {/* Step 1 — accept candidature */}
            {(application.status === "submitted" || application.status === "under_review") && (
              <Button
                type="button"
                className="rounded-xl bg-emerald-600 hover:bg-emerald-700"
                onClick={() => void acceptCandidature()}
                disabled={actionBusy}
              >
                <CheckCircle2 className="mr-1.5 h-4 w-4" />
                Accepter la candidature
              </Button>
            )}

            {/* Step 2 — full acceptance (opens modal) */}
            {application.status === "accepted" && (
              <Button
                type="button"
                className="rounded-xl bg-teal-600 hover:bg-teal-700"
                onClick={() => setShowFullAcceptModal(true)}
                disabled={actionBusy}
              >
                <KeyRound className="mr-1.5 h-4 w-4" />
                Acceptation totale
              </Button>
            )}

            {/* Retraction during 7-day window */}
            {application.status === "fully_accepted" &&
              application.retraction_deadline &&
              new Date(application.retraction_deadline) > new Date() && (
              <Button
                type="button"
                variant="outline"
                className="rounded-xl border-amber-300 text-amber-700 hover:bg-amber-50"
                onClick={() => void retractAcceptance()}
                disabled={actionBusy}
              >
                <RotateCcw className="mr-1.5 h-4 w-4" />
                Retracter l'acceptation
              </Button>
            )}

            {/* Refuse — only while not yet fully accepted or signed */}
            {(application.status === "submitted" ||
              application.status === "under_review" ||
              application.status === "accepted") && (
              <Button
                type="button"
                variant="outline"
                className="rounded-xl border-rose-300 text-rose-700 hover:bg-rose-50"
                onClick={() => void rejectApplication()}
                disabled={actionBusy}
              >
                <XCircle className="mr-1.5 h-4 w-4" />
                Refuser
              </Button>
            )}

            {application.status === "rejected" && (
              <Button
                type="button"
                variant="outline"
                className="rounded-xl border-sky-300 text-sky-700 hover:bg-sky-50"
                onClick={() => void reopenRejectedApplication()}
                disabled={actionBusy}
              >
                <RotateCcw className="mr-1.5 h-4 w-4" />
                Annuler le refus
              </Button>
            )}

            {application.status === "lease_signed" && (
              <Button
                type="button"
                variant="outline"
                className="rounded-xl border-orange-300 text-orange-700 hover:bg-orange-50"
                onClick={() => {
                  setTerminationExitDateInput(new Date().toISOString().slice(0, 10));
                  setShowTerminateLeaseModal(true);
                }}
                disabled={actionBusy}
              >
                <XCircle className="mr-1.5 h-4 w-4" />
                Sortie du locataire
              </Button>
            )}
          </div>
        </Card>
      </div>

      {/* ── Status info cards ── */}
      {application.status === "fully_accepted" && application.key_handover_date && (
        <Card className="rounded-3xl border border-teal-200 bg-teal-50 p-5">
          <div className="flex flex-wrap items-start gap-3">
            <KeyRound className="mt-0.5 h-5 w-5 shrink-0 text-teal-700" />
            <div>
              <p className="text-sm font-semibold text-teal-900">Acceptation totale effectuee</p>
              <p className="mt-1 text-sm text-teal-800">
                Remise des cles prevue le{" "}
                <strong>{new Date(application.key_handover_date).toLocaleDateString("fr-FR")}</strong>.
                {application.lease_end_date ? (
                  <> Fin de bail prevue le <strong>{new Date(application.lease_end_date).toLocaleDateString("fr-FR")}</strong>.</>
                ) : null}
              </p>
              {application.retraction_deadline && new Date(application.retraction_deadline) > new Date() ? (
                <p className="mt-2 rounded-xl bg-amber-100 px-3 py-1.5 text-xs text-amber-800">
                  Periode de retractation jusqu'au{" "}
                  {new Date(application.retraction_deadline).toLocaleDateString("fr-FR")} \u2014{" "}
                  apres ce delai, l'appartement sera officiellement en statut Occupe.
                </p>
              ) : (
                <p className="mt-2 rounded-xl bg-emerald-100 px-3 py-1.5 text-xs text-emerald-800">
                  Periode de retractation expiree — rechargez la page pour mettre a jour le statut.
                </p>
              )}
              {leaseDocument ? (
                <div className="mt-3 rounded-xl bg-white/70 px-3 py-2 text-xs text-teal-900">
                  Bail envoye au locataire. Signature proprietaire: {leaseDocument.owner_signed_at ? new Date(leaseDocument.owner_signed_at).toLocaleDateString("fr-FR") : "en attente"}
                  {leaseDocument.tenant_signed_at ? ` • Signature locataire: ${new Date(leaseDocument.tenant_signed_at).toLocaleDateString("fr-FR")}` : " • En attente de la signature locataire"}
                </div>
              ) : null}
            </div>
          </div>
        </Card>
      )}

      {application.status === "lease_signed" && (
        <Card className="rounded-3xl border border-emerald-200 bg-emerald-50 p-5">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" />
            <div>
              <p className="text-sm font-semibold text-emerald-900">Bail officiel — Appartement Occupe</p>
              {application.key_handover_date ? (
                <p className="mt-1 text-sm text-emerald-800">
                  Remise des cles le <strong>{new Date(application.key_handover_date).toLocaleDateString("fr-FR")}</strong>.
                  {application.lease_end_date ? (
                    <> Fin de bail le <strong>{new Date(application.lease_end_date).toLocaleDateString("fr-FR")}</strong>.</>
                  ) : null}
                </p>
              ) : null}
              {leaseDocument ? (
                <div className="mt-3 flex flex-wrap items-center gap-3 text-xs text-emerald-800">
                  <span>Signature proprietaire: {leaseDocument.owner_signed_at ? new Date(leaseDocument.owner_signed_at).toLocaleDateString("fr-FR") : "en attente"}</span>
                  <span>Signature locataire: {leaseDocument.tenant_signed_at ? new Date(leaseDocument.tenant_signed_at).toLocaleDateString("fr-FR") : "en attente"}</span>
                  <Button type="button" variant="outline" className="h-8 rounded-xl border-emerald-300 bg-white text-emerald-800 hover:bg-emerald-100" onClick={() => void openSecureDocument(leaseDocument)}>
                    <FileText className="mr-1.5 h-3.5 w-3.5" />
                    Statut du bail
                  </Button>
                </div>
              ) : null}
            </div>
          </div>
        </Card>
      )}

      {application.status === "rejected" && application.lease_terminated_at && (
        <Card className="rounded-3xl border border-orange-200 bg-orange-50 p-5">
          <div className="flex items-start gap-3">
            <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-orange-700" />
            <div>
              <p className="text-sm font-semibold text-orange-900">Occupation clôturée</p>
              <p className="mt-1 text-sm text-orange-800">
                {application.lease_start_date ? <>Occupé depuis le <strong>{new Date(application.lease_start_date).toLocaleDateString("fr-FR")}</strong>. </> : null}
                Sortie enregistrée le <strong>{new Date(application.lease_terminated_at).toLocaleDateString("fr-FR")}</strong>
                {application.lease_end_date ? <> avec une fin d'occupation au <strong>{new Date(application.lease_end_date).toLocaleDateString("fr-FR")}</strong>.</> : "."}
              </p>
              {application.lease_termination_reason ? (
                <p className="mt-2 rounded-xl bg-white/70 px-3 py-2 text-xs text-orange-900">
                  Motif: {application.lease_termination_reason}
                </p>
              ) : null}
            </div>
          </div>
        </Card>
      )}

      <Card className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-700">Documents du candidat</h2>
          <Badge className="rounded-full bg-slate-100 text-slate-700">{applicationDocuments.length}</Badge>
        </div>

        <div className="space-y-3">
          {applicationDocuments.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 px-3 py-4 text-center text-xs text-slate-500">
              Aucun document charge pour cette candidature.
            </p>
          ) : (
            applicationDocuments.map((doc) => (
              <div key={doc.id} className="rounded-2xl border border-slate-200 bg-slate-50 p-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold text-slate-900">{DOC_LABELS[doc.doc_type]}</p>
                    <p className="mt-1 text-xs text-slate-500">Upload le {new Date(doc.created_at).toLocaleDateString("fr-FR")}</p>
                  </div>
                  <Badge className={`rounded-full ${DOC_STATUS_BADGE[doc.status]}`}>{DOC_STATUS_LABEL[doc.status]}</Badge>
                </div>

                {doc.rejection_reason ? (
                  <p className="mt-2 rounded-xl bg-rose-100 px-2 py-1 text-xs text-rose-700">Motif: {doc.rejection_reason}</p>
                ) : null}

                {doc.file_path ? (
                  <Button
                    type="button"
                    variant="outline"
                    className="mt-2 rounded-xl"
                    onClick={() => void openSecureDocument(doc)}
                    disabled={openingDocId === doc.id}
                  >
                    <ExternalLink className="mr-1.5 h-3.5 w-3.5" />
                    {openingDocId === doc.id ? "Ouverture..." : "Ouvrir (lien securise)"}
                  </Button>
                ) : null}

                {doc.status !== "verified" ? (
                  <div className="mt-3 space-y-2">
                    <Input
                      placeholder="Motif de refus"
                      value={rejectReasonById[doc.id] ?? doc.rejection_reason ?? ""}
                      onChange={(event) =>
                        setRejectReasonById((prev) => ({
                          ...prev,
                          [doc.id]: event.target.value,
                        }))
                      }
                      className="rounded-xl bg-white"
                    />
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        className="rounded-xl bg-emerald-600 hover:bg-emerald-700"
                        disabled={updatingDocumentId === doc.id}
                        onClick={() => void updateDocumentStatus(doc, "verified")}
                      >
                        {updatingDocumentId === doc.id ? "Enregistrement..." : "Valider"}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        className="rounded-xl border-rose-300 text-rose-700 hover:bg-rose-50"
                        disabled={updatingDocumentId === doc.id}
                        onClick={() => void updateDocumentStatus(doc, "rejected")}
                      >
                        {updatingDocumentId === doc.id ? "Enregistrement..." : "Refuser"}
                      </Button>
                    </div>
                  </div>
                ) : null}
              </div>
            ))
          )}
        </div>
      </Card>

      <div>
        <Button type="button" variant="outline" className="rounded-xl" onClick={() => navigate("/owner/applications")}>Retour aux candidatures</Button>
      </div>

      {/* ── Full acceptance modal ── */}
      {showFullAcceptModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <Card className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl">
            <h2 className="text-lg font-semibold text-slate-900">Acceptation totale</h2>
            <p className="mt-2 text-sm text-slate-600">
              En confirmant, vous acceptez definitivement ce locataire pour votre bien. Vous disposez de{" "}
              <strong>7 jours</strong> pour retracter cette decision. Passe ce delai, l'appartement
              sera officiellement marque <strong>Occupe</strong> et les autres candidatures seront
              automatiquement fermees.
            </p>

            <div className="mt-5">
              <label htmlFor="key-handover-date" className="text-xs font-semibold uppercase tracking-wider text-slate-700">
                Date de remise des cles *
              </label>
              <input
                id="key-handover-date"
                type="date"
                value={keyHandoverDateInput}
                onChange={(e) => setKeyHandoverDateInput(e.target.value)}
                min={new Date().toISOString().split("T")[0]}
                className="mt-2 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
            </div>

            <div className="mt-5">
              <label htmlFor="lease-duration-modal" className="text-xs font-semibold uppercase tracking-wider text-slate-700">
                Durée du bail (mois) *
              </label>
              <input
                id="lease-duration-modal"
                type="number"
                min={1}
                step={1}
                value={durationMonthsInput}
                onChange={(e) => setDurationMonthsInput(e.target.value)}
                className="mt-2 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
              <p className="mt-1 text-xs text-slate-500">
                La fin de bail sera recalculée automatiquement à partir de la date de remise des clés.
              </p>
            </div>

            <div className="mt-5 flex flex-wrap gap-3">
              <Button
                type="button"
                className="rounded-xl bg-teal-600 hover:bg-teal-700"
                onClick={() => void fullyAcceptCandidature()}
                disabled={actionBusy || !keyHandoverDateInput || !durationMonthsInput}
              >
                <KeyRound className="mr-1.5 h-4 w-4" />
                {actionBusy ? "Enregistrement..." : "Confirmer l'acceptation totale"}
              </Button>
              <Button
                type="button"
                variant="outline"
                className="rounded-xl"
                onClick={() => setShowFullAcceptModal(false)}
                disabled={actionBusy}
              >
                Annuler
              </Button>
            </div>
          </Card>
        </div>
      )}

      {showTerminateLeaseModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <Card className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl">
            <h2 className="text-lg font-semibold text-slate-900">Clôturer l'occupation</h2>
            <p className="mt-2 text-sm text-slate-600">
              Cette action sort le locataire du logement, coupe l'accès locataire au bien et libère l'appartement côté candidatures.
            </p>

            <div className="mt-5 space-y-4">
              <div>
                <label htmlFor="termination-exit-date" className="text-xs font-semibold uppercase tracking-wider text-slate-700">
                  Date de sortie *
                </label>
                <input
                  id="termination-exit-date"
                  type="date"
                  value={terminationExitDateInput}
                  onChange={(e) => setTerminationExitDateInput(e.target.value)}
                  min={application.lease_start_date ?? undefined}
                  className="mt-2 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-orange-500"
                />
              </div>

              <div>
                <label htmlFor="termination-reason" className="text-xs font-semibold uppercase tracking-wider text-slate-700">
                  Motif
                </label>
                <textarea
                  id="termination-reason"
                  value={terminationReasonInput}
                  onChange={(e) => setTerminationReasonInput(e.target.value)}
                  rows={4}
                  placeholder="Ex: résiliation anticipée, impayés, départ confirmé..."
                  className="mt-2 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-orange-500"
                />
              </div>
            </div>

            <div className="mt-5 flex flex-wrap gap-3">
              <Button
                type="button"
                className="rounded-xl bg-orange-600 hover:bg-orange-700"
                onClick={() => void terminateLease()}
                disabled={actionBusy || !terminationExitDateInput}
              >
                <XCircle className="mr-1.5 h-4 w-4" />
                {actionBusy ? "Enregistrement..." : "Confirmer la sortie"}
              </Button>
              <Button
                type="button"
                variant="outline"
                className="rounded-xl"
                onClick={() => setShowTerminateLeaseModal(false)}
                disabled={actionBusy}
              >
                Annuler
              </Button>
            </div>
          </Card>
        </div>
      )}
    </section>
  );
}
