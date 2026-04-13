import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Bug, CalendarClock, CircleHelp, LifeBuoy, Loader2, MessageSquareWarning, Trash2, Upload, UserRoundSearch } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/useAuth";
import type { Database } from "@/integrations/supabase/types";
import { getOrCreateDirectConversation } from "@/lib/directMessages";
import { ensureMaintenanceQuoteDocument } from "@/lib/maintenanceBilling";
import {
  clearMaintenanceTicketDraft,
  clearMaintenanceTicketDraftProviderSelection,
  readMaintenanceTicketDraft,
  writeMaintenanceTicketDraft,
} from "@/lib/maintenanceTicketDraft";
import MaintenanceFinanceTab from "@/components/billing/MaintenanceFinanceTab";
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
import { useTenantActiveBooking } from "@/hooks/useTenantActiveBooking";
import { uploadTicketPhoto } from "@/lib/ticketPhotoStorage";
import { useRole } from "@/lib/useRole";
import { useOwnerProgram } from "@/hooks/useOwnerProgram";
import { getEffectiveAppRole } from "@/lib/accessRoles";

type MaintenanceTicket = Database["public"]["Tables"]["maintenance_tickets"]["Row"];

type PropertyLite = {
  id: string;
  title: string | null;
  address: string | null;
  owner_id?: string;
};

const CATEGORIES = ["Plomberie", "Electricite", "Serrurerie", "Chauffage", "Peinture", "Autre"] as const;
const PRIORITIES = ["Basse", "Normale", "Haute", "Urgente"] as const;
const PLATFORM_SUPPORT_TYPES = ["bug", "signalement", "aide"] as const;
const BUG_PRIORITIES = ["Basse", "Normale", "Haute", "Critique"] as const;

function buildProfessionalBugMessage(args: {
  title: string;
  environment: string;
  steps: string;
  expected: string;
  observed: string;
  priority: (typeof BUG_PRIORITIES)[number];
}) {
  return [
    `Titre: ${args.title.trim()}`,
    `Environnement: ${args.environment.trim()}`,
    `Etapes: ${args.steps.trim()}`,
    `Attendu: ${args.expected.trim()}`,
    `Observe: ${args.observed.trim()}`,
    `Priorite: ${args.priority}`,
  ].join("\n\n");
}

