import { useCallback, useEffect, useMemo, useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { CalendarClock, Loader2, Trash2, Upload, UserRoundSearch } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { useAuth } from "@/lib/useAuth";
import { useRole } from "@/lib/useRole";
import { useOwnerProgram } from "@/hooks/useOwnerProgram";
import { getEffectiveAppRole } from "@/lib/accessRoles";
import { getOrCreateDirectConversation } from "@/lib/directMessages";
import { ensureMaintenanceQuoteDocument } from "@/lib/maintenanceBilling";
import {
  clearMaintenanceTicketDraft,
  clearMaintenanceTicketDraftProviderSelection,
  readMaintenanceTicketDraft,
  writeMaintenanceTicketDraft,
} from "@/lib/maintenanceTicketDraft";
import { useTenantActiveBooking } from "@/hooks/useTenantActiveBooking";
import { uploadTicketPhoto } from "@/lib/ticketPhotoStorage";
import MaintenanceFinanceTab from "@/components/billing/MaintenanceFinanceTab";
import MaintenanceStatusBanner from "@/components/maintenance/MaintenanceStatusBanner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

type MaintenanceTicket = Database["public"]["Tables"]["maintenance_tickets"]["Row"];

type PropertyLite = {
  id: string;
  title: string | null;
  address: string | null;
  owner_id?: string;
};

const CATEGORIES = ["Plomberie", "Electricite", "Serrurerie", "Chauffage", "Peinture", "Autre"] as const;
const PRIORITIES = ["Basse", "Normale", "Haute", "Urgente"] as const;
type MaintenanceCategory = (typeof CATEGORIES)[number];

type DraftProviderSummary = {
  name: string;
  slotStartAt: string;
  serviceLabel: string;
  quoteAmount: number | null;
};

function getHiddenMaintenanceTicketStorageKey(userId: string) {
  return `hiddenMaintenanceTickets:${userId}`;
}

function readHiddenMaintenanceTicketIds(userId: string) {
  const raw = localStorage.getItem(getHiddenMaintenanceTicketStorageKey(userId));
  if (!raw) {
    return [] as string[];
  }

  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((value): value is string => typeof value === "string") : [];
  } catch {
    return [] as string[];
  }
}

function writeHiddenMaintenanceTicketIds(userId: string, ids: string[]) {
  localStorage.setItem(getHiddenMaintenanceTicketStorageKey(userId), JSON.stringify(ids));
}

