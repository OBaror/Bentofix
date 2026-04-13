import { useEffect, useMemo, useState } from "react";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/useAuth";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  CreditCard,
  Plus,
  Search,
  Pencil,
  Trash2,
  Loader2,
  Sparkles,
  ArrowUpDown,
  Layers3,
  CircleCheckBig,
  Star,
  Wallet,
} from "lucide-react";
import {
  FEATURE_DESCRIPTIONS,
  FEATURE_DISPLAY_ORDER,
  FEATURE_LABELS,
  FeatureKey,
  getFeatureLimit,
  getPlanFeatures,
  isNumericFeatureKey,
} from "@/lib/subscriptionFeatures";

type SortMode = "price_asc" | "price_desc" | "date_desc" | "date_asc";
type StatusFilter = "all" | "active" | "inactive";

type SupabaseResult = {
  data: unknown;
  error: { message?: string | null; code?: string | null } | null;
};

interface SubscriptionPlan {
  id: string;
  name: string;
  description: string | null;
  price_monthly: number;
  price_yearly: number;
  features: Record<string, unknown>;
  is_active: boolean;
  is_popular: boolean;
  display_order: number;
  created_at: string;
  updated_at: string;
}

type SupabaseLooseQuery = {
  select: (...args: unknown[]) => SupabaseLooseQuery;
  order: (...args: unknown[]) => SupabaseLooseQuery;
  update: (...args: unknown[]) => SupabaseLooseQuery;
  insert: (...args: unknown[]) => SupabaseLooseQuery;
  delete: (...args: unknown[]) => SupabaseLooseQuery;
  eq: (...args: unknown[]) => SupabaseLooseQuery;
  single: () => Promise<SupabaseResult>;
  then: PromiseLike<SupabaseResult>["then"];
};

type SupabaseAny = {
  from: (table: string) => SupabaseLooseQuery;
};

const planSchema = z.object({
  name: z.string().trim().min(2, "Le nom du plan est obligatoire."),
  description: z.string().trim().optional(),
  price_monthly: z.coerce.number().min(0, "Le prix mensuel ne peut pas etre negatif."),
  price_yearly: z.coerce.number().min(0, "Le prix annuel ne peut pas etre negatif."),
  trial_days: z.coerce.number().int().min(0).default(7),
  features: z.record(z.string(), z.union([z.boolean(), z.number(), z.null()])).default({}),
  is_active: z.boolean().default(true),
  is_popular: z.boolean().default(false),
  display_order: z.coerce.number().int().min(0, "L'ordre ne peut pas etre negatif.").default(0),
});

type PlanFormValues = z.infer<typeof planSchema>;

function createEmptyFeatureRecord(): Record<string, boolean | number | null> {
  return FEATURE_DISPLAY_ORDER.reduce<Record<string, boolean | number | null>>((acc, key) => {
    acc[key] = isNumericFeatureKey(key) ? 0 : false;
    return acc;
  }, {});
}

function normalizeFeatureRecord(value: unknown): Record<string, boolean | number | null> {
  const base = createEmptyFeatureRecord();

  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return base;
  }

  const record = value as Record<string, unknown>;

  for (const key of FEATURE_DISPLAY_ORDER) {
    const rawValue = record[key];

    if (isNumericFeatureKey(key)) {
      if (rawValue === null) {
        base[key] = null;
      } else if (typeof rawValue === "number") {
        base[key] = Math.max(0, rawValue);
      } else if (typeof rawValue === "boolean") {
        base[key] = rawValue ? 1 : 0;
      } else if (typeof rawValue === "string" && rawValue.trim().length > 0) {
        const parsed = Number(rawValue);
        base[key] = Number.isFinite(parsed) ? Math.max(0, parsed) : 0;
      }
      continue;
    }

    base[key] = rawValue === true;
  }

  return base;
}

