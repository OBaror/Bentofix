import { useCallback, useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { format, startOfDay } from "date-fns";
import { fr } from "date-fns/locale";
import { DayPicker } from "react-day-picker";
import { ArrowLeft, CalendarDays, FileCheck2, MapPin, ShieldAlert, ShieldCheck } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/useAuth";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { BentoScoreSummary } from "@/components/BentoScoreSummary";
import { toast } from "sonner";

function normalizeVaultDocumentKey(documentType: string | null | undefined, docType: string | null | undefined) {
  const nextDocumentType = (documentType ?? "").toLowerCase();
  const nextDocType = (docType ?? "").toLowerCase();

  if (nextDocumentType === "identite" || nextDocType === "identity") return "identite";
  if (nextDocumentType === "revenus" || nextDocType === "payslip") return "revenus";
  if (nextDocumentType === "quittance" || nextDocType === "tax_notice") return "quittance";
  return null;
}

const MIN_ENTRY_DATE = startOfDay(new Date());

function getMinimumAllowedEntryDate(leaseEndDate: string | null) {
  if (!leaseEndDate) {
    return MIN_ENTRY_DATE;
  }

  const nextLeaseEndDate = new Date(leaseEndDate);
  nextLeaseEndDate.setDate(nextLeaseEndDate.getDate() + 1);
  return nextLeaseEndDate > MIN_ENTRY_DATE ? nextLeaseEndDate : MIN_ENTRY_DATE;
}

const applicationSchema = z.object({
  entryDate: z
    .date({ required_error: "Date d'entree requise" })
    .refine(
      (date) => {
        const minDate = startOfDay(new Date());
        minDate.setHours(0, 0, 0, 0);
        return date >= minDate;
      },
      { message: "La date d'entree ne peut pas etre dans le passe" },
    ),
  phone: z.string().min(6, "Telephone requis"),
  occupation: z.string().min(2, "Occupation requise"),
  monthlyIncome: z.coerce.number().positive("Revenus mensuels requis"),
  householdSize: z.coerce.number().int().min(1, "Nombre d'occupants requis"),
  leaseDurationMonths: z.coerce.number().int().min(1).max(48),
  guarantor: z.string().min(2, "Precisez votre garant ou indiquez Sans garant"),
  moveReason: z.string().min(10, "Precisez votre projet de location"),
  notes: z.string().max(500, "Maximum 500 caracteres").optional(),
});

type ApplicationForm = z.infer<typeof applicationSchema>;

type PropertyDetail = {
  id: string;
  owner_id: string;
  title: string | null;
  formatted_address: string | null;
  address: string | null;
  city: string | null;
  monthly_rent: number | null;
  surface: number | null;
  units: number | null;
  owner_full_name?: string | null;
  owner_bento_score?: number | null;
};

type VaultDocumentSummary = {
  key: "identite" | "revenus" | "quittance";
  label: string;
  ready: boolean;
};

const REQUIRED_VAULT_DOCUMENTS: VaultDocumentSummary[] = [
  { key: "identite", label: "Piece d'identite", ready: false },
  { key: "revenus", label: "Justificatif de revenus", ready: false },
  { key: "quittance", label: "Quittance ou justificatif", ready: false },
];

function buildApplicationSummary(values: ApplicationForm) {
  return [
    `Telephone: ${values.phone}`,
    `Occupation: ${values.occupation}`,
    `Revenus mensuels nets: ${values.monthlyIncome} EUR`,
    `Occupants: ${values.householdSize}`,
    `Duree souhaitee: ${values.leaseDurationMonths} mois`,
    `Garant: ${values.guarantor}`,
    `Projet: ${values.moveReason}`,
    values.notes?.trim() ? `Message complementaire: ${values.notes.trim()}` : null,
  ].filter(Boolean).join("\n");
}

export default function TenantPropertyApplicationPage() {
  const { propertyId } = useParams<{ propertyId: string }>();
  const navigate = useNavigate();
  const { user, profile } = useAuth();

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [property, setProperty] = useState<PropertyDetail | null>(null);
  const [vaultReady, setVaultReady] = useState(false);
  const [vaultDocuments, setVaultDocuments] = useState<VaultDocumentSummary[]>(REQUIRED_VAULT_DOCUMENTS);
  const [checkingVaultStatus, setCheckingVaultStatus] = useState(true);
  const [propertyLocked, setPropertyLocked] = useState<{ locked: boolean; leaseEndDate: string | null }>({ locked: false, leaseEndDate: null });

  const {
    handleSubmit,
    register,
    setValue,
    watch,
    formState: { errors },
  } = useForm<ApplicationForm>({
    resolver: zodResolver(applicationSchema),
    defaultValues: {
      phone: profile?.phone ?? "",
      occupation: "",
      monthlyIncome: undefined,
      householdSize: 1,
      leaseDurationMonths: 12,
      guarantor: "Sans garant",
      moveReason: "",
      notes: "",
    },
  });

  const entryDate = watch("entryDate");
  const minimumAllowedEntryDate = getMinimumAllowedEntryDate(propertyLocked.leaseEndDate);

  const loadProperty = useCallback(async () => {
    if (!propertyId) return;

    const propertyRes = await (supabase as any)
      .from("properties")
      .select("id, owner_id, title, formatted_address, address, city, monthly_rent, surface, units")
      .eq("id", propertyId)
      .maybeSingle();

    const { data, error } = propertyRes;

    if (error) {
      toast.error("Impossible de charger ce bien: " + error.message);
      setLoading(false);
      return;
    }

    const next = (data as any | null) ?? null;

    if (next?.owner_id) {
      const ownerRes = await (supabase as any)
        .from("profiles")
        .select("full_name, bento_score")
        .eq("id", next.owner_id)
        .maybeSingle();

      if (!ownerRes.error && ownerRes.data) {
        next.owner_full_name = ownerRes.data.full_name ?? null;
        next.owner_bento_score = ownerRes.data.bento_score ?? null;
      }
    }

    setProperty(next);

    // Use confirmed bookings as the source of truth for reservation availability.
    if (next?.id) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const bookingRes = await (supabase as any)
        .from("bookings")
        .select("id, end_date")
        .eq("property_id", next.id)
        .eq("status", "confirmed")
        .order("end_date", { ascending: false })
        .limit(1);

      if (!bookingRes.error && bookingRes.data?.length > 0) {
        const activeBooking = bookingRes.data[0] as { id: string; end_date: string | null };
        if (!activeBooking.end_date) {
          setPropertyLocked({ locked: true, leaseEndDate: null });
        } else {
          setPropertyLocked({ locked: false, leaseEndDate: activeBooking.end_date });
        }
      } else {
        setPropertyLocked({ locked: false, leaseEndDate: null });
      }
    }

    setLoading(false);
  }, [propertyId]);

  const refreshVaultStatus = useCallback(async () => {
    if (!user?.id) {
      setVaultReady(false);
      setCheckingVaultStatus(false);
      return;
    }

    setCheckingVaultStatus(true);

    const { data, error } = await (supabase as any)
      .from("rental_documents")
      .select("doc_type, document_type, file_path, property_id, application_id, created_at")
      .eq("tenant_user_id", user.id)
      .is("property_id", null)
      .order("created_at", { ascending: false });

    if (error) {
      toast.error("Impossible de verifier votre coffre numerique: " + error.message);
      setVaultReady(false);
      setCheckingVaultStatus(false);
      return;
    }

    const keys = new Set<string>();
    for (const row of (data ?? []) as Array<{ doc_type?: string | null; document_type?: string | null; file_path?: string | null }>) {
      if (!row.file_path) continue;
      const key = normalizeVaultDocumentKey(row.document_type, row.doc_type);
      if (key) keys.add(key);
    }

    setVaultDocuments(REQUIRED_VAULT_DOCUMENTS.map((document) => ({
      ...document,
      ready: keys.has(document.key),
    })));
    setVaultReady(keys.size === 3);
    setCheckingVaultStatus(false);
  }, [user?.id]);

  const propertyAddressLabel = property?.formatted_address || property?.address || property?.city || "Adresse non renseignee";

  const openTenantVault = useCallback(() => {
    if (!property?.id) {
      navigate("/tenant/dossier");
      return;
    }

    navigate(`/tenant/dossier?returnToPropertyId=${encodeURIComponent(property.id)}&returnTo=apply`);
  }, [navigate, property?.id]);

  useEffect(() => {
    void loadProperty();
  }, [loadProperty]);

  useEffect(() => {
    void refreshVaultStatus();
  }, [refreshVaultStatus]);

  useEffect(() => {
    const onFocus = () => {
      void refreshVaultStatus();
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void refreshVaultStatus();
      }
    };

    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [refreshVaultStatus]);

  const onSubmit = async (values: ApplicationForm) => {
    if (!user?.id || !property || !vaultReady) return;

    setSubmitting(true);

    const entryDateStr = format(values.entryDate, "yyyy-MM-dd");
    const availabilityRes = await (supabase as any).rpc("property_accepts_candidature", {
      p_property_id: property.id,
      p_desired_date: entryDateStr,
    });

    if (availabilityRes.error) {
      toast.error("Impossible de verifier la disponibilite du bien: " + availabilityRes.error.message);
      setSubmitting(false);
      return;
    }

    if (!availabilityRes.data) {
      toast.error("Ce bien n'accepte plus de candidature pour la date choisie.");
      setSubmitting(false);
      return;
    }

    const { data, error } = await (supabase as any).rpc("create_application_with_documents", {
      p_property_id: property.id,
      p_owner_id: property.owner_id,
      p_entry_date: entryDateStr,
      p_duration_months: values.leaseDurationMonths,
      p_notes: buildApplicationSummary(values),
    });

    if (error) {
      if ((error.message ?? "").includes("MISSING_VAULT_DOCUMENTS")) {
        toast.error("Ajoutez d'abord vos 3 documents reutilisables dans le coffre numerique.");
      } else if ((error.message ?? "").includes("PROPERTY_UNAVAILABLE_FOR_REQUESTED_DATE")) {
        toast.error("Ce bien n'est plus disponible pour cette date d'entree.");
      } else {
        toast.error("Erreur lors du depot du dossier: " + error.message);
      }
      setSubmitting(false);
      return;
    }

    const applicationId = typeof data === "string" ? data : null;

    toast.success("Candidature envoyee avec ses documents reutilisables.");
    setSubmitting(false);
    navigate(applicationId ? `/tenant/applications/${applicationId}` : "/tenant/applications");
  };

  const formDisabled = !vaultReady || submitting;

  if (loading) {
    return (
      <div className="p-8">
        <div className="h-64 animate-pulse rounded-3xl bg-slate-100" />
      </div>
    );
  }

  if (!property) {
    return (
      <section className="p-8">
        <Card className="rounded-3xl border border-dashed border-slate-300 p-10 text-center text-slate-500">
          Bien introuvable.
          <div>
            <Button className="mt-4 rounded-xl" variant="outline" onClick={() => navigate("/marketplace")}>Retour marketplace</Button>
          </div>
        </Card>
      </section>
    );
  }

  return (
    <section className="space-y-6 p-4 md:p-8">
      <button
        onClick={() => navigate(`/properties/${property.id}`)}
        className="inline-flex items-center gap-2 text-sm text-slate-500 hover:text-slate-700"
      >
        <ArrowLeft className="h-4 w-4" />
        Retour a l'annonce
      </button>

      <Card className="rounded-3xl border-0 bg-[linear-gradient(135deg,#0f172a_0%,#1d4ed8_100%)] p-6 text-white shadow-[0_20px_60px_-30px_rgba(15,23,42,0.65)]">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="space-y-2">
            <Badge className="w-fit rounded-full border border-white/20 bg-white/10 text-white">Candidature locataire</Badge>
            <h1 className="text-2xl font-semibold">{property.title || "Bien sans titre"}</h1>
            <p className="flex items-center gap-1.5 text-sm text-slate-100">
              <MapPin className="h-4 w-4" />
              {propertyAddressLabel}
            </p>
          </div>

          <div className="flex flex-wrap gap-2 text-xs text-slate-950">
            <Badge className="rounded-full bg-white text-slate-900">{property.monthly_rent ? `${Number(property.monthly_rent).toFixed(0)} EUR/mois` : "Prix sur demande"}</Badge>
            <Badge className="rounded-full bg-white/90 text-slate-900">{property.surface ? `${property.surface} m2` : "Surface n/a"}</Badge>
            <Badge className="rounded-full bg-white/90 text-slate-900">{property.units ?? 1} unite(s)</Badge>
          </div>
        </div>
      </Card>

      <BentoScoreSummary
        score={property.owner_bento_score}
        label="Proprietaire du bien"
        subtitle={property.owner_full_name || "Profil public"}
      />

      {checkingVaultStatus ? (
        <Card className="rounded-3xl border border-slate-200 bg-slate-50 p-5">
          <p className="text-sm text-slate-600">Verification des documents reutilisables dans votre coffre...</p>
        </Card>
      ) : !vaultReady ? (
        <Card className="rounded-3xl border border-amber-200 bg-amber-50 p-5">
          <div className="flex items-start gap-3 text-amber-800">
            <ShieldAlert className="mt-0.5 h-5 w-5" />
            <div>
              <p className="font-medium">Documents reutilisables requis</p>
              <p className="mt-1 text-sm">Ajoutez votre piece d'identite, votre justificatif de revenus et votre quittance dans le coffre. Ils seront copies dans cette candidature sans etre verifies globalement.</p>
              <Button variant="outline" className="mt-3 rounded-xl border-amber-300 text-amber-800" onClick={openTenantVault}>Ouvrir mon coffre</Button>
            </div>
          </div>
        </Card>
      ) : property.owner_id === user?.id ? (
        <Card className="rounded-3xl border border-rose-200 bg-rose-50 p-5">
          <div className="flex items-start gap-3 text-rose-800">
            <ShieldAlert className="mt-0.5 h-5 w-5" />
            <div>
              <p className="font-medium">Vous êtes le propriétaire de ce bien</p>
              <p className="mt-1 text-sm">Vous ne pouvez pas déposer de candidature sur votre propre annonce. Si vous avez des questions sur cette propriété, veuillez contacter votre support.</p>
            </div>
          </div>
        </Card>
      ) : (
        <Card className="rounded-3xl border border-emerald-200 bg-emerald-50 px-5 py-3">
          <div className="flex items-center gap-2 text-emerald-700">
            <ShieldCheck className="h-5 w-5" />
            Coffre pret - les documents seront joints uniquement a cette candidature
          </div>
        </Card>
      )}

      {property.owner_id === user?.id ? null : propertyLocked.locked ? (
        <Card className="rounded-3xl border border-amber-200 bg-amber-50 p-6">
          <div className="flex items-start gap-3">
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
            <div>
              <h2 className="text-base font-semibold text-amber-900">Candidatures fermees</h2>
              <p className="mt-1 text-sm text-amber-800">
                Ce bien est actuellement occupe et le proprietaire n'a pas defini de date de fin de bail.
                Les candidatures seront rouvertes lorsqu'une nouvelle periode sera planifiee.
              </p>
            </div>
          </div>
        </Card>
      ) : (
        <Card className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm ring-1 ring-emerald-200/70">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-xl font-semibold text-slate-900">Formulaire de candidature</h2>
            {propertyLocked.leaseEndDate ? (
              <p className="mt-1 text-sm text-amber-700">
                Ce bien est occupe jusqu'au <strong>{new Date(propertyLocked.leaseEndDate).toLocaleDateString("fr-FR")}</strong>. Votre date d'entree devra etre posterieure a cette date.
              </p>
            ) : (
              <p className="mt-1 text-sm text-slate-500">Completer votre dossier ici. Les documents du coffre seront automatiquement rattaches a la candidature.</p>
            )}
          </div>
          <Button type="button" variant="outline" className="rounded-xl" onClick={() => navigate(`/properties/${property.id}`)}>
            Retour a l'annonce
          </Button>
        </div>

        <div className="mt-5 grid gap-4 lg:grid-cols-[1.1fr_0.9fr]">
          <div className="space-y-5">
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-5">
          <div className="space-y-2">
            <Label>Date d'entree souhaitee</Label>
            <Popover open={calendarOpen} onOpenChange={setCalendarOpen}>
              <PopoverTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  disabled={formDisabled}
                  className={`w-full justify-start rounded-xl text-left font-normal ${entryDate ? "text-slate-900" : "text-slate-400"}`}
                >
                  <CalendarDays className="mr-2 h-4 w-4" />
                  {entryDate ? format(entryDate, "dd MMMM yyyy", { locale: fr }) : "Choisir une date"}
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-auto p-0" align="start">
                <DayPicker
                  mode="single"
                  selected={entryDate}
                  onSelect={(day) => {
                    if (day) {
                      setValue("entryDate", day, { shouldValidate: true });
                      setCalendarOpen(false);
                    }
                  }}
                  locale={fr}
                  disabled={{ before: minimumAllowedEntryDate }}
                  defaultMonth={minimumAllowedEntryDate}
                  showOutsideDays
                />
              </PopoverContent>
            </Popover>
            {errors.entryDate && <p className="text-xs text-rose-600">{errors.entryDate.message}</p>}
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="application-phone">Telephone</Label>
              <Input id="application-phone" className="rounded-xl" disabled={formDisabled} {...register("phone")} placeholder="06 12 34 56 78" />
              {errors.phone && <p className="text-xs text-rose-600">{errors.phone.message}</p>}
            </div>
            <div className="space-y-2">
              <Label htmlFor="application-occupation">Situation professionnelle</Label>
              <Input id="application-occupation" className="rounded-xl" disabled={formDisabled} {...register("occupation")} placeholder="CDI - Product Designer" />
              {errors.occupation && <p className="text-xs text-rose-600">{errors.occupation.message}</p>}
            </div>
            <div className="space-y-2">
              <Label htmlFor="application-income">Revenus mensuels nets</Label>
              <Input id="application-income" type="number" min={0} className="rounded-xl" disabled={formDisabled} {...register("monthlyIncome", { valueAsNumber: true })} placeholder="3200" />
              {errors.monthlyIncome && <p className="text-xs text-rose-600">{errors.monthlyIncome.message}</p>}
            </div>
            <div className="space-y-2">
              <Label htmlFor="application-household">Nombre d'occupants</Label>
              <Input id="application-household" type="number" min={1} className="rounded-xl" disabled={formDisabled} {...register("householdSize", { valueAsNumber: true })} placeholder="2" />
              {errors.householdSize && <p className="text-xs text-rose-600">{errors.householdSize.message}</p>}
            </div>
            <div className="space-y-2">
              <Label htmlFor="application-duration">Duree souhaitee (mois)</Label>
              <Input id="application-duration" type="number" min={1} max={48} className="rounded-xl" disabled={formDisabled} {...register("leaseDurationMonths", { valueAsNumber: true })} placeholder="12" />
              {errors.leaseDurationMonths && <p className="text-xs text-rose-600">{errors.leaseDurationMonths.message}</p>}
            </div>
            <div className="space-y-2">
              <Label htmlFor="application-guarantor">Garant</Label>
              <Input id="application-guarantor" className="rounded-xl" disabled={formDisabled} {...register("guarantor")} placeholder="Parent salarie / Visale / Sans garant" />
              {errors.guarantor && <p className="text-xs text-rose-600">{errors.guarantor.message}</p>}
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="application-move-reason">Votre projet de location</Label>
            <Textarea
              id="application-move-reason"
              rows={4}
              disabled={formDisabled}
              {...register("moveReason")}
              placeholder="Expliquez pourquoi ce bien vous interesse, votre calendrier et votre situation."
              className="rounded-xl"
            />
            {errors.moveReason && <p className="text-xs text-rose-600">{errors.moveReason.message}</p>}
          </div>

          <div className="space-y-2">
            <Label>Message au proprietaire (optionnel)</Label>
            <Textarea
              rows={4}
              maxLength={500}
              disabled={formDisabled}
              {...register("notes")}
              placeholder="Parlez de votre profil et de votre projet de location"
              className="rounded-xl"
            />
            {errors.notes && <p className="text-xs text-rose-600">{errors.notes.message}</p>}
          </div>

          <Button type="submit" disabled={formDisabled} className="h-12 w-full rounded-xl bg-slate-900 text-white hover:bg-slate-800">
            {submitting ? "Envoi..." : vaultReady ? "Deposer ma candidature" : "Coffre incomplet"}
          </Button>
        </form>
          </div>

          <div className="space-y-4">
            <Card className="rounded-3xl border border-slate-200 bg-slate-50 p-5 shadow-none">
              <div className="flex items-center gap-2 text-slate-900">
                <FileCheck2 className="h-5 w-5 text-emerald-600" />
                <h3 className="text-sm font-semibold">Documents recuperes depuis le coffre</h3>
              </div>
              <div className="mt-4 space-y-2">
                {vaultDocuments.map((document) => (
                  <div key={document.key} className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white px-3 py-2">
                    <span className="text-sm text-slate-700">{document.label}</span>
                    <Badge className={`rounded-full ${document.ready ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-700"}`}>
                      {document.ready ? "Pret" : "Manquant"}
                    </Badge>
                  </div>
                ))}
              </div>
              <Button variant="outline" className="mt-4 w-full rounded-xl" onClick={openTenantVault}>
                Ouvrir mon coffre-fort
              </Button>
            </Card>
          </div>
        </div>
      </Card>
      )}
    </section>
  );
}
