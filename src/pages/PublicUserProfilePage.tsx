import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Building2, CalendarClock, MessageCircle, ShieldCheck, Star, UserRound, Wrench } from "lucide-react";
import { useAuth } from "@/lib/useAuth";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { OwnerReviewForm, type EligibleReviewProperty } from "@/components/reviews/OwnerReviewForm";
import { Separator } from "@/components/ui/separator";
import { toast } from "sonner";
import { fetchProfileByUserIdentifier } from "@/lib/publicProfileLookup";

type ProfileRow = Database["public"]["Tables"]["profiles"]["Row"];
type ProviderReviewRow = Database["public"]["Tables"]["provider_reviews"]["Row"];
type OwnerReviewRow = Database["public"]["Tables"]["reviews"]["Row"];

type PartnerRow = {
  user_id: string;
  display_name: string;
  display_email: string | null;
  avatar_url: string | null;
  role_text: string | null;
  company_name: string | null;
};

type PublicStats = {
  propertiesCount: number;
  openedTicketsCount: number;
  providerTicketsCount: number;
  upcomingSlotsCount: number;
  reviewsCount: number;
  avgRating: number;
};

type OwnerReviewWithProperty = OwnerReviewRow & {
  property: {
    title: string | null;
    address: string | null;
  } | null;
};

function initials(name: string) {
  return (
    name
      .split(" ")
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase())
      .join("") || "BF"
  );
}

function parseRoles(roleText: string | null | undefined): string[] {
  if (!roleText) return [];
  return roleText
    .split(",")
    .map((role) => role.trim().toLowerCase())
    .filter(Boolean)
    .map((role) => {
      if (role === "owner") return "proprietaire";
      if (role === "tenant") return "locataire";
      return role;
    });
}

function hasRole(roleText: string | null | undefined, targetRole: string) {
  return parseRoles(roleText).includes(targetRole.toLowerCase());
}

function getRoleLabel(roleText: string | null | undefined) {
  const roles = parseRoles(roleText);
  if (roles.length === 0) return "Membre";

  const labels = roles.map((raw) => {
    if (raw === "provider") return "Prestataire";
    if (raw === "proprietaire") return "Proprietaire";
    if (raw === "locataire") return "Locataire";
    if (raw === "admin" || raw === "super_admin") return "Administrateur";
    return raw;
  });

  return labels.join(" / ");
}

function getScoreLabel(score: number | null | undefined) {
  const value = Number(score ?? 0);
  if (value >= 80) return "Excellent";
  if (value >= 60) return "Fiable";
  if (value >= 30) return "Vigilance";
  return "Nouveau";
}