function formatFeatureLine(plan: SubscriptionPlan, featureKey: FeatureKey) {
  const label = FEATURE_LABELS[featureKey] ?? featureKey;
  if (!isNumericFeatureKey(featureKey)) {
    return label;
  }

  const limit = getFeatureLimit(plan, featureKey);
  if (limit === -1) {
    return `${label} : illimité`;
  }

  if (limit > 0) {
    return `${label} : ${limit}`;
  }

  return label;
}

function featureLinesForPlan(plan: SubscriptionPlan): string[] {
  return getPlanFeatures(plan).map((featureKey) => formatFeatureLine(plan, featureKey));
}

function normalizePlanRow(row: Record<string, unknown>): SubscriptionPlan {
  return {
    id: String(row.id ?? ""),
    name: String(row.name ?? "Plan"),
    description: typeof row.description === "string" ? row.description : null,
    price_monthly: Number(row.price_monthly ?? 0),
    price_yearly: Number(row.price_yearly ?? 0),
    features: (row.features as Record<string, unknown> | null) ?? {},
    is_active: Boolean(row.is_active ?? true),
    is_popular: Boolean(row.is_popular ?? false),
    display_order: Number(row.display_order ?? 0),
    created_at: String(row.created_at ?? new Date().toISOString()),
    updated_at: String(row.updated_at ?? new Date().toISOString()),
  };
}

