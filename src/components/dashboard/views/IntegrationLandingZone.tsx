import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

interface IntegrationLandingZoneProps {
  onIntegrationComplete: () => void;
  isProvider?: boolean;
}

export default function IntegrationLandingZone({
  onIntegrationComplete: _onIntegrationComplete,
  isProvider = false,
}: IntegrationLandingZoneProps) {
  const navigate = useNavigate();

  return (
    <Card className="mx-auto max-w-md border border-sky-500/30 bg-sky-500/5 p-6">
      <div className="space-y-4">
        <div>
          <h2 className="text-2xl font-bold text-foreground">
            {isProvider ? "Activer votre espace prestataire" : "Trouver votre logement"}
          </h2>
          <p className="mt-2 text-sm text-muted-foreground">
            {isProvider
              ? "Le système de code est retiré. Contactez un propriétaire depuis vos messages pour être affilié."
              : "Le système de code est retiré. Passez par la recherche et la réservation pour lier un bien à votre compte."}
          </p>
        </div>

        <div className="space-y-3">
          {isProvider ? (
            <>
              <Button onClick={() => navigate("/messages")} className="w-full">
                Ouvrir les messages
              </Button>
              <Button variant="outline" onClick={() => navigate("/support")} className="w-full">
                Ouvrir le support
              </Button>
            </>
          ) : (
            <>
              <Button onClick={() => navigate("/marketplace")} className="w-full">
                Chercher un bien
              </Button>
              <Button variant="outline" onClick={() => navigate("/reservations")} className="w-full">
                Ouvrir les réservations
              </Button>
            </>
          )}
        </div>
      </div>
    </Card>
  );
}
