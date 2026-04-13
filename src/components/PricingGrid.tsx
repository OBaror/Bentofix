import { useEffect, useState } from "react";
import React from "react";
// Modal simple pour afficher les détails
function PlanDetailModal({ open, onClose, plan, featureList, friendlyNames }) {
  if (!open || !plan) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
      <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-xl max-w-lg w-full p-8 relative">
        <button onClick={onClose} className="absolute top-4 right-4 text-slate-400 hover:text-slate-700 text-xl">×</button>
        <h2 className="text-2xl font-bold mb-2 text-slate-900 dark:text-white">Détail du plan {plan.name}</h2>
        {plan.description && <p className="mb-4 text-slate-600 dark:text-slate-300">{plan.description}</p>}
        <ul className="space-y-3 mb-4">
          {featureList.map((featureKey) => (
            <li key={featureKey} className="flex items-start gap-3 text-sm text-slate-700 dark:text-slate-300">
              <span className="inline-block w-2 h-2 rounded-full bg-emerald-500 mt-2" />
              <span>{friendlyNames[featureKey] || featureKey}</span>
            </li>
          ))}
        </ul>
        <div className="text-xs text-slate-400">ID du plan : {plan.id}</div>
      </div>
    </div>
  );
}
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Check, ArrowRight } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/lib/useAuth";

interface SubscriptionPlan {
  id: string;
  name: string;
  description?: string;
  price_monthly: number;
  price_yearly: number;
  is_active: boolean;
  is_popular: boolean;
  display_order: number;
  features?: Record<string, unknown>;
  [key: string]: unknown;
}

interface PricingGridProps {
  onGetStarted?: (planId: string, planName: string) => void;
}

