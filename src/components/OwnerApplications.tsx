import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { CalendarDays, FileText, Users } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/useAuth";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { BentoScoreSummary } from "@/components/BentoScoreSummary";
import { toast } from "sonner";

type ApplicationStatus = "submitted" | "under_review" | "accepted" | "fully_accepted" | "lease_signed" | "rejected" | string;

type ApplicationRow = {
  id: string;
  property_id: string;
  tenant_id: string;
  owner_id: string;
  status: ApplicationStatus;
  created_at: string;
  entry_date: string | null;
  lease_terminated_at?: string | null;
  property?: {
    id: string;
    title: string | null;
    images?: string[] | null;
    formatted_address?: string | null;
    address?: string | null;
  } | null;
  tenant_profile?: {
    id: string;
    full_name: string | null;
    avatar_url?: string | null;
    document_status?: string | null;
    bento_score?: number | null;
  } | null;
};

function getStatusUi(status: ApplicationStatus, leaseTerminatedAt?: string | null) {
  if (status === "lease_signed")   return { label: "Bail signe — Occupe",      className: "bg-emerald-100 text-emerald-700" };
  if (status === "fully_accepted") return { label: "Acceptation totale",       className: "bg-teal-100 text-teal-700" };
  if (status === "accepted")       return { label: "Candidature acceptee",     className: "bg-sky-100 text-sky-700" };
  if (status === "rejected" && leaseTerminatedAt) return { label: "Bail resilie — logement libere", className: "bg-orange-100 text-orange-700" };
  if (status === "rejected")       return { label: "Refusee",                  className: "bg-rose-100 text-rose-700" };
  if (status === "under_review")   return { label: "En etude",                 className: "bg-sky-100 text-sky-700" };
  return { label: "En attente", className: "bg-amber-100 text-amber-700" };
}

