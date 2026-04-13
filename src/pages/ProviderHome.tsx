import { useEffect, useMemo, useState } from "react";
import { ArrowRight, BriefcaseBusiness, CheckCircle2, Gauge, MapPin, RadioTower, Wrench, XCircle } from "lucide-react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import AccessDenied from "@/components/AccessDenied";
import ProviderMissionQueue from "@/components/provider/ProviderMissionQueue";
import { useOwnerProgram } from "@/hooks/useOwnerProgram";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { getEffectiveAccessRoles, getEffectiveAppRole } from "@/lib/accessRoles";
import { canAccessProviderWorkspace } from "@/lib/providerAccess";
import { useAuth } from "@/lib/useAuth";
import { useRole } from "@/lib/useRole";
import { toast } from "sonner";

type ProviderTicket = Pick<
  Database["public"]["Tables"]["tickets"]["Row"],
  | "id"
  | "title"
  | "description"
  | "status"
  | "assignment_status"
  | "scheduled_at"
  | "updated_at"
  | "created_at"
  | "owner_id"
  | "user_id"
  | "property_id"
  | "category"
  | "is_emergency"
>;

type ProviderTicketCompat = Omit<ProviderTicket, "assignment_status" | "updated_at" | "category"> & {
  assignment_status?: ProviderTicket["assignment_status"];
  updated_at?: ProviderTicket["updated_at"];
  category?: ProviderTicket["category"];
};

type PropertySummary = Pick<
  Database["public"]["Tables"]["properties"]["Row"],
  "id" | "title" | "formatted_address" | "address" | "street" | "city" | "zip_code"
>;

const DEFAULT_RADIUS_KM = 30;

const PROVIDER_TICKET_SELECT_CANDIDATES = [
  "id,title,description,status,assignment_status,scheduled_at,updated_at,created_at,owner_id,user_id,property_id,category,is_emergency",
  "id,title,description,status,scheduled_at,created_at,owner_id,user_id,property_id,category,is_emergency",
  "id,title,description,status,scheduled_at,created_at,owner_id,user_id,property_id,is_emergency",
] as const;

function getTicketSortValue(ticket: ProviderTicketCompat) {
  return ticket.updated_at ?? ticket.created_at;
}

function inferAssignmentStatus(ticket: ProviderTicketCompat) {
  if (ticket.assignment_status) return ticket.assignment_status;
  if (ticket.status === "en_cours") return "accepted";
  if (ticket.status === "assigne" || ticket.status === "pending_quote") return "pending";
  return "none";
}

async function loadProviderTickets(userId: string) {
  const { data, error } = await supabase
    .from("tickets")
    .select("*")
    .eq("provider_id", userId)
    .order("created_at", { ascending: false });

  return { data: (data ?? []) as ProviderTicketCompat[], error };
}

async function loadProviderRadius(userId: string) {
  const queries = [
    () => supabase.from("profiles").select("*").eq("id", userId).maybeSingle(),
    () => supabase.from("profiles").select("*").eq("user_id", userId).maybeSingle(),
  ] as const;

  for (const runQuery of queries) {
    const result = await runQuery();
    if (!result.error) {
      return { data: result.data, error: null };
    }
  }

  return { data: null, error: null };
}

function availabilityStorageKey(userId: string) {
  return `bentofix_provider_availability_${userId}`;
}

function formatPropertyAddress(property?: PropertySummary) {
  if (!property) return "Adresse non renseignée";

  return (
    property.formatted_address ||
    [property.address || property.street, [property.zip_code, property.city].filter(Boolean).join(" ")]
      .filter(Boolean)
      .join(", ") ||
    "Adresse non renseignée"
  );
}