export default function PricingGrid({ onGetStarted }: PricingGridProps) {
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailPlan, setDetailPlan] = useState(null);
  const [detailFeatures, setDetailFeatures] = useState([]);
  const navigate = useNavigate();
  const { user } = useAuth();
  const [plans, setPlans] = useState<SubscriptionPlan[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const loadPlans = async () => {
      try {
        const { data, error } = await supabase
          .from("subscription_plans" as never)
          .select("*")
          .eq("is_active", true)
          .order("display_order", { ascending: true });

        if (error || !data) {
          setPlans([]);
          return;
        }

        setPlans((data || []) as SubscriptionPlan[]);
      } catch (error) {
        // Table may not exist, set empty plans
        setPlans([]);
        console.error(error);
      } finally {
        setLoading(false);
      }
    };

    loadPlans();
  }, []);

  const handleSelectPlan = (plan: SubscriptionPlan) => {
    if (onGetStarted) {
      onGetStarted(plan.id, plan.name);
    } else if (user) {
      navigate(`/settings/billing?plan=${plan.id}`);
    } else {
      navigate(`/auth?plan=${plan.id}`);
    }
  };

  if (loading) {
    return (
      <div className="grid gap-6 md:grid-cols-3">
        {[1, 2, 3].map((i) => (
          <div
            key={i}
            className="h-96 animate-pulse rounded-3xl bg-slate-200 dark:bg-slate-700"
          />
        ))}
      </div>
    );
  }

  if (plans.length === 0) {
    return (
      <div className="rounded-3xl border border-slate-200 bg-white p-12 text-center dark:border-slate-700 dark:bg-slate-800">
        <p className="text-slate-600 dark:text-slate-300">
          Aucun plan tarifaire disponible pour le moment.
        </p>
      </div>
    );
  }

  return (
    <>
    <div className="grid gap-6 md:grid-cols-3">
      {plans.map((plan) => {
        const features = (plan.features as Record<string, unknown>) || {};
        const featureList = Object.entries(features)
          .filter(([_, value]) => {
            if (typeof value === "boolean") return value === true;
            if (typeof value === "number") return value > 0;
            if (typeof value === "string")
              return value !== "" && value !== "false";
            return false;
          })
          .map(([key]) => key);

        return (
          <div
            key={plan.id}
            className={`relative flex flex-col rounded-3xl border-2 p-8 transition-all duration-300 hover:scale-105 hover:shadow-xl ${
              plan.is_popular
                ? "border-amber-400/50 bg-gradient-to-br from-amber-50/80 to-yellow-50/80 dark:from-amber-950/30 dark:to-yellow-950/30 shadow-lg"
                : "border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800"
            }`}
          >
            {/* Popular Badge */}
            {plan.is_popular && (
              <Badge className="absolute -top-3 right-6 border-amber-400 bg-amber-500/20 text-amber-700 dark:text-amber-300">
                ⭐ Plus Populaire
              </Badge>
            )}

            {/* Plan Header */}
            <div className="mb-6">
              <h3 className="text-2xl font-bold text-slate-900 dark:text-white">
                {plan.name}
              </h3>
              {plan.description && (
                <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
                  {plan.description}
                </p>
              )}
            </div>

            {/* Pricing */}
            <div className="mb-6">
              <div className="flex items-baseline gap-2">
                <span className="text-4xl font-bold text-emerald-600 dark:text-emerald-400">
                  €{Number(plan.price_monthly).toFixed(2)}
                </span>
                <span className="text-sm text-slate-600 dark:text-slate-400">
                  /mois
                </span>
              </div>
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
                ou €{Number(plan.price_yearly).toFixed(2)}/an (2 mois gratuits)
              </p>
            </div>

            {/* Features List + bouton Détail */}
            <div className="mb-8 flex-1">
              <p className="mb-4 text-xs font-semibold uppercase tracking-wide text-slate-700 dark:text-slate-300">
                Inclus dans ce plan:
              </p>
              <ul className="space-y-3">
                {featureList.slice(0, 4).map((featureKey) => {
                  const friendlyNames: Record<string, string> = {
                    max_properties: "Propriétés illimitées",
                    unlimited_properties: "Accès illimité aux propriétés",
                    analytics: "Tableau de bord Analytics",
                    advanced_reports: "Rapports avancés & Export CSV",
                    support_24_7: "Support 24/7 Prioritaire",
                    priority_support: "Support Prioritaire",
                    api_access: "Accès API & Webhooks",
                    webhook_integration: "Intégration Webhooks",
                    custom_branding: "Branding personnalisé",
                    white_label: "White Label complet",
                    max_tickets: "Tickets illimités",
                    ticket_automation: "Automatisation des tickets",
                    private_messaging: "Messagerie privée",
                    message_history: "Historique complet des messages",
                  };
                  return (
                    <li
                      key={featureKey}
                      className="flex items-start gap-3 text-sm text-slate-700 dark:text-slate-300"
                    >
                      <Check className="mt-0.5 h-5 w-5 flex-shrink-0 text-emerald-500" />
                      <span>{friendlyNames[featureKey] || featureKey}</span>
                    </li>
                  );
                })}
              </ul>
              <Button
                variant="outline"
                className="mt-4 text-xs px-3 py-1 rounded-full border border-emerald-400 text-emerald-600 hover:bg-emerald-50"
                onClick={() => {
                  setDetailPlan(plan);
                  setDetailFeatures(featureList);
                  setDetailOpen(true);
                }}
              >
                Détail des fonctionnalités
              </Button>
            </div>

            {/* CTA Button */}
            <Button
              onClick={() => handleSelectPlan(plan)}
              className={`w-full rounded-xl font-semibold transition ${
                plan.is_popular
                  ? "border-0 bg-emerald-600 text-white hover:bg-emerald-700"
                  : "border border-indigo-400/30 bg-indigo-500/10 text-indigo-600 hover:bg-indigo-500/20 dark:border-indigo-600/30 dark:text-indigo-400 dark:hover:bg-indigo-500/20"
              }`}
            >
              {plan.price_monthly === 0 ? (
                <>
                  Commencer gratuitement
                  <ArrowRight className="ml-2 h-4 w-4" />
                </>
              ) : (
                <>
                  Passer à {plan.name}
                  <ArrowRight className="ml-2 h-4 w-4" />
                </>
              )}
            </Button>
          </div>
        );
      })}
    </div>
      {/* Modal Détail */}
      <PlanDetailModal
        open={detailOpen}
        onClose={() => setDetailOpen(false)}
        plan={detailPlan}
        featureList={detailFeatures}
        friendlyNames={{
          max_properties: "Propriétés illimitées",
          unlimited_properties: "Accès illimité aux propriétés",
          analytics: "Tableau de bord Analytics",
          advanced_reports: "Rapports avancés & Export CSV",
          support_24_7: "Support 24/7 Prioritaire",
          priority_support: "Support Prioritaire",
          api_access: "Accès API & Webhooks",
          webhook_integration: "Intégration Webhooks",
          custom_branding: "Branding personnalisé",
          white_label: "White Label complet",
          max_tickets: "Tickets illimités",
          ticket_automation: "Automatisation des tickets",
          private_messaging: "Messagerie privée",
          message_history: "Historique complet des messages",
        }}
      />
    </>
  );
}