export default function PublicUserProfilePage() {
  const { userId } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();

  const [loading, setLoading] = useState(true);
  const [profile, setProfile] = useState<ProfileRow | null>(null);
  const [partner, setPartner] = useState<PartnerRow | null>(null);
  const [recentReviews, setRecentReviews] = useState<ProviderReviewRow[]>([]);
  const [ownerReviews, setOwnerReviews] = useState<OwnerReviewWithProperty[]>([]);
  const [ownerReviewCount, setOwnerReviewCount] = useState(0);
  const [ownerAvgRating, setOwnerAvgRating] = useState(0);
  const [eligibleReviewProperties, setEligibleReviewProperties] = useState<EligibleReviewProperty[]>([]);
  const [stats, setStats] = useState<PublicStats>({
    propertiesCount: 0,
    openedTicketsCount: 0,
    providerTicketsCount: 0,
    upcomingSlotsCount: 0,
    reviewsCount: 0,
    avgRating: 0,
  });

  useEffect(() => {
    const load = async () => {
      if (!userId) {
        setLoading(false);
        return;
      }

      setLoading(true);

      const [profileRes, partnerRes] = await Promise.all([
        fetchProfileByUserIdentifier<ProfileRow>(userId, "*"),
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (supabase as any).rpc("list_message_partners", { p_user_ids: [userId] }),
      ]);

      if (profileRes.error) {
        toast.error("Impossible de charger le profil: " + profileRes.error.message);
      }

      if (!partnerRes.error && Array.isArray(partnerRes.data) && partnerRes.data.length > 0) {
        setPartner(partnerRes.data[0] as PartnerRow);
      } else {
        setPartner(null);
      }

      const loadedProfile = (profileRes.data as ProfileRow | null) ?? null;
      setProfile(loadedProfile);

      const loadedPartner = !partnerRes.error && Array.isArray(partnerRes.data) && partnerRes.data.length > 0
        ? (partnerRes.data[0] as PartnerRow)
        : null;
      const loadedRoleText = loadedPartner?.role_text || loadedProfile?.role_text || null;
      const loadedIsOwner = hasRole(loadedRoleText, "proprietaire");

      const [propertiesRes, openedTicketsRes, providerTicketsRes, reviewsRes, upcomingSlotsRes, recentReviewsRes] = await Promise.all([
        supabase.from("properties").select("id", { count: "exact", head: true }).eq("owner_id", userId),
        supabase.from("tickets").select("id", { count: "exact", head: true }).eq("user_id", userId),
        supabase.from("tickets").select("id", { count: "exact", head: true }).eq("provider_id", userId),
        supabase.from("provider_reviews").select("rating").eq("provider_id", userId),
        supabase
          .from("provider_slots")
          .select("id", { count: "exact", head: true })
          .eq("provider_id", userId)
          .eq("is_booked", false)
          .gte("start_at", new Date().toISOString()),
        supabase
          .from("provider_reviews")
          .select("*")
          .eq("provider_id", userId)
          .order("created_at", { ascending: false })
          .limit(4),
      ]);

      if (reviewsRes.error) {
        toast.error("Impossible de charger les avis: " + reviewsRes.error.message);
      }

      if (recentReviewsRes.error) {
        setRecentReviews([]);
      } else {
        setRecentReviews((recentReviewsRes.data as ProviderReviewRow[]) ?? []);
      }

      const ratings = (reviewsRes.data ?? []).map((r) => Number(r.rating ?? 0)).filter((rating) => Number.isFinite(rating) && rating > 0);
      const avgRating = ratings.length > 0 ? ratings.reduce((sum, value) => sum + value, 0) / ratings.length : 0;

      setStats({
        propertiesCount: propertiesRes.count ?? 0,
        openedTicketsCount: openedTicketsRes.count ?? 0,
        providerTicketsCount: providerTicketsRes.count ?? 0,
        upcomingSlotsCount: upcomingSlotsRes.count ?? 0,
        reviewsCount: ratings.length,
        avgRating,
      });

      if (loadedIsOwner) {
        const ownerPropertiesRes = await supabase
          .from("properties")
          .select("id, title, address")
          .eq("owner_id", userId);

        const ownerProperties = (ownerPropertiesRes.data ?? []) as Array<{ id: string; title: string | null; address: string | null }>;
        const propertyIds = ownerProperties.map((property) => property.id);
        const propertyMap = new Map(ownerProperties.map((property) => [property.id, property]));

        if (propertyIds.length > 0) {
          const ownerReviewsRes = await (supabase as unknown as {
            from: (table: string) => {
              select: (query: string) => {
                in: (field: string, values: string[]) => {
                  order: (field2: string, options: { ascending: boolean }) => Promise<{ data: OwnerReviewRow[] | null; error: { message: string } | null }>;
                };
              };
            };
          })
            .from("reviews")
            .select("id, property_id, tenant_id, rating, comment, created_at, updated_at")
            .in("property_id", propertyIds)
            .order("created_at", { ascending: false });

          if (ownerReviewsRes.error) {
            toast.error("Impossible de charger les avis propriétaire: " + ownerReviewsRes.error.message);
            setOwnerReviews([]);
            setOwnerReviewCount(0);
            setOwnerAvgRating(0);
          } else {
            const rows = (ownerReviewsRes.data ?? []).map((row) => ({
              ...row,
              property: propertyMap.get(row.property_id) ?? null,
            }));
            const ratings = rows.map((row) => Number(row.rating ?? 0)).filter((value) => Number.isFinite(value) && value > 0);
            setOwnerReviews(rows.slice(0, 6));
            setOwnerReviewCount(rows.length);
            setOwnerAvgRating(ratings.length > 0 ? ratings.reduce((sum, value) => sum + value, 0) / ratings.length : 0);
          }

          if (user?.id && user.id !== userId) {
            const eligibleApplicationsRes = await (supabase as unknown as {
              from: (table: string) => {
                select: (query: string) => {
                  eq: (field: string, value: string) => {
                    eq: (field2: string, value2: string) => {
                      eq: (field3: string, value3: string) => Promise<{ data: Array<{ property_id: string }> | null; error: { message: string } | null }>;
                    };
                  };
                };
              };
            })
              .from("applications")
              .select("property_id")
              .eq("tenant_id", user.id)
              .eq("owner_id", userId)
              .eq("status", "lease_signed");

            if (!eligibleApplicationsRes.error) {
              const eligiblePropertyIds = Array.from(new Set((eligibleApplicationsRes.data ?? []).map((row) => row.property_id)));
              if (eligiblePropertyIds.length > 0) {
                const ownReviewsRes = await (supabase as unknown as {
                  from: (table: string) => {
                    select: (query: string) => {
                      eq: (field: string, value: string) => {
                        in: (field2: string, values: string[]) => Promise<{ data: OwnerReviewRow[] | null; error: { message: string } | null }>;
                      };
                    };
                  };
                })
                  .from("reviews")
                  .select("id, property_id, tenant_id, rating, comment, created_at, updated_at")
                  .eq("tenant_id", user.id)
                  .in("property_id", eligiblePropertyIds);

                const ownReviewMap = new Map((ownReviewsRes.data ?? []).map((row) => [row.property_id, row]));
                setEligibleReviewProperties(
                  eligiblePropertyIds.map((propertyId) => ({
                    property_id: propertyId,
                    title: propertyMap.get(propertyId)?.title ?? null,
                    address: propertyMap.get(propertyId)?.address ?? null,
                    existing_review: ownReviewMap.get(propertyId)
                      ? {
                          rating: Number(ownReviewMap.get(propertyId)?.rating ?? 5),
                          comment: ownReviewMap.get(propertyId)?.comment ?? null,
                        }
                      : null,
                  })),
                );
              } else {
                setEligibleReviewProperties([]);
              }
            }
          } else {
            setEligibleReviewProperties([]);
          }
        } else {
          setOwnerReviews([]);
          setOwnerReviewCount(0);
          setOwnerAvgRating(0);
          setEligibleReviewProperties([]);
        }
      } else {
        setOwnerReviews([]);
        setOwnerReviewCount(0);
        setOwnerAvgRating(0);
        setEligibleReviewProperties([]);
      }

      setLoading(false);
    };

    void load();
  }, [user?.id, userId]);

  const displayName = useMemo(() => {
    if (partner?.display_name) return partner.display_name;
    if (!profile) return "Profil public";
    return [profile.first_name, profile.last_name].filter(Boolean).join(" ") || profile.full_name || "Membre BentoFix";
  }, [partner?.display_name, profile]);

  const displayEmail = partner?.display_email || "Email indisponible";
  const activeRoleText = partner?.role_text || profile?.role_text || null;
  const displayRole = getRoleLabel(activeRoleText);
  const isProvider = hasRole(activeRoleText, "provider");
  const isOwner = hasRole(activeRoleText, "proprietaire");
  const isTenant = hasRole(activeRoleText, "locataire");
  const displayCompany = isProvider ? (partner?.company_name || profile?.company_name || profile?.business_name || null) : null;
  const score = Number(profile?.bento_score ?? 60);
  const scoreBadge = getScoreLabel(score);
  const canMessage = Boolean(user?.id && userId && user.id !== userId);

  const statCards = [
    isOwner
      ? { key: "owner-properties", label: "Biens gérés", value: stats.propertiesCount }
      : null,
    isTenant
      ? { key: "tenant-tickets", label: "Tickets locataire", value: stats.openedTicketsCount }
      : null,
    isProvider
      ? { key: "provider-interventions", label: "Interventions", value: stats.providerTicketsCount }
      : null,
    isProvider
      ? { key: "provider-slots", label: "Créneaux disponibles", value: stats.upcomingSlotsCount }
      : null,
  ].filter(Boolean) as Array<{ key: string; label: string; value: number }>;

  if (loading) {
    return (
      <section className="mx-auto max-w-5xl px-4 py-8 md:px-6">
        <Card className="rounded-3xl border border-slate-200">
          <CardContent className="flex min-h-[280px] items-center justify-center text-sm text-slate-500">
            Chargement du profil public...
          </CardContent>
        </Card>
      </section>
    );
  }

  if (!profile && !partner) {
    return (
      <section className="mx-auto max-w-3xl px-4 py-8 md:px-6">
        <Card className="rounded-3xl border border-slate-200">
          <CardContent className="space-y-3 py-8 text-center">
            <p className="text-lg font-semibold text-slate-900">Profil introuvable</p>
            <p className="text-sm text-slate-600">Cet utilisateur n'a pas encore de profil public exploitable.</p>
            <Button variant="outline" onClick={() => navigate("/messages")}>Retour aux messages</Button>
          </CardContent>
        </Card>
      </section>
    );
  }

  return (
    <section className="mx-auto max-w-6xl space-y-6 px-4 py-6 md:px-6 md:py-8">
      <Card className="overflow-hidden rounded-3xl border border-slate-200">
        <div className="h-24 bg-gradient-to-r from-cyan-500 via-sky-500 to-indigo-500 md:h-32" />
        <CardContent className="-mt-10 pb-6 pt-0 md:-mt-12">
          <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
            <div className="flex items-end gap-4">
              <Avatar className="h-24 w-24 border-4 border-white shadow-md md:h-28 md:w-28">
                <AvatarImage src={(partner?.avatar_url || profile?.avatar_url) ?? undefined} alt={displayName} />
                <AvatarFallback>{initials(displayName)}</AvatarFallback>
              </Avatar>
              <div className="space-y-1 pb-1">
                <h1 className="text-2xl font-bold text-slate-900">{displayName}</h1>
                <p className="text-sm text-slate-600">{displayEmail}</p>
                <div className="flex flex-wrap gap-2">
                  <Badge variant="secondary" className="rounded-full">{displayRole}</Badge>
                  <Badge className="rounded-full bg-emerald-600 text-white">Bento Score {score.toFixed(0)} · {scoreBadge}</Badge>
                  {displayCompany ? <Badge variant="outline" className="rounded-full">{displayCompany}</Badge> : null}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {canMessage ? (
                <Button onClick={() => navigate(`/messages?user=${userId}`)}>
                  <MessageCircle className="mr-2 h-4 w-4" />
                  Envoyer un message
                </Button>
              ) : null}
              {isProvider ? (
                <Button variant="outline" onClick={() => navigate(`/providers/${userId}`)}>
                  <Wrench className="mr-2 h-4 w-4" />
                  Réserver une intervention
                </Button>
              ) : null}
            </div>
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-4 md:grid-cols-3">
        <Card className="rounded-3xl border border-slate-200 md:col-span-2">
          <CardHeader>
            <CardTitle className="text-base font-semibold text-slate-900">À propos</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm text-slate-700">
            <p>{profile?.bio?.trim() || "Ce membre n'a pas encore ajouté de bio publique."}</p>

            {Array.isArray(profile?.skills) && profile.skills.length > 0 ? (
              <div className="space-y-2">
                <p className="text-xs uppercase tracking-wide text-slate-500">Compétences</p>
                <div className="flex flex-wrap gap-2">
                  {profile.skills.map((skill) => (
                    <Badge key={skill} variant="outline" className="rounded-full text-xs">{skill}</Badge>
                  ))}
                </div>
              </div>
            ) : null}
          </CardContent>
        </Card>

        <Card className="rounded-3xl border border-slate-200">
          <CardHeader>
            <CardTitle className="text-base font-semibold text-slate-900">Signature</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="flex items-center gap-2 text-slate-700">
              <ShieldCheck className="h-4 w-4 text-emerald-600" />
              <span>Profil vérifié BentoFix</span>
            </div>
            <div className="flex items-center gap-2 text-slate-700">
              <CalendarClock className="h-4 w-4 text-sky-600" />
              <span>Membre depuis {new Date(profile?.created_at ?? new Date().toISOString()).toLocaleDateString("fr-FR")}</span>
            </div>
            <div className="flex items-center gap-2 text-slate-700">
              <UserRound className="h-4 w-4 text-indigo-600" />
              <span>{displayRole}</span>
            </div>
            {displayCompany ? (
              <div className="flex items-center gap-2 text-slate-700">
                <Building2 className="h-4 w-4 text-slate-600" />
                <span>{displayCompany}</span>
              </div>
            ) : null}
          </CardContent>
        </Card>
      </div>

      {statCards.length > 0 ? (
        <Card className="rounded-3xl border border-slate-200">
          <CardHeader>
            <CardTitle className="text-base font-semibold text-slate-900">Statistiques publiques</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {statCards.map((item) => (
              <div key={item.key} className="rounded-2xl border border-slate-200 bg-slate-50 p-3">
                <p className="text-xs text-slate-500">{item.label}</p>
                <p className="mt-1 text-2xl font-semibold text-slate-900">{item.value}</p>
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}

      {isOwner && user?.id && user.id !== userId ? (
        eligibleReviewProperties.length > 0 ? (
          <OwnerReviewForm
            ownerName={displayName}
            eligibleProperties={eligibleReviewProperties}
            onSubmitted={() => navigate(0)}
          />
        ) : (
          <Card className="rounded-3xl border border-slate-200">
            <CardHeader>
              <CardTitle className="text-base font-semibold text-slate-900">Notation propriétaire</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-sm text-slate-600">
                Vous pourrez laisser un avis dès qu&apos;un bail actif ou terminé vous relie à l&apos;un de ses biens.
              </p>
            </CardContent>
          </Card>
        )
      ) : null}

      {isOwner ? (
        <Card className="rounded-3xl border border-slate-200">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base font-semibold text-slate-900">
              <Star className="h-4 w-4 text-amber-500" />
              Avis locataires ({ownerReviewCount})
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-sm text-slate-700">Note moyenne: <span className="font-semibold">{ownerReviewCount > 0 ? ownerAvgRating.toFixed(1) : "-"}/5</span></p>
            <Separator />
            {ownerReviews.length === 0 ? (
              <p className="text-sm text-slate-500">Aucun avis locataire pour le moment.</p>
            ) : (
              <div className="space-y-3">
                {ownerReviews.map((review) => (
                  <div key={review.id} className="rounded-2xl border border-slate-200 bg-white p-3">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <p className="text-sm font-semibold text-slate-900">{Number(review.rating ?? 0).toFixed(1)}/5</p>
                        {review.property?.title ? <p className="text-xs text-slate-500">{review.property.title}</p> : null}
                      </div>
                      <p className="text-xs text-slate-500">{new Date(review.created_at).toLocaleDateString("fr-FR")}</p>
                    </div>
                    <p className="mt-2 text-sm text-slate-700">{review.comment?.trim() || "Pas de commentaire"}</p>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      ) : null}

      {isProvider ? (
        <Card className="rounded-3xl border border-slate-200">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base font-semibold text-slate-900">
              <Star className="h-4 w-4 text-amber-500" />
              Avis publics ({stats.reviewsCount})
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-sm text-slate-700">Note moyenne: <span className="font-semibold">{stats.avgRating > 0 ? stats.avgRating.toFixed(1) : "-"}/5</span></p>
            <Separator />
            {recentReviews.length === 0 ? (
              <p className="text-sm text-slate-500">Aucun avis public pour le moment.</p>
            ) : (
              <div className="space-y-3">
                {recentReviews.map((review) => (
                  <div key={review.id} className="rounded-2xl border border-slate-200 bg-white p-3">
                    <div className="flex items-center justify-between">
                      <p className="text-sm font-semibold text-slate-900">{Number(review.rating ?? 0).toFixed(1)}/5</p>
                      <p className="text-xs text-slate-500">{new Date(review.created_at).toLocaleDateString("fr-FR")}</p>
                    </div>
                    <p className="mt-2 text-sm text-slate-700">{review.comment?.trim() || "Pas de commentaire"}</p>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      ) : null}
    </section>
  );
}