export default function ProviderHome() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user, profile, loading } = useAuth();
  const { selectedRole, canSwitchRole } = useRole();
  const { ownerProgramEnabled, loading: ownerProgramLoading } = useOwnerProgram();
  const [tickets, setTickets] = useState<ProviderTicketCompat[]>([]);
  const [propertiesById, setPropertiesById] = useState<Record<string, PropertySummary>>({});
  const [radiusKm, setRadiusKm] = useState(DEFAULT_RADIUS_KM);
  const [online, setOnline] = useState(true);
  const [pageLoading, setPageLoading] = useState(true);
  const [acceptingId, setAcceptingId] = useState<string | null>(null);
  const [decliningId, setDecliningId] = useState<string | null>(null);
  const [showDeclineInput, setShowDeclineInput] = useState<string | null>(null);
  const [declineReason, setDeclineReason] = useState<Record<string, string>>({});
  const [showWelcomeTour, setShowWelcomeTour] = useState(false);

  const activeRole = getEffectiveAppRole({ profile, user, selectedRole, canSwitchRole, ownerProgramEnabled });
  const accessRoles = getEffectiveAccessRoles({ profile, user, selectedRole, canSwitchRole, ownerProgramEnabled });
  const providerWorkspaceEnabled = canAccessProviderWorkspace(profile, user);

  useEffect(() => {
    if (!user?.id) return;
    const saved = localStorage.getItem(availabilityStorageKey(user.id));
    if (saved === "offline") {
      setOnline(false);
    }
  }, [user?.id]);

  useEffect(() => {
    if (!user?.id) return;

    const tourKey = `bentofix_provider_welcome_seen_${user.id}`;
    const shouldOpenFromQuery = searchParams.get("tour") === "welcome-provider";

    if (shouldOpenFromQuery) {
      localStorage.setItem(tourKey, "1");
      setShowWelcomeTour(true);
      return;
    }

    if (localStorage.getItem(tourKey) === "1") {
      return;
    }

    if (user.user_metadata?.provider_onboarding_completed === true) {
      localStorage.setItem(tourKey, "1");
      setShowWelcomeTour(true);
    }
  }, [searchParams, user?.id, user?.user_metadata]);

  useEffect(() => {
    if (!user?.id) {
      setPageLoading(false);
      return;
    }

    let mounted = true;

    const loadProviderHome = async () => {
      setPageLoading(true);

      const [ticketsRes, radiusRes] = await Promise.all([loadProviderTickets(user.id), loadProviderRadius(user.id)]);

      if (ticketsRes.error) {
        toast.error("Impossible de charger les demandes prestataire : " + ticketsRes.error.message);
      }

      if (!mounted) return;

      const nextTickets = [...(ticketsRes.data ?? [])].sort(
        (left, right) => new Date(getTicketSortValue(right)).getTime() - new Date(getTicketSortValue(left)).getTime(),
      );
      const propertyIds = Array.from(new Set(nextTickets.map((ticket) => ticket.property_id).filter(Boolean))) as string[];

      let nextPropertiesById: Record<string, PropertySummary> = {};
      if (propertyIds.length > 0) {
        const { data: propertiesData } = await supabase
          .from("properties")
          .select("id,title,formatted_address,address,street,city,zip_code")
          .in("id", propertyIds);

        if (!mounted) return;

        nextPropertiesById = Object.fromEntries(
          ((propertiesData ?? []) as PropertySummary[]).map((property) => [property.id, property]),
        );
      }

      setTickets(nextTickets);
      setPropertiesById(nextPropertiesById);
      setRadiusKm(Number(radiusRes.data?.provider_service_radius_km ?? DEFAULT_RADIUS_KM));
      setPageLoading(false);
    };

    void loadProviderHome();

    return () => {
      mounted = false;
    };
  }, [user?.id]);

  const incomingRequests = useMemo(
    () => tickets.filter((ticket) => {
      return ticket.status === "assigne" || ticket.status === "pending_quote" || inferAssignmentStatus(ticket) === "pending";
    }),
    [tickets],
  );

  const activeInterventions = useMemo(
    () => tickets.filter((ticket) => inferAssignmentStatus(ticket) === "accepted" || ticket.status === "en_cours").length,
    [tickets],
  );

  const successfulInterventions = useMemo(
    () => tickets.filter((ticket) => ticket.status === "completed" || ticket.status === "resolu").length,
    [tickets],
  );

  const handleAccept = async (ticketId: string) => {
    setAcceptingId(ticketId);

    const { error } = await supabase
      .from("tickets")
      .update({ assignment_status: "accepted", status: "en_cours" } as Database["public"]["Tables"]["tickets"]["Update"])
      .eq("id", ticketId);

    if (error) {
      toast.error("Impossible d'accepter la demande : " + error.message);
      setAcceptingId(null);
      return;
    }

    const ticket = tickets.find((entry) => entry.id === ticketId);
    const providerName = profile?.full_name ?? profile?.business_name ?? "Le prestataire";

    if (ticket) {
      const notifPayload = {
        title: "Mission acceptée",
        message: `${providerName} a accepté la demande « ${ticket.title} ».`,
        type: "ticket",
        link: `/requests/${ticketId}`,
      };

      const targets = [ticket.owner_id, ticket.user_id].filter(Boolean) as string[];
      await Promise.all(
        targets.map((targetUserId) =>
          supabase.from("notifications").insert({ ...notifPayload, user_id: targetUserId } as never),
        ),
      );
    }

    setTickets((current) =>
      current.map((entry) =>
        entry.id === ticketId ? { ...entry, assignment_status: "accepted", status: "en_cours" } : entry,
      ),
    );
    toast.success("Demande acceptée.");
    setAcceptingId(null);
  };

  const handleDecline = async (ticketId: string) => {
    setDecliningId(ticketId);
    const reason = declineReason[ticketId]?.trim() ?? "";

    const { error } = await supabase
      .from("tickets")
      .update({ assignment_status: "none", provider_id: null, status: "ouvert", scheduled_at: null } as Database["public"]["Tables"]["tickets"]["Update"])
      .eq("id", ticketId);

    if (error) {
      toast.error("Impossible de refuser la demande : " + error.message);
      setDecliningId(null);
      return;
    }

    const ticket = tickets.find((entry) => entry.id === ticketId);
    const providerName = profile?.full_name ?? profile?.business_name ?? "Le prestataire";
    if (ticket) {
      await supabase.from("notifications").insert({
        user_id: ticket.owner_id,
        title: "Mission refusée",
        message: `${providerName} a refusé la demande « ${ticket.title} ».${reason ? ` Motif : ${reason}` : ""}`,
        type: "ticket",
        link: `/tickets/${ticketId}`,
      } as never);
    }

    setTickets((current) => current.filter((entry) => entry.id !== ticketId));
    setShowDeclineInput(null);
    setDeclineReason((current) => {
      const next = { ...current };
      delete next[ticketId];
      return next;
    });
    toast.info("Demande refusée.");
    setDecliningId(null);
  };

  if (loading || ownerProgramLoading || pageLoading) {
    return (
      <div className="p-4 md:p-8">
        <div className="h-48 animate-pulse rounded-3xl border border-border bg-muted/30" />
      </div>
    );
  }

  if (!providerWorkspaceEnabled || !accessRoles.includes("provider")) {
    return (
      <AccessDenied
        title="Espace prestataire uniquement"
        description="Cette interface provider est strictement réservée aux comptes prestataire. Aucun module locataire ou propriétaire n'est exposé ici."
      />
    );
  }

  return (
    <>
      <section className="space-y-6 p-4 md:p-8">
      <div className="rounded-3xl border border-amber-200 bg-gradient-to-br from-white via-amber-50/70 to-sky-50/80 p-6 shadow-sm dark:border-amber-900/30 dark:from-slate-950 dark:via-slate-900 dark:to-slate-950">
        <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div>
            <Badge className="border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900/30 dark:bg-amber-950/20 dark:text-amber-300">
              Bento Dashboard Prestataire
            </Badge>
            <h1 className="mt-3 text-3xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">Pilotage métier prestataire</h1>
            <p className="mt-2 max-w-2xl text-sm text-slate-600 dark:text-slate-300">
              Suivez vos demandes entrantes, votre BentoScore et votre disponibilité opérationnelle sans éléments locataire parasites.
            </p>
          </div>
          <Button className="rounded-xl" onClick={() => navigate("/provider/schedule")}>
            Ouvrir le planning
            <ArrowRight className="ml-2 h-4 w-4" />
          </Button>
        </div>
      </div>

      <div className="grid gap-5 xl:grid-cols-4">
        <Card className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-950/60">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="inline-flex items-center gap-2 rounded-full border border-sky-200 bg-sky-50 px-3 py-1 text-xs font-semibold uppercase tracking-[0.18em] text-sky-700 dark:border-sky-900/30 dark:bg-sky-950/20 dark:text-sky-300">
                <BriefcaseBusiness className="h-3.5 w-3.5" />
                Demandes entrantes
              </p>
              <h2 className="mt-3 text-3xl font-semibold text-slate-900 dark:text-slate-100">{incomingRequests.length}</h2>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">Demandes reçues à trier ou à traiter.</p>
            </div>
            <div className="rounded-2xl bg-sky-100 p-3 text-sky-700 dark:bg-sky-950/30 dark:text-sky-300">
              <Wrench className="h-5 w-5" />
            </div>
          </div>

          <div className="mt-4 space-y-2">
            {incomingRequests.slice(0, 3).map((ticket) => (
              <button
                key={ticket.id}
                type="button"
                onClick={() => navigate(`/requests/${ticket.id}`)}
                className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-3 py-3 text-left transition hover:border-sky-300 hover:bg-sky-50 dark:border-slate-800 dark:bg-slate-900"
              >
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">{ticket.title}</p>
                <p className="mt-1 flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400">
                  <MapPin className="h-3.5 w-3.5" />
                  {formatPropertyAddress(ticket.property_id ? propertiesById[ticket.property_id] : undefined)}
                </p>
                <p className="mt-1 line-clamp-2 text-xs text-slate-500 dark:text-slate-400">{ticket.description || "Aucune description."}</p>
              </button>
            ))}
            {incomingRequests.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-200 px-3 py-5 text-sm text-slate-500 dark:border-slate-800 dark:text-slate-400">
                Aucune demande entrante à traiter.
              </div>
            ) : null}
          </div>
        </Card>

        <Card className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-950/60">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold uppercase tracking-[0.18em] text-emerald-700 dark:border-emerald-900/30 dark:bg-emerald-950/20 dark:text-emerald-300">
                <Gauge className="h-3.5 w-3.5" />
                Stats BentoScore
              </p>
              <h2 className="mt-3 text-3xl font-semibold text-slate-900 dark:text-slate-100">{profile?.bento_score ?? 0}/100</h2>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">Score actuel de confiance et de qualité d'exécution.</p>
            </div>
            <div className="rounded-2xl bg-emerald-100 p-3 text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300">
              <CheckCircle2 className="h-5 w-5" />
            </div>
          </div>

          <div className="mt-6 grid gap-3 sm:grid-cols-2">
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-900">
              <p className="text-xs uppercase tracking-wide text-slate-500 dark:text-slate-400">Interventions réussies</p>
              <p className="mt-2 text-2xl font-semibold text-slate-900 dark:text-slate-100">{successfulInterventions}</p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-900">
              <p className="text-xs uppercase tracking-wide text-slate-500 dark:text-slate-400">Portefeuille total</p>
              <p className="mt-2 text-2xl font-semibold text-slate-900 dark:text-slate-100">{tickets.length}</p>
            </div>
          </div>
        </Card>

        <Card className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-950/60">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="inline-flex items-center gap-2 rounded-full border border-violet-200 bg-violet-50 px-3 py-1 text-xs font-semibold uppercase tracking-[0.18em] text-violet-700 dark:border-violet-900/30 dark:bg-violet-950/20 dark:text-violet-300">
                <RadioTower className="h-3.5 w-3.5" />
                Disponibilité
              </p>
              <h2 className="mt-3 text-xl font-semibold text-slate-900 dark:text-slate-100">{online ? "En ligne" : "Hors ligne"}</h2>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">Rayon de service actif: {radiusKm} km.</p>
            </div>
          </div>

          <div className="mt-6 flex items-center justify-between rounded-2xl border border-slate-200 bg-slate-50 px-4 py-4 dark:border-slate-800 dark:bg-slate-900">
            <div>
              <p className="text-sm font-medium text-slate-900 dark:text-slate-100">Recevoir de nouvelles interventions</p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Le switch reste local tant qu'aucun champ backend dédié n'est disponible.</p>
            </div>
            <Switch
              checked={online}
              onCheckedChange={(checked) => {
                setOnline(checked);
                if (user?.id) {
                  localStorage.setItem(availabilityStorageKey(user.id), checked ? "online" : "offline");
                }
              }}
            />
          </div>

          <Button variant="outline" className="mt-4 w-full rounded-xl" onClick={() => user?.id ? navigate(`/providers/${user.id}/edit`) : navigate("/onboarding-provider#public-profile")}>
            Ajuster mon rayon et mon profil
          </Button>
        </Card>

        <Card className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-950/60">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="inline-flex items-center gap-2 rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-semibold uppercase tracking-[0.18em] text-amber-700 dark:border-amber-900/30 dark:bg-amber-950/20 dark:text-amber-300">
                <BriefcaseBusiness className="h-3.5 w-3.5" />
                Gestion active
              </p>
              <h2 className="mt-3 text-3xl font-semibold text-slate-900 dark:text-slate-100">{activeInterventions}</h2>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">Interventions déjà acceptées ou en cours.</p>
            </div>
            <div className="rounded-2xl bg-amber-100 p-3 text-amber-700 dark:bg-amber-950/30 dark:text-amber-300">
              <BriefcaseBusiness className="h-5 w-5" />
            </div>
          </div>

          <div className="mt-6 rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-900">
            <p className="text-xs uppercase tracking-wide text-slate-500 dark:text-slate-400">Pilotage</p>
            <p className="mt-2 text-sm text-slate-700 dark:text-slate-300">
              L'accueil centralise maintenant les demandes, les adresses complètes et les décisions métier sans dépendre d'une affiliation propriétaire.
            </p>
          </div>
        </Card>
      </div>

      {user?.id ? <ProviderMissionQueue providerId={user.id} /> : null}

      <Card className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-950/60">
        <div className="flex flex-col gap-2 md:flex-row md:items-end md:justify-between">
          <div>
            <p className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-semibold uppercase tracking-[0.18em] text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
              <MapPin className="h-3.5 w-3.5" />
              Centre de gestion
            </p>
            <h2 className="mt-3 text-2xl font-semibold text-slate-900 dark:text-slate-100">Demandes à arbitrer</h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
              Visualisez l'adresse du bien, l'urgence, le statut et décidez immédiatement d'accepter ou de refuser.
            </p>
          </div>
          <Button variant="outline" className="rounded-xl" onClick={() => navigate("/provider/schedule")}>
            Voir toute l'activité
          </Button>
        </div>

        <div className="mt-5 space-y-4">
          {incomingRequests.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-200 px-4 py-10 text-center text-sm text-slate-500 dark:border-slate-800 dark:text-slate-400">
              Aucune demande en attente de décision pour le moment.
            </div>
          ) : (
            incomingRequests.map((ticket) => {
              const property = ticket.property_id ? propertiesById[ticket.property_id] : undefined;
              return (
                <div
                  key={ticket.id}
                  className="rounded-3xl border border-slate-200 bg-slate-50/80 p-4 dark:border-slate-800 dark:bg-slate-900/70"
                >
                  <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-lg font-semibold text-slate-900 dark:text-slate-100">{ticket.title}</h3>
                        <Badge variant="outline" className="border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-900/30 dark:bg-sky-950/20 dark:text-sky-300">
                          {inferAssignmentStatus(ticket) === "pending" ? "Décision en attente" : ticket.status}
                        </Badge>
                        {ticket.is_emergency ? (
                          <Badge variant="destructive">Urgent</Badge>
                        ) : null}
                      </div>

                      <div className="mt-3 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                        <div className="rounded-2xl border border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-950/60">
                          <p className="text-xs uppercase tracking-wide text-slate-500 dark:text-slate-400">Adresse</p>
                          <p className="mt-2 text-sm font-medium text-slate-900 dark:text-slate-100">{formatPropertyAddress(property)}</p>
                        </div>
                        <div className="rounded-2xl border border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-950/60">
                          <p className="text-xs uppercase tracking-wide text-slate-500 dark:text-slate-400">Bien</p>
                          <p className="mt-2 text-sm font-medium text-slate-900 dark:text-slate-100">{property?.title || "Bien non renseigné"}</p>
                        </div>
                        <div className="rounded-2xl border border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-950/60">
                          <p className="text-xs uppercase tracking-wide text-slate-500 dark:text-slate-400">Dernière activité</p>
                          <p className="mt-2 text-sm font-medium text-slate-900 dark:text-slate-100">
                            {new Date(getTicketSortValue(ticket)).toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short" })}
                          </p>
                        </div>
                      </div>

                      <p className="mt-4 text-sm leading-6 text-slate-600 dark:text-slate-300">
                        {ticket.description || "Aucune description fournie pour cette demande."}
                      </p>

                      {showDeclineInput === ticket.id ? (
                        <div className="mt-4">
                          <Textarea
                            placeholder="Motif de refus optionnel"
                            className="min-h-24 rounded-2xl border-rose-200 bg-white dark:border-rose-900/30 dark:bg-slate-950/70"
                            value={declineReason[ticket.id] ?? ""}
                            onChange={(event) =>
                              setDeclineReason((current) => ({
                                ...current,
                                [ticket.id]: event.target.value,
                              }))
                            }
                          />
                        </div>
                      ) : null}
                    </div>

                    <div className="flex w-full flex-col gap-2 xl:w-56">
                      <Button
                        className="rounded-xl bg-emerald-600 text-white hover:bg-emerald-700"
                        disabled={acceptingId === ticket.id || decliningId === ticket.id}
                        onClick={() => void handleAccept(ticket.id)}
                      >
                        <CheckCircle2 className="mr-2 h-4 w-4" />
                        {acceptingId === ticket.id ? "Acceptation..." : "Accepter"}
                      </Button>

                      {showDeclineInput === ticket.id ? (
                        <Button
                          variant="outline"
                          className="rounded-xl border-rose-300 text-rose-600 hover:bg-rose-50"
                          disabled={decliningId === ticket.id || acceptingId === ticket.id}
                          onClick={() => void handleDecline(ticket.id)}
                        >
                          <XCircle className="mr-2 h-4 w-4" />
                          {decliningId === ticket.id ? "Refus..." : "Confirmer le refus"}
                        </Button>
                      ) : (
                        <Button
                          variant="outline"
                          className="rounded-xl border-rose-300 text-rose-600 hover:bg-rose-50"
                          disabled={acceptingId === ticket.id || decliningId === ticket.id}
                          onClick={() => setShowDeclineInput(ticket.id)}
                        >
                          <XCircle className="mr-2 h-4 w-4" />
                          Refuser
                        </Button>
                      )}

                      <Button
                        variant="ghost"
                        className="rounded-xl"
                        onClick={() => navigate(`/requests/${ticket.id}`)}
                      >
                        Ouvrir la demande
                      </Button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </Card>
      </section>

      <AlertDialog
        open={showWelcomeTour}
        onOpenChange={(open) => {
          setShowWelcomeTour(open);
          if (!open && searchParams.get("tour") === "welcome-provider") {
            const nextParams = new URLSearchParams(searchParams);
            nextParams.delete("tour");
            setSearchParams(nextParams, { replace: true });
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Bienvenue dans votre espace prestataire</AlertDialogTitle>
            <AlertDialogDescription>
              Votre profil est prêt. Voici les fonctions à utiliser en priorité pour bien démarrer.
            </AlertDialogDescription>
          </AlertDialogHeader>

          <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700">
            <p>1. Dashboard: suivez vos demandes entrantes, vos interventions actives et votre BentoScore.</p>
            <p>2. Planning: organisez vos créneaux et votre activité depuis Mon Planning.</p>
            <p>3. Messages: échangez avec les clients et propriétaires sans quitter BentoFix.</p>
            <p>4. Devis & factures: pilotez votre activité financière et vos documents.</p>
            <p>5. Profil public: mettez à jour votre fiche prestataire et votre rayon d'intervention depuis l'editeur de profil public.</p>
          </div>

          <AlertDialogFooter>
            <button
              type="button"
              onClick={() => {
                setShowWelcomeTour(false);
                navigate("/provider/schedule");
              }}
              className="inline-flex h-10 items-center justify-center rounded-md border border-slate-300 px-4 text-sm font-medium text-slate-700 hover:bg-slate-100"
            >
              Ouvrir mon planning
            </button>
            <AlertDialogAction onClick={() => setShowWelcomeTour(false)}>
              Commencer
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}