import { useState } from "react";
import { AlertTriangle } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/useAuth";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { Textarea } from "@/components/ui/textarea";

type ReportCategory = "bruit" | "degradation" | "retard" | "autre";

const toIssueType = (category: ReportCategory): "degradation" | "bruit" | "impaye" => {
  if (category === "degradation") return "degradation";
  if (category === "bruit") return "bruit";
  // Retro-compatibilite schema existant: retard/autre mappe sur impaye.
  return "impaye";
};

type ReportActionProps = {
  tenantUserId: string;
  ticketId: string;
  onReported?: () => void;
  triggerLabel?: string;
  subjectLabel?: string;
};

export function ReportAction({ tenantUserId, ticketId, onReported, triggerLabel = "Signaler", subjectLabel = "cette personne" }: ReportActionProps) {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [category, setCategory] = useState<ReportCategory>("bruit");
  const [severity, setSeverity] = useState<number>(3);
  const [description, setDescription] = useState("");

  const canReport = Boolean(user?.id) && user?.id !== tenantUserId;

  if (!canReport) {
    return null;
  }

  const resetForm = () => {
    setCategory("bruit");
    setSeverity(3);
    setDescription("");
  };

  const submitReport = async () => {
    if (!user) {
      toast.error("Session utilisateur introuvable.");
      return;
    }

    setSubmitting(true);

    const payload = {
      tenant_user_id: tenantUserId,
      reported_by_user_id: user.id,
      ticket_id: ticketId,
      category,
      description: description.trim() || null,
      issue_type: toIssueType(category),
      details: description.trim() || null,
      severity,
    };

    const { error } = await supabase.from("tenant_reports").insert(payload as never);

    if (error) {
      toast.error("Signalement impossible: " + error.message);
      setSubmitting(false);
      return;
    }

    toast.success("Signalement enregistre. Il apparait maintenant dans Mes signalements.");
    setSubmitting(false);
    setOpen(false);
    resetForm();
    onReported?.();
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" className="h-9 rounded-xl border-slate-200 bg-white text-slate-700 hover:bg-slate-50">
          <AlertTriangle className="mr-2 h-4 w-4 text-amber-500" />
          {triggerLabel}
        </Button>
      </DialogTrigger>
      <DialogContent className="border-slate-100 bg-white text-slate-900 shadow-xl sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Signaler {subjectLabel}</DialogTitle>
          <DialogDescription className="text-slate-500">
            Ce signalement sera visible dans le suivi BentoFix avec les etapes pris en compte puis resolu.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-1">
          <div className="space-y-2">
            <Label htmlFor="report-category">Catégorie</Label>
            <select
              id="report-category"
              value={category}
              onChange={(e) => setCategory(e.target.value as ReportCategory)}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900"
            >
              <option value="bruit">Bruit</option>
              <option value="degradation">Dégradation</option>
              <option value="retard">Retard</option>
              <option value="autre">Autre</option>
            </select>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label>Gravité</Label>
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700">
                {severity}/5
              </span>
            </div>
            <Slider
              min={1}
              max={5}
              step={1}
              value={[severity]}
              onValueChange={(values) => setSeverity(values[0] ?? 3)}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="report-description">Description</Label>
            <Textarea
              id="report-description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Décrivez précisément le problème observé..."
              className="min-h-[96px] border-slate-200 bg-white text-slate-900"
            />
          </div>
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={submitting}>
            Annuler
          </Button>
          <Button type="button" onClick={submitReport} disabled={submitting} className="bg-sky-600 text-white hover:bg-sky-700">
            {submitting ? "Envoi..." : "Valider le signalement"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
