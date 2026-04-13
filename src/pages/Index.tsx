import { PublicHeader } from "@/components/PublicHeader";
import { HeroSection } from "@/components/landing/HeroSection";
import { BentoGrid } from "@/components/landing/BentoGrid";
import { PricingSection } from "@/components/landing/PricingSection";
import { Footer } from "@/components/landing/Footer";
import { useAuth } from "@/lib/useAuth";

const Index = () => {
  const { user, profile, loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen bg-background dark:bg-[radial-gradient(circle_at_20%_0%,#1b2a7b_0%,#071133_45%,#050b24_100%)]">
        <PublicHeader />
        <div className="mx-auto max-w-7xl px-6 py-12">
          <div className="h-10 w-72 rounded-xl bg-muted animate-pulse" />
          <div className="mt-4 h-24 w-full rounded-2xl bg-muted animate-pulse" />
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background dark:bg-[radial-gradient(circle_at_20%_0%,#1b2a7b_0%,#071133_45%,#050b24_100%)]">
      <PublicHeader />
      <HeroSection />
      <section id="features" className="scroll-mt-24">
        <BentoGrid isAuthenticated={!!user} userProfile={profile} />
      </section>
      <section id="pricing" className="scroll-mt-24">
        <PricingSection userProfile={profile} />
      </section>
      <Footer />
    </div>
  );
};

export default Index;
