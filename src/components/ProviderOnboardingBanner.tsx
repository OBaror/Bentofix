import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/useAuth";
import { isPublicProviderProfileComplete, canAccessProviderWorkspace, hasProviderRole } from "@/lib/providerAccess";
import { useNavigate } from "react-router-dom";

export default function ProviderOnboardingBanner() {
  const { profile, user } = useAuth();
  const navigate = useNavigate();

  // Hide banner when either the public profile is complete or the auth user metadata marks onboarding complete
  const userOnboardingFlag = (user as any)?.user_metadata?.provider_onboarding_completed === true;
  if (isPublicProviderProfileComplete(profile) || userOnboardingFlag) return null;

  const providerWorkspaceEnabled = canAccessProviderWorkspace(profile, user);
  const isProvider = hasProviderRole(profile, user);

  const handleClick = () => {
    if (!providerWorkspaceEnabled) {
      navigate("/settings/billing?intent=provider");
      return;
    }

    // If workspace enabled, prefer opening the dedicated public profile editor
    if (user?.id) {
      navigate(`/providers/${user.id}/edit`);
      return;
    }

    // Fallback to onboarding if we don't have a user id
    navigate("/onboarding-provider");
  };

  return (
    <div className="mx-4 mt-4 rounded-xl border border-border bg-amber-50 p-4 text-amber-900 shadow-sm print:hidden">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-sm font-semibold">Finalisez votre profil prestataire</p>
          <p className="mt-1 text-xs text-amber-900/80">Complétez votre fiche publique pour activer toutes les fonctionnalités prestataires.</p>
        </div>
        <div className="flex items-center">
          <Button onClick={handleClick}>Compléter le profil</Button>
        </div>
      </div>
    </div>
  );
}
