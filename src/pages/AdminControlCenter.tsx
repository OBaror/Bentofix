import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  BadgeCheck,
  ExternalLink,
  FileCheck2,
  FileText,
  Gavel,
  Loader2,
  MinusCircle,
  RefreshCcw,
  ShieldAlert,
  Wallet,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/lib/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { invokeAuthedFunction } from "@/lib/invokeAuthedFunction";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

type TicketRow = {
  id: string;
  title: string;
  description: string | null;
  status: string;
  user_id: string;
  owner_id: string | null;
  provider_id: string | null;
  property_id: string | null;
  created_at: string;
  updated_at: string | null;
};

type QuoteRow = {
  id: string;
  ticket_id: string;
};

type InvoiceRow = {
  id: string;
  quote_id: string | null;
  maintenance_ticket_id: string | null;
  owner_id: string;
  provider_id: string;
  property_id: string | null;
  amount: number;
  status: string;
  paid_at: string | null;
  created_at: string;
  stripe_receipt_url: string | null;
};

type InterventionReportRow = {
  id: string;
  ticket_id: string;
  before_photos: string[];
  after_photos: string[];
  observations: string;
  report_status: string;
  created_at: string;
};

type RentalDocumentRow = {
  id: string;
  tenant_user_id: string;
  property_id: string | null;
  application_id: string | null;
  doc_type: string;
  status: "pending" | "verified" | "rejected";
  rejection_reason: string | null;
  file_path: string | null;
  reviewed_at: string | null;
  created_at: string;
};

type ApplicationRow = {
  id: string;
  tenant_id: string;
  property_id: string;
  status: string;
  created_at: string;
  entry_date: string | null;
};

type ProfileRow = {
  id: string;
  user_id: string;
  full_name: string | null;
  document_status: string | null;
  bento_score: number | null;
  role_text: string | null;
  status: string | null;
};

type PropertyRow = {
  id: string;
  title: string | null;
  address: string | null;
};

type AdminLogRow = {
  id: string;
  action: string;
  entity_type: string;
  entity_id: string | null;
  target_user_id: string | null;
  target_profile_id: string | null;
  details: Record<string, unknown> | null;
  created_at: string;
};

type DisputeTicket = TicketRow & {
  property?: PropertyRow | null;
  tenantProfile?: ProfileRow | null;
  ownerProfile?: ProfileRow | null;
  providerProfile?: ProfileRow | null;
  invoice?: InvoiceRow | null;
  interventionReport?: InterventionReportRow | null;
};

type DossierGroup = {
  key: string;
  tenantUserId: string;
  propertyId: string | null;
  application?: ApplicationRow | null;
  property?: PropertyRow | null;
  tenantProfile?: ProfileRow | null;
  documents: RentalDocumentRow[];
  created_at: string;
};

type JusticeActionResponse = {
  success?: boolean;
  message?: string;
};

const adminDb = supabase as unknown as {
  from: (table: string) => {
    select: (columns: string) => {
      in: (column: string, values: string[]) => Promise<{ data: unknown[] | null; error: { message: string } | null }>;
      order: (column: string, opts?: { ascending?: boolean }) => Promise<{ data: unknown[] | null; error: { message: string } | null }>;
      maybeSingle: () => Promise<{ data: unknown | null; error: { message: string } | null }>;
      limit: (count: number) => {
        order: (column: string, opts?: { ascending?: boolean }) => Promise<{ data: unknown[] | null; error: { message: string } | null }>;
      };
      eq: (column: string, value: string) => {
        order: (column: string, opts?: { ascending?: boolean }) => {
          limit: (count: number) => {
            maybeSingle: () => Promise<{ data: unknown | null; error: { message: string } | null }>;
          };
        };
      };
    };
  };
  storage: typeof supabase.storage;
};

const DOC_LABELS: Record<string, string> = {
  identity: "Pièce d'identité",
  payslip: "Fiche de paie",
  tax_notice: "Avis d'imposition",
  lease: "Bail",
};

function getStrictAdminRole(user: unknown) {
  const candidate = user as {
    app_metadata?: Record<string, unknown>;
    raw_app_metadata?: Record<string, unknown>;
    raw_app_meta_data?: Record<string, unknown>;
  } | null;

  const role =
    candidate?.raw_app_metadata?.role ??
    candidate?.raw_app_meta_data?.role ??
    candidate?.app_metadata?.role;

  return typeof role === "string" ? role.toLowerCase() : "";
}

function formatDateTime(value: string | null | undefined) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("fr-FR", {
    dateStyle: "short",
    timeStyle: "short",
  });
}

function formatCurrency(amount: number | null | undefined) {
  return new Intl.NumberFormat("fr-FR", {
    style: "currency",
    currency: "EUR",
    maximumFractionDigits: 2,
  }).format(Number(amount ?? 0));
}

function getTicketStatusBadge(status: string) {
  if (status === "dispute") return "bg-rose-100 text-rose-700 border-rose-200";
  if (status === "reported") return "bg-amber-100 text-amber-700 border-amber-200";
  if (status === "cancelled") return "bg-slate-100 text-slate-700 border-slate-200";
  if (status === "paid") return "bg-emerald-100 text-emerald-700 border-emerald-200";
  return "bg-sky-100 text-sky-700 border-sky-200";
}

