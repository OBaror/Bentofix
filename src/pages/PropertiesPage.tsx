import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/useAuth";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Building2, ImageIcon, MapPin, Pencil, Plus, Ruler, Trash2, Wallet } from "lucide-react";
import PropertyAddressInput from "@/components/properties/PropertyAddressInput";
import PropertyImageDropzone from "@/components/properties/PropertyImageDropzone";

type PropertyRow = {
  id: string;
  owner_id: string;
  title: string | null;
  address: string | null;
  formatted_address: string | null;
  city: string | null;
  country: string | null;
  zip_code: string | null;
  street: string | null;
  latitude: number | null;
  longitude: number | null;
  images: string[];
  surface: number | null;
  description: string | null;
  monthly_rent: number | null;
  deposit_amount: number | null;
  equipments: string[];
  units: number;
  occupied_units: number;
  created_at: string;
};

const PROPERTY_SELECT = [
  "id",
  "owner_id",
  "title",
  "address",
  "formatted_address",
  "city",
  "country",
  "zip_code",
  "street",
  "latitude",
  "longitude",
  "images",
  "surface",
  "description",
  "monthly_rent",
  "deposit_amount",
  "equipments",
  "units",
  "occupied_units",
  "created_at",
].join(", ");

const PROPERTY_SELECT_WITHOUT_COUNTRY = [
  "id",
  "owner_id",
  "title",
  "address",
  "formatted_address",
  "city",
  "zip_code",
  "street",
  "latitude",
  "longitude",
  "images",
  "surface",
  "description",
  "monthly_rent",
  "equipments",
  "units",
  "occupied_units",
  "created_at",
].join(", ");

const PROPERTY_SELECT_SAFE_LEGACY = [
  "id",
  "owner_id",
  "title",
  "address",
  "formatted_address",
  "city",
  "zip_code",
  "street",
  "latitude",
  "longitude",
  "images",
  "surface",
  "description",
  "monthly_rent",
  "equipments",
  "created_at",
].join(", ");