export default function SupportPage({ mode = "all" }: { mode?: "all" | "platform" | "maintenance" }) {
  const navigate = useNavigate();
  const { user, profile } = useAuth();
  const { selectedRole, canSwitchRole } = useRole();
  const { ownerProgramEnabled } = useOwnerProgram();
  const [title, setTitle] = useState("Incident logement");
  const [message, setMessage] = useState("");
  const [category, setCategory] = useState<(typeof CATEGORIES)[number]>("Autre");
  const [priority, setPriority] = useState<(typeof PRIORITIES)[number]>("Normale");
  const [properties, setProperties] = useState<PropertyLite[]>([]);
  const [selectedPropertyId, setSelectedPropertyId] = useState("");
  const [tickets, setTickets] = useState<MaintenanceTicket[]>([]);
  const [photo, setPhoto] = useState<File | null>(null);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [sending, setSending] = useState(false);
  const [confirmOtherCategory, setConfirmOtherCategory] = useState(false);
  const [ticketToDelete, setTicketToDelete] = useState<MaintenanceTicket | null>(null);
  const [draftProviderSummary, setDraftProviderSummary] = useState<{
    name: string;
    slotStartAt: string;
    serviceLabel: string;
    quoteAmount: number | null;
  } | null>(null);
  const [platformSupportType, setPlatformSupportType] = useState<(typeof PLATFORM_SUPPORT_TYPES)[number]>("bug");
  const [platformBugTitle, setPlatformBugTitle] = useState("");
  const [platformEnvironment, setPlatformEnvironment] = useState("");
  const [platformSteps, setPlatformSteps] = useState("");
  const [platformExpected, setPlatformExpected] = useState("");
  const [platformObserved, setPlatformObserved] = useState("");
  const [platformBugPriority, setPlatformBugPriority] = useState<(typeof BUG_PRIORITIES)[number]>("Normale");
  const [platformFreeMessage, setPlatformFreeMessage] = useState("");
  const [sendingPlatformSupport, setSendingPlatformSupport] = useState(false);

  const activeRole = getEffectiveAppRole({
    profile,
    user,
    selectedRole,
    canSwitchRole,
    ownerProgramEnabled,
  });
  const isTenant = activeRole === "locataire";
  const isOwner = activeRole === "proprietaire";
  const showPlatformSupport = mode !== "maintenance";
  const showMaintenanceWorkspace = mode !== "platform";
  const currentRole = activeRole;
  const tenantBooking = useTenantActiveBooking(user?.id);
  const tenantPropertyId = tenantBooking.propertyId;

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

  const loadProperties = useCallback(async () => {
    if (!user?.id) return;

    if (isOwner) {
      const { data, error } = await supabase
        .from("properties")
        .select("id, title, address, owner_id")
        .eq("owner_id", user.id)
        .order("created_at", { ascending: false });

      if (error) {
        toast.error("Impossible de charger les biens : " + error.message);
        setProperties([]);
        return;
      }

      const rows = (data ?? []) as PropertyLite[];
      setProperties(rows);
      if (!selectedPropertyId && rows.length > 0) {
        setSelectedPropertyId(rows[0].id);
      }
      return;
    }

    if (isTenant && tenantPropertyId) {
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
    }
  }, [user?.id, isOwner, isTenant, selectedPropertyId, tenantPropertyId]);

  const loadTickets = useCallback(async () => {
    if (!user?.id) return;

    if (isTenant) {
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

      setTickets((data ?? []) as MaintenanceTicket[]);
      return;
    }

    if (isOwner) {
      const { data: ownerProperties, error: ownerPropertiesErr } = await supabase
        .from("properties")
        .select("id")
        .eq("owner_id", user.id);

      if (ownerPropertiesErr) {
        toast.error("Impossible de charger la supervision : " + ownerPropertiesErr.message);
        setTickets([]);
        return;
      }

      const propertyIds = ((ownerProperties ?? []) as Array<{ id: string }>).map((p) => p.id);
      if (propertyIds.length === 0) {
        setTickets([]);
        return;
      }

      const { data, error } = await supabase
        .from("maintenance_tickets")
        .select("*")
        .in("property_id", propertyIds)
        .order("created_at", { ascending: false });

      if (error) {
        toast.error("Impossible de charger la supervision : " + error.message);
        setTickets([]);
        return;
      }

      setTickets((data ?? []) as MaintenanceTicket[]);
      return;
    }

    setTickets([]);
  }, [user?.id, isTenant, isOwner]);

  useEffect(() => {
    void loadProperties();
    void loadTickets();
  }, [loadProperties, loadTickets]);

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
    if (!user?.id) return;

    const channel = supabase
      .channel(`maintenance-tickets-${user.id}`)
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
  }, [user?.id, loadTickets]);

  const ownerActionCount = useMemo(() => {
    return tickets.filter(
      (ticket) =>
        ticket.status === "Devis à Valider" &&
        typeof ticket.quote_amount === "number" &&
        ticket.quote_amount > ticket.owner_threshold,
    ).length;
  }, [tickets]);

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
      const message = error instanceof Error ? error.message : "Impossible d'ouvrir la conversation propriétaire.";
      toast.error(message);
    }
  };

  const handleProviderChange = async (ticketId: string) => {
    const rpcClient = supabase as unknown as {
      rpc: (
        fn: string,
        args: Record<string, unknown>,
      ) => Promise<{ error: { message: string } | null }>;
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

  const submitSupportRequest = async () => {
    const trimmed = message.trim();
    if (!trimmed) {
      toast.error("Merci de décrire votre problème.");
      return;
    }

    if (!isTenant) {
      toast.error("La création de ticket maintenance est réservée aux locataires.");
      return;
    }

    if (!selectedPropertyId) {
      toast.error("Aucun bien associé. Impossible de préparer le ticket.");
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
      await finalizeProviderDraftTicket();
      return;
    }

    await prepareMarketplaceDraft(trimmed);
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
    setCategory("Autre");
    setPriority("Normale");
    setPhoto(null);
    setDraftProviderSummary(null);
    clearMaintenanceTicketDraft();
  }, []);

  const prepareMarketplaceDraft = useCallback(async (trimmed: string) => {
    setSending(true);

    try {
      const imageUrl = await uploadMaintenancePhoto();
      const existingDraft = readMaintenanceTicketDraft();

      writeMaintenanceTicketDraft({
        ...existingDraft,
        tenantId: user?.id ?? "",
        propertyId: selectedPropertyId,
        title: title.trim() || "Incident logement",
        description: trimmed,
        category,
        priority,
        imageUrl: imageUrl ?? existingDraft?.imageUrl ?? null,
        createdAt: new Date().toISOString(),
      });

      sessionStorage.removeItem("activeMaintenanceTicketId");
      toast.success("Brouillon prêt. Choisissez maintenant un prestataire avant envoi du ticket.");
      navigate("/providers/search");
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Erreur de préparation du ticket";
      toast.error(msg);
    } finally {
      setUploadingPhoto(false);
      setSending(false);
    }
  }, [category, navigate, priority, selectedPropertyId, title, uploadMaintenancePhoto, user?.id]);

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
        rpc: (
          fn: string,
          args: Record<string, unknown>,
        ) => Promise<{ error: { message: string } | null }>;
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
      const msg = error instanceof Error ? error.message : "Erreur de validation du ticket";
      toast.error(msg);
    } finally {
      setSending(false);
    }
  }, [loadTickets, resetMaintenanceForm, user?.id]);

  const createOtherCategoryTicket = useCallback(async () => {
    const trimmed = message.trim();
    if (!trimmed || !user?.id) {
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
      const msg = error instanceof Error ? error.message : "Erreur de création du ticket";
      toast.error(msg);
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
      const { error } = await supabase
        .from("maintenance_tickets")
        .delete()
        .eq("id", ticketToDelete.id)
        .eq("tenant_id", user.id);

      if (error) {
        throw error;
      }

      if (sessionStorage.getItem("activeMaintenanceTicketId") === ticketToDelete.id) {
        sessionStorage.removeItem("activeMaintenanceTicketId");
      }

      setTicketToDelete(null);
      await loadTickets();
      toast.success("Ticket supprimé.");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Impossible de supprimer le ticket.";
      toast.error(message);
    } finally {
      setSending(false);
    }
  }, [loadTickets, ticketToDelete, user?.id]);

  const submitPlatformSupport = async () => {
    if (!user?.id) {
      toast.error("Vous devez être connecté pour envoyer un ticket support.");
      return;
    }

    let messagePayload = "";

    if (platformSupportType === "bug") {
      const requiredFields = [platformBugTitle, platformEnvironment, platformSteps, platformExpected, platformObserved];
      if (requiredFields.some((value) => !value.trim())) {
        toast.error("Un ticket de bug doit contenir Titre, Environnement, Etapes, Attendu et Observe.");
        return;
      }

      messagePayload = buildProfessionalBugMessage({
        title: platformBugTitle,
        environment: platformEnvironment,
        steps: platformSteps,
        expected: platformExpected,
        observed: platformObserved,
        priority: platformBugPriority,
      });
    } else {
      if (!platformFreeMessage.trim()) {
        toast.error("Merci de renseigner votre demande support.");
        return;
      }

      const label = platformSupportType === "signalement" ? "Signalement plateforme" : "Demande d'aide";
      messagePayload = `${label}: ${platformFreeMessage.trim()}`;
    }

    setSendingPlatformSupport(true);

    const supportThreadId = `support-${crypto.randomUUID()}`;
    const { error } = await supabase.from("support_messages").insert({
      sender_user_id: user.id,
      ticket_id: supportThreadId,
      message: messagePayload,
    });

    if (error) {
      toast.error("Impossible d'envoyer le ticket support: " + error.message);
      setSendingPlatformSupport(false);
      return;
    }

    setPlatformBugTitle("");
    setPlatformEnvironment("");
    setPlatformSteps("");
    setPlatformExpected("");
    setPlatformObserved("");
    setPlatformBugPriority("Normale");
    setPlatformFreeMessage("");
    setSendingPlatformSupport(false);
    toast.success("Ticket support plateforme envoyé.");
  };

  return (
    <section className="min-h-[calc(100vh-3.5rem)] bg-background px-4 py-6 text-foreground md:px-8 md:py-8">
      <div className="mx-auto max-w-5xl space-y-5">
        <div className="rounded-2xl border border-border bg-card p-6 text-card-foreground">
          <span className="inline-flex items-center gap-2 rounded-full border border-sky-500/30 bg-sky-500/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.18em] text-sky-300">
            <LifeBuoy className="h-3.5 w-3.5" /> {showPlatformSupport && !showMaintenanceWorkspace ? "Support" : "Bento-Tickets"}
          </span>
          <h1 className="mt-3 text-2xl font-bold text-foreground">
            {showPlatformSupport && !showMaintenanceWorkspace ? "Support technique BentoFix" : "Signaler un incident logement"}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {showPlatformSupport && !showMaintenanceWorkspace
              ? "Cet espace est réservé au support produit, aux bugs et aux demandes d'aide BentoFix."
              : "Créez un ticket locataire vers propriétaire avec choix prestataire avant validation finale."}
          </p>
        </div>

        {showPlatformSupport ? (
        <div className="rounded-2xl border border-border bg-card p-6 text-card-foreground">
          <h2 className="text-base font-semibold text-foreground">Support plateforme</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Cet espace est réservé aux bugs plateforme, signalements généraux et demandes d'aide. Les bugs doivent être rédigés au format professionnel.
          </p>

          <div className="mt-4 grid gap-3 md:grid-cols-3">
            <button
              type="button"
              onClick={() => setPlatformSupportType("bug")}
              className={`rounded-xl border p-3 text-left ${platformSupportType === "bug" ? "border-rose-300 bg-rose-50 dark:border-rose-500/40 dark:bg-rose-500/12" : "border-border bg-card hover:bg-accent/40"}`}
            >
              <p className="inline-flex items-center gap-2 text-sm font-semibold text-foreground">
                <Bug className="h-4 w-4 text-rose-400" /> Bug plateforme
              </p>
              <p className="mt-2 text-xs text-muted-foreground">Format imposé: Titre, Environnement, Etapes, Attendu, Observe, Priorite.</p>
            </button>
            <button
              type="button"
              onClick={() => setPlatformSupportType("signalement")}
              className={`rounded-xl border p-3 text-left ${platformSupportType === "signalement" ? "border-amber-300 bg-amber-50 dark:border-amber-500/40 dark:bg-amber-500/12" : "border-border bg-card hover:bg-accent/40"}`}
            >
              <p className="inline-flex items-center gap-2 text-sm font-semibold text-foreground">
                <MessageSquareWarning className="h-4 w-4 text-amber-400" /> Signalement plateforme
              </p>
              <p className="mt-2 text-xs text-muted-foreground">Pour les problèmes généraux ne relevant ni du locataire, ni du propriétaire, ni du prestataire.</p>
            </button>
            <button
              type="button"
              onClick={() => setPlatformSupportType("aide")}
              className={`rounded-xl border p-3 text-left ${platformSupportType === "aide" ? "border-emerald-300 bg-emerald-50 dark:border-emerald-500/40 dark:bg-emerald-500/12" : "border-border bg-card hover:bg-accent/40"}`}
            >
              <p className="inline-flex items-center gap-2 text-sm font-semibold text-foreground">
                <CircleHelp className="h-4 w-4 text-emerald-400" /> Besoin d'aide
              </p>
              <p className="mt-2 text-xs text-muted-foreground">Question d'usage ou demande d'accompagnement produit.</p>
            </button>
          </div>

          {platformSupportType === "bug" ? (
            <div className="mt-4 space-y-3">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-[0.16em] text-slate-500 dark:text-slate-500">Titre</label>
                <input
                  value={platformBugTitle}
                  onChange={(e) => setPlatformBugTitle(e.target.value)}
                  placeholder="Ex: Le bouton Envoyer reste inactif sur la page Profil"
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-sky-400/40 dark:border-white/10 dark:bg-white/5 dark:text-slate-100"
                />
              </div>

              <div className="grid gap-3 md:grid-cols-[1fr_220px]">
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-[0.16em] text-slate-500 dark:text-slate-500">Environnement</label>
                  <input
                    value={platformEnvironment}
                    onChange={(e) => setPlatformEnvironment(e.target.value)}
                    placeholder="Ex: Web, Chrome 135, Windows 11, compte propriétaire"
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-sky-400/40 dark:border-white/10 dark:bg-white/5 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-[0.16em] text-slate-500 dark:text-slate-500">Priorité</label>
                  <select
                    value={platformBugPriority}
                    onChange={(e) => setPlatformBugPriority(e.target.value as (typeof BUG_PRIORITIES)[number])}
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-sky-400/40 dark:border-white/10 dark:bg-white/5 dark:text-slate-100"
                  >
                    {BUG_PRIORITIES.map((item) => (
                      <option key={item} value={item}>{item}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-[0.16em] text-slate-500 dark:text-slate-500">Etapes</label>
                <textarea
                  value={platformSteps}
                  onChange={(e) => setPlatformSteps(e.target.value)}
                  rows={4}
                  placeholder="1. Aller sur ...&#10;2. Cliquer sur ...&#10;3. Observer ..."
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-sky-400/40 dark:border-white/10 dark:bg-white/5 dark:text-slate-100"
                />
              </div>

              <div className="grid gap-3 md:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-[0.16em] text-slate-500 dark:text-slate-500">Attendu</label>
                  <textarea
                    value={platformExpected}
                    onChange={(e) => setPlatformExpected(e.target.value)}
                    rows={4}
                    placeholder="Décrire le comportement attendu."
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-sky-400/40 dark:border-white/10 dark:bg-white/5 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-[0.16em] text-slate-500 dark:text-slate-500">Observe</label>
                  <textarea
                    value={platformObserved}
                    onChange={(e) => setPlatformObserved(e.target.value)}
                    rows={4}
                    placeholder="Décrire le comportement constaté."
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-sky-400/40 dark:border-white/10 dark:bg-white/5 dark:text-slate-100"
                  />
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600 dark:border-white/10 dark:bg-white/5 dark:text-slate-300">
                <p className="font-semibold">Format envoyé</p>
                <pre className="mt-2 whitespace-pre-wrap font-sans text-xs">{buildProfessionalBugMessage({
                  title: platformBugTitle || "<titre>",
                  environment: platformEnvironment || "<environnement>",
                  steps: platformSteps || "<etapes>",
                  expected: platformExpected || "<attendu>",
                  observed: platformObserved || "<observe>",
                  priority: platformBugPriority,
                })}</pre>
              </div>
            </div>
          ) : (
            <div className="mt-4">
              <label className="block text-xs font-semibold uppercase tracking-[0.16em] text-slate-500 dark:text-slate-500">Message</label>
              <textarea
                value={platformFreeMessage}
                onChange={(e) => setPlatformFreeMessage(e.target.value)}
                rows={6}
                placeholder={platformSupportType === "signalement" ? "Décrivez le signalement plateforme." : "Expliquez votre besoin d'aide."}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-sky-400/40 dark:border-white/10 dark:bg-white/5 dark:text-slate-100"
              />
            </div>
          )}

          <button
            type="button"
            onClick={() => void submitPlatformSupport()}
            disabled={sendingPlatformSupport}
            className="mt-4 inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground transition hover:bg-primary/90 disabled:opacity-60"
          >
            {sendingPlatformSupport ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {sendingPlatformSupport ? "Envoi..." : "Envoyer au support plateforme"}
          </button>
        </div>
        ) : null}

        {showMaintenanceWorkspace && isTenant ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-white/10 dark:bg-[#0f1929]">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">Bento-Tickets: Nouveau signalement</h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {category === "Autre"
                ? "La catégorie Autre envoie le ticket sans choix de prestataire, après confirmation explicite."
                : draftProviderSummary
                ? "Prestataire sélectionné. Vérifiez le récapitulatif puis validez le ticket."
                : "Choisissez un prestataire avant l'envoi final du ticket."}
            </p>
            <div className="mt-4 space-y-3">
              <label className="block text-xs font-semibold uppercase tracking-[0.16em] text-slate-500 dark:text-slate-500">Titre</label>
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-sky-400/40 dark:border-white/10 dark:bg-white/5 dark:text-slate-100"
              />

              <div className="grid gap-3 md:grid-cols-3">
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-[0.16em] text-slate-500 dark:text-slate-500">Catégorie</label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as (typeof CATEGORIES)[number])}
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-sky-400/40 dark:border-white/10 dark:bg-white/5 dark:text-slate-100"
                  >
                    {CATEGORIES.map((item) => (
                      <option key={item} value={item}>{item}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-[0.16em] text-slate-500 dark:text-slate-500">Priorité</label>
                  <select
                    value={priority}
                    onChange={(e) => setPriority(e.target.value as (typeof PRIORITIES)[number])}
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-sky-400/40 dark:border-white/10 dark:bg-white/5 dark:text-slate-100"
                  >
                    {PRIORITIES.map((item) => (
                      <option key={item} value={item}>{item}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-[0.16em] text-slate-500 dark:text-slate-500">Bien</label>
                  <select
                    value={selectedPropertyId}
                    onChange={(e) => setSelectedPropertyId(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-sky-400/40 dark:border-white/10 dark:bg-white/5 dark:text-slate-100"
                  >
                    <option value="">Choisir un bien</option>
                    {properties.map((property) => (
                      <option key={property.id} value={property.id}>
                        {property.title || "Bien"}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <label className="block text-xs font-semibold uppercase tracking-[0.16em] text-slate-500 dark:text-slate-500">Description</label>
              <textarea
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                rows={6}
                placeholder="Expliquez précisément le problème rencontré et les étapes pour reproduire."
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-sky-400/40 dark:border-white/10 dark:bg-white/5 dark:text-slate-100"
              />

              {category !== "Autre" && draftProviderSummary ? (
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

              <label className="block text-xs font-semibold uppercase tracking-[0.16em] text-slate-500 dark:text-slate-500">Photo du problème</label>
              <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-dashed border-slate-300 px-3 py-2 text-sm text-slate-600 dark:border-white/20 dark:text-slate-300">
                <Upload className="h-4 w-4" />
                <span>{photo ? photo.name : "Ajouter une image"}</span>
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => setPhoto(e.target.files?.[0] ?? null)}
                />
              </label>

              <button
                type="button"
                onClick={() => void submitSupportRequest()}
                disabled={sending || uploadingPhoto}
                className="inline-flex items-center gap-2 rounded-xl bg-sky-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-sky-500 disabled:opacity-60"
              >
                {sending || uploadingPhoto ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                {sending
                  ? "Envoi..."
                  : category === "Autre"
                  ? "Passer sans prestataire"
                  : draftProviderSummary
                  ? "Valider le ticket"
                  : "Choisir un prestataire"}
              </button>
            </div>
          </div>
        ) : null}

        <AlertDialog open={confirmOtherCategory} onOpenChange={setConfirmOtherCategory}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Confirmer la catégorie Autre</AlertDialogTitle>
              <AlertDialogDescription>
                Vous êtes sur le point d'envoyer ce ticket sans sélectionner de prestataire. Vérifiez que le type de problème ne correspond pas plutôt à plomberie, électricité, serrurerie, chauffage ou peinture.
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

        {showMaintenanceWorkspace && isTenant ? (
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
                          currentRole={currentRole}
                          propertyLabel={propertyLabelById[ticket.property_id] || "Bien"}
                        />
                      </TabsContent>
                    </Tabs>
                  </div>
                ))
              )}
            </div>
          </div>
        ) : null}

        {showMaintenanceWorkspace && isOwner ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-white/10 dark:bg-[#0f1929]">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">Supervision propriétaire</h2>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Les tickets apparaissent automatiquement. Action requise uniquement si le devis dépasse le seuil de responsabilité.
            </p>
            {ownerActionCount > 0 ? (
              <p className="mt-3 inline-flex rounded-full border border-amber-300 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-700 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-300">
                {ownerActionCount} ticket(s) requièrent votre validation de devis.
              </p>
            ) : null}
            <div className="mt-4 space-y-3">
              {tickets.length === 0 ? (
                <p className="text-sm text-slate-500 dark:text-slate-400">Aucun ticket signalé sur vos biens.</p>
              ) : (
                tickets.map((ticket) => {
                  const needsOwnerAction =
                    ticket.status === "Devis à Valider" &&
                    typeof ticket.quote_amount === "number" &&
                    ticket.quote_amount > ticket.owner_threshold;

                  return (
                    <div key={ticket.id} className="rounded-xl border border-slate-200 p-4 dark:border-white/10">
                      <Tabs defaultValue="overview" className="space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div>
                            <p className="font-semibold text-slate-900 dark:text-slate-100">{ticket.title}</p>
                            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{ticket.category} • Priorité {ticket.priority}</p>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="rounded-full border border-slate-300 bg-slate-50 px-2 py-0.5 text-xs font-semibold text-slate-700 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200">
                              {ticket.status}
                            </span>
                            {ticket.responsibility ? (
                              <span className="rounded-full border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700 dark:border-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
                                {ticket.responsibility === "tenant" ? "Charge locataire" : "Charge propriétaire"}
                              </span>
                            ) : null}
                          </div>
                        </div>

                        <TabsList className="grid w-full grid-cols-2 rounded-xl">
                          <TabsTrigger value="overview">Vue d'ensemble</TabsTrigger>
                          <TabsTrigger value="finance">Finance</TabsTrigger>
                        </TabsList>

                        <TabsContent value="overview" className="mt-0 space-y-3">
                          {typeof ticket.quote_amount === "number" ? (
                            <p className="text-sm text-slate-600 dark:text-slate-300">
                              Devis: {ticket.quote_amount.toFixed(2)} EUR (seuil: {ticket.owner_threshold.toFixed(2)} EUR)
                            </p>
                          ) : (
                            <p className="text-sm text-slate-500 dark:text-slate-400">Aucun devis remonté pour ce ticket.</p>
                          )}
                          {needsOwnerAction ? (
                            <p className="text-sm font-semibold text-amber-600 dark:text-amber-300">
                              Validation requise: le devis dépasse votre seuil de responsabilité.
                            </p>
                          ) : (
                            <p className="text-sm text-emerald-600 dark:text-emerald-300">
                              Suivi automatique en cours, aucune action requise.
                            </p>
                          )}
                        </TabsContent>

                        <TabsContent value="finance" className="mt-0">
                          <MaintenanceFinanceTab
                            ticket={ticket}
                            currentUserId={user?.id ?? ""}
                            currentRole={currentRole}
                            propertyLabel={propertyLabelById[ticket.property_id] || "Bien"}
                          />
                        </TabsContent>
                      </Tabs>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        ) : null}

        {showPlatformSupport ? (
        <div className="grid gap-3 md:grid-cols-3">
          <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-[#0f1929]">
            <p className="inline-flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
              <Bug className="h-4 w-4 text-rose-300" /> Bug UI
            </p>
            <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">Problème d'affichage, style cassé, composant non aligné.</p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-[#0f1929]">
            <p className="inline-flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
              <MessageSquareWarning className="h-4 w-4 text-amber-300" /> Erreur fonctionnelle
            </p>
            <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">Bouton inactif, action impossible, redirection incorrecte.</p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-[#0f1929]">
            <p className="inline-flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
              <CircleHelp className="h-4 w-4 text-emerald-300" /> Besoin d'aide
            </p>
            <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">Question d'usage ou accompagnement sur une fonctionnalité.</p>
          </div>
        </div>
        ) : null}
      </div>
    </section>
  );
}
