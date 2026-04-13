import { useEffect, useMemo, useState } from "react";
import { MapPinned, Route, Navigation } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { supabase } from "@/integrations/supabase/client";

type TicketRoute = {
  id: string;
  title: string;
  scheduled_at: string | null;
  property_id: string | null;
};

type Props = {
  providerId: string;
};

function estimateFallbackMinutes(a: string, b: string) {
  const rough = Math.abs(a.length - b.length) + 18;
  return Math.max(10, Math.min(90, rough));
}

export default function LogisticsGeoPanel({ providerId }: Props) {
  const [homeAddress, setHomeAddress] = useState("");
  const [radiusKm, setRadiusKm] = useState(20);
  const [todayTickets, setTodayTickets] = useState<TicketRoute[]>([]);
  const [addressesByProperty, setAddressesByProperty] = useState<Record<string, string>>({});
  const [travelTimes, setTravelTimes] = useState<Record<string, string>>({});

  useEffect(() => {
    const load = async () => {
      const dayStart = new Date();
      dayStart.setHours(0, 0, 0, 0);
      const dayEnd = new Date();
      dayEnd.setHours(23, 59, 59, 999);

      const { data: tickets } = await supabase
        .from("tickets")
        .select("id,title,scheduled_at,property_id")
        .eq("provider_id", providerId)
        .gte("scheduled_at", dayStart.toISOString())
        .lte("scheduled_at", dayEnd.toISOString())
        .order("scheduled_at", { ascending: true });

      const nextTickets = (tickets ?? []) as TicketRoute[];
      setTodayTickets(nextTickets);

      const propertyIds = Array.from(new Set(nextTickets.map((t) => t.property_id).filter(Boolean))) as string[];
      if (propertyIds.length > 0) {
        const { data: properties } = await supabase.from("properties").select("id,address,title").in("id", propertyIds);
        const map: Record<string, string> = {};
        for (const p of (properties ?? []) as Array<{ id: string; address: string | null; title: string | null }>) {
          map[p.id] = p.address || p.title || "Adresse inconnue";
        }
        setAddressesByProperty(map);
      } else {
        setAddressesByProperty({});
      }
    };

    void load();
  }, [providerId]);

  const routePairs = useMemo(() => {
    const pairs: Array<{ from: string; to: string; key: string }> = [];
    for (let i = 0; i < todayTickets.length - 1; i += 1) {
      const from = addressesByProperty[todayTickets[i].property_id || ""];
      const to = addressesByProperty[todayTickets[i + 1].property_id || ""];
      if (from && to) {
        pairs.push({ from, to, key: `${todayTickets[i].id}-${todayTickets[i + 1].id}` });
      }
    }
    return pairs;
  }, [addressesByProperty, todayTickets]);

  const calculateTravel = async () => {
    const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined;
    const computed: Record<string, string> = {};

    for (const pair of routePairs) {
      if (!apiKey) {
        computed[pair.key] = `${estimateFallbackMinutes(pair.from, pair.to)} min (estime)`;
        continue;
      }

      try {
        const url = `https://maps.googleapis.com/maps/api/distancematrix/json?origins=${encodeURIComponent(pair.from)}&destinations=${encodeURIComponent(pair.to)}&mode=driving&language=fr&key=${apiKey}`;
        const response = await fetch(url);
        const payload = await response.json();
        const durationText = payload?.rows?.[0]?.elements?.[0]?.duration?.text as string | undefined;
        computed[pair.key] = durationText || `${estimateFallbackMinutes(pair.from, pair.to)} min (estime)`;
      } catch {
        computed[pair.key] = `${estimateFallbackMinutes(pair.from, pair.to)} min (estime)`;
      }
    }

    setTravelTimes(computed);
  };

  const mapQuery = useMemo(() => {
    const addresses = todayTickets
      .map((ticket) => addressesByProperty[ticket.property_id || ""])
      .filter(Boolean);

    if (addresses.length === 0) return "France";
    return [homeAddress || addresses[0], ...addresses].join(" | ");
  }, [addressesByProperty, homeAddress, todayTickets]);

  return (
    <Card className="rounded-3xl border border-slate-100 bg-white p-5 shadow-sm dark:border-slate-700 dark:bg-slate-900/70">
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="inline-flex items-center gap-1 rounded-full border border-cyan-200 bg-cyan-50 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide text-cyan-700">
            <MapPinned className="h-3.5 w-3.5" />
            Logistique & Geolocalisation
          </p>
          <h3 className="mt-2 text-base font-semibold text-slate-900 dark:text-slate-100">Interventions du jour + rayon d'intervention</h3>
        </div>
        <Badge className="border-cyan-200 bg-cyan-50 text-cyan-700">{todayTickets.length} missions</Badge>
      </div>

      <div className="mt-3 grid gap-2">
        <Input placeholder="Adresse du siege (origine)" value={homeAddress} onChange={(e) => setHomeAddress(e.target.value)} />
        <div>
          <label className="text-xs text-slate-500">Rayon d'intervention: {radiusKm} km</label>
          <input
            type="range"
            min={5}
            max={80}
            value={radiusKm}
            onChange={(e) => setRadiusKm(Number(e.target.value))}
            className="mt-1 w-full"
          />
        </div>
        <Button variant="outline" onClick={() => void calculateTravel()}>
          <Route className="mr-1.5 h-4 w-4" />
          Calculer les temps de trajet (Distance Matrix)
        </Button>
      </div>

      <div className="mt-3 h-52 overflow-hidden rounded-2xl border border-slate-200">
        <iframe
          title="Google Map interventions"
          className="h-full w-full"
          loading="lazy"
          referrerPolicy="no-referrer-when-downgrade"
          src={`https://maps.google.com/maps?q=${encodeURIComponent(mapQuery)}&z=11&output=embed`}
        />
      </div>

      <div className="mt-3 space-y-2">
        {todayTickets.map((ticket, idx) => {
          const address = addressesByProperty[ticket.property_id || ""] || "Adresse inconnue";
          const nextKey = idx < todayTickets.length - 1 ? `${ticket.id}-${todayTickets[idx + 1].id}` : null;
          return (
            <div key={ticket.id} className="rounded-xl border border-slate-100 bg-slate-50 px-3 py-2">
              <p className="text-sm font-semibold text-slate-900">{ticket.title}</p>
              <p className="text-xs text-slate-600">{address}</p>
              {nextKey ? <p className="mt-0.5 text-xs text-cyan-700">Trajet vers mission suivante: {travelTimes[nextKey] || "-"}</p> : null}
            </div>
          );
        })}
        {todayTickets.length === 0 ? <p className="text-sm text-slate-500">Aucune mission planifiee aujourd'hui.</p> : null}
      </div>

      <a
        className="mt-3 inline-flex items-center text-xs font-semibold text-cyan-700"
        href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(mapQuery)}`}
        target="_blank"
        rel="noreferrer"
      >
        <Navigation className="mr-1.5 h-3.5 w-3.5" />
        Ouvrir l'itineraire dans Google Maps
      </a>
    </Card>
  );
}
