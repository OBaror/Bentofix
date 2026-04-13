import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { CalendarClock, Send, Star } from "lucide-react";
import { useAuth } from "@/lib/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import type { Database } from "@/integrations/supabase/types";
import { Button } from "@/components/ui/button";
import { readMaintenanceTicketDraft, writeMaintenanceTicketDraft } from "@/lib/maintenanceTicketDraft";
import { fetchProfileByUserIdentifier } from "@/lib/publicProfileLookup";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useTenantActiveBooking } from "@/hooks/useTenantActiveBooking";

type Profile = Database["public"]["Tables"]["profiles"]["Row"];
type ProviderSlot = Database["public"]["Tables"]["provider_slots"]["Row"];
type ProviderReview = Database["public"]["Tables"]["provider_reviews"]["Row"];
type ProviderService = Database["public"]["Tables"]["provider_services"]["Row"];
type Property = Database["public"]["Tables"]["properties"]["Row"];

function formatDateTime(value: string) {
  const d = new Date(value);
  return d.toLocaleString("fr-FR", {
    weekday: "short",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function mapProviderJobCategoryToMaintenanceCategory(jobCategory: Profile["job_category"]) {
  if (jobCategory === "electricien") return "Electricite";
  if (jobCategory === "plombier") return "Plomberie";
  if (jobCategory === "serrurier") return "Serrurerie";
  if (jobCategory === "chauffagiste") return "Chauffage";
  if (jobCategory === "peintre") return "Peinture";
  return "Autre";
}

export default function PublicProviderProfilePage() {
  const { providerId } = useParams();
  const navigate = useNavigate();
  const { session, profile } = useAuth();
  const tenantBooking = useTenantActiveBooking(session?.user?.id);

  const [loading, setLoading] = useState(true);
  const [provider, setProvider] = useState<Profile | null>(null);
  const [slots, setSlots] = useState<ProviderSlot[]>([]);
  const [reviews, setReviews] = useState<ProviderReview[]>([]);
  const [services, setServices] = useState<ProviderService[]>([]);
  const [properties, setProperties] = useState<Property[]>([]);

  const [selectedSlot, setSelectedSlot] = useState<ProviderSlot | null>(null);
  const [selectedServiceId, setSelectedServiceId] = useState("");
  const [selectedPropertyId, setSelectedPropertyId] = useState("");
  const [customDescription, setCustomDescription] = useState("");
  const [sending, setSending] = useState(false);

  useEffect(() => {
    const load = async () => {
      if (!providerId || !session?.user?.id) {
        setLoading(false);
        return;
      }

      if (providerId === session.user.id) {
        // If the logged-in user is the provider, redirect to the public edit page
        // instead of showing a booking error which is confusing when editing the profile.
        navigate(`/providers/${providerId}/edit`);
        return;
      }

      const nowIso = new Date().toISOString();
      const propertiesQuery =
        profile?.role === "locataire" && tenantBooking.propertyId
          ? supabase.from("properties").select("*").eq("id", tenantBooking.propertyId).order("created_at", { ascending: false })
          : supabase.from("properties").select("*").eq("owner_id", session.user.id).order("created_at", { ascending: false });

      const [profileRes, slotsRes, reviewsRes, propertiesRes] = await Promise.all([
        fetchProfileByUserIdentifier<Profile>(providerId, "*"),
        supabase
          .from("provider_slots")
          .select("*")
          .eq("provider_id", providerId)
          .eq("is_booked", false)
          .gte("start_at", nowIso)
          .order("start_at", { ascending: true })
          .limit(30),
        supabase
          .from("provider_reviews")
          .select("*")
          .eq("provider_id", providerId)
          .order("created_at", { ascending: false })
          .limit(6),
        propertiesQuery,
      ]);

      if (profileRes.error) toast.error("Profil prestataire introuvable: " + profileRes.error.message);
      if (slotsRes.error) toast.error("Impossible de charger les creneaux: " + slotsRes.error.message);
      if (reviewsRes.error) toast.error("Impossible de charger les avis: " + reviewsRes.error.message);
      if (propertiesRes.error) toast.error("Impossible de charger vos biens: " + propertiesRes.error.message);

      const profileRow = (profileRes.data as Profile | null) ?? null;
      if (profileRow && profileRow.role_text !== "provider") {
        toast.info("Ce profil n'est pas un prestataire. Ouverture de la fiche publique standard.");
        navigate(`/u/${providerId}`, { replace: true });
        return;
      }

      setProvider(profileRow);
      setSlots((slotsRes.data as ProviderSlot[]) ?? []);
      setReviews((reviewsRes.data as ProviderReview[]) ?? []);
      const ownerProperties = (propertiesRes.data as Property[]) ?? [];
      setProperties(ownerProperties);

      const activeMaintenanceDraft = readMaintenanceTicketDraft();

      if (activeMaintenanceDraft?.propertyId && ownerProperties.some((property) => property.id === activeMaintenanceDraft.propertyId)) {
        setSelectedPropertyId(activeMaintenanceDraft.propertyId);
      } else if (ownerProperties.length > 0) {
        setSelectedPropertyId(ownerProperties[0].id);
      }

      if (profileRow?.id) {
        const servicesRes = await supabase
          .from("provider_services")
          .select("*")
          .eq("provider_id", profileRow.id)
          .order("service_label", { ascending: true });

        if (servicesRes.error) {
          toast.error("Impossible de charger les services prestataires: " + servicesRes.error.message);
          setServices([]);
        } else {
          setServices((servicesRes.data as ProviderService[]) ?? []);
        }
      } else {
        setServices([]);
      }

      setLoading(false);
    };

    void load();
  }, [navigate, providerId, session?.user?.id, profile?.role, tenantBooking.propertyId]);

  const displayName = useMemo(() => {
    if (!provider) return "Prestataire";
    return [provider.first_name, provider.last_name].filter(Boolean).join(" ") || provider.full_name || provider.business_name || "Prestataire";
  }, [provider]);

  const selectedService = useMemo(() => {
    if (selectedServiceId === "__custom__") return null;
    return services.find((service) => service.id === selectedServiceId) ?? null;
  }, [selectedServiceId, services]);

  const hasMultipleProperties = properties.length > 1;
  const selectedPropertyLabel = useMemo(() => {
    return properties.find((property) => property.id === selectedPropertyId)?.title ||
      properties.find((property) => property.id === selectedPropertyId)?.address ||
      "Bien";
  }, [properties, selectedPropertyId]);

  const isCustomCase = selectedServiceId === "__custom__" || (!!selectedService && !selectedService.is_standard);
  const displayedPrice = selectedService?.is_standard ? Number(selectedService.price ?? 0).toFixed(0) : null;
  const maintenanceFlowActive = Boolean(readMaintenanceTicketDraft() || sessionStorage.getItem("activeMaintenanceTicketId"));

  const handleSendRequest = async () => {
    if (!selectedSlot || !providerId || !session?.user?.id || !selectedPropertyId || !selectedServiceId) {
      toast.error("Selection incomplete.");
      return;
    }

    if (providerId === session.user.id) {
      toast.error("Vous ne pouvez pas reserver une intervention a vous-meme.");
      return;
    }

    if (isCustomCase && !customDescription.trim()) {
      toast.error("La description detaillee est obligatoire pour un probleme specifique.");
      return;
    }

    setSending(true);

    const slotDurationMinutes = Math.max(
      15,
      Math.round((new Date(selectedSlot.end_at).getTime() - new Date(selectedSlot.start_at).getTime()) / 60000),
    );

    if (profile?.role === "locataire") {
      const activeMaintenanceTicketId = sessionStorage.getItem("activeMaintenanceTicketId");
      const maintenanceDraft = readMaintenanceTicketDraft();

      if (!activeMaintenanceTicketId) {
        const providerCategory = mapProviderJobCategoryToMaintenanceCategory(provider?.job_category ?? null);
        const nextDraft = maintenanceDraft ?? {
          tenantId: session.user.id,
          propertyId: selectedPropertyId,
          title: `Intervention ${providerCategory.toLowerCase()}`,
          description: "",
          category: providerCategory,
          priority: "Normale" as const,
          imageUrl: null,
          createdAt: new Date().toISOString(),
        };

        writeMaintenanceTicketDraft({
          ...nextDraft,
          propertyId: selectedPropertyId,
          category: providerCategory,
          description: isCustomCase && customDescription.trim()
            ? `${nextDraft.description}\n\nPrécisions prestataire: ${customDescription.trim()}`.trim()
            : nextDraft.description,
          selectedProviderId: providerId,
          selectedProviderName: displayName,
          selectedProviderCategory: providerCategory,
          selectedSlotId: selectedSlot.id,
          selectedSlotStartAt: selectedSlot.start_at,
          selectedSlotEndAt: selectedSlot.end_at,
          selectedServiceId,
          selectedServiceLabel: selectedService?.service_label ?? "Autre / Probleme specifique",
          selectedQuoteAmount: selectedService?.is_standard ? Number(selectedService.price ?? 0) : null,
          selectedCustomDescription: isCustomCase ? customDescription.trim() : null,
        });

        toast.success(
          maintenanceDraft
            ? "Prestataire sélectionné. Revenez valider votre ticket."
            : "Prestataire sélectionné. Décrivez maintenant l'incident pour finaliser le ticket.",
        );
        setSlots((prev) => prev.filter((slot) => slot.id !== selectedSlot.id));
        setSelectedSlot(null);
        setSelectedServiceId("");
        setCustomDescription("");
        setSending(false);
        navigate("/tickets/new");
        return;
      }

      const { data: activeMaintenanceTicket } = await supabase
        .from("maintenance_tickets")
        .select("id, quote_status, responsibility")
        .eq("id", activeMaintenanceTicketId)
        .maybeSingle();

      const isFollowUpBooking = activeMaintenanceTicket?.quote_status === "accepted";

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error: scheduleErr } = await (supabase as any).rpc("schedule_maintenance_ticket", {
        p_ticket_id: activeMaintenanceTicketId,
        p_provider_id: providerId,
        p_start_at: selectedSlot.start_at,
        p_duration_minutes: slotDurationMinutes,
        p_slot_id: selectedSlot.id,
      });

      if (scheduleErr) {
        toast.error("Impossible de planifier le RDV maintenance: " + scheduleErr.message);
        setSending(false);
        return;
      }

      await supabase.from("notifications").insert({
        user_id: providerId,
        title: isFollowUpBooking ? "Seconde intervention planifiée" : "Demande de diagnostic à confirmer",
        message: isFollowUpBooking
          ? `La seconde intervention est replanifiée pour le ${formatDateTime(selectedSlot.start_at)}.`
          : `Un diagnostic maintenance vous est proposé pour le ${formatDateTime(selectedSlot.start_at)}. Confirmez ou refusez la mission depuis votre espace prestataire.`,
        type: "ticket",
        link: `/provider/maintenance/${activeMaintenanceTicketId}`,
      } as never);

      toast.success(
        isFollowUpBooking
          ? "Seconde intervention planifiée. Le ticket repart en exécution."
          : "Demande envoyée. Le prestataire doit maintenant confirmer le diagnostic.",
      );
      setSlots((prev) => prev.filter((s) => s.id !== selectedSlot.id));
      setSelectedSlot(null);
      setSelectedServiceId("");
      setCustomDescription("");
      setSending(false);
      return;
    }

    const serviceLabel =
      selectedServiceId === "__custom__"
        ? "Autre / Probleme specifique"
        : selectedService?.service_label ?? "Intervention";

    const description = isCustomCase
      ? customDescription.trim()
      : `Reservation service "${serviceLabel}" au tarif fixe de ${displayedPrice ?? "0"} EUR.`;

    const category = provider?.job_category === "electricien"
      ? "electricite"
      : provider?.job_category === "plombier"
      ? "plomberie"
      : provider?.job_category === "serrurier"
      ? "serrurerie"
      : provider?.job_category === "peintre"
      ? "peinture"
      : provider?.job_category === "chauffagiste"
      ? "chauffage"
      : "autre";

    const { data: createdRequest, error: ticketErr } = await supabase
      .from("tickets")
      .insert({
        owner_id: session.user.id,
        user_id: session.user.id,
        title: isCustomCase ? `Probleme specifique: ${serviceLabel}` : `Intervention: ${serviceLabel}`,
        description,
        category,
        is_emergency: false,
        property_id: selectedPropertyId,
        provider_id: providerId,
        status: isCustomCase ? "pending_quote" : "waiting_validation",
        assignment_status: "pending",
        scheduled_at: selectedSlot.start_at,
      } as Database["public"]["Tables"]["tickets"]["Insert"])
      .select("*")
      .single();

    if (ticketErr) {
      toast.error("Impossible d'envoyer la demande: " + ticketErr.message);
      setSending(false);
      return;
    }

    const { error: slotErr } = await supabase
      .from("provider_slots")
      .update({ is_booked: true, booked_ticket_id: createdRequest?.id ?? null })
      .eq("id", selectedSlot.id)
      .eq("is_booked", false);

    if (slotErr) {
      toast.error("Demande envoyee mais impossible de verrouiller le creneau: " + slotErr.message);
    }

    await supabase.from("notifications").insert({
      user_id: providerId,
      title: isCustomCase ? "Nouveau probleme specifique signale" : "Nouvelle intervention prix fixe",
      message: isCustomCase
        ? `Un proprietaire attend votre devis manuel pour "${serviceLabel}".`
        : `Un proprietaire a reserve le service "${serviceLabel}" au tarif fixe.`,
      type: "ticket",
      link: `/requests/${createdRequest?.id}`,
    } as never);

    toast.success("Demande envoyee au prestataire.");

    setSlots((prev) => prev.filter((s) => s.id !== selectedSlot.id));
    setSelectedSlot(null);
    setSelectedServiceId("");
    setCustomDescription("");
    setSending(false);
  };

  if (loading) {
    return (
      <section className="space-y-3 p-4 md:p-8">
        {[1, 2, 3].map((i) => <div key={i} className="h-28 animate-pulse rounded-3xl bg-slate-100 dark:bg-slate-800" />)}
      </section>
    );
  }

  if (!provider) {
    return (
      <section className="p-4 md:p-8">
        <div className="rounded-3xl border border-slate-200 bg-white p-6 text-sm text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
          Prestataire introuvable.
        </div>
      </section>
    );
  }

  return (
    <section className="grid min-h-[calc(100vh-3.5rem)] gap-5 bg-slate-50 p-4 dark:bg-slate-900 md:grid-cols-[1.3fr_1fr] md:p-8">
      <div className="space-y-5">
        <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-700 dark:bg-slate-800">
          <div className="flex items-start gap-4">
            <div className="h-16 w-16 overflow-hidden rounded-2xl bg-slate-100 dark:bg-slate-700">
              {provider.avatar_url ? (
                <img src={provider.avatar_url} alt={displayName} className="h-full w-full object-cover" />
              ) : null}
            </div>
            <div>
              <h1 className="text-2xl font-semibold text-slate-900 dark:text-white">{displayName}</h1>
              <p className="text-sm text-slate-500 dark:text-slate-300">{provider.business_name || "Prestataire"}</p>
              <p className="mt-1 text-sm font-semibold text-indigo-600 dark:text-indigo-400">
                Tarif de base: {Number(provider.base_rate ?? 0).toFixed(0)} EUR
              </p>
              {!maintenanceFlowActive ? (
                <p className="mt-1 inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700 dark:border-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
                  <Star className="h-3.5 w-3.5" /> Fiabilite {provider.bento_score ?? 0}/100
                </p>
              ) : null}
            </div>
          </div>

          <div className="mt-4">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-700 dark:text-slate-300">Bio</h2>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
              {provider.bio || "Ce prestataire n'a pas encore ajoute de presentation."}
            </p>
          </div>
        </div>

        <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-700 dark:bg-slate-800">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-700 dark:text-slate-300">Avis clients</h2>
          <div className="mt-3 space-y-2 text-sm text-slate-600 dark:text-slate-300">
            {reviews.length === 0 ? (
              <div className="rounded-xl bg-slate-50 px-3 py-2 dark:bg-slate-700/50">Aucun avis publie pour le moment.</div>
            ) : (
              reviews.map((review) => (
                <div key={review.id} className="rounded-xl bg-slate-50 px-3 py-2 dark:bg-slate-700/50">
                  <div className="flex items-center justify-between">
                    <p className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400">
                      <Star className="h-3.5 w-3.5" /> {review.rating}/5
                    </p>
                    <p className="text-[11px] text-slate-400">{new Date(review.created_at).toLocaleDateString("fr-FR")}</p>
                  </div>
                  <p className="mt-1">{review.comment || "Avis sans commentaire."}</p>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-700 dark:bg-slate-800">
        <h2 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-slate-700 dark:text-slate-300">
          <CalendarClock className="h-4 w-4 text-indigo-500" />
          Calendrier de reservation
        </h2>

        <div className="mt-4 space-y-2">
          {slots.length === 0 ? (
            <p className="rounded-xl bg-slate-50 px-3 py-5 text-center text-sm text-slate-500 dark:bg-slate-700/50 dark:text-slate-300">
              Aucun creneau libre pour le moment.
            </p>
          ) : (
            slots.map((slot) => (
              <button
                key={slot.id}
                type="button"
                onClick={() => setSelectedSlot(slot)}
                className="flex w-full items-center justify-between rounded-xl border border-slate-200 bg-white px-3 py-2 text-left text-sm transition hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-700 dark:hover:bg-slate-600"
              >
                <span className="text-slate-700 dark:text-slate-200">{formatDateTime(slot.start_at)}</span>
                <span className="text-xs text-slate-500 dark:text-slate-300">{new Date(slot.start_at).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })} - {new Date(slot.end_at).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}</span>
              </button>
            ))
          )}
        </div>
      </div>

      <Dialog open={!!selectedSlot} onOpenChange={(open) => !open && setSelectedSlot(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Demander une intervention</DialogTitle>
            <DialogDescription>
              Choisissez un service prix fixe ou un probleme specifique pour demande de devis.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            <div className="space-y-2">
              <label className="text-sm font-medium text-slate-700 dark:text-slate-200">Bien concerne</label>
              {hasMultipleProperties ? (
                <select
                  value={selectedPropertyId}
                  onChange={(e) => setSelectedPropertyId(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-600 dark:bg-slate-700 dark:text-slate-100"
                >
                  <option value="">Choisir un bien</option>
                  {properties.map((property) => (
                    <option key={property.id} value={property.id}>{property.title || property.address || "Bien"}</option>
                  ))}
                </select>
              ) : (
                <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-600 dark:border-slate-600 dark:bg-slate-800/50 dark:text-slate-200">
                  {selectedPropertyLabel}
                </div>
              )}
            </div>

            <div className="space-y-2">
              <label className="text-sm font-medium text-slate-700 dark:text-slate-200">Service</label>
              <select
                value={selectedServiceId}
                onChange={(e) => setSelectedServiceId(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-600 dark:bg-slate-700 dark:text-slate-100"
              >
                <option value="">Choisir un service</option>
                {services.map((service) => (
                  <option key={service.id} value={service.id}>{service.service_label}</option>
                ))}
                <option value="__custom__">Autre / Probleme specifique</option>
              </select>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-600 dark:border-slate-700 dark:bg-slate-800/50 dark:text-slate-300">
              {isCustomCase ? "Tarif: En attente de devis" : selectedService ? `Tarif: ${displayedPrice} EUR` : "Tarif: -"}
            </div>

            {isCustomCase ? (
              <div className="space-y-2">
                <label className="text-sm font-medium text-slate-700 dark:text-slate-200">Description detaillee du probleme *</label>
                <textarea
                  value={customDescription}
                  onChange={(e) => setCustomDescription(e.target.value)}
                  rows={4}
                  placeholder="Decrivez precisement le probleme et le contexte..."
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-600 dark:bg-slate-700 dark:text-slate-100"
                />
              </div>
            ) : null}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setSelectedSlot(null)}>Annuler</Button>
            <Button
              onClick={() => void handleSendRequest()}
              disabled={!selectedServiceId || !selectedPropertyId || sending}
              className="bg-indigo-600 text-white hover:bg-indigo-700"
            >
              {sending ? "Envoi..." : (
                <>
                  <Send className="mr-1.5 h-4 w-4" />
                  Envoyer la demande
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}