import { UserProfile } from "@/lib/auth";
import PricingGrid from "@/components/PricingGrid";

interface PricingSectionProps {
  userProfile?: UserProfile | null;
}

export function PricingSection({ userProfile }: PricingSectionProps) {
  return (
    <section className="relative overflow-hidden px-6 py-24 md:py-32">
      {/* Background glow */}
      <div className="pointer-events-none absolute left-1/2 top-1/3 -z-10 h-[600px] w-[900px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary/5 blur-[140px]" />

      <div className="mx-auto max-w-6xl">
        {/* Header */}
        <div className="mx-auto mb-16 max-w-2xl text-center">
          <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-primary/25 bg-primary/5 px-3 py-1 text-xs font-medium text-primary/80">
            <span className="h-1.5 w-1.5 rounded-full bg-primary animate-pulse" />
            Tarification transparente
          </div>
          <h2 className="text-3xl font-bold tracking-tight text-foreground md:text-4xl lg:text-5xl">
            Un plan pour{" "}
            <span className="text-primary">chaque ambition</span>
          </h2>
          <p className="mt-4 text-base text-muted-foreground md:text-lg">
            Pas de frais cachés. Résiliez à tout moment. Évoluez quand vous êtes prêt.
          </p>

          {/* Toggle note */}
          <div className="mt-6 inline-flex items-center gap-2 rounded-full border border-emerald-500/20 bg-emerald-500/5 px-4 py-1.5 text-xs font-medium text-emerald-400">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
            30 jours d'essai gratuit inclus sur les plans payants
          </div>
        </div>

        {/* Plans grid - Dynamic from Database */}
        <PricingGrid />

        {/* Bottom note */}
        <p className="mt-10 text-center text-xs text-muted-foreground/70">
          Tous les plans incluent : RGPD conforme · Sécurité RLS · Hébergement EU · Mises à jour automatiques
        </p>
      </div>
    </section>
  );
}
