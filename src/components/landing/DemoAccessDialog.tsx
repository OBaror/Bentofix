import { useState } from "react";
import { Home, KeyRound, Wrench } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";

import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

type DemoRole = "proprietaire" | "locataire" | "prestataire";

const demoEmails: Record<DemoRole, string> = {
  proprietaire: "demo-proprio@bentofix.com",
  locataire: "demo-locataire@bentofix.com",
  prestataire: "demo-prestataire@bentofix.com",
};

const demoPassword = "BentoDemo2026!";

export function DemoAccessDialog() {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [loadingRole, setLoadingRole] = useState<DemoRole | null>(null);

  const loginAsDemo = async (role: DemoRole) => {
    setLoadingRole(role);

    try {
      const email = demoEmails[role];
      const password = demoPassword;
      
      // Logs de precision pour diagnostiquer les identifiants utilises.
      console.log("Tentative email:", email);
      console.log("Mot de passe utilisé (longueur):", password.length);

      const { data, error } = await supabase.auth.signInWithPassword({
        email,
        password,
      });

      if (error) {
        console.error(`❌ ERREUR SUPABASE brute [${role}]:`, error);
        console.error(`  - Message: ${error.message}`);
        console.error(`  - Status: ${error.status}`);
        console.error(`  - Code: ${error.code}`);
        
        toast.error("Connexion demo impossible", {
          description: error.message,
        });
        return;
      }

      if (!data?.user) {
        console.error("❌ AUCUN UTILISATEUR retourné après connexion");
        toast.error("Connexion échouée", {
          description: "Aucun utilisateur trouvé",
        });
        return;
      }

      if (!data.user.email_confirmed_at) {
        console.warn("⚠️ Email non confirmé pour compte démo:", email);
        await supabase.auth.signOut();
        toast.error("Email non confirmé", {
          description: `Le compte démo (${email}) n'a pas l'email confirmé. Contactez l'admin.`,
        });
        return;
      }

      console.log(`✅ CONNEXION RÉUSSIE [${role}]:`, data.user.email);
      
      toast.success("Mode demo activé ✨", {
        description:
          role === "proprietaire"
            ? "Connecté en tant que Propriétaire 🔑"
            : role === "locataire"
            ? "Connecté en tant que Locataire 🏠"
            : "Connecté en tant que Prestataire 🛠️",
      });

      setOpen(false);
      navigate("/dashboard");
    } catch (unexpectedError) {
      console.error("💥 ERREUR INATTENDUE:", unexpectedError);
      toast.error("Erreur inattendue", {
        description: unexpectedError instanceof Error ? unexpectedError.message : "Une erreur s'est produite",
      });
    } finally {
      setLoadingRole(null);
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="lg" className="rounded-xl px-8 h-12 text-base font-medium">
          Voir la demo
        </Button>
      </DialogTrigger>

      <DialogContent className="max-w-xl border-primary/30 bg-[radial-gradient(circle_at_top_left,hsl(var(--primary)/0.16),hsl(var(--background))_50%)] backdrop-blur-xl">
        <DialogHeader>
          <DialogTitle className="text-xl text-foreground">Choisir un profil demo</DialogTitle>
          <DialogDescription>
            Testez BentoFix instantanement avec un compte preconfigure.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-3 sm:grid-cols-3">
          <button
            type="button"
            onClick={() => loginAsDemo("proprietaire")}
            disabled={loadingRole !== null}
            className="group rounded-2xl border border-primary/25 bg-card/80 p-4 text-left transition-all hover:border-primary/50 hover:bg-primary/10 disabled:opacity-60"
          >
            <div className="mb-3 inline-flex h-10 w-10 items-center justify-center rounded-xl bg-primary/15 text-primary">
              <KeyRound className="h-5 w-5" />
            </div>
            <p className="text-sm font-semibold text-foreground">Demo Proprietaire</p>
            <p className="mt-1 text-xs text-muted-foreground">Cle 🔑</p>
            {loadingRole === "proprietaire" && <p className="mt-2 text-xs text-primary">Connexion...</p>}
          </button>

          <button
            type="button"
            onClick={() => loginAsDemo("locataire")}
            disabled={loadingRole !== null}
            className="group rounded-2xl border border-primary/25 bg-card/80 p-4 text-left transition-all hover:border-primary/50 hover:bg-primary/10 disabled:opacity-60"
          >
            <div className="mb-3 inline-flex h-10 w-10 items-center justify-center rounded-xl bg-primary/15 text-primary">
              <Home className="h-5 w-5" />
            </div>
            <p className="text-sm font-semibold text-foreground">Demo Locataire</p>
            <p className="mt-1 text-xs text-muted-foreground">Maison 🏠</p>
            {loadingRole === "locataire" && <p className="mt-2 text-xs text-primary">Connexion...</p>}
          </button>

          <button
            type="button"
            onClick={() => loginAsDemo("prestataire")}
            disabled={loadingRole !== null}
            className="group rounded-2xl border border-primary/25 bg-card/80 p-4 text-left transition-all hover:border-primary/50 hover:bg-primary/10 disabled:opacity-60"
          >
            <div className="mb-3 inline-flex h-10 w-10 items-center justify-center rounded-xl bg-primary/15 text-primary">
              <Wrench className="h-5 w-5" />
            </div>
            <p className="text-sm font-semibold text-foreground">Demo Prestataire</p>
            <p className="mt-1 text-xs text-muted-foreground">Outils 🛠️</p>
            {loadingRole === "prestataire" && <p className="mt-2 text-xs text-primary">Connexion...</p>}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