export default function NewTicket() {
  const navigate = useNavigate();
  const { user, profile, loading } = useAuth();
  const { selectedRole, setSelectedRole, canSwitchRole, hasLocataireRole } = useRole();
  const { ownerProgramEnabled } = useOwnerProgram();
  const tenantBooking = useTenantActiveBooking(user?.id);
  const tenantPropertyId = tenantBooking.propertyId;

  const [title, setTitle] = useState("Incident logement");
  const [message, setMessage] = useState("");
  const [category, setCategory] = useState<MaintenanceCategory | "">("");
  const [priority, setPriority] = useState<(typeof PRIORITIES)[number]>("Normale");
  const [properties, setProperties] = useState<PropertyLite[]>([]);
  const [selectedPropertyId, setSelectedPropertyId] = useState("");
  const [tickets, setTickets] = useState<MaintenanceTicket[]>([]);
  const [photo, setPhoto] = useState<File | null>(null);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [sending, setSending] = useState(false);
  const [confirmOtherCategory, setConfirmOtherCategory] = useState(false);
  const [ticketToDelete, setTicketToDelete] = useState<MaintenanceTicket | null>(null);
  const [draftProviderSummary, setDraftProviderSummary] = useState<DraftProviderSummary | null>(null);

  const activeRole = getEffectiveAppRole({
    profile,
    user,
    selectedRole,
    canSwitchRole,
    ownerProgramEnabled,
  });

  const propertyLabelById = useMemo(() => {
    const next: Record<string, string> = {};
    properties.forEach((property) => {
      next[property.id] = property.title || property.address || "Bien";
    });
    return next;
  }, [properties]);

  const propertyOwnerById = useMemo(() => {
    const next: Record<string, string | undefined> = {};
    properties.forEach((property) => {
      next[property.id] = property.owner_id;
    });
    return next;
  }, [properties]);

  const hasMultipleProperties = properties.length > 1;
  const selectedPropertyLabel = selectedPropertyId ? propertyLabelById[selectedPropertyId] ?? "Bien" : "";
  const requiresProviderSelection = Boolean(category) && category !== "Autre";
  const hasSelectedProvider = Boolean(draftProviderSummary);

  useEffect(() => {
    if (!loading && hasLocataireRole && canSwitchRole && selectedRole !== "locataire") {
      setSelectedRole("locataire");
    }
  }, [loading, hasLocataireRole, canSwitchRole, selectedRole, setSelectedRole]);

  const loadProperties = useCallback(async () => {
    if (!tenantPropertyId) {
      setProperties([]);
      return;
    }

    const { data, error } = await supabase
      .from("properties")
      .select("id, title, address, owner_id")
      .eq("id", tenantPropertyId)
      .limit(1);

    if (error) {
      toast.error("Impossible de charger votre bien : " + error.message);
      setProperties([]);
      return;
    }

    const rows = (data ?? []) as PropertyLite[];
    setProperties(rows);
    if (rows.length > 0) {
      setSelectedPropertyId(rows[0].id);
    }
  }, [tenantPropertyId]);

  const loadTickets = useCallback(async () => {
    if (!user?.id) return;

    const { data, error } = await supabase
      .from("maintenance_tickets")
      .select("*")
      .eq("tenant_id", user.id)
      .order("created_at", { ascending: false });

    if (error) {
      toast.error("Impossible de charger vos signalements : " + error.message);
      setTickets([]);
      return;
    }

    const hiddenTicketIds = new Set(readHiddenMaintenanceTicketIds(user.id));
    setTickets(((data ?? []) as MaintenanceTicket[]).filter((ticket) => !hiddenTicketIds.has(ticket.id)));
  }, [user?.id]);

  useEffect(() => {
    if (activeRole !== "locataire") {
      return;
    }

    void loadProperties();
    void loadTickets();
  }, [activeRole, loadProperties, loadTickets]);

  useEffect(() => {
    const draft = readMaintenanceTicketDraft();
    if (!draft || draft.tenantId !== user?.id) {
      setDraftProviderSummary(null);
      return;
    }

    setTitle(draft.title || "Incident logement");
    setMessage(draft.description || "");
    setCategory(draft.category);
    setPriority(draft.priority);
    setSelectedPropertyId(draft.propertyId || "");
    setDraftProviderSummary(
      draft.selectedProviderId && draft.selectedProviderName && draft.selectedSlotStartAt
        ? {
            name: draft.selectedProviderName,
            slotStartAt: draft.selectedSlotStartAt,
            serviceLabel: draft.selectedServiceLabel || "Intervention",
            quoteAmount: draft.selectedQuoteAmount ?? null,
          }
        : null,
    );
  }, [user?.id]);

  useEffect(() => {
    const draft = readMaintenanceTicketDraft();
    if (!draft || !draft.selectedProviderId || !selectedPropertyId) {
      return;
    }

    if (draft.propertyId !== selectedPropertyId || draft.category !== category) {
      clearMaintenanceTicketDraftProviderSelection();
      setDraftProviderSummary(null);
    }
  }, [category, selectedPropertyId]);

  useEffect(() => {
    if (!user?.id || activeRole !== "locataire") return;

    const channel = supabase
      .channel(`tenant-maintenance-tickets-${user.id}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "maintenance_tickets",
        },
        () => {
          void loadTickets();
        },
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [activeRole, loadTickets, user?.id]);

  const openProviderMarketplace = (ticketId: string) => {
    sessionStorage.setItem("activeMaintenanceTicketId", ticketId);
    navigate("/providers/search");
  };

  const handleContactOwner = async (propertyId: string) => {
    if (!user?.id) return;

    const ownerId = propertyOwnerById[propertyId];
    if (!ownerId) {
      toast.error("Propriétaire introuvable pour ce bien.");
      return;
    }

    try {
      const conversationId = await getOrCreateDirectConversation(user.id, ownerId);
      navigate(`/messages?conversation=${conversationId}`);
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : "Impossible d'ouvrir la conversation propriétaire.";
      toast.error(errorMessage);
    }
  };

  const handleProviderChange = async (ticketId: string) => {
    const rpcClient = supabase as unknown as {
      rpc: (fn: string, args: Record<string, unknown>) => Promise<{ error: { message: string } | null }>;
    };

    const { error } = await rpcClient.rpc("request_maintenance_provider_change", {
      p_ticket_id: ticketId,
      p_reason: "Quote pending too long",
    });

    if (error) {
      toast.error("Impossible de relancer la marketplace: " + error.message);
      return;
    }

    sessionStorage.setItem("activeMaintenanceTicketId", ticketId);
    toast.success("Vous pouvez maintenant choisir un autre prestataire.");
    await loadTickets();
    navigate("/providers/search");
  };

  const uploadMaintenancePhoto = useCallback(async () => {
    if (!photo || !user?.id) {
      return null;
    }

    try {
      setUploadingPhoto(true);
      const extension = photo.name.split(".").pop() ?? "jpg";
      const key = `${user.id}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${extension}`;
      const uploadResult = await uploadTicketPhoto(key, photo);
      return uploadResult.publicUrl;
    } catch (error) {
      console.warn("Maintenance photo upload failed", error);
      toast.info("La photo n'a pas pu être envoyée. Le ticket sera créé sans pièce jointe.");
      return null;
    } finally {
      setUploadingPhoto(false);
    }
  }, [photo, user?.id]);

  const resetMaintenanceForm = useCallback(() => {
    setMessage("");
    setTitle("Incident logement");
    setCategory("");
    setPriority("Normale");
    setPhoto(null);
    setDraftProviderSummary(null);
    clearMaintenanceTicketDraft();
  }, []);

  const syncDraftWithForm = useCallback((imageUrl?: string | null) => {
    const existingDraft = readMaintenanceTicketDraft();

    writeMaintenanceTicketDraft({
      tenantId: user?.id ?? existingDraft?.tenantId ?? "",
      propertyId: selectedPropertyId,
      title: title.trim() || "Incident logement",
      description: message.trim(),
      category: (category || "Autre") as MaintenanceCategory,
      priority,
      imageUrl: imageUrl === undefined ? existingDraft?.imageUrl ?? null : imageUrl,
      createdAt: existingDraft?.createdAt ?? new Date().toISOString(),
      selectedProviderId: existingDraft?.selectedProviderId ?? null,
      selectedProviderName: existingDraft?.selectedProviderName ?? null,
      selectedProviderCategory: existingDraft?.selectedProviderCategory ?? null,
      selectedSlotId: existingDraft?.selectedSlotId ?? null,
      selectedSlotStartAt: existingDraft?.selectedSlotStartAt ?? null,
      selectedSlotEndAt: existingDraft?.selectedSlotEndAt ?? null,
      selectedServiceId: existingDraft?.selectedServiceId ?? null,
      selectedServiceLabel: existingDraft?.selectedServiceLabel ?? null,
      selectedQuoteAmount: existingDraft?.selectedQuoteAmount ?? null,
      selectedCustomDescription: existingDraft?.selectedCustomDescription ?? null,
    });
  }, [category, message, priority, selectedPropertyId, title, user?.id]);

  const prepareMarketplaceDraft = useCallback(async () => {
    if (!category || category === "Autre") {
      toast.error("Choisissez d'abord une catégorie avec prestataire.");
      return;
    }

    setSending(true);

    try {
      syncDraftWithForm();

      sessionStorage.removeItem("activeMaintenanceTicketId");
      toast.success("Étape 1 validée. Choisissez maintenant un prestataire.");
      navigate("/providers/search");
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : "Erreur de préparation du ticket";
      toast.error(errorMessage);
    } finally {
      setUploadingPhoto(false);
      setSending(false);
    }
  }, [category, navigate, syncDraftWithForm]);

  const finalizeProviderDraftTicket = useCallback(async () => {
    const draft = readMaintenanceTicketDraft();
    if (!draft || !user?.id) {
      toast.error("Choisissez d'abord un prestataire.");
      return;
    }

    if (!draft.selectedProviderId || !draft.selectedSlotId || !draft.selectedSlotStartAt) {
      toast.error("Le ticket doit être validé après sélection du prestataire.");
      return;
    }

    setSending(true);

    try {
      const { data: createdTicket, error: createError } = await supabase
        .from("maintenance_tickets")
        .insert({
          tenant_id: draft.tenantId,
          property_id: draft.propertyId,
          title: draft.title,
          description: draft.description,
          category: draft.selectedProviderCategory ?? draft.category,
          status: "Ouvert",
          priority: draft.priority,
          image_url: draft.imageUrl,
        })
        .select("id")
        .single();

      if (createError || !createdTicket?.id) {
        throw createError ?? new Error("Impossible de créer le ticket maintenance.");
      }

      const slotDurationMinutes = draft.selectedSlotEndAt
        ? Math.max(15, Math.round((new Date(draft.selectedSlotEndAt).getTime() - new Date(draft.selectedSlotStartAt).getTime()) / 60000))
        : 60;

      const rpcClient = supabase as unknown as {
        rpc: (fn: string, args: Record<string, unknown>) => Promise<{ error: { message: string } | null }>;
      };

      const { error: scheduleErr } = await rpcClient.rpc("schedule_maintenance_ticket", {
        p_ticket_id: createdTicket.id,
        p_provider_id: draft.selectedProviderId,
        p_start_at: draft.selectedSlotStartAt,
        p_duration_minutes: slotDurationMinutes,
        p_slot_id: draft.selectedSlotId,
      });

      if (scheduleErr) {
        throw new Error(scheduleErr.message);
      }

      await supabase.from("notifications").insert({
        user_id: draft.selectedProviderId,
        title: "Demande de diagnostic à confirmer",
        message: `Un diagnostic maintenance vous est proposé pour le ${new Date(draft.selectedSlotStartAt).toLocaleString("fr-FR")}. Confirmez ou refusez la mission depuis votre espace prestataire.`,
        type: "ticket",
        link: `/provider/maintenance/${createdTicket.id}`,
      } as never);

      sessionStorage.setItem("activeMaintenanceTicketId", createdTicket.id);
      resetMaintenanceForm();
      await loadTickets();
      toast.success("Ticket validé. Le prestataire doit maintenant confirmer le diagnostic.");
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : "Erreur de validation du ticket";
      toast.error(errorMessage);
    } finally {
      setSending(false);
    }
  }, [loadTickets, profile?.full_name, properties, resetMaintenanceForm, user?.id]);

  const createOtherCategoryTicket = useCallback(async () => {
    const trimmed = message.trim();
    if (!trimmed || !user?.id || category !== "Autre") {
      return;
    }

    setSending(true);

    try {
      const imageUrl = await uploadMaintenancePhoto();

      const { error } = await supabase
        .from("maintenance_tickets")
        .insert({
          tenant_id: user.id,
          property_id: selectedPropertyId,
          title: title.trim() || "Incident logement",
          description: trimmed,
          category,
          status: "Ouvert",
          priority,
          image_url: imageUrl,
        });

      if (error) {
        throw error;
      }

      sessionStorage.removeItem("activeMaintenanceTicketId");
      resetMaintenanceForm();
      setConfirmOtherCategory(false);
      toast.success("Ticket envoyé sans sélection de prestataire.");
      await loadTickets();
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : "Erreur de création du ticket";
      toast.error(errorMessage);
    } finally {
      setUploadingPhoto(false);
      setSending(false);
    }
  }, [category, loadTickets, message, priority, resetMaintenanceForm, selectedPropertyId, title, uploadMaintenancePhoto, user?.id]);

  const deleteMaintenanceTicket = useCallback(async () => {
    if (!ticketToDelete || !user?.id) {
      return;
    }

    setSending(true);

    try {
      const rpcClient = supabase as unknown as {
        rpc: (fn: string, args: Record<string, unknown>) => Promise<{ error: { message: string } | null }>;
      };

      const { error: rpcError } = await rpcClient.rpc("tenant_delete_maintenance_ticket", {
        p_ticket_id: ticketToDelete.id,
      });

      let deletionError = rpcError;

      if (deletionError) {
        const { error: directDeleteError } = await supabase
          .from("maintenance_tickets")
          .delete()
          .eq("id", ticketToDelete.id)
          .eq("tenant_id", user.id);

        deletionError = directDeleteError;
      }

      if (deletionError) {
        const { error: fallbackUpdateError } = await supabase
          .from("maintenance_tickets")
          .update({ status: "Terminé" })
          .eq("id", ticketToDelete.id)
          .eq("tenant_id", user.id);

        if (fallbackUpdateError) {
          throw deletionError;
        }

        const hiddenTicketIds = Array.from(new Set([...readHiddenMaintenanceTicketIds(user.id), ticketToDelete.id]));
        writeHiddenMaintenanceTicketIds(user.id, hiddenTicketIds);
      }

      if (sessionStorage.getItem("activeMaintenanceTicketId") === ticketToDelete.id) {
        sessionStorage.removeItem("activeMaintenanceTicketId");
      }

      setTicketToDelete(null);
      setTickets((current) => current.filter((ticket) => ticket.id !== ticketToDelete.id));
      await loadTickets();
      toast.success("Ticket supprimé.");
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : "Impossible de supprimer le ticket.";
      toast.error(errorMessage);
    } finally {
      setSending(false);
    }
  }, [loadTickets, ticketToDelete, user?.id]);

  const submitTicket = async () => {
    const trimmed = message.trim();

    if (!category) {
      toast.error("Choisissez une catégorie avant de continuer.");
      return;
    }

    if (!selectedPropertyId) {
      toast.error("Aucun bien associé. Impossible de préparer le ticket.");
      return;
    }

    if (requiresProviderSelection && !hasSelectedProvider) {
      await prepareMarketplaceDraft();
      return;
    }

    if (!trimmed) {
      toast.error("Merci de décrire votre problème.");
      return;
    }

    if (category === "Autre") {
      setConfirmOtherCategory(true);
      return;
    }

    const currentDraft = readMaintenanceTicketDraft();
    if (
      currentDraft?.selectedProviderId &&
      currentDraft?.selectedSlotId &&
      currentDraft.propertyId === selectedPropertyId
    ) {
      const imageUrl = photo ? await uploadMaintenancePhoto() : undefined;
      syncDraftWithForm(imageUrl);
      await finalizeProviderDraftTicket();
      return;
    }

    await prepareMarketplaceDraft();
  };

  if (loading) {
    return null;
  }

  if (!hasLocataireRole && activeRole !== "locataire") {
    return <Navigate to="/dashboard" replace />;
  }

  if (hasLocataireRole && canSwitchRole && selectedRole !== "locataire") {
    return null;
  }

  if (!tenantBooking.loading && !tenantBooking.hasLeaseAccess) {
    return (
      <section className="min-h-[calc(100vh-3.5rem)] bg-slate-50 px-4 py-6 text-slate-900 md:px-8 md:py-8">
        <div className="mx-auto max-w-3xl rounded-2xl border border-slate-200 bg-white p-6">
          <h1 className="text-2xl font-bold text-slate-900">Ticket logement verrouille</h1>
          <p className="mt-2 text-sm text-slate-600">
            {tenantBooking.hasPendingDepositPayment
              ? "Vous pourrez creer un ticket des que la caution de votre logement sera reglee."
              : "Vous pourrez creer un ticket des que le bail de votre candidature sera signe."}
          </p>
          <Button type="button" className="mt-4" onClick={() => navigate(tenantBooking.hasPendingDepositPayment ? "/dashboard" : tenantBooking.pendingApplicationId ? `/tenant/applications/${tenantBooking.pendingApplicationId}` : "/tenant/applications")}>
            {tenantBooking.hasPendingDepositPayment ? "Regler la caution" : "Voir ma candidature"}
          </Button>
        </div>
      </section>
    );
  }

  return (
    <section className="min-h-[calc(100vh-3.5rem)] bg-slate-50 px-4 py-6 text-slate-900 dark:bg-[#04060b] dark:text-slate-100 md:px-8 md:py-8">
      <div className="mx-auto max-w-5xl space-y-5">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-white/10 dark:bg-[#0f1929]">
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Nouveau ticket logement</h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Décrivez le problème, ajoutez une image si besoin, puis choisissez un prestataire avant validation finale.
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-white/10 dark:bg-[#0f1929]">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">Formulaire de signalement</h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {category === ""
              ? "Étape 1: choisissez la catégorie du problème puis recherchez un prestataire."
              : category === "Autre"
              ? "La catégorie Autre envoie le ticket sans choix de prestataire, après confirmation."
              : draftProviderSummary
              ? "Prestataire sélectionné. Complétez maintenant le détail du ticket puis validez l'envoi."
              : "Étape 1: choisissez un prestataire avant de remplir le détail du ticket."}
          </p>

          <div className="mt-4 space-y-3">
            <div className="grid gap-3 md:grid-cols-3">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-[0.16em] text-slate-500 dark:text-slate-500">Catégorie</label>
                <select
                  value={category}
                  onChange={(event) => setCategory(event.target.value as MaintenanceCategory | "")}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-sky-400/40 dark:border-white/10 dark:bg-white/5 dark:text-slate-100"
                >
                  <option value="">Choisir une catégorie</option>
                  {CATEGORIES.map((item) => (
                    <option key={item} value={item}>{item}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-[0.16em] text-slate-500 dark:text-slate-500">Bien</label>
                {hasMultipleProperties ? (
                  <select
                    value={selectedPropertyId}
                    onChange={(event) => setSelectedPropertyId(event.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-sky-400/40 dark:border-white/10 dark:bg-white/5 dark:text-slate-100"
                  >
                    <option value="">Choisir un bien</option>
                    {properties.map((property) => (
                      <option key={property.id} value={property.id}>
                        {property.title || property.address || "Bien"}
                      </option>
                    ))}
                  </select>
                ) : (
                  <div className="mt-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700 dark:border-white/10 dark:bg-white/5 dark:text-slate-200">
                    {selectedPropertyLabel || "Bien en cours de chargement"}
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-[0.16em] text-slate-500 dark:text-slate-500">Statut de l'étape</label>
                <div className="mt-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700 dark:border-white/10 dark:bg-white/5 dark:text-slate-200">
                  {category === "Autre"
                    ? "Envoi direct sans prestataire"
                    : !category
                    ? "Catégorie à choisir"
                    : draftProviderSummary
                    ? "Prestataire sélectionné"
                    : "Prestataire à sélectionner"}
                </div>
              </div>
            </div>

            {category && category !== "Autre" && !draftProviderSummary ? (
              <div className="rounded-xl border border-sky-200 bg-sky-50/80 px-4 py-4 text-sm text-sky-900 dark:border-sky-500/20 dark:bg-sky-500/10 dark:text-sky-100">
                <p className="font-semibold">Étape 1. Choisissez votre prestataire</p>
                <p className="mt-1 text-xs text-sky-700 dark:text-sky-200">
                  Le détail du ticket s'affichera juste après votre sélection de prestataire.
                </p>
              </div>
            ) : null}

            {category && category !== "Autre" && draftProviderSummary ? (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/80 px-4 py-3 text-sm text-emerald-900 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-100">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="inline-flex items-center gap-2 font-semibold">
                      <UserRoundSearch className="h-4 w-4" /> {draftProviderSummary.name}
                    </p>
                    <p className="mt-1 inline-flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-200">
                      <CalendarClock className="h-3.5 w-3.5" />
                      {new Date(draftProviderSummary.slotStartAt).toLocaleString("fr-FR")}
                    </p>
                    <p className="mt-1 text-xs text-emerald-700 dark:text-emerald-200">
                      Service: {draftProviderSummary.serviceLabel}
                      {typeof draftProviderSummary.quoteAmount === "number" ? ` • ${draftProviderSummary.quoteAmount.toFixed(2)} EUR` : " • sur devis"}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      clearMaintenanceTicketDraftProviderSelection();
                      setDraftProviderSummary(null);
                      navigate("/providers/search");
                    }}
                    className="inline-flex items-center gap-2 rounded-xl border border-emerald-300 px-3 py-2 text-xs font-semibold text-emerald-800 transition hover:bg-emerald-100 dark:border-emerald-500/40 dark:text-emerald-100 dark:hover:bg-emerald-500/10"
                  >
                    Changer de prestataire
                  </button>
                </div>
              </div>
            ) : null}

            {category === "Autre" || (category && draftProviderSummary) ? (
              <>
                <label className="block text-xs font-semibold uppercase tracking-[0.16em] text-slate-500 dark:text-slate-500">Titre</label>
                <input
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-sky-400/40 dark:border-white/10 dark:bg-white/5 dark:text-slate-100"
                />

                <div className="grid gap-3 md:grid-cols-2">
                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-[0.16em] text-slate-500 dark:text-slate-500">Priorité</label>
                    <select
                      value={priority}
                      onChange={(event) => setPriority(event.target.value as (typeof PRIORITIES)[number])}
                      className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-sky-400/40 dark:border-white/10 dark:bg-white/5 dark:text-slate-100"
                    >
                      {PRIORITIES.map((item) => (
                        <option key={item} value={item}>{item}</option>
                      ))}
                    </select>
                  </div>
                </div>

                <label className="block text-xs font-semibold uppercase tracking-[0.16em] text-slate-500 dark:text-slate-500">Description</label>
                <textarea
                  value={message}
                  onChange={(event) => setMessage(event.target.value)}
                  rows={6}
                  placeholder="Expliquez précisément le problème rencontré."
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-sky-400/40 dark:border-white/10 dark:bg-white/5 dark:text-slate-100"
                />

                <label className="block text-xs font-semibold uppercase tracking-[0.16em] text-slate-500 dark:text-slate-500">Photo du problème</label>
                <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-dashed border-slate-300 px-3 py-2 text-sm text-slate-600 dark:border-white/20 dark:text-slate-300">
                  <Upload className="h-4 w-4" />
                  <span>{photo ? photo.name : "Ajouter une image"}</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(event) => setPhoto(event.target.files?.[0] ?? null)}
                  />
                </label>
              </>
            ) : null}

            <button
              type="button"
              onClick={() => void submitTicket()}
              disabled={sending || uploadingPhoto}
              className="inline-flex items-center gap-2 rounded-xl bg-sky-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-sky-500 disabled:opacity-60"
            >
              {sending || uploadingPhoto ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {sending
                ? "Envoi..."
                : !category
                ? "Choisir une catégorie"
                : category === "Autre"
                ? "Passer sans prestataire"
                : draftProviderSummary
                ? "Valider le ticket"
                : "Chercher un prestataire"}
            </button>
          </div>
        </div>

        <AlertDialog open={confirmOtherCategory} onOpenChange={setConfirmOtherCategory}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Confirmer la catégorie Autre</AlertDialogTitle>
              <AlertDialogDescription>
                Vous êtes sur le point d'envoyer ce ticket sans sélectionner de prestataire.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={sending}>Revenir au formulaire</AlertDialogCancel>
              <AlertDialogAction disabled={sending} onClick={() => void createOtherCategoryTicket()}>
                {sending ? "Envoi..." : "Oui, envoyer en Autre"}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        <AlertDialog open={Boolean(ticketToDelete)} onOpenChange={(open) => { if (!open) setTicketToDelete(null); }}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Supprimer ce ticket ?</AlertDialogTitle>
              <AlertDialogDescription>
                Cette action est définitive. Utilisez-la si le problème est résolu ou si le ticket a été créé par erreur.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={sending}>Annuler</AlertDialogCancel>
              <AlertDialogAction
                disabled={sending}
                onClick={() => void deleteMaintenanceTicket()}
                className="bg-rose-600 text-white hover:bg-rose-500"
              >
                {sending ? "Suppression..." : "Supprimer définitivement"}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        <div className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-white/10 dark:bg-[#0f1929]">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">Mes signalements</h2>
          <div className="mt-4 space-y-3">
            {tickets.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">Aucun ticket pour le moment.</p>
            ) : (
              tickets.map((ticket) => (
                <div key={ticket.id} className="rounded-xl border border-slate-200 p-4 dark:border-white/10">
                  <Tabs defaultValue="overview" className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <p className="font-semibold text-slate-900 dark:text-slate-100">{ticket.title}</p>
                        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{ticket.category} • Priorité {ticket.priority}</p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-full border border-sky-300 bg-sky-50 px-2 py-0.5 text-xs font-semibold text-sky-700 dark:border-sky-700 dark:bg-sky-950 dark:text-sky-300">
                          {ticket.status}
                        </span>
                        {ticket.responsibility ? (
                          <span className="rounded-full border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700 dark:border-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
                            {ticket.responsibility === "tenant" ? "Charge locataire" : "Charge propriétaire"}
                          </span>
                        ) : null}
                        <button
                          type="button"
                          onClick={() => setTicketToDelete(ticket)}
                          className="inline-flex items-center gap-2 rounded-xl border border-rose-300 px-3 py-2 text-xs font-semibold text-rose-700 transition hover:bg-rose-50 dark:border-rose-700/50 dark:text-rose-300 dark:hover:bg-rose-950/20"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Supprimer
                        </button>
                      </div>
                    </div>

                    <TabsList className="grid w-full grid-cols-2 rounded-xl">
                      <TabsTrigger value="overview">Vue d'ensemble</TabsTrigger>
                      <TabsTrigger value="finance">Finance</TabsTrigger>
                    </TabsList>

                    <TabsContent value="overview" className="mt-0 space-y-3">
                      <MaintenanceStatusBanner
                        ticket={ticket}
                        isCurrentPayer={ticket.responsibility === "tenant"}
                      />
                      <p className="text-sm text-slate-600 dark:text-slate-300">{ticket.description}</p>
                      {typeof ticket.quote_amount === "number" ? (
                        <p className="text-sm text-slate-600 dark:text-slate-300">
                          Devis estimé: {ticket.quote_amount.toFixed(2)} EUR (seuil: {ticket.owner_threshold.toFixed(2)} EUR)
                        </p>
                      ) : (
                        <p className="text-sm text-slate-500 dark:text-slate-400">
                          Aucun montant chiffré n'est encore remonté pour cette intervention.
                        </p>
                      )}
                      <div className="flex flex-wrap gap-2">
                        {ticket.status === "Ouvert" || ticket.status === "Changement prestataire demandé" ? (
                          <button
                            type="button"
                            onClick={() => openProviderMarketplace(ticket.id)}
                            className="inline-flex items-center gap-2 rounded-xl bg-sky-600 px-3 py-2 text-xs font-semibold text-white transition hover:bg-sky-500"
                          >
                            Choisir un prestataire
                          </button>
                        ) : null}
                        <button
                          type="button"
                          onClick={() => void handleContactOwner(ticket.property_id)}
                          className="inline-flex items-center gap-2 rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-white/10 dark:text-slate-200 dark:hover:bg-white/5"
                        >
                          Contacter le propriétaire
                        </button>
                        {(ticket.quote_status ?? "pending") === "pending" &&
                        ticket.status !== "Ouvert" &&
                        Date.now() - new Date(ticket.finance_updated_at || ticket.created_at).getTime() >= 24 * 60 * 60 * 1000 ? (
                          <button
                            type="button"
                            onClick={() => void handleProviderChange(ticket.id)}
                            className="inline-flex items-center gap-2 rounded-xl border border-amber-300 px-3 py-2 text-xs font-semibold text-amber-700 transition hover:bg-amber-50 dark:border-amber-600 dark:text-amber-300 dark:hover:bg-amber-950/20"
                          >
                            Changer de prestataire
                          </button>
                        ) : null}
                      </div>
                    </TabsContent>

                    <TabsContent value="finance" className="mt-0">
                      <MaintenanceFinanceTab
                        ticket={ticket}
                        currentUserId={user?.id ?? ""}
                        currentRole="locataire"
                        propertyLabel={propertyLabelById[ticket.property_id] || "Bien"}
                      />
                    </TabsContent>
                  </Tabs>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </section>
  );
}