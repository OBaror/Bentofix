import { Building2, Crown, Sparkles } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useOwnerProgram } from "@/hooks/useOwnerProgram";

export default function OwnerProgramPage() {
  const navigate = useNavigate();
  const { loading, ownerProgramEnabled, propertyCount } = useOwnerProgram();

  if (loading) {
    return (
      <section className="mx-auto max-w-4xl p-4 md:p-8">
        <Card className="rounded-3xl border border-slate-200">
          <CardContent className="py-10 text-center text-sm text-slate-500">
            Chargement du programme proprietaire...
          </CardContent>
        </Card>
      </section>
    );
  }

  return (
    <section className="mx-auto max-w-4xl space-y-6 p-4 md:p-8">
      <Card className="rounded-3xl border-0 bg-[radial-gradient(130%_130%_at_8%_10%,#ffffff_0%,#f8faff_44%,#e8edff_76%,#d8e2ff_100%)] shadow-sm">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-2xl text-slate-900">
            <Crown className="h-6 w-6 text-amber-500" />
            Programme Proprietaire
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-5 text-sm text-slate-700">
          {ownerProgramEnabled ? (
            <>
              <p>
                Votre programme proprietaire est actif. Vous avez {propertyCount} bien{propertyCount > 1 ? "s" : ""} en gestion.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button onClick={() => navigate("/owner/stats")}>Ouvrir l'espace proprietaire</Button>
                <Button variant="outline" onClick={() => navigate("/properties")}>Gerer mes biens</Button>
              </div>
            </>
          ) : (
            <>
              <p>
                Vous pouvez deja acceder aux pages proprietaire principales. Ajoutez votre premier bien pour activer les fonctions directement liees a la gestion d'un logement.
              </p>
              <ul className="space-y-2 rounded-2xl border border-slate-200 bg-white/70 p-4 text-sm">
                <li className="flex items-center gap-2"><Sparkles className="h-4 w-4 text-indigo-600" /> Active le planning et le suivi des reservations rattaches a vos biens</li>
                <li className="flex items-center gap-2"><Sparkles className="h-4 w-4 text-indigo-600" /> Permet la gestion operationnelle d'un portefeuille immobilier reel</li>
                <li className="flex items-center gap-2"><Sparkles className="h-4 w-4 text-indigo-600" /> Centralise vos logements, disponibilites et interventions</li>
              </ul>
              <div className="flex flex-wrap gap-2">
                <Button onClick={() => navigate("/properties")}> 
                  <Building2 className="mr-2 h-4 w-4" />
                  Ajouter un bien
                </Button>
                <Button variant="outline" onClick={() => navigate("/dashboard")}>Plus tard</Button>
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </section>
  );
}