export default function OwnerApplications() {
  const { user } = useAuth();
  const navigate = useNavigate();

  const [loading, setLoading] = useState(true);
  const [items, setItems] = useState<ApplicationRow[]>([]);
  const [selectedPropertyId, setSelectedPropertyId] = useState<string>("all");
  const [applicationsUnavailable, setApplicationsUnavailable] = useState(false);

  const isApplicationsTableMissing = (message: string | undefined) => {
    const msg = (message ?? "").toLowerCase();
    return msg.includes("could not find the table") && msg.includes("public.applications");
  };

  const loadApplications = useCallback(async () => {
    if (!user?.id) {
      setLoading(false);
      return;
    }

    setLoading(true);

    // Primary path: server-side join between applications, properties and profiles.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const joinedRes = await (supabase as any)
      .from("applications")
      .select(
        `
          id,
          property_id,
          tenant_id,
          owner_id,
          status,
          created_at,
          entry_date,
          lease_terminated_at,
          property:properties(id,title,images,formatted_address,address),
          tenant_profile:profiles(id,full_name,avatar_url,document_status,bento_score)
        `,
      )
      .eq("owner_id", user.id)
      .order("created_at", { ascending: false });

    if (!joinedRes.error) {
      setApplicationsUnavailable(false);
      setItems((joinedRes.data ?? []) as ApplicationRow[]);
      setLoading(false);
      return;
    }

    if (isApplicationsTableMissing(joinedRes.error.message)) {
      setApplicationsUnavailable(true);
      setItems([]);
      setLoading(false);
      return;
    }

    // Fallback path in case join metadata differs across environments.
    const [applicationsRes, propertiesRes, profilesRes] = await Promise.all([
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (supabase as any)
        .from("applications")
        .select("id, property_id, tenant_id, owner_id, status, created_at, entry_date, lease_terminated_at")
        .eq("owner_id", user.id)
        .order("created_at", { ascending: false }),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (supabase as any)
        .from("properties")
        .select("id, title, images, formatted_address, address")
        .eq("owner_id", user.id),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (supabase as any)
        .from("profiles")
        .select("id, full_name, avatar_url, document_status, bento_score"),
    ]);

    if (applicationsRes.error) {
      if (isApplicationsTableMissing(applicationsRes.error.message)) {
        setApplicationsUnavailable(true);
        setItems([]);
        setLoading(false);
        return;
      }
      toast.error("Impossible de charger les candidatures: " + applicationsRes.error.message);
      setItems([]);
      setLoading(false);
      return;
    }

    setApplicationsUnavailable(false);

    const propertyMap = new Map<string, ApplicationRow["property"]>();
    for (const property of (propertiesRes.data ?? []) as Array<ApplicationRow["property"]>) {
      if (property?.id) {
        propertyMap.set(property.id, property);
      }
    }

    const profileMap = new Map<string, ApplicationRow["tenant_profile"]>();
    for (const profile of (profilesRes.data ?? []) as Array<ApplicationRow["tenant_profile"]>) {
      if (profile?.id) {
        profileMap.set(profile.id, profile);
      }
    }

    const merged = ((applicationsRes.data ?? []) as ApplicationRow[]).map((row) => ({
      ...row,
      property: propertyMap.get(row.property_id) ?? null,
      tenant_profile: profileMap.get(row.tenant_id) ?? null,
    }));

    setItems(merged);
    setLoading(false);
  }, [user?.id]);

  useEffect(() => {
    void loadApplications();
  }, [loadApplications]);

  useEffect(() => {
    if (!user?.id || applicationsUnavailable) return;

    const channel = supabase
      .channel(`owner-applications-${user.id}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "applications", filter: `owner_id=eq.${user.id}` },
        () => {
          void loadApplications();
        },
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [user?.id, applicationsUnavailable, loadApplications]);

  const propertyOptions = useMemo(() => {
    const unique = new Map<string, { id: string; label: string }>();
    for (const item of items) {
      const id = item.property_id;
      if (!id || unique.has(id)) continue;
      const label = item.property?.title || item.property?.formatted_address || item.property?.address || "Bien sans titre";
      unique.set(id, { id, label });
    }
    return Array.from(unique.values());
  }, [items]);

  const filteredItems = useMemo(() => {
    if (selectedPropertyId === "all") return items;
    return items.filter((item) => item.property_id === selectedPropertyId);
  }, [items, selectedPropertyId]);

  if (loading) {
    return (
      <section className="space-y-6 p-4 md:p-8">
        <div className="h-28 animate-pulse rounded-3xl bg-slate-100" />
        <div className="grid gap-5 lg:grid-cols-2">
          <div className="h-64 animate-pulse rounded-3xl bg-slate-100" />
          <div className="h-64 animate-pulse rounded-3xl bg-slate-100" />
        </div>
      </section>
    );
  }

  return (
    <section className="space-y-6 p-4 md:p-8">
      <Card className="rounded-3xl border-0 bg-[radial-gradient(130%_130%_at_10%_10%,#dcfce7_0%,#f8fafc_42%,#f8fafc_100%)] p-6 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.22em] text-emerald-700">Espace Proprietaire</p>
            <h1 className="mt-2 text-3xl font-semibold text-slate-900">Candidatures</h1>
            <p className="mt-1 text-sm text-slate-600">Vue centrale des demandes de location par bien immobilier.</p>
          </div>
          <div className="min-w-[240px]">
            <label htmlFor="property-filter" className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-500">
              Filtrer par appartement
            </label>
            <select
              id="property-filter"
              value={selectedPropertyId}
              onChange={(event) => setSelectedPropertyId(event.target.value)}
              className="mt-2 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700"
            >
              <option value="all">Tous les biens</option>
              {propertyOptions.map((property) => (
                <option key={property.id} value={property.id}>
                  {property.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      </Card>

      {applicationsUnavailable ? (
        <Card className="rounded-3xl border border-amber-200 bg-amber-50 p-6 text-amber-900">
          <p className="text-sm font-semibold">Module candidatures indisponible temporairement</p>
          <p className="mt-2 text-sm">
            La table <strong>public.applications</strong> n'est pas presente dans le schema actif.
            Applique la migration de reparation puis recharge la page.
          </p>
          <div className="mt-4">
            <Button type="button" variant="outline" className="rounded-xl border-amber-300 text-amber-900" onClick={() => navigate("/owner/documents")}>Ouvrir la reception des documents</Button>
          </div>
        </Card>
      ) : null}

      {!applicationsUnavailable && filteredItems.length === 0 ? (
        <Card className="rounded-3xl border border-dashed border-slate-300 p-10 text-center text-slate-500">
          Aucune candidature pour ce filtre.
        </Card>
      ) : !applicationsUnavailable ? (
        <div className="grid items-start gap-5 xl:grid-cols-2">
          {filteredItems.map((item) => {
            const statusUi = getStatusUi(item.status, item.lease_terminated_at ?? null);
            const photo = item.property?.images?.[0];
            const applicantName = item.tenant_profile?.full_name || "Candidat inconnu";
            const propertyLabel = item.property?.title || item.property?.formatted_address || item.property?.address || "Bien sans titre";

            return (
              <Card key={item.id} className="overflow-hidden rounded-3xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="grid gap-4 sm:grid-cols-[140px_minmax(0,1fr)]">
                  <div className="h-28 overflow-hidden rounded-2xl bg-slate-100">
                    {photo ? (
                      <img src={photo} alt={propertyLabel} className="h-full w-full object-cover" />
                    ) : (
                      <div className="flex h-full items-center justify-center text-slate-400">
                        <FileText className="h-6 w-6" />
                      </div>
                    )}
                  </div>

                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="truncate text-base font-semibold text-slate-900">{applicantName}</p>
                      <Badge className={`rounded-full ${statusUi.className}`}>{statusUi.label}</Badge>
                    </div>

                    <p className="mt-1 truncate text-sm text-slate-600">{propertyLabel}</p>
                    <BentoScoreSummary
                      score={item.tenant_profile?.bento_score}
                      label="Locataire"
                      subtitle="Visible avant validation"
                      compact
                      className="mt-3"
                    />
                    <div className="mt-2 flex items-center gap-1.5 text-xs text-slate-500">
                      <CalendarDays className="h-3.5 w-3.5" />
                      Demande du {new Date(item.created_at).toLocaleDateString("fr-FR")}
                    </div>

                    <div className="mt-4">
                      <Button
                        type="button"
                        className="rounded-xl bg-slate-900 text-white hover:bg-slate-800"
                        onClick={() => navigate(`/owner/applications/${item.id}`)}
                      >
                        Voir le dossier
                      </Button>
                    </div>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      ) : null}

      <Card className="rounded-3xl border border-slate-200 bg-white p-5">
        <div className="flex items-center gap-2 text-sm text-slate-600">
          <Users className="h-4 w-4" />
          {items.length} candidature{items.length > 1 ? "s" : ""} au total.
        </div>
      </Card>
    </section>
  );
}