function PlanForm({
  open,
  submitting,
  initialPlan,
  onClose,
  onSubmit,
}: {
  open: boolean;
  submitting: boolean;
  initialPlan: SubscriptionPlan | null;
  onClose: () => void;
  onSubmit: (values: PlanFormValues, initialPlan: SubscriptionPlan | null) => Promise<void>;
}) {
  const form = useForm<PlanFormValues>({
    resolver: zodResolver(planSchema),
    defaultValues: {
      name: "",
      description: "",
      price_monthly: 0,
      price_yearly: 0,
      trial_days: 7,
      features: createEmptyFeatureRecord(),
      is_active: true,
      is_popular: false,
      display_order: 0,
    },
  });

  const watchedFeatures = form.watch("features") ?? createEmptyFeatureRecord();

  useEffect(() => {
    if (!open) return;

    form.reset({
      name: initialPlan?.name ?? "",
      description: initialPlan?.description ?? "",
      price_monthly: initialPlan?.price_monthly ?? 0,
      price_yearly: initialPlan?.price_yearly ?? 0,
      trial_days: (initialPlan?.features && typeof (initialPlan.features as Record<string, unknown>).trial_days === 'number') ? (initialPlan.features as Record<string, unknown>).trial_days as number : 7,
      features: normalizeFeatureRecord(initialPlan?.features),
      is_active: initialPlan?.is_active ?? true,
      is_popular: initialPlan?.is_popular ?? false,
      display_order: initialPlan?.display_order ?? 0,
    });
  }, [form, initialPlan, open]);

  const submit = form.handleSubmit(async (values) => {
    await onSubmit(values, initialPlan);
  });

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto rounded-2xl border-slate-200 dark:border-slate-800">
        <DialogHeader>
          <DialogTitle>{initialPlan ? "Modifier le plan" : "Creer un plan"}</DialogTitle>
          <DialogDescription>
            Un seul formulaire pour creation et mise a jour. Les champs sont valides avant envoi.
          </DialogDescription>
        </DialogHeader>

        <form className="space-y-4" onSubmit={submit}>
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="plan-name">Nom</Label>
              <Input id="plan-name" {...form.register("name")} />
              {form.formState.errors.name && <p className="text-xs text-red-600">{form.formState.errors.name.message}</p>}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="plan-order">Ordre d'affichage</Label>
              <Input id="plan-order" type="number" min={0} {...form.register("display_order")} />
              {form.formState.errors.display_order && (
                <p className="text-xs text-red-600">{form.formState.errors.display_order.message}</p>
              )}
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="plan-description">Description</Label>
            <Textarea id="plan-description" rows={3} {...form.register("description")} />
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="plan-monthly">Prix mensuel</Label>
              <div className="relative">
                <span className="pointer-events-none absolute left-3 top-2.5 text-sm text-slate-500">EUR</span>
                <Input id="plan-monthly" type="number" min={0} step="0.01" className="pl-12" {...form.register("price_monthly")} />
              </div>
              {form.formState.errors.price_monthly && (
                <p className="text-xs text-red-600">{form.formState.errors.price_monthly.message}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="plan-yearly">Prix annuel</Label>
              <div className="relative">
                <span className="pointer-events-none absolute left-3 top-2.5 text-sm text-slate-500">EUR</span>
                <Input id="plan-yearly" type="number" min={0} step="0.01" className="pl-12" {...form.register("price_yearly")} />
              </div>
              {form.formState.errors.price_yearly && (
                <p className="text-xs text-red-600">{form.formState.errors.price_yearly.message}</p>
              )}
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-2 mt-2">
            <div className="space-y-1.5">
              <Label htmlFor="plan-trial-days">Durée d'essai (jours)</Label>
              <Input id="plan-trial-days" type="number" min={0} step={1} {...form.register("trial_days")} />
            </div>
          </div>

          <div className="space-y-3">
            <div>
              <Label>Fonctionnalites du site</Label>
              <p className="mt-1 text-xs text-slate-500">
                Cochez ce qui est inclus dans le plan. Les fonctions gratuites peuvent etre activées en offre payante, et les plafonds restent modifiables.
              </p>
            </div>

            <div className="grid gap-3 md:grid-cols-2">
              {FEATURE_DISPLAY_ORDER.map((featureKey) => {
                const rawValue = watchedFeatures[featureKey];
                const numericFeature = isNumericFeatureKey(featureKey);
                const enabled = numericFeature
                  ? rawValue === null || (typeof rawValue === "number" && rawValue > 0)
                  : rawValue === true;
                const unlimited = numericFeature && rawValue === null;

                return (
                  <div key={featureKey} className="space-y-3 rounded-2xl border border-slate-200 p-4 dark:border-slate-800">
                    <label className="flex items-start gap-3">
                      <Checkbox
                        checked={enabled}
                        onCheckedChange={(checked) => {
                          const nextValue = checked
                            ? numericFeature
                              ? rawValue === null || (typeof rawValue === "number" && rawValue > 0)
                                ? rawValue
                                : 1
                              : true
                            : numericFeature
                              ? 0
                              : false;

                          form.setValue(`features.${featureKey}`, nextValue, {
                            shouldDirty: true,
                            shouldValidate: true,
                          });
                        }}
                      />
                      <div className="space-y-1">
                        <p className="text-sm font-medium text-slate-900 dark:text-slate-100">{FEATURE_LABELS[featureKey]}</p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">{FEATURE_DESCRIPTIONS[featureKey]}</p>
                      </div>
                    </label>

                    {numericFeature ? (
                      <div className="space-y-3 pl-8">
                        <div className="flex items-center gap-2">
                          <Checkbox
                            checked={unlimited}
                            disabled={!enabled}
                            onCheckedChange={(checked) => {
                              form.setValue(`features.${featureKey}`, checked ? null : 1, {
                                shouldDirty: true,
                                shouldValidate: true,
                              });
                            }}
                          />
                          <span className="text-xs text-slate-600 dark:text-slate-300">Illimité</span>
                        </div>

                        <div className="space-y-1.5">
                          <Label htmlFor={`feature-${featureKey}`}>Limite</Label>
                          <Input
                            id={`feature-${featureKey}`}
                            type="number"
                            min={1}
                            step="1"
                            disabled={!enabled || unlimited}
                            value={typeof rawValue === "number" && rawValue > 0 ? rawValue : ""}
                            onChange={(event) => {
                              const parsed = Number(event.target.value);
                              form.setValue(`features.${featureKey}`, Number.isFinite(parsed) && parsed > 0 ? parsed : 0, {
                                shouldDirty: true,
                                shouldValidate: true,
                              });
                            }}
                          />
                        </div>
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            <label className="flex items-center justify-between rounded-2xl border border-slate-200 p-3 dark:border-slate-800">
              <span className="text-sm">Plan actif</span>
              <Switch checked={form.watch("is_active")} onCheckedChange={(v) => form.setValue("is_active", v)} />
            </label>
            <label className="flex items-center justify-between rounded-2xl border border-slate-200 p-3 dark:border-slate-800">
              <span className="text-sm">Plan populaire</span>
              <Switch checked={form.watch("is_popular")} onCheckedChange={(v) => form.setValue("is_popular", v)} />
            </label>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Annuler
            </Button>
            <Button type="submit" disabled={submitting} className="bg-emerald-600 text-white hover:bg-emerald-700">
              {submitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              {initialPlan ? "Mettre a jour" : "Creer le plan"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default function SubscriptionManager() {
  const { user, profile } = useAuth();
  const supabaseAny = supabase as unknown as SupabaseAny;
  const profileRole = profile?.role as unknown as string | undefined;
  const isAdmin =
    profile?.role_text === "admin" ||
    profile?.role_text === "super_admin" ||
    profileRole === "admin" ||
    profileRole === "super_admin";
  const [plans, setPlans] = useState<SubscriptionPlan[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [schemaMissing, setSchemaMissing] = useState(false);
  const [schemaError, setSchemaError] = useState<string | null>(null);

  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [sortMode, setSortMode] = useState<SortMode>("price_asc");

  const [formOpen, setFormOpen] = useState(false);
  const [editingPlan, setEditingPlan] = useState<SubscriptionPlan | null>(null);

  const [deleteOpen, setDeleteOpen] = useState(false);
  const [planToDelete, setPlanToDelete] = useState<SubscriptionPlan | null>(null);

  const isMissingSubscriptionSchemaError = (error: { code?: string | null; message?: string | null } | null | undefined) => {
    const message = (error?.message ?? "").toLowerCase();
    return (
      error?.code === "42P01" ||
      error?.code === "PGRST205" ||
      message.includes("relation") ||
      message.includes("does not exist") ||
      message.includes("could not find") ||
      message.includes("schema cache")
    );
  };

  useEffect(() => {
    const loadPlans = async () => {
      if (!user || !isAdmin) {
        setLoading(false);
        return;
      }

      try {
        const { data, error } = await supabaseAny
          .from("subscription_plans")
          .select("*")
          .order("display_order", { ascending: true })
          .order("created_at", { ascending: false });

        if (error && isMissingSubscriptionSchemaError(error)) {
          setSchemaMissing(true);
          setSchemaError(error.message ?? "Schema abonnement introuvable.");
          setPlans([]);
          return;
        }

        if (error) throw error;

        const normalized = ((data ?? []) as Array<Record<string, unknown>>).map(normalizePlanRow);
        setPlans(normalized);
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Impossible de charger les plans.");
      } finally {
        setLoading(false);
      }
    };

    void loadPlans();
  }, [isAdmin, user, supabaseAny]);

  const filteredPlans = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();

    const base = plans.filter((plan) => {
        const planFeatureLines = featureLinesForPlan(plan);
        const matchesQuery =
        normalizedQuery.length === 0 ||
        plan.name.toLowerCase().includes(normalizedQuery) ||
        (plan.description ?? "").toLowerCase().includes(normalizedQuery) ||
          planFeatureLines.some((line) => line.toLowerCase().includes(normalizedQuery));

      const matchesStatus =
        statusFilter === "all" ||
        (statusFilter === "active" && plan.is_active) ||
        (statusFilter === "inactive" && !plan.is_active);

      return matchesQuery && matchesStatus;
    });

    return base.sort((a, b) => {
      if (sortMode === "price_asc") return a.price_monthly - b.price_monthly;
      if (sortMode === "price_desc") return b.price_monthly - a.price_monthly;
      if (sortMode === "date_asc") return new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    });
  }, [plans, query, sortMode, statusFilter]);

  const metrics = useMemo(() => {
    const total = plans.length;
    const active = plans.filter((p) => p.is_active).length;
    const popular = plans.filter((p) => p.is_popular).length;
    const avgMonthly = total > 0 ? plans.reduce((acc, p) => acc + p.price_monthly, 0) / total : 0;

    return { total, active, popular, avgMonthly };
  }, [plans]);

  const openCreate = () => {
    setEditingPlan(null);
    setFormOpen(true);
  };

  const openEdit = (plan: SubscriptionPlan) => {
    setEditingPlan(plan);
    setFormOpen(true);
  };

  const upsertPlan = async (values: PlanFormValues, currentPlan: SubscriptionPlan | null) => {
    setSubmitting(true);

    const payload = {
      name: values.name.trim(),
      description: values.description?.trim() || null,
      price_monthly: values.price_monthly,
      price_yearly: values.price_yearly,
      // Ensure the plan features include the admin-provided trial_days
      features: { ...(values.features ?? {}), trial_days: Number(values.trial_days ?? 7) },
      is_active: values.is_active,
      is_popular: values.is_popular,
      display_order: values.display_order,
      updated_at: new Date().toISOString(),
    };


    if (currentPlan) {
      const snapshot = plans;
      const optimistic: SubscriptionPlan = {
        ...currentPlan,
        ...payload,
      };
      setPlans((prev) => prev.map((p) => (p.id === currentPlan.id ? optimistic : p)));

      const { data, error } = await supabaseAny
        .from("subscription_plans")
        .update(payload)
        .eq("id", currentPlan.id);

      if (error) {
        setPlans(snapshot);
        toast.error(`Erreur lors de la mise a jour: ${error.message}\nCode: ${error.code ?? ""}\nDetails: ${JSON.stringify(error, null, 2)}`);
        setSubmitting(false);
        return;
      }

      toast.success("Plan mis a jour avec succes.");
      setFormOpen(false);
      setEditingPlan(null);
      setSubmitting(false);
      return;
    }

    const tempId = `temp-${Date.now()}`;
    const optimisticNew: SubscriptionPlan = {
      id: tempId,
      name: payload.name,
      description: payload.description,
      price_monthly: payload.price_monthly,
      price_yearly: payload.price_yearly,
      features: payload.features,
      is_active: payload.is_active,
      is_popular: payload.is_popular,
      display_order: payload.display_order,
      created_at: new Date().toISOString(),
      updated_at: payload.updated_at,
    };

    setPlans((prev) => [optimisticNew, ...prev]);


    const { data, error } = await supabaseAny
      .from("subscription_plans")
      .insert(payload)
      .select("*")
      .single();

    if (error) {
      setPlans((prev) => prev.filter((p) => p.id !== tempId));
      toast.error(`Erreur lors de la creation: ${error.message}\nCode: ${error.code ?? ""}\nDetails: ${JSON.stringify(error, null, 2)}`);
      setSubmitting(false);
      return;
    }

    if (data) {
      const finalPlan = normalizePlanRow(data as Record<string, unknown>);
      setPlans((prev) => prev.map((p) => (p.id === tempId ? finalPlan : p)));
    }

    toast.success("Plan cree avec succes.");
    setFormOpen(false);
    setEditingPlan(null);
    setSubmitting(false);
  };

  const requestDelete = (plan: SubscriptionPlan) => {
    setPlanToDelete(plan);
    setDeleteOpen(true);
  };

  const softDisablePlan = async () => {
    if (!planToDelete) return;

    const id = planToDelete.id;
    const snapshot = plans;

    setPlans((prev) => prev.map((p) => (p.id === id ? { ...p, is_active: false } : p)));
    setDeleteOpen(false);


    const { error } = await supabaseAny
      .from("subscription_plans")
      .update({ is_active: false, updated_at: new Date().toISOString() })
      .eq("id", id);

    if (error) {
      setPlans(snapshot);
      toast.error(`Desactivation impossible: ${error.message}\nCode: ${error.code ?? ""}\nDetails: ${JSON.stringify(error, null, 2)}`);
      return;
    }

    toast.success("Plan desactive avec succes.");
  };

  const hardDeletePlan = async () => {
    if (!planToDelete) return;

    const id = planToDelete.id;
    const snapshot = plans;

    setPlans((prev) => prev.filter((p) => p.id !== id));
    setDeleteOpen(false);


    const { error } = await supabaseAny.from("subscription_plans").delete().eq("id", id);

    if (error) {
      setPlans(snapshot);
      toast.error(`Suppression impossible: ${error.message}\nCode: ${error.code ?? ""}\nDetails: ${JSON.stringify(error, null, 2)}`);
      return;
    }

    toast.success("Plan supprime avec succes.");
  };

  if (loading) {
    return (
      <div className="space-y-4 p-6">
        <Skeleton className="h-28 rounded-2xl" />
        <div className="grid gap-3 md:grid-cols-4">
          <Skeleton className="h-10 rounded-2xl" />
          <Skeleton className="h-10 rounded-2xl" />
          <Skeleton className="h-10 rounded-2xl" />
          <Skeleton className="h-10 rounded-2xl" />
        </div>
        <div className="grid gap-3 md:grid-cols-4">
          <Skeleton className="h-24 rounded-2xl" />
          <Skeleton className="h-24 rounded-2xl" />
          <Skeleton className="h-24 rounded-2xl" />
          <Skeleton className="h-24 rounded-2xl" />
        </div>
        <Skeleton className="h-14 rounded-2xl" />
        {[1, 2, 3, 4].map((row) => (
          <Skeleton key={row} className="h-20 rounded-2xl" />
        ))}
      </div>
    );
  }

  if (schemaMissing) {
    return (
      <div className="space-y-4 p-6">
        <div className="rounded-2xl border border-amber-300 bg-amber-50 p-5 text-amber-900 shadow-sm dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
          <h3 className="text-base font-semibold">Module Offres non deploye sur cette base</h3>
          <p className="mt-2 text-sm">
            Migration a appliquer: supabase/migrations/20260327202000_create_subscription_management.sql
          </p>
          {schemaError && <p className="mt-2 text-xs opacity-80">Detail: {schemaError}</p>}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 p-4 md:p-6">
      <section className="rounded-2xl border border-slate-200 bg-gradient-to-br from-white to-slate-50 p-5 shadow-sm dark:border-slate-800 dark:from-slate-900/70 dark:to-slate-900/40">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300">
              <CreditCard className="h-3.5 w-3.5" />
              BentoFix Billing Console
            </div>
            <h2 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">Plans d'abonnement</h2>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Pilotez les offres, prix et disponibilites avec une experience admin rapide et claire.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Badge variant="outline" className="rounded-xl border-slate-300 bg-white/70 px-3 py-1 text-xs dark:border-slate-700 dark:bg-slate-900/60">
              {filteredPlans.length} plan(s) affiche(s)
            </Badge>
            <Button onClick={openCreate} className="rounded-xl bg-emerald-600 text-white hover:bg-emerald-700">
              <Plus className="mr-2 h-4 w-4" /> Nouveau plan
            </Button>
          </div>
        </div>

        <div className="mt-4 grid gap-3 md:grid-cols-4">
          <div className="rounded-2xl border border-slate-200 bg-white/80 p-3 shadow-sm dark:border-slate-800 dark:bg-slate-900/60">
            <p className="text-xs uppercase tracking-wide text-slate-500">Total plans</p>
            <p className="mt-1 inline-flex items-center gap-1 text-2xl font-semibold text-slate-900 dark:text-slate-100">
              <Layers3 className="h-5 w-5 text-indigo-500" />
              {metrics.total}
            </p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white/80 p-3 shadow-sm dark:border-slate-800 dark:bg-slate-900/60">
            <p className="text-xs uppercase tracking-wide text-slate-500">Plans actifs</p>
            <p className="mt-1 inline-flex items-center gap-1 text-2xl font-semibold text-slate-900 dark:text-slate-100">
              <CircleCheckBig className="h-5 w-5 text-emerald-500" />
              {metrics.active}
            </p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white/80 p-3 shadow-sm dark:border-slate-800 dark:bg-slate-900/60">
            <p className="text-xs uppercase tracking-wide text-slate-500">Plans populaires</p>
            <p className="mt-1 inline-flex items-center gap-1 text-2xl font-semibold text-slate-900 dark:text-slate-100">
              <Star className="h-5 w-5 text-amber-500" />
              {metrics.popular}
            </p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white/80 p-3 shadow-sm dark:border-slate-800 dark:bg-slate-900/60">
            <p className="text-xs uppercase tracking-wide text-slate-500">Prix moyen mensuel</p>
            <p className="mt-1 inline-flex items-center gap-1 text-2xl font-semibold text-slate-900 dark:text-slate-100">
              <Wallet className="h-5 w-5 text-cyan-500" />
              EUR {metrics.avgMonthly.toFixed(2)}
            </p>
          </div>
        </div>

        <div className="mt-4 grid gap-3 md:grid-cols-4">
          <div className="relative md:col-span-2 rounded-2xl border border-slate-200 bg-white/90 dark:border-slate-800 dark:bg-slate-900/70">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Rechercher un plan, une description, une fonctionnalite..."
              className="h-10 border-0 bg-transparent pl-9"
              aria-label="Recherche en temps reel"
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
            className="h-10 rounded-2xl border border-slate-200 bg-white/90 px-3 text-sm dark:border-slate-800 dark:bg-slate-900/70"
            aria-label="Filtrer par statut"
          >
            <option value="all">Tous statuts</option>
            <option value="active">Actif</option>
            <option value="inactive">Inactif</option>
          </select>

          <label className="flex items-center gap-2 rounded-2xl border border-slate-200 bg-white/90 px-3 text-sm dark:border-slate-800 dark:bg-slate-900/70">
            <ArrowUpDown className="h-4 w-4 text-slate-500" />
            <select
              value={sortMode}
              onChange={(e) => setSortMode(e.target.value as SortMode)}
              className="h-10 w-full bg-transparent outline-none"
              aria-label="Trier les plans"
            >
              <option value="price_asc">Prix croissant</option>
              <option value="price_desc">Prix decroissant</option>
              <option value="date_desc">Date recente</option>
              <option value="date_asc">Date ancienne</option>
            </select>
          </label>
        </div>
      </section>

      {filteredPlans.length === 0 ? (
        <section className="rounded-2xl border border-slate-200 bg-white p-10 text-center shadow-sm dark:border-slate-800 dark:bg-slate-900/60">
          <div className="relative mx-auto mb-4 h-16 w-16">
            <div className="absolute inset-0 rounded-full bg-gradient-to-tr from-emerald-200 to-cyan-200 opacity-60 dark:from-emerald-900 dark:to-cyan-900" />
            <div className="absolute inset-2 flex items-center justify-center rounded-full border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800">
            <Sparkles className="h-6 w-6 text-slate-500" />
            </div>
          </div>
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">Aucun plan trouve</h3>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
            Creez un plan pour commencer la gestion des abonnements.
          </p>
          <Button onClick={openCreate} className="mt-5 bg-emerald-600 text-white hover:bg-emerald-700">
            Creer votre premier plan
          </Button>
        </section>
      ) : (
        <>
          <section className="hidden overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900/60 md:block">
            <Table>
              <TableHeader>
                <TableRow className="bg-slate-50/80 hover:bg-slate-50/80 dark:bg-slate-900/70 dark:hover:bg-slate-900/70">
                  <TableHead>Plan</TableHead>
                  <TableHead>Tarifs</TableHead>
                  <TableHead>Fonctionnalites</TableHead>
                  <TableHead>Statut</TableHead>
                  <TableHead>Derniere maj</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredPlans.map((plan) => {
                  const lines = featureLinesForPlan(plan);
                  return (
                    <TableRow key={plan.id} className="border-slate-200 transition hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-900/70">
                      <TableCell>
                        <div>
                          <p className="font-semibold text-slate-900 dark:text-slate-100">{plan.name}</p>
                          <p className="text-xs text-slate-500">{plan.description || "Sans description"}</p>
                        </div>
                      </TableCell>
                      <TableCell>
                        <p className="font-medium">EUR {plan.price_monthly.toFixed(2)}/mois</p>
                        <p className="text-xs text-slate-500">EUR {plan.price_yearly.toFixed(2)}/an</p>
                      </TableCell>
                      <TableCell>
                        <p className="text-sm">{lines.length} item(s)</p>
                        {lines[0] ? <p className="mt-1 line-clamp-1 text-xs text-slate-500">{lines[0]}</p> : null}
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap gap-2">
                          <Badge className={plan.is_active ? "border-emerald-300 bg-emerald-100 text-emerald-800" : ""} variant={plan.is_active ? "default" : "secondary"}>
                            {plan.is_active ? "Actif" : "Inactif"}
                          </Badge>
                          {plan.is_popular && <Badge variant="outline">Populaire</Badge>}
                        </div>
                      </TableCell>
                      <TableCell>
                        <span className="text-xs text-slate-500">{new Date(plan.updated_at).toLocaleDateString("fr-FR")}</span>
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-2">
                          <Button variant="outline" size="icon" onClick={() => openEdit(plan)} aria-label={`Modifier ${plan.name}`}>
                            <Pencil className="h-4 w-4" />
                          </Button>
                          <Button variant="outline" size="icon" onClick={() => requestDelete(plan)} aria-label={`Supprimer ${plan.name}`}>
                            <Trash2 className="h-4 w-4 text-red-600" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </section>

          <section className="grid gap-3 md:hidden">
            {filteredPlans.map((plan) => {
              const lines = featureLinesForPlan(plan);
              return (
                <article
                  key={plan.id}
                  className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm transition hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900/60 dark:hover:bg-slate-900"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-semibold text-slate-900 dark:text-slate-100">{plan.name}</p>
                      <p className="text-xs text-slate-500">{plan.description || "Sans description"}</p>
                    </div>
                    <div className="flex gap-2">
                      <Button variant="outline" size="icon" onClick={() => openEdit(plan)} aria-label={`Modifier ${plan.name}`}>
                        <Pencil className="h-4 w-4" />
                      </Button>
                      <Button variant="outline" size="icon" onClick={() => requestDelete(plan)} aria-label={`Supprimer ${plan.name}`}>
                        <Trash2 className="h-4 w-4 text-red-600" />
                      </Button>
                    </div>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <Badge className={plan.is_active ? "border-emerald-300 bg-emerald-100 text-emerald-800" : ""} variant={plan.is_active ? "default" : "secondary"}>
                      {plan.is_active ? "Actif" : "Inactif"}
                    </Badge>
                    {plan.is_popular && <Badge variant="outline">Populaire</Badge>}
                  </div>

                  <div className="mt-3 text-sm text-slate-700 dark:text-slate-200">
                    <p>EUR {plan.price_monthly.toFixed(2)}/mois</p>
                    <p>EUR {plan.price_yearly.toFixed(2)}/an</p>
                    <p className="mt-1 text-xs text-slate-500">{lines.length} fonctionnalite(s)</p>
                    {lines[0] ? <p className="mt-1 line-clamp-1 text-xs text-slate-500">{lines[0]}</p> : null}
                  </div>
                </article>
              );
            })}
          </section>
        </>
      )}

      <PlanForm
        open={formOpen}
        submitting={submitting}
        initialPlan={editingPlan}
        onClose={() => {
          setFormOpen(false);
          setEditingPlan(null);
        }}
        onSubmit={upsertPlan}
      />

      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent className="rounded-2xl border-slate-200 dark:border-slate-800">
          <AlertDialogHeader>
            <AlertDialogTitle>Etes-vous sur ?</AlertDialogTitle>
            <AlertDialogDescription>
              Cette action est irreversible. Vous pouvez aussi desactiver le plan pour conserver l'historique des abonnements.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annuler</AlertDialogCancel>
            <Button variant="outline" onClick={() => void softDisablePlan()}>
              Desactiver plutot
            </Button>
            <AlertDialogAction className="bg-red-600 text-white hover:bg-red-700" onClick={() => void hardDeletePlan()}>
              Supprimer definitivement
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