function getInvoiceStatusBadge(status: string) {
  if (status === "paid") return "bg-emerald-100 text-emerald-700 border-emerald-200";
  if (status === "awaiting_payment") return "bg-amber-100 text-amber-700 border-amber-200";
  return "bg-slate-100 text-slate-700 border-slate-200";
}

function getActionLabel(action: string) {
  switch (action) {
    case "force_payment":
      return "Forcer le paiement";
    case "cancel_and_refund":
      return "Annuler & rembourser";
    case "validate_profile":
      return "Valider le profil";
    case "reject_profile":
      return "Rejeter le profil";
    case "manual_malus":
      return "Malus manuel";
    default:
      return action.replace(/_/g, " ");
  }
}

export default function AdminControlCenter() {
  const { user, profile, loading } = useAuth();
  const [pageLoading, setPageLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [disputes, setDisputes] = useState<DisputeTicket[]>([]);
  const [dossiers, setDossiers] = useState<DossierGroup[]>([]);
  const [logs, setLogs] = useState<AdminLogRow[]>([]);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [arbitrationNotes, setArbitrationNotes] = useState<Record<string, string>>({});
  const [rejectReasons, setRejectReasons] = useState<Record<string, string>>({});
  const [selectedMalusProfileId, setSelectedMalusProfileId] = useState<string>("");
  const [malusReason, setMalusReason] = useState("Fraude averee - malus manuel Bento-Justice");
  const [openingDocId, setOpeningDocId] = useState<string | null>(null);
  const [allProfiles, setAllProfiles] = useState<ProfileRow[]>([]);

  const strictAdminRole = getStrictAdminRole(user);
  const profileRole = typeof profile?.role_text === "string" ? profile.role_text.toLowerCase() : typeof profile?.role === "string" ? String(profile.role).toLowerCase() : "";
  const isAdminEligible = strictAdminRole === "admin" || strictAdminRole === "super_admin" || profileRole === "admin" || profileRole === "super_admin";

  const loadData = useCallback(async () => {
    if (!user?.id) {
      setPageLoading(false);
      return;
    }

    try {
      const isMissingSchemaError = (message: string | undefined) => {
        const normalized = String(message ?? "").toLowerCase();
        return normalized.includes("does not exist")
          || normalized.includes("could not find the table")
          || normalized.includes("schema cache")
          || normalized.includes("404")
          || normalized.includes("not found");
      };

      const selectOrdered = async (table: string, optional = false) => {
        const result = await (supabase as unknown as {
          from: (name: string) => {
            select: (columns: string) => {
              order: (column: string, opts?: { ascending?: boolean }) => Promise<{ data: Record<string, unknown>[] | null; error: { message?: string } | null }>;
            };
          };
        }).from(table).select("*").order("created_at", { ascending: false });

        if (result.error) {
          if (optional && isMissingSchemaError(result.error.message)) {
            return [] as Record<string, unknown>[];
          }

          throw new Error(result.error.message ?? `Lecture ${table} impossible`);
        }

        return result.data ?? [];
      };

      const selectPendingDocuments = async () => {
        const result = await (supabase as unknown as {
          from: (name: string) => {
            select: (columns: string) => {
              in: (column: string, values: string[]) => Promise<{ data: Record<string, unknown>[] | null; error: { message?: string } | null }>;
            };
          };
        }).from("rental_documents").select("*").in("status", ["pending"]);

        if (result.error) {
          throw new Error(result.error.message ?? "Lecture rental_documents impossible");
        }

        return result.data ?? [];
      };

      const [ticketRows, quoteRows, invoiceRows, reportRows, documentRows, applicationRows, auditLogRows] = await Promise.all([
        selectOrdered("tickets"),
        selectOrdered("quotes", true),
        selectOrdered("invoices", true),
        selectOrdered("intervention_reports", true),
        selectPendingDocuments(),
        selectOrdered("applications", true),
        selectOrdered("admin_logs", true),
      ]);

      const tickets = ticketRows
        .map((row) => ({
          id: String(row.id ?? ""),
          title: String(row.title ?? "Ticket sans titre"),
          description: typeof row.description === "string" ? row.description : null,
          status: String(row.status ?? ""),
          user_id: String(row.user_id ?? ""),
          owner_id: typeof row.owner_id === "string" ? row.owner_id : null,
          provider_id: typeof row.provider_id === "string" ? row.provider_id : null,
          property_id: typeof row.property_id === "string" ? row.property_id : null,
          created_at: String(row.created_at ?? new Date(0).toISOString()),
          updated_at: typeof row.updated_at === "string" ? row.updated_at : null,
        }))
        .filter((ticket) => ticket.status === "dispute" || ticket.status === "reported");
      const quotes = quoteRows.map((row) => ({
        id: String(row.id ?? ""),
        ticket_id: String(row.ticket_id ?? ""),
      } satisfies QuoteRow));
      const invoices = invoiceRows.map((row) => ({
        id: String(row.id ?? ""),
        quote_id: typeof row.quote_id === "string" ? row.quote_id : null,
        maintenance_ticket_id: typeof row.maintenance_ticket_id === "string" ? row.maintenance_ticket_id : null,
        owner_id: String(row.owner_id ?? ""),
        provider_id: String(row.provider_id ?? ""),
        property_id: typeof row.property_id === "string" ? row.property_id : null,
        amount: Number(row.amount ?? 0),
        status: String(row.status ?? "unknown"),
        paid_at: typeof row.paid_at === "string" ? row.paid_at : null,
        created_at: String(row.created_at ?? new Date(0).toISOString()),
        stripe_receipt_url: typeof row.stripe_receipt_url === "string" ? row.stripe_receipt_url : null,
      } satisfies InvoiceRow));
      const reports = reportRows.map((row) => ({
        id: String(row.id ?? ""),
        ticket_id: String(row.ticket_id ?? ""),
        before_photos: Array.isArray(row.before_photos) ? row.before_photos.filter((value): value is string => typeof value === "string") : [],
        after_photos: Array.isArray(row.after_photos) ? row.after_photos.filter((value): value is string => typeof value === "string") : [],
        observations: typeof row.observations === "string" ? row.observations : "",
        report_status: typeof row.report_status === "string" ? row.report_status : "unknown",
        created_at: String(row.created_at ?? new Date(0).toISOString()),
      } satisfies InterventionReportRow));
      const documents = documentRows.map((row) => ({
        id: String(row.id ?? ""),
        tenant_user_id: String(row.tenant_user_id ?? ""),
        property_id: typeof row.property_id === "string" ? row.property_id : null,
        application_id: typeof row.application_id === "string" ? row.application_id : null,
        doc_type: String(row.doc_type ?? "document"),
        status: (row.status as RentalDocumentRow["status"]) ?? "pending",
        rejection_reason: typeof row.rejection_reason === "string" ? row.rejection_reason : null,
        file_path: typeof row.file_path === "string" ? row.file_path : null,
        reviewed_at: typeof row.reviewed_at === "string" ? row.reviewed_at : null,
        created_at: String(row.created_at ?? new Date(0).toISOString()),
      } satisfies RentalDocumentRow));
      const applications = applicationRows.map((row) => ({
        id: String(row.id ?? ""),
        tenant_id: String(row.tenant_id ?? ""),
        property_id: String(row.property_id ?? ""),
        status: String(row.status ?? "pending"),
        created_at: String(row.created_at ?? new Date(0).toISOString()),
        entry_date: typeof row.entry_date === "string" ? row.entry_date : null,
      } satisfies ApplicationRow));
      const auditLogs = auditLogRows.map((row) => ({
        id: String(row.id ?? ""),
        action: String(row.action ?? "unknown"),
        entity_type: String(row.entity_type ?? "unknown"),
        entity_id: typeof row.entity_id === "string" ? row.entity_id : null,
        target_user_id: typeof row.target_user_id === "string" ? row.target_user_id : null,
        target_profile_id: typeof row.target_profile_id === "string" ? row.target_profile_id : null,
        details: row.details && typeof row.details === "object" ? row.details as Record<string, unknown> : null,
        created_at: String(row.created_at ?? new Date(0).toISOString()),
      } satisfies AdminLogRow));

      const propertyIds = Array.from(
        new Set([
          ...tickets.map((ticket) => ticket.property_id).filter((value): value is string => Boolean(value)),
          ...documents.map((doc) => doc.property_id).filter((value): value is string => Boolean(value)),
          ...applications.map((application) => application.property_id).filter((value): value is string => Boolean(value)),
        ]),
      );

      const userIds = Array.from(
        new Set([
          ...tickets.map((ticket) => ticket.user_id),
          ...tickets.map((ticket) => ticket.owner_id).filter((value): value is string => Boolean(value)),
          ...tickets.map((ticket) => ticket.provider_id).filter((value): value is string => Boolean(value)),
          ...documents.map((doc) => doc.tenant_user_id),
          ...applications.map((application) => application.tenant_id),
        ]),
      );

      const [profilesResult, propertiesResult] = await Promise.all([
        userIds.length
          ? (supabase as unknown as {
              from: (name: string) => {
                select: (columns: string) => {
                  in: (column: string, values: string[]) => Promise<{ data: Record<string, unknown>[] | null; error: { message?: string } | null }>;
                };
              };
            }).from("profiles").select("*").in("user_id", userIds)
          : Promise.resolve({ data: [], error: null }),
        propertyIds.length
          ? (supabase as unknown as {
              from: (name: string) => {
                select: (columns: string) => {
                  in: (column: string, values: string[]) => Promise<{ data: Record<string, unknown>[] | null; error: { message?: string } | null }>;
                };
              };
            }).from("properties").select("*").in("id", propertyIds)
          : Promise.resolve({ data: [], error: null }),
      ]);

      if (profilesResult.error) throw new Error(profilesResult.error.message ?? "Lecture profiles impossible");
      if (propertiesResult.error) throw new Error(propertiesResult.error.message ?? "Lecture properties impossible");

      const profiles = ((profilesResult.data ?? []) as Record<string, unknown>[]).map((row) => ({
        id: String(row.id ?? ""),
        user_id: String((row.user_id ?? row.id) ?? ""),
        full_name: typeof row.full_name === "string" ? row.full_name : null,
        document_status: typeof row.document_status === "string" ? row.document_status : null,
        bento_score: typeof row.bento_score === "number" ? row.bento_score : Number(row.bento_score ?? 0),
        role_text: typeof row.role_text === "string" ? row.role_text : null,
        status: typeof row.status === "string" ? row.status : null,
      } satisfies ProfileRow));
      const properties = ((propertiesResult.data ?? []) as Record<string, unknown>[]).map((row) => ({
        id: String(row.id ?? ""),
        title: typeof row.title === "string" ? row.title : null,
        address: typeof row.address === "string" ? row.address : null,
      } satisfies PropertyRow));

      const profilesByUserId = new Map(profiles.map((profile) => [profile.user_id, profile]));
      const propertiesById = new Map(properties.map((property) => [property.id, property]));
      const applicationById = new Map(applications.map((application) => [application.id, application]));
      const quoteIdByTicket = new Map(quotes.map((quote) => [quote.ticket_id, quote.id]));
      const latestReportByTicket = new Map<string, InterventionReportRow>();

      for (const report of reports) {
        if (!latestReportByTicket.has(report.ticket_id)) {
          latestReportByTicket.set(report.ticket_id, report);
        }
      }

      const disputeRows = tickets.map((ticket) => {
        const directInvoice = invoices.find((invoice) => invoice.quote_id === quoteIdByTicket.get(ticket.id))
          ?? invoices.find((invoice) => invoice.maintenance_ticket_id === ticket.id)
          ?? invoices.find((invoice) =>
            invoice.provider_id === ticket.provider_id
            && invoice.owner_id === ticket.owner_id
            && invoice.property_id === ticket.property_id,
          )
          ?? null;

        return {
          ...ticket,
          property: ticket.property_id ? (propertiesById.get(ticket.property_id) ?? null) : null,
          tenantProfile: profilesByUserId.get(ticket.user_id) ?? null,
          ownerProfile: ticket.owner_id ? (profilesByUserId.get(ticket.owner_id) ?? null) : null,
          providerProfile: ticket.provider_id ? (profilesByUserId.get(ticket.provider_id) ?? null) : null,
          invoice: directInvoice,
          interventionReport: latestReportByTicket.get(ticket.id) ?? null,
        } satisfies DisputeTicket;
      });

      const dossiersMap = new Map<string, DossierGroup>();
      for (const document of documents) {
        const application = document.application_id ? (applicationById.get(document.application_id) ?? null) : null;
        const key = application?.id ?? `${document.tenant_user_id}:${document.property_id ?? "none"}`;

        const existing = dossiersMap.get(key);
        if (existing) {
          existing.documents.push(document);
          if (new Date(document.created_at).getTime() > new Date(existing.created_at).getTime()) {
            existing.created_at = document.created_at;
          }
          continue;
        }

        dossiersMap.set(key, {
          key,
          tenantUserId: document.tenant_user_id,
          propertyId: application?.property_id ?? document.property_id ?? null,
          application,
          property: application?.property_id ? (propertiesById.get(application.property_id) ?? null) : document.property_id ? (propertiesById.get(document.property_id) ?? null) : null,
          tenantProfile: profilesByUserId.get(document.tenant_user_id) ?? null,
          documents: [document],
          created_at: document.created_at,
        });
      }

      setDisputes(disputeRows.sort((left, right) => new Date(right.created_at).getTime() - new Date(left.created_at).getTime()));
      setDossiers(Array.from(dossiersMap.values()).sort((left, right) => new Date(right.created_at).getTime() - new Date(left.created_at).getTime()));
      setLogs(auditLogs);

      setSelectedMalusProfileId((current) => {
        if (current && profiles.some((profile) => profile.id === current)) {
          return current;
        }

        return profiles[0]?.id ?? "";
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Erreur inconnue";
      toast.error(`Chargement Bento-Justice impossible: ${message}`);
    } finally {
      setPageLoading(false);
      setRefreshing(false);
    }
  }, [user?.id]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  // On veut tous les profils pour la liste déroulante du malus manuel
  useEffect(() => {
    const fetchAllProfiles = async () => {
      const { data, error } = await (supabase as any)
        .from("profiles")
        .select("*");
      if (!error && Array.isArray(data)) {
        setAllProfiles(
          data.map((row: any) => ({
            id: String(row.id ?? ""),
            user_id: String((row.user_id ?? row.id) ?? ""),
            full_name: typeof row.full_name === "string" ? row.full_name : null,
            document_status: typeof row.document_status === "string" ? row.document_status : null,
            bento_score: typeof row.bento_score === "number" ? row.bento_score : Number(row.bento_score ?? 0),
            role_text: typeof row.role_text === "string" ? row.role_text : null,
            status: typeof row.status === "string" ? row.status : null,
          }))
        );
      }
    };
    fetchAllProfiles();
  }, []);

  const knownProfiles = useMemo(() => {
    return allProfiles.sort((left, right) => (left.full_name ?? "").localeCompare(right.full_name ?? ""));
  }, [allProfiles]);

  const arbitrationReadyCount = useMemo(
    () => disputes.filter((dispute) => dispute.invoice || dispute.interventionReport).length,
    [disputes],
  );

  const pendingVerificationCount = useMemo(
    () => dossiers.filter((dossier) => dossier.tenantProfile?.status === "pending_verification" || dossier.tenantProfile?.document_status !== "verified").length,
    [dossiers],
  );

  const refresh = async () => {
    setRefreshing(true);
    await loadData();
  };

  const runJusticeAction = async (actionKey: string, body: Record<string, unknown>) => {
    setBusyKey(actionKey);
    try {
      const result = await invokeAuthedFunction<JusticeActionResponse>("admin-bento-justice", body);
      toast.success(result?.message ?? "Action admin executee.");
      await loadData();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Action admin impossible.");
    } finally {
      setBusyKey(null);
    }
  };

  const handleForcePayment = async (dispute: DisputeTicket) => {
    if (!dispute.invoice) {
      toast.error("Aucune facture rattachee a ce litige.");
      return;
    }

    await runJusticeAction(`force:${dispute.id}`, {
      action: "force_payment",
      invoiceId: dispute.invoice.id,
      ticketId: dispute.id,
      note: arbitrationNotes[dispute.id]?.trim() || null,
    });
  };

  const handleRefund = async (dispute: DisputeTicket) => {
    if (!dispute.invoice) {
      toast.error("Aucune facture rattachee a ce litige.");
      return;
    }

    await runJusticeAction(`refund:${dispute.id}`, {
      action: "cancel_and_refund",
      invoiceId: dispute.invoice.id,
      ticketId: dispute.id,
      note: arbitrationNotes[dispute.id]?.trim() || null,
    });
  };

  const handleDossierDecision = async (dossier: DossierGroup, decision: "verified" | "rejected") => {
    if (decision === "rejected" && !rejectReasons[dossier.key]?.trim()) {
      toast.error("Un motif est requis pour rejeter le profil.");
      return;
    }

    await runJusticeAction(`dossier:${decision}:${dossier.key}`, {
      action: "review_document",
      tenantUserId: dossier.tenantUserId,
      documentIds: dossier.documents.map((document) => document.id),
      decision,
      reason: decision === "rejected" ? rejectReasons[dossier.key]?.trim() || null : null,
      applicationId: dossier.application?.id ?? null,
    });
  };

  const handleManualMalus = async () => {
    if (!selectedMalusProfileId) {
      toast.error("Selectionnez un profil pour appliquer le malus.");
      return;
    }

    await runJusticeAction(`malus:${selectedMalusProfileId}`, {
      action: "manual_malus",
      targetProfileId: selectedMalusProfileId,
      reason: malusReason.trim() || "Fraude averee - malus manuel Bento-Justice",
    });
  };

  const openSecureDocument = async (document: RentalDocumentRow) => {
    if (!document.file_path) {
      toast.error("Aucun PDF securise disponible pour ce document.");
      return;
    }

    setOpeningDocId(document.id);

    const { data, error } = await adminDb.storage
      .from("rental-documents")
      .createSignedUrl(document.file_path, 60, { download: false });

    if (error || !data?.signedUrl) {
      toast.error(`Ouverture impossible: ${error?.message ?? "lien signe indisponible"}`);
      setOpeningDocId(null);
      return;
    }

    window.open(data.signedUrl, "_blank", "noopener,noreferrer");
    setOpeningDocId(null);
  };

  if (!loading && !isAdminEligible) {
    return (
      <div className="p-4 md:p-8">
        <Card className="rounded-[24px] border-rose-200 bg-rose-50 shadow-sm">
          <CardHeader>
            <CardTitle className="text-xl text-rose-800">Acces admin requis</CardTitle>
            <CardDescription className="text-rose-700">
              Bento-Justice est reserve aux comptes admin. Sur cet environnement, les metadonnees Auth peuvent etre en retard sur le profil, mais aucun renvoi automatique vers l'accueil n'est effectue tant que le diagnostic n'est pas clair.
            </CardDescription>
          </CardHeader>
        </Card>
      </div>
    );
  }

  if (loading || pageLoading) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <div className="inline-flex items-center gap-3 rounded-2xl border border-border bg-card px-4 py-3 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          Chargement du centre Bento-Justice...
        </div>
      </div>
    );
  }

  return (
    <section className="space-y-6 p-4 md:p-8">
      <Card className="overflow-hidden rounded-[28px] border-slate-200 bg-gradient-to-br from-slate-950 via-slate-900 to-rose-950 text-white shadow-xl">
        <CardHeader className="gap-4 md:flex-row md:items-end md:justify-between">
          <div>
            <Badge className="border-white/15 bg-white/10 text-white">
              <ShieldAlert className="mr-1.5 h-3.5 w-3.5" />
              Bento-Justice
            </Badge>
            <CardTitle className="mt-3 text-3xl font-semibold tracking-tight">Admin Control Center</CardTitle>
            <CardDescription className="mt-2 max-w-2xl text-slate-300">
              Centre de supervision critique: litiges, verification documentaire, arbitrages financiers et audit complet des actions admin.
            </CardDescription>
          </div>
          <Button
            type="button"
            variant="secondary"
            className="rounded-xl bg-white text-slate-900 hover:bg-slate-100"
            onClick={() => void refresh()}
            disabled={refreshing}
          >
            <RefreshCcw className={`mr-2 h-4 w-4 ${refreshing ? "animate-spin" : ""}`} />
            Actualiser
          </Button>
        </CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-4">
          <Card className="rounded-2xl border-white/10 bg-white/5 text-white shadow-none">
            <CardContent className="p-5">
              <p className="text-xs uppercase tracking-[0.2em] text-slate-300">Litiges</p>
              <p className="mt-3 text-3xl font-semibold">{disputes.length}</p>
              <p className="mt-1 text-sm text-slate-300">Tickets `dispute` ou escalades legacy `reported`.</p>
            </CardContent>
          </Card>
          <Card className="rounded-2xl border-white/10 bg-white/5 text-white shadow-none">
            <CardContent className="p-5">
              <p className="text-xs uppercase tracking-[0.2em] text-slate-300">Profils a verifier</p>
              <p className="mt-3 text-3xl font-semibold">{pendingVerificationCount}</p>
              <p className="mt-1 text-sm text-slate-300">Dossiers avec documents en attente ou statut de verification ouvert.</p>
            </CardContent>
          </Card>
          <Card className="rounded-2xl border-white/10 bg-white/5 text-white shadow-none">
            <CardContent className="p-5">
              <p className="text-xs uppercase tracking-[0.2em] text-slate-300">Arbitrages</p>
              <p className="mt-3 text-3xl font-semibold">{arbitrationReadyCount}</p>
              <p className="mt-1 text-sm text-slate-300">Factures ou preuves disponibles pour une decision admin immediate.</p>
            </CardContent>
          </Card>
          <Card className="rounded-2xl border-white/10 bg-white/5 text-white shadow-none">
            <CardContent className="p-5">
              <p className="text-xs uppercase tracking-[0.2em] text-slate-300">Audit recent</p>
              <p className="mt-3 text-3xl font-semibold">{logs.length}</p>
              <p className="mt-1 text-sm text-slate-300">Dernieres actions admin journalisees dans `admin_logs`.</p>
            </CardContent>
          </Card>
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
        <Card className="rounded-[24px] border-slate-200 shadow-sm">
          <CardHeader>
            <CardTitle className="text-xl">Alertes critiques Bento</CardTitle>
            <CardDescription>Vue priorisee pour agir d'abord sur les blocages a impact financier ou locatif.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {disputes.length === 0 && dossiers.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-border bg-muted/20 px-4 py-8 text-center text-sm text-muted-foreground">
                Aucun signal critique pour le moment.
              </div>
            ) : null}

            {disputes.slice(0, 3).map((dispute) => {
              const proofCount = (dispute.interventionReport?.before_photos.length ?? 0) + (dispute.interventionReport?.after_photos.length ?? 0);

              return (
                <div key={dispute.id} className="rounded-2xl border border-rose-200 bg-rose-50/60 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <p className="text-base font-semibold text-slate-900">{dispute.title}</p>
                        <Badge className={`border ${getTicketStatusBadge(dispute.status)}`}>{dispute.status}</Badge>
                      </div>
                      <p className="mt-1 text-sm text-slate-600">{dispute.property?.title ?? "Bien non renseigne"}</p>
                    </div>
                    <Badge className="border border-rose-200 bg-white text-rose-700">
                      <Gavel className="mr-1.5 h-3.5 w-3.5" />
                      {proofCount} preuve(s)
                    </Badge>
                  </div>
                  <p className="mt-3 text-sm text-slate-700">
                    {proofCount > 0
                      ? "Litige avec preuve photo disponible: une decision de paiement ou remboursement peut etre prise." 
                      : "Litige sans preuve photo exploitable: verifier le rapport prestataire avant arbitrage."}
                  </p>
                </div>
              );
            })}

            {dossiers.slice(0, 2).map((dossier) => (
              <div key={dossier.key} className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-base font-semibold text-slate-900">{dossier.tenantProfile?.full_name ?? dossier.tenantUserId}</p>
                    <p className="text-sm text-slate-600">{dossier.documents.length} document(s) a verifier</p>
                  </div>
                  <Badge className="border border-amber-200 bg-white text-amber-700">
                    <FileCheck2 className="mr-1.5 h-3.5 w-3.5" />
                    pending_verification
                  </Badge>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>

      </div>

      <Tabs defaultValue="litiges" className="space-y-4">
        <TabsList className="rounded-2xl">
          <TabsTrigger value="litiges">Litiges</TabsTrigger>
          <TabsTrigger value="documents">Documents</TabsTrigger>
          <TabsTrigger value="audit">Audit</TabsTrigger>
        </TabsList>

        <TabsContent value="litiges">
          <div className="grid gap-4">
            {disputes.length === 0 ? (
              <Card className="rounded-[24px] border-slate-200 shadow-sm">
                <CardContent className="p-8 text-center text-sm text-muted-foreground">Aucun ticket en litige a traiter.</CardContent>
              </Card>
            ) : (
              disputes.map((dispute) => {
                const proofCount = (dispute.interventionReport?.before_photos.length ?? 0) + (dispute.interventionReport?.after_photos.length ?? 0);
                const forceBusy = busyKey === `force:${dispute.id}`;
                const refundBusy = busyKey === `refund:${dispute.id}`;

                return (
                  <Card key={dispute.id} className="rounded-[24px] border-slate-200 shadow-sm">
                    <CardHeader>
                      <div className="flex flex-wrap items-start justify-between gap-4">
                        <div>
                          <div className="flex items-center gap-2">
                            <CardTitle className="text-xl">{dispute.title}</CardTitle>
                            <Badge className={`border ${getTicketStatusBadge(dispute.status)}`}>{dispute.status}</Badge>
                          </div>
                          <CardDescription className="mt-2">
                            {dispute.property?.title ?? "Bien non renseigne"} · locataire {dispute.tenantProfile?.full_name ?? "N/A"} · prestataire {dispute.providerProfile?.full_name ?? "N/A"}
                          </CardDescription>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {dispute.invoice ? (
                            <Badge className={`border ${getInvoiceStatusBadge(dispute.invoice.status)}`}>
                              <Wallet className="mr-1.5 h-3.5 w-3.5" />
                              {formatCurrency(dispute.invoice.amount)} · {dispute.invoice.status}
                            </Badge>
                          ) : (
                            <Badge className="border border-slate-200 bg-slate-100 text-slate-700">Facture manquante</Badge>
                          )}
                          <Badge className="border border-slate-200 bg-slate-100 text-slate-700">{proofCount} photo(s)</Badge>
                        </div>
                      </div>
                    </CardHeader>
                    <CardContent className="space-y-4">
                      {dispute.description ? <p className="text-sm text-slate-700">{dispute.description}</p> : null}

                      <div className="grid gap-4 md:grid-cols-3">
                        <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                          <p className="text-xs uppercase tracking-[0.18em] text-slate-500">Ticket</p>
                          <p className="mt-2 text-sm text-slate-700">Ouvert le {formatDateTime(dispute.created_at)}</p>
                          <p className="mt-1 text-sm text-slate-700">Derniere maj {formatDateTime(dispute.updated_at)}</p>
                        </div>
                        <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                          <p className="text-xs uppercase tracking-[0.18em] text-slate-500">Preuve d'intervention</p>
                          <p className="mt-2 text-sm text-slate-700">Statut rapport: {dispute.interventionReport?.report_status ?? "aucun"}</p>
                          <p className="mt-1 text-sm text-slate-700">Dernier rapport: {formatDateTime(dispute.interventionReport?.created_at)}</p>
                        </div>
                        <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                          <p className="text-xs uppercase tracking-[0.18em] text-slate-500">Facturation</p>
                          <p className="mt-2 text-sm text-slate-700">Facture: {dispute.invoice?.id.slice(0, 8) ?? "-"}</p>
                          <p className="mt-1 text-sm text-slate-700">Paiement: {formatDateTime(dispute.invoice?.paid_at)}</p>
                        </div>
                      </div>

                      <Textarea
                        rows={3}
                        value={arbitrationNotes[dispute.id] ?? ""}
                        onChange={(event) =>
                          setArbitrationNotes((current) => ({
                            ...current,
                            [dispute.id]: event.target.value,
                          }))
                        }
                        placeholder="Note d'arbitrage admin (preuve, no-show, contexte Stripe, etc.)"
                      />

                      <div className="flex flex-wrap gap-2">
                        <Button
                          type="button"
                          className="rounded-xl bg-emerald-600 hover:bg-emerald-700"
                          disabled={forceBusy || !dispute.invoice}
                          onClick={() => void handleForcePayment(dispute)}
                        >
                          {forceBusy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <BadgeCheck className="mr-2 h-4 w-4" />}
                          Forcer le Paiement
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          className="rounded-xl border-rose-300 text-rose-700 hover:bg-rose-50"
                          disabled={refundBusy || !dispute.invoice}
                          onClick={() => void handleRefund(dispute)}
                        >
                          {refundBusy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <XCircle className="mr-2 h-4 w-4" />}
                          Annuler & Rembourser
                        </Button>
                        {dispute.providerProfile ? (
                          <Button
                            type="button"
                            variant="outline"
                            className="rounded-xl"
                            onClick={() => {
                              setSelectedMalusProfileId(dispute.providerProfile?.id ?? "");
                              setMalusReason(`Fraude averee - litige ticket ${dispute.id.slice(0, 8)}`);
                              toast.info("Le malus prestataire est precharge dans le panneau de droite.");
                            }}
                          >
                            Preparer malus prestataire
                          </Button>
                        ) : null}
                      </div>
                    </CardContent>
                  </Card>
                );
              })
            )}
          </div>
        </TabsContent>

        <TabsContent value="documents">
          <div className="grid gap-4 lg:grid-cols-2">
            {dossiers.length === 0 ? (
              <Card className="rounded-[24px] border-slate-200 shadow-sm lg:col-span-2">
                <CardContent className="p-8 text-center text-sm text-muted-foreground">Aucun profil en attente de verification documentaire.</CardContent>
              </Card>
            ) : (
              dossiers.map((dossier) => {
                const decisionBusy = busyKey?.includes(`dossier:`) && busyKey.endsWith(dossier.key);

                return (
                  <Card key={dossier.key} className="rounded-[24px] border-slate-200 shadow-sm">
                    <CardHeader>
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <CardTitle className="text-xl">{dossier.tenantProfile?.full_name ?? dossier.tenantUserId}</CardTitle>
                          <CardDescription className="mt-2">
                            {dossier.property?.title ?? "Bien non renseigne"} · dossier ouvert le {formatDateTime(dossier.created_at)}
                          </CardDescription>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <Badge className="border border-amber-200 bg-amber-100 text-amber-700">
                            {dossier.tenantProfile?.document_status ?? "pending"}
                          </Badge>
                          <Badge className="border border-slate-200 bg-slate-100 text-slate-700">
                            BentoScore {dossier.tenantProfile?.bento_score ?? 60}
                          </Badge>
                        </div>
                      </div>
                    </CardHeader>
                    <CardContent className="space-y-4">
                      <div className="space-y-3">
                        {dossier.documents.map((document) => (
                          <div key={document.id} className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                            <div className="flex items-start justify-between gap-3">
                              <div>
                                <p className="text-sm font-semibold text-slate-900">{DOC_LABELS[document.doc_type] ?? document.doc_type}</p>
                                <p className="mt-1 text-xs text-slate-500">Document #{document.id.slice(0, 8)} · {document.status}</p>
                              </div>
                              {document.file_path ? (
                                <Button
                                  type="button"
                                  variant="outline"
                                  className="rounded-xl"
                                  disabled={openingDocId === document.id}
                                  onClick={() => void openSecureDocument(document)}
                                >
                                  {openingDocId === document.id ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <ExternalLink className="mr-2 h-4 w-4" />}
                                  Ouvrir le PDF
                                </Button>
                              ) : (
                                <Badge className="border border-slate-200 bg-white text-slate-700">
                                  <FileText className="mr-1.5 h-3.5 w-3.5" />
                                  Fichier absent
                                </Badge>
                              )}
                            </div>
                            {document.rejection_reason ? (
                              <p className="mt-3 rounded-xl bg-rose-100 px-3 py-2 text-xs text-rose-700">Motif precedent: {document.rejection_reason}</p>
                            ) : null}
                          </div>
                        ))}
                      </div>

                      <Input
                        value={rejectReasons[dossier.key] ?? ""}
                        onChange={(event) =>
                          setRejectReasons((current) => ({
                            ...current,
                            [dossier.key]: event.target.value,
                          }))
                        }
                        placeholder="Motif si rejet du profil"
                        className="rounded-xl"
                      />

                      <div className="flex flex-wrap gap-2">
                        <Button
                          type="button"
                          className="rounded-xl bg-emerald-600 hover:bg-emerald-700"
                          disabled={decisionBusy}
                          onClick={() => void handleDossierDecision(dossier, "verified")}
                        >
                          <BadgeCheck className="mr-2 h-4 w-4" />
                          Valider le Profil
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          className="rounded-xl border-rose-300 text-rose-700 hover:bg-rose-50"
                          disabled={decisionBusy}
                          onClick={() => void handleDossierDecision(dossier, "rejected")}
                        >
                          <XCircle className="mr-2 h-4 w-4" />
                          Rejeter
                        </Button>
                        {dossier.tenantProfile ? (
                          <Button
                            type="button"
                            variant="outline"
                            className="rounded-xl"
                            onClick={() => {
                              setSelectedMalusProfileId(dossier.tenantProfile?.id ?? "");
                              setMalusReason(`Fraude averee - dossier locataire ${dossier.tenantProfile?.full_name ?? dossier.tenantUserId}`);
                              toast.info("Le malus locataire est precharge dans le panneau de droite.");
                            }}
                          >
                            Preparer malus -50
                          </Button>
                        ) : null}
                      </div>
                    </CardContent>
                  </Card>
                );
              })
            )}
          </div>
        </TabsContent>

        <TabsContent value="audit">
          <Card className="rounded-[24px] border-slate-200 shadow-sm">
            <CardHeader>
              <CardTitle className="text-xl">Journal admin</CardTitle>
              <CardDescription>Trace centralisee des actions critiques avec cible, entite et horodatage.</CardDescription>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead>Action</TableHead>
                    <TableHead>Entite</TableHead>
                    <TableHead>Cible</TableHead>
                    <TableHead>Details</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {logs.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={5} className="py-8 text-center text-sm text-muted-foreground">
                        Aucun log admin disponible.
                      </TableCell>
                    </TableRow>
                  ) : (
                    logs.map((log) => (
                      <TableRow key={log.id}>
                        <TableCell>{formatDateTime(log.created_at)}</TableCell>
                        <TableCell>
                          <Badge className="border border-slate-200 bg-slate-100 text-slate-700">{getActionLabel(log.action)}</Badge>
                        </TableCell>
                        <TableCell>{log.entity_type}{log.entity_id ? ` #${log.entity_id.slice(0, 8)}` : ""}</TableCell>
                        <TableCell>{log.target_profile_id?.slice(0, 8) ?? log.target_user_id?.slice(0, 8) ?? "-"}</TableCell>
                        <TableCell className="max-w-[420px] text-xs text-slate-600">
                          {Object.entries(log.details ?? {}).slice(0, 4).map(([key, value]) => `${key}: ${String(value ?? "-")}`).join(" · ") || "-"}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </section>
  );
}