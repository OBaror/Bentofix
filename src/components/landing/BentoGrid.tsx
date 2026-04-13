import {
  Star,
  TicketCheck,
  KeyRound,
  Wrench,
  ArrowRight,
  TrendingUp,
  ShieldCheck,
  Bell,
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import type { UserProfile } from "@/lib/AuthContext";

interface BentoGridProps {
  isAuthenticated?: boolean;
  userProfile?: UserProfile | null;
}

const mainFeatures = [
  {
    icon: Star,
    accentClass: "bg-amber-400/10 text-amber-400",
    borderClass: "border-amber-400/20 hover:border-amber-400/50",
    gradientClass: "from-amber-500/5 to-transparent",
    tag: "Réputation",
    title: "BentoScore",
    description:
      "Chaque locataire et prestataire accumule un score de fiabilité visible par toutes les parties. Prenez des décisions éclairées grâce à un historique transparent.",
    highlight: "Score visible par tous les acteurs",
    route: "/dashboard",
    span: "lg:col-span-2",
  },
  {
    icon: TicketCheck,
    accentClass: "bg-indigo-400/10 text-indigo-400",
    borderClass: "border-indigo-400/20 hover:border-indigo-400/50",
    gradientClass: "from-indigo-500/5 to-transparent",
    tag: "Incidents",
    title: "Ticketing visuel",
    description:
      "Suivez chaque signalement de l'ouverture à la résolution avec photos, preuves et timeline en temps réel.",
    highlight: "Photos avant / après intégrées",
    route: "/tickets",
    span: "lg:col-span-1",
  },
  {
    icon: KeyRound,
    accentClass: "bg-emerald-400/10 text-emerald-400",
    borderClass: "border-emerald-400/20 hover:border-emerald-400/50",
    gradientClass: "from-emerald-500/5 to-transparent",
    tag: "Marketplace",
    title: "Marketplace locative",
    description:
      "Diffusez vos biens et services dans une place de marche claire ou les utilisateurs decouvrent les offres, consultent les details et demarrent leur parcours depuis une fiche exploitable.",
    highlight: "Fiches publiques • Parcours guide",
    route: "/marketplace",
    span: "lg:col-span-1",
  },
  {
    icon: Wrench,
    accentClass: "bg-violet-400/10 text-violet-400",
    borderClass: "border-violet-400/20 hover:border-violet-400/50",
    gradientClass: "from-violet-500/5 to-transparent",
    tag: "Prestataires",
    title: "Suivi prestataire",
    description:
      "Assignez les interventions en un clic et suivez l'avancement de chaque prestataire depuis votre tableau de bord centralisé.",
    highlight: "Assignation • Statut • Clôture",
    route: "/provider",
    span: "lg:col-span-2",
  },
];

const miniFeatures = [
  { icon: TrendingUp, label: "Analytics temps réel" },
  { icon: ShieldCheck, label: "Sécurité RLS Supabase" },
  { icon: Bell, label: "Notifications instantanées" },
];

export function BentoGrid({ isAuthenticated = false, userProfile: _userProfile }: BentoGridProps) {
  const navigate = useNavigate();

  return (
    <section className="relative px-6 py-24 md:py-32">
      {/* Blob glow */}
      <div className="pointer-events-none absolute left-1/2 top-0 -z-10 h-[500px] w-[700px] -translate-x-1/2 rounded-full bg-primary/5 blur-[120px]" />

      <div className="mx-auto max-w-6xl">
        {/* Header */}
        <div className="mx-auto mb-16 max-w-2xl text-center">
          <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-primary/25 bg-primary/5 px-3 py-1 text-xs font-medium text-primary/80">
            <span className="h-1.5 w-1.5 rounded-full bg-primary" />
            Fonctionnalités clés
          </div>
          <h2 className="text-3xl font-bold tracking-tight text-foreground md:text-4xl lg:text-5xl">
            Tout ce dont vous avez besoin{" "}
            <span className="text-primary">pour gérer vos biens</span>
          </h2>
          <p className="mt-4 text-base text-muted-foreground md:text-lg">
            Une suite d'outils pensée pour les propriétaires, locataires et prestataires.
          </p>
        </div>

        {/* Bento grid */}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {mainFeatures.map((f) => (
            <div
              key={f.title}
              onClick={() => navigate(isAuthenticated ? f.route : "/auth")}
              className={`group relative cursor-pointer overflow-hidden rounded-2xl border bg-card/60 p-6 backdrop-blur-sm transition-all duration-300 hover:-translate-y-1 hover:shadow-lg hover:shadow-primary/10 ${f.borderClass} ${f.span}`}
            >
              {/* Gradient wash */}
              <div className={`pointer-events-none absolute inset-0 bg-gradient-to-br ${f.gradientClass} opacity-60`} />

              <div className="relative flex flex-col h-full gap-4">
                <div className="flex items-center justify-between">
                  <div className={`h-10 w-10 rounded-xl flex items-center justify-center ${f.accentClass}`}>
                    <f.icon className="h-5 w-5" />
                  </div>
                  <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${f.accentClass} border-current/20`}>
                    {f.tag}
                  </span>
                </div>

                <div>
                  <h3 className="text-lg font-semibold text-foreground">{f.title}</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{f.description}</p>
                </div>

                <div className="mt-auto flex items-center justify-between pt-2">
                  <span className={`text-xs font-medium ${f.accentClass} rounded-full px-2 py-0.5 bg-current/10`}>
                    {f.highlight}
                  </span>
                  <ArrowRight className="h-4 w-4 text-muted-foreground transition-transform group-hover:translate-x-1" />
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* Mini features strip */}
        <div className="mt-8 flex flex-col items-center justify-center gap-4 sm:flex-row">
          {miniFeatures.map((mf) => (
            <div
              key={mf.label}
              className="flex items-center gap-2.5 rounded-full border border-primary/15 bg-card/40 px-4 py-2 text-sm text-muted-foreground backdrop-blur-sm"
            >
              <mf.icon className="h-4 w-4 text-primary/60" />
              {mf.label}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