export default function PropertiesPage() {
  const { user, profile } = useAuth();
  const isAdmin = profile?.role_text === "admin" || profile?.role_text === "super_admin" || (profile?.role as unknown as string) === "admin";
  const canManageProperties = !isAdmin;

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [properties, setProperties] = useState<PropertyRow[]>([]);
  const [hasCountryColumn, setHasCountryColumn] = useState(true);
  const [hasUnitsColumns, setHasUnitsColumns] = useState(true);
  const [hasDepositColumn, setHasDepositColumn] = useState(true);
  const [editingPropertyId, setEditingPropertyId] = useState<string | null>(null);
  const [propertyToDelete, setPropertyToDelete] = useState<PropertyRow | null>(null);
  const [deletingPropertyId, setDeletingPropertyId] = useState<string | null>(null);

  const [title, setTitle] = useState("");
  const [formattedAddress, setFormattedAddress] = useState("");
  const [street, setStreet] = useState("");
  const [city, setCity] = useState("");
  const [country, setCountry] = useState("");
  const [zipCode, setZipCode] = useState("");
  const [latitude, setLatitude] = useState<number | null>(null);
  const [longitude, setLongitude] = useState<number | null>(null);
  const [surface, setSurface] = useState<number | "">("");
  const [monthlyRent, setMonthlyRent] = useState<number | "">("");
  const [depositAmount, setDepositAmount] = useState<number | "">("");
  const [description, setDescription] = useState("");
  const [equipmentsText, setEquipmentsText] = useState("");
  const [images, setImages] = useState<string[]>([]);
  const [units, setUnits] = useState<number>(1);
  const [addressValidated, setAddressValidated] = useState(false);
  const [lastResolvedAddress, setLastResolvedAddress] = useState("");

  const canCreate = useMemo(() => {
    return (
      title.trim().length > 0
      && formattedAddress.trim().length > 0
      && addressValidated
      && Number.isFinite(latitude)
      && Number.isFinite(longitude)
      && city.trim().length > 0
      && zipCode.trim().length > 0
    );
  }, [addressValidated, city, formattedAddress, latitude, longitude, title, zipCode]);

  const fetchProperties = async () => {
    if (!user?.id) return;

    setLoading(true);
    const { data, error } = await (supabase as any)
      .from("properties")
      .select(PROPERTY_SELECT)
      .eq("owner_id", user.id)
      .order("created_at", { ascending: false });

    const errorMessage = error?.message ?? "";
    const hasMissingCountry = errorMessage.includes("column properties.country does not exist");
    const hasMissingUnits =
      errorMessage.includes("column properties.units does not exist")
      || errorMessage.includes("column properties.occupied_units does not exist");
    const hasMissingDeposit = errorMessage.includes("column properties.deposit_amount does not exist");

    if (hasMissingCountry || hasMissingUnits || hasMissingDeposit) {
      const fallbackSelect = hasMissingUnits || hasMissingDeposit
        ? PROPERTY_SELECT_SAFE_LEGACY
        : PROPERTY_SELECT_WITHOUT_COUNTRY;

      const fallback = await (supabase as any)
        .from("properties")
        .select(fallbackSelect)
        .eq("owner_id", user.id)
        .order("created_at", { ascending: false });

      if (fallback.error) {
        toast.error("Impossible de charger les biens: " + fallback.error.message);
        setProperties([]);
        setLoading(false);
        return;
      }

      if (hasMissingCountry) setHasCountryColumn(false);
      if (hasMissingUnits) setHasUnitsColumns(false);
      if (hasMissingDeposit) setHasDepositColumn(false);

      const fallbackRows = (fallback.data ?? []).map((row: any) => ({
        ...row,
        country: row.country ?? null,
        images: row.images ?? [],
        equipments: row.equipments ?? [],
        deposit_amount: row.deposit_amount ?? null,
        units: row.units ?? 1,
        occupied_units: row.occupied_units ?? 0,
      }));

      setProperties(fallbackRows as PropertyRow[]);
      setLoading(false);
      return;
    }

    if (error) {
      toast.error("Impossible de charger les biens: " + error.message);
      setProperties([]);
      setLoading(false);
      return;
    }

    setHasCountryColumn(true);
    setHasUnitsColumns(true);
    setHasDepositColumn(true);

    const rows = ((data ?? []) as PropertyRow[]).map((row) => ({
      ...row,
      images: row.images ?? [],
      equipments: row.equipments ?? [],
      deposit_amount: row.deposit_amount ?? null,
      units: row.units ?? 1,
      occupied_units: row.occupied_units ?? 0,
    }));

    setProperties(rows);
    setLoading(false);
  };

  useEffect(() => {
    void fetchProperties();
  }, [user?.id]);

  const resetForm = () => {
    setTitle("");
    setFormattedAddress("");
    setStreet("");
    setCity("");
    setCountry("");
    setZipCode("");
    setLatitude(null);
    setLongitude(null);
    setSurface("");
    setMonthlyRent("");
    setDepositAmount("");
    setDescription("");
    setEquipmentsText("");
    setImages([]);
    setUnits(1);
    setAddressValidated(false);
    setLastResolvedAddress("");
    setEditingPropertyId(null);
  };

  const handleDialogChange = (open: boolean) => {
    setIsDialogOpen(open);
    if (!open) {
      resetForm();
    }
  };

  const openEditDialog = (property: PropertyRow) => {
    setEditingPropertyId(property.id);
    setTitle(property.title ?? "");
    setFormattedAddress(property.formatted_address ?? property.address ?? "");
    setStreet(property.street ?? "");
    setCity(property.city ?? "");
    setCountry(property.country ?? "");
    setZipCode(property.zip_code ?? "");
    setLatitude(property.latitude ?? null);
    setLongitude(property.longitude ?? null);
    setSurface(property.surface ?? "");
    setMonthlyRent(property.monthly_rent ?? "");
    setDepositAmount(property.deposit_amount ?? "");
    setDescription(property.description ?? "");
    setEquipmentsText((property.equipments ?? []).join(", "));
    setImages(property.images ?? []);
    setUnits(property.units ?? 1);
    setAddressValidated(Boolean((property.formatted_address ?? property.address)?.trim() && property.latitude != null && property.longitude != null && property.city?.trim() && property.zip_code?.trim()));
    setLastResolvedAddress(property.formatted_address ?? property.address ?? "");
    setIsDialogOpen(true);
  };

  const handleAddressChange = (value: string) => {
    setFormattedAddress(value);

    if (value.trim() !== lastResolvedAddress.trim()) {
      setAddressValidated(false);
      setStreet("");
      setCity("");
      setCountry("");
      setZipCode("");
      setLatitude(null);
      setLongitude(null);
    }
  };

  const handleSaveProperty = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!user?.id || !canCreate) return;

    if (!addressValidated || !Number.isFinite(latitude) || !Number.isFinite(longitude)) {
      toast.error("Selectionnez une adresse existante depuis Google Places avant de publier le bien.");
      return;
    }

    setSaving(true);

    const equipments = equipmentsText
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);

    const payload = {
      title: title.trim(),
      address: formattedAddress.trim(),
      formatted_address: formattedAddress.trim(),
      street: street.trim() || null,
      city: city.trim() || null,
      zip_code: zipCode.trim() || null,
      latitude,
      longitude,
      surface: surface === "" ? null : Number(surface),
      monthly_rent: monthlyRent === "" ? null : Number(monthlyRent),
      description: description.trim() || null,
      equipments,
      images,
    } as Record<string, unknown>;

    if (hasCountryColumn) {
      payload.country = country.trim() || null;
    }

    if (hasDepositColumn) {
      payload.deposit_amount = depositAmount === "" ? null : Number(depositAmount);
    }

    if (hasUnitsColumns) {
      payload.units = units;
    }

    const { data, error } = editingPropertyId
      ? await (supabase as any)
          .from("properties")
          .update(payload)
          .eq("id", editingPropertyId)
          .eq("owner_id", user.id)
          .select("id")
          .maybeSingle()
      : await (supabase as any)
          .from("properties")
          .insert({ owner_id: user.id, ...payload })
          .select("id")
          .single();

    if (error) {
      toast.error(`Impossible de ${editingPropertyId ? "modifier" : "creer"} le bien: ` + error.message);
      setSaving(false);
      return;
    }

    if (!data || !(data as { id?: string }).id) {
      toast.error("Le bien semble non enregistre. Reessayez et verifiez votre connexion.");
      setSaving(false);
      return;
    }

    if (!editingPropertyId) {
      window.dispatchEvent(new CustomEvent("owner-program-updated", { detail: { count: 1 } }));
      localStorage.setItem("bentofix_selected_role", "proprietaire");
    }

    toast.success(editingPropertyId ? "Bien mis a jour" : "Bien publie sur la marketplace");
    setSaving(false);
    setIsDialogOpen(false);
    resetForm();
    await fetchProperties();
  };

  const handleDeleteProperty = async () => {
    if (!user?.id || !propertyToDelete?.id) return;

    setDeletingPropertyId(propertyToDelete.id);

    const { error } = await (supabase as any)
      .from("properties")
      .delete()
      .eq("id", propertyToDelete.id)
      .eq("owner_id", user.id);

    if (error) {
      toast.error("Impossible de supprimer le bien: " + error.message);
      setDeletingPropertyId(null);
      return;
    }

    toast.success("Bien supprime");
    setPropertyToDelete(null);
    setDeletingPropertyId(null);
    await fetchProperties();
  };

  return (
    <section className="space-y-6 bg-background p-4 text-foreground md:p-8">
      <Card className="overflow-hidden rounded-3xl border border-indigo-200/50 bg-[radial-gradient(130%_130%_at_8%_10%,#ffffff_0%,#f8faff_44%,#e8edff_76%,#d8e2ff_100%)] p-6 shadow-sm dark:border-indigo-500/20 dark:bg-[radial-gradient(130%_130%_at_8%_10%,#111d38_0%,#0b1322_48%,#09111a_100%)]">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.26em] text-indigo-700">Property Studio</p>
            <h1 className="mt-2 text-3xl font-semibold text-slate-900 dark:text-slate-100">Creation et diffusion de vos biens</h1>
            <p className="mt-2 max-w-2xl text-sm text-slate-600 dark:text-slate-300">
              Adresse intelligente, media optimises et publication immediate sur la marketplace locataire.
            </p>
          </div>

          {canManageProperties && (
            <Dialog open={isDialogOpen} onOpenChange={handleDialogChange}>
              <DialogTrigger asChild>
                <Button onClick={resetForm} className="rounded-2xl border border-indigo-300/50 bg-[linear-gradient(135deg,#4f5ff5_0%,#5f54ff_52%,#7367ff_100%)] text-white shadow-[0_10px_25px_-12px_rgba(79,95,245,0.85)] transition-all hover:scale-[1.02] hover:brightness-110">
                  <Plus className="mr-1.5 h-4 w-4" />
                  Nouveau bien
                </Button>
              </DialogTrigger>
              <DialogContent className="max-h-[88vh] overflow-y-auto sm:max-w-3xl">
                <DialogHeader>
                  <DialogTitle>{editingPropertyId ? "Modifier le bien" : "Publier un bien"}</DialogTitle>
                  <DialogDescription>
                    Chaque annonce sera visible dans la grille locataire avec photo principale, prix, ville et disponibilite.
                  </DialogDescription>
                </DialogHeader>

                <form onSubmit={handleSaveProperty} className="space-y-5">
                  <div className="grid gap-4 md:grid-cols-2">
                    <div className="space-y-2 md:col-span-2">
                      <Label htmlFor="property-title">Nom du bien</Label>
                      <Input
                        id="property-title"
                        value={title}
                        onChange={(e) => setTitle(e.target.value)}
                        placeholder="Loft Canal Saint-Martin"
                        required
                      />
                    </div>

                    <div className="space-y-2 md:col-span-2">
                      <Label>Adresse (Google Places)</Label>
                      <PropertyAddressInput
                        value={formattedAddress}
                        onChange={handleAddressChange}
                        onResolved={(payload) => {
                          setFormattedAddress(payload.formattedAddress);
                          setStreet(payload.street);
                          setCity(payload.city);
                          setCountry(payload.country);
                          setZipCode(payload.zipCode);
                          setLatitude(payload.latitude);
                          setLongitude(payload.longitude);
                          setAddressValidated(true);
                          setLastResolvedAddress(payload.formattedAddress);
                        }}
                      />
                      <p className={`text-xs ${addressValidated ? "text-emerald-700" : "text-amber-700"}`}>
                        {addressValidated
                          ? "Adresse verifiee via Google Places."
                          : "Choisissez une suggestion Google Places pour verrouiller une adresse reelle."}
                      </p>
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="property-street">Rue</Label>
                      <Input id="property-street" value={street} readOnly placeholder="16 Rue du Faubourg" className="bg-muted/40" />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="property-city">Ville</Label>
                      <Input id="property-city" value={city} readOnly placeholder="Paris" className="bg-muted/40" />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="property-country">Pays</Label>
                      <Input id="property-country" value={country} readOnly placeholder="France" className="bg-muted/40" />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="property-zip">Code postal</Label>
                      <Input id="property-zip" value={zipCode} readOnly placeholder="75010" className="bg-muted/40" />
                    </div>
                    <div className="space-y-2">
                      <Label>Coordonnees GPS</Label>
                      <Input value={`${latitude ?? "-"}, ${longitude ?? "-"}`} readOnly />
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="property-surface">Surface (m2)</Label>
                      <Input
                        id="property-surface"
                        type="number"
                        min={1}
                        value={surface}
                        onChange={(e) => setSurface(e.target.value ? Number(e.target.value) : "")}
                        placeholder="63"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="property-rent">Prix mensuel (EUR)</Label>
                      <Input
                        id="property-rent"
                        type="number"
                        min={0}
                        value={monthlyRent}
                        onChange={(e) => setMonthlyRent(e.target.value ? Number(e.target.value) : "")}
                        placeholder="1450"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="property-deposit">Caution (EUR)</Label>
                      <Input
                        id="property-deposit"
                        type="number"
                        min={0}
                        value={depositAmount}
                        onChange={(e) => setDepositAmount(e.target.value ? Number(e.target.value) : "")}
                        placeholder="1450"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="property-units">Nombre d'unites</Label>
                      <Input
                        id="property-units"
                        type="number"
                        min={1}
                        value={units}
                        onChange={(e) => setUnits(Number(e.target.value) || 1)}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="property-equipments">Equipements (separes par virgule)</Label>
                      <Input
                        id="property-equipments"
                        value={equipmentsText}
                        onChange={(e) => setEquipmentsText(e.target.value)}
                        placeholder="Ascenseur, Fibre, Parking"
                      />
                    </div>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="property-description">Description</Label>
                    <Textarea
                      id="property-description"
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      rows={4}
                      placeholder="Appartement traversant, lumineux, proche metro..."
                    />
                  </div>

                  <div className="space-y-2">
                    <Label>Photos (drag & drop)</Label>
                    <PropertyImageDropzone ownerId={user?.id ?? ""} value={images} onChange={setImages} />
                  </div>

                  <DialogFooter>
                    <Button type="submit" disabled={!canCreate || saving} className="w-full rounded-xl">
                      {saving ? (editingPropertyId ? "Mise a jour..." : "Publication...") : (editingPropertyId ? "Enregistrer les modifications" : "Publier le bien")}
                    </Button>
                  </DialogFooter>
                </form>
              </DialogContent>
            </Dialog>
          )}
        </div>
      </Card>

      {loading ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {[1, 2, 3].map((item) => (
            <div key={item} className="h-56 animate-pulse rounded-3xl bg-muted" />
          ))}
        </div>
      ) : properties.length === 0 ? (
        <Card className="rounded-3xl border border-dashed border-border bg-card p-10 text-center text-muted-foreground">
          <p>Aucun bien publie pour le moment.</p>
          {canManageProperties ? (
            <p className="mt-2 text-xs text-slate-400">Ajoutez votre premier bien pour activer le programme proprietaire.</p>
          ) : null}
        </Card>
      ) : (
        <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
          {properties.map((property) => {
            const cover = property.images?.[0] || "";
            const occupied = property.occupied_units ?? 0;
            const total = property.units ?? 1;
            const available = occupied < total;

            return (
              <Card key={property.id} className="overflow-hidden rounded-3xl border border-border bg-card text-card-foreground shadow-sm">
                <div className="relative h-44 w-full bg-muted">
                  {cover ? (
                    <img src={cover} alt={property.title ?? "Bien"} className="h-full w-full object-cover" />
                  ) : (
                    <div className="flex h-full items-center justify-center text-slate-400">
                      <ImageIcon className="h-8 w-8" />
                    </div>
                  )}
                  <Badge className={`absolute right-3 top-3 rounded-full ${available ? "bg-emerald-100 text-emerald-700" : "bg-rose-100 text-rose-700"}`}>
                    {available ? "Disponible" : "Complet"}
                  </Badge>
                </div>

                <div className="space-y-2 p-4">
                  <h2 className="text-base font-semibold text-foreground">{property.title || "Bien sans titre"}</h2>
                  <p className="flex items-center gap-1.5 text-xs text-slate-500">
                    <MapPin className="h-3.5 w-3.5" />
                    {property.city || property.formatted_address || property.address || "Adresse non renseignee"}
                  </p>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                    <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-1">
                      <Wallet className="h-3.5 w-3.5" />
                      {property.monthly_rent ? `${Number(property.monthly_rent).toFixed(0)} EUR/mois` : "Prix sur demande"}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-1">
                      <Wallet className="h-3.5 w-3.5" />
                      {property.deposit_amount ? `${Number(property.deposit_amount).toFixed(0)} EUR caution` : "Caution n/a"}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-1">
                      <Ruler className="h-3.5 w-3.5" />
                      {property.surface ? `${property.surface} m2` : "Surface n/a"}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-1">
                      <Building2 className="h-3.5 w-3.5" />
                      {occupied}/{total} occupes
                    </span>
                  </div>
                  <Button type="button" variant="outline" className="mt-3 w-full rounded-2xl" onClick={() => openEditDialog(property)}>
                    <Pencil className="mr-2 h-4 w-4" />
                    Modifier ce bien
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    className="w-full rounded-2xl border-rose-200 text-rose-700 hover:bg-rose-50 hover:text-rose-800"
                    onClick={() => setPropertyToDelete(property)}
                  >
                    <Trash2 className="mr-2 h-4 w-4" />
                    Supprimer ce bien
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <AlertDialog open={Boolean(propertyToDelete)} onOpenChange={(open) => { if (!open) setPropertyToDelete(null); }}>
        <AlertDialogContent className="rounded-2xl border-border bg-card text-card-foreground">
          <AlertDialogHeader>
            <AlertDialogTitle>Supprimer ce bien ?</AlertDialogTitle>
            <AlertDialogDescription>
              Cette action est irreversible. Le bien {propertyToDelete?.title ? `"${propertyToDelete.title}"` : "selectionne"} sera retire de la marketplace.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={Boolean(deletingPropertyId)}>Annuler</AlertDialogCancel>
            <AlertDialogAction
              className="bg-rose-600 text-white hover:bg-rose-700"
              disabled={Boolean(deletingPropertyId)}
              onClick={() => void handleDeleteProperty()}
            >
              {deletingPropertyId ? "Suppression..." : "Oui, supprimer"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
