import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useAuth } from "@/lib/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";

export default function EditPublicProviderProfile() {
  const { providerId } = useParams();
  const { user, profile, refreshProfile } = useAuth();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [businessName, setBusinessName] = useState("");
  const [jobCategory, setJobCategory] = useState("autre");
  const [bio, setBio] = useState("");
  const [skills, setSkills] = useState("");

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      try {
        // Only allow editing your own public profile
        if (!user || providerId !== user.id) {
          toast.error("Accès refusé: vous ne pouvez modifier que votre propre profil public.");
          navigate(providerId ? `/providers/${providerId}` : "/");
          return;
        }

        // Fetch the whole row (`*`) to avoid requesting specific non-existent columns
        // which cause REST 400 errors. Then detect which columns exist and map values.
        const probe = await supabase.from("profiles").select("*").or(`user_id.eq.${user.id},id.eq.${user.id}`).maybeSingle();

        if (probe.error) {
          console.warn("profile load error", probe.error);
          // fallback to auth-derived values
          setFirstName(profile?.full_name?.split(" ")[0] ?? "");
          setLastName("");
          setBusinessName(profile?.company_name ?? "");
          setJobCategory("autre");
          setBio(profile?.bio ?? "");
          setSkills((profile?.skills ?? []).join(", ") || "");
        } else if (probe.data) {
          const row: any = probe.data;
          // prefer explicit first/last when available, otherwise split full_name
          if (row.first_name !== undefined || row.last_name !== undefined) {
            setFirstName(row.first_name ?? "");
            setLastName(row.last_name ?? "");
          } else {
            const full = row.full_name ?? profile?.full_name ?? "";
            const parts = String(full).trim().split(/\s+/);
            setFirstName(parts.shift() ?? "");
            setLastName(parts.join(" ") ?? "");
          }

          setBusinessName(row.business_name ?? row.company_name ?? profile?.company_name ?? "");
          setJobCategory(row.job_category ?? "autre");
          setBio(row.bio ?? profile?.bio ?? "");
          setSkills((Array.isArray(row.skills) ? row.skills : (row.skills ? String(row.skills).split(",") : [])).map((s: any) => String(s).trim()).filter(Boolean).join(", ") || "");
        } else {
          // no row found
          setFirstName(profile?.full_name?.split(" ")[0] ?? "");
          setLastName("");
          setBusinessName(profile?.company_name ?? "");
          setJobCategory("autre");
          setBio(profile?.bio ?? "");
          setSkills((profile?.skills ?? []).join(", ") || "");
        }
      } catch (err) {
        console.error(err);
      } finally {
        setLoading(false);
      }
    };

    void load();
  }, [providerId, user, profile, navigate]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || providerId !== user.id) return;
    setSaving(true);

    try {
      const parsedSkills = skills.split(",").map((s) => s.trim()).filter(Boolean);

      // Probe available columns to avoid sending unknown columns to the REST API.
      const probe = await supabase.from("profiles").select("*").or(`user_id.eq.${user.id},id.eq.${user.id}`).maybeSingle();
      const availableCols = probe.data ? Object.keys(probe.data as Record<string, unknown>) : [];

      const payload: Record<string, unknown> = {};
      if (availableCols.includes("first_name")) payload.first_name = firstName || null;
      if (availableCols.includes("last_name")) payload.last_name = lastName || null;
      if (availableCols.includes("business_name") || availableCols.includes("company_name")) {
        // prefer business_name if present, otherwise company_name
        if (availableCols.includes("business_name")) payload.business_name = businessName || null;
        if (availableCols.includes("company_name")) payload.company_name = businessName || null;
      }
      if (availableCols.includes("job_category")) payload.job_category = jobCategory || null;
      if (availableCols.includes("bio")) payload.bio = bio || null;
      if (availableCols.includes("skills")) payload.skills = parsedSkills.length > 0 ? parsedSkills : null;
      // always try to set role_text when possible
      if (availableCols.includes("role_text")) payload.role_text = "provider";

      // If probe had no data (no row) we still attempt to update by inserting via update with or condition.
      const updateBy = async (column: "user_id" | "id") => {
        const q = supabase.from("profiles").update(payload);
        return column === "user_id" ? q.eq("user_id", user.id) : q.eq("id", user.id);
      };

      let updRes = await updateBy("user_id");
      if (updRes.error) {
        // try id fallback
        updRes = await updateBy("id");
        if (updRes.error) {
          // As a last resort, try legacy full_name/company_name update when columns differ
          const legacyPayload: Record<string, unknown> = {};
          if (!availableCols.length || availableCols.includes("full_name")) legacyPayload.full_name = `${firstName || ""}${firstName && lastName ? " " : ""}${lastName || ""}`.trim() || null;
          if (!availableCols.length || availableCols.includes("company_name")) legacyPayload.company_name = businessName || null;
          if (!availableCols.length || availableCols.includes("business_name")) legacyPayload.business_name = businessName || null;
          if (!availableCols.length || availableCols.includes("bio")) legacyPayload.bio = bio || null;
          if (!availableCols.length || availableCols.includes("skills")) legacyPayload.skills = parsedSkills.length > 0 ? parsedSkills : null;
          if (!availableCols.length || availableCols.includes("role_text")) legacyPayload.role_text = "provider";

          let legacyRes = await supabase.from("profiles").update(legacyPayload).or(`user_id.eq.${user.id},id.eq.${user.id}`);
          if (legacyRes.error) throw legacyRes.error;
        }
      }

      // also update auth metadata to reflect onboarding state minimally
      const { error: authErr } = await supabase.auth.updateUser({ data: { provider_onboarding_completed: true } });
      if (authErr) {
        console.warn("auth metadata not updated", authErr.message);
      }

      await refreshProfile();
      toast.success("Profil public mis à jour");
      navigate(`/providers/${user.id}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Erreur lors de la sauvegarde";
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <div className="p-4">Chargement...</div>;

  return (
    <div className="mx-auto max-w-3xl p-4 md:p-8">
      <h1 className="text-2xl font-bold">Modifier mon profil public</h1>
      <p className="mt-2 text-sm text-slate-600">Ces informations sont visibles publiquement sur votre fiche prestataire.</p>

      <form onSubmit={handleSave} className="mt-6 space-y-4">
        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <Label>Prénom</Label>
            <Input value={firstName} onChange={(e) => setFirstName(e.target.value)} required />
          </div>
          <div>
            <Label>Nom</Label>
            <Input value={lastName} onChange={(e) => setLastName(e.target.value)} required />
          </div>
        </div>

        <div>
          <Label>Nom d'entreprise</Label>
          <Input value={businessName} onChange={(e) => setBusinessName(e.target.value)} />
        </div>

        <div>
          <Label>Métier principal</Label>
          <select value={jobCategory} onChange={(e) => setJobCategory(e.target.value)} className="w-full rounded-lg border px-3 py-2">
            <option value="electricien">Électricien</option>
            <option value="plombier">Plombier</option>
            <option value="serrurier">Serrurier</option>
            <option value="chauffagiste">Chauffagiste</option>
            <option value="peintre">Peintre</option>
            <option value="autre">Autre</option>
          </select>
        </div>

        <div>
          <Label>Présentation</Label>
          <Textarea value={bio} onChange={(e) => setBio(e.target.value)} rows={4} />
        </div>

        <div>
          <Label>Compétences (séparées par des virgules)</Label>
          <Input value={skills} onChange={(e) => setSkills(e.target.value)} />
        </div>

        <div className="flex items-center gap-3">
          <Button type="submit" disabled={saving}>{saving ? "Enregistrement..." : "Enregistrer"}</Button>
          <Button variant="outline" onClick={() => navigate(-1)}>Annuler</Button>
        </div>
      </form>
    </div>
  );
}
