import { useCallback, useEffect, useMemo, useState } from "react";
import { eachMonthOfInterval, format, parseISO, startOfMonth, subMonths } from "date-fns";
import { fr } from "date-fns/locale";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Activity, CalendarClock, Siren, Ticket } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { useAuth } from "@/lib/useAuth";
import { getStatusLabel } from "@/lib/ticketStatus";
import { toast } from "sonner";

type OwnerTicketLite = Pick<
	Database["public"]["Tables"]["tickets"]["Row"],
	"id" | "title" | "status" | "created_at" | "is_emergency" | "property_id"
>;

type PropertyLite = Pick<
	Database["public"]["Tables"]["properties"]["Row"],
	"id" | "title"
>;

type BookingLite = {
	id: string;
	property_id: string;
	owner_id: string;
};

type OwnerStatsPageProps = {
	publicRender?: boolean;
};

const PUBLIC_RENDER_OWNER_ID = "public-render-owner";

const PUBLIC_RENDER_PROPERTIES: PropertyLite[] = [
	{ id: "prop-render-1", title: "Appartement Rivoli" },
	{ id: "prop-render-2", title: "Loft Republique" },
	{ id: "prop-render-3", title: "Studio Montorgueil" },
];

const PUBLIC_RENDER_TICKETS: OwnerTicketLite[] = [
	{ id: "ticket-render-1", title: "Fuite sous evier", status: "ouvert", created_at: "2026-01-12T09:15:00.000Z", is_emergency: false, property_id: "prop-render-1" },
	{ id: "ticket-render-2", title: "Chauffage en panne", status: "en_cours", created_at: "2026-02-03T11:40:00.000Z", is_emergency: true, property_id: "prop-render-2" },
	{ id: "ticket-render-3", title: "Volet bloque", status: "resolu", created_at: "2026-02-25T15:05:00.000Z", is_emergency: false, property_id: "prop-render-1" },
	{ id: "ticket-render-4", title: "Controle electricite", status: "assigne", created_at: "2026-03-09T08:20:00.000Z", is_emergency: false, property_id: "prop-render-3" },
	{ id: "ticket-render-5", title: "Humidite salle de bain", status: "pending_quote", created_at: "2026-03-29T17:30:00.000Z", is_emergency: false, property_id: "prop-render-2" },
	{ id: "ticket-render-6", title: "Serrure entree", status: "completed", created_at: "2026-04-05T10:10:00.000Z", is_emergency: true, property_id: "prop-render-1" },
	{ id: "ticket-render-7", title: "Revision VMC", status: "waiting_validation", created_at: "2026-04-16T13:45:00.000Z", is_emergency: false, property_id: "prop-render-3" },
	{ id: "ticket-render-8", title: "Interphone defectueux", status: "reschedule_requested", created_at: "2026-05-07T09:00:00.000Z", is_emergency: false, property_id: "prop-render-2" },
	{ id: "ticket-render-9", title: "Fenetre cuisine", status: "resolu", created_at: "2026-05-26T14:25:00.000Z", is_emergency: false, property_id: "prop-render-3" },
	{ id: "ticket-render-10", title: "Degat des eaux palier", status: "en_cours", created_at: "2026-06-10T07:55:00.000Z", is_emergency: true, property_id: "prop-render-1" },
];

const PUBLIC_RENDER_BOOKINGS: BookingLite[] = [
	{ id: "booking-render-1", property_id: "prop-render-1", owner_id: PUBLIC_RENDER_OWNER_ID },
	{ id: "booking-render-2", property_id: "prop-render-2", owner_id: PUBLIC_RENDER_OWNER_ID },
];

function buildMonthlyTicketSeries(tickets: OwnerTicketLite[], startDate?: Date, endDate?: Date) {
	const intervalEnd = endDate ?? new Date();
	const intervalStart = startDate ?? subMonths(intervalEnd, 5);
	const safeStart = intervalStart <= intervalEnd ? intervalStart : intervalEnd;
	const safeEnd = intervalEnd >= intervalStart ? intervalEnd : intervalStart;
	const monthKeys = eachMonthOfInterval({
		start: startOfMonth(safeStart),
		end: startOfMonth(safeEnd),
	}).map((monthDate) => ({
		key: format(monthDate, "yyyy-MM"),
		label: format(monthDate, "MMM", { locale: fr }),
	}));

	return monthKeys.map((month) => ({
		label: month.label,
		total: tickets.filter((ticket) => format(parseISO(ticket.created_at), "yyyy-MM") === month.key).length,
	}));
}

export default function OwnerStatsPage({ publicRender = false }: OwnerStatsPageProps) {
	const { user } = useAuth();
	const [loading, setLoading] = useState(!publicRender);
	const [tickets, setTickets] = useState<OwnerTicketLite[]>([]);
	const [properties, setProperties] = useState<PropertyLite[]>([]);
	const [bookings, setBookings] = useState<BookingLite[]>([]);
	const [selectedPropertyId, setSelectedPropertyId] = useState("all");
	const [ticketDateFrom, setTicketDateFrom] = useState("");
	const [ticketDateTo, setTicketDateTo] = useState("");

	const loadData = useCallback(async () => {
		if (publicRender) {
			setTickets(PUBLIC_RENDER_TICKETS);
			setProperties(PUBLIC_RENDER_PROPERTIES);
			setBookings(PUBLIC_RENDER_BOOKINGS);
			setLoading(false);
			return;
		}

		if (!user?.id) {
			setLoading(false);
			return;
		}

		setLoading(true);

		const ticketRes = await supabase
			.from("tickets")
			.select("id, title, status, created_at, is_emergency, property_id")
			.eq("owner_id", user.id)
			.order("created_at", { ascending: false });

		const propertyRes = await supabase
			.from("properties")
			.select("id, title")
			.eq("owner_id", user.id)
			.order("created_at", { ascending: false });

		const bookingClient = supabase as unknown as {
			from: (table: string) => {
				select: (columns: string) => {
					eq: (column: string, value: string) => Promise<{ data: unknown[] | null; error: { message: string } | null }>;
				};
			};
		};
		const bookingRes = await bookingClient
			.from("bookings")
			.select("id, property_id, owner_id")
			.eq("owner_id", user.id);

		if (ticketRes.error) {
			toast.error("Impossible de charger les tickets: " + ticketRes.error.message);
		}
		if (propertyRes.error) {
			toast.error("Impossible de charger les biens: " + propertyRes.error.message);
		}
		if (bookingRes.error) {
			toast.error("Impossible de charger les reservations: " + bookingRes.error.message);
		}

		setTickets((ticketRes.data ?? []) as OwnerTicketLite[]);
		setProperties((propertyRes.data ?? []) as PropertyLite[]);
		setBookings(((bookingRes.data ?? []) as unknown[]) as BookingLite[]);
		setLoading(false);
	}, [publicRender, user?.id]);

	useEffect(() => {
		void loadData();
	}, [loadData]);

	const propertyById = useMemo(() => Object.fromEntries(properties.map((property) => [property.id, property])), [properties]);
	const parsedTicketDateRange = useMemo(() => {
		const startDate = ticketDateFrom ? new Date(`${ticketDateFrom}T00:00:00`) : undefined;
		const endDate = ticketDateTo ? new Date(`${ticketDateTo}T23:59:59.999`) : undefined;

		return {
			startDate,
			endDate,
			isInvalid: Boolean(startDate && endDate && startDate > endDate),
		};
	}, [ticketDateFrom, ticketDateTo]);
	const filteredTickets = useMemo(() => {
		if (parsedTicketDateRange.isInvalid) {
			return [];
		}

		return tickets.filter((ticket) => {
			if (selectedPropertyId !== "all" && ticket.property_id !== selectedPropertyId) {
				return false;
			}

			const createdAt = new Date(ticket.created_at);
			if (parsedTicketDateRange.startDate && createdAt < parsedTicketDateRange.startDate) {
				return false;
			}
			if (parsedTicketDateRange.endDate && createdAt > parsedTicketDateRange.endDate) {
				return false;
			}

			return true;
		});
	}, [parsedTicketDateRange.endDate, parsedTicketDateRange.isInvalid, parsedTicketDateRange.startDate, selectedPropertyId, tickets]);
	const filteredBookings = useMemo(() => {
		if (selectedPropertyId === "all") {
			return bookings;
		}

		return bookings.filter((booking) => booking.property_id === selectedPropertyId);
	}, [bookings, selectedPropertyId]);
	const scopedProperties = useMemo(() => {
		if (selectedPropertyId === "all") {
			return properties;
		}

		return properties.filter((property) => property.id === selectedPropertyId);
	}, [properties, selectedPropertyId]);
	const ticketStatusSeries = useMemo(() => {
		const statusCounts = new Map<string, number>();

		for (const ticket of filteredTickets) {
			const label = getStatusLabel(ticket.status || "ouvert");
			statusCounts.set(label, (statusCounts.get(label) ?? 0) + 1);
		}

		return Array.from(statusCounts.entries())
			.map(([label, total]) => ({ label, total }))
			.sort((left, right) => right.total - left.total);
	}, [filteredTickets]);
	const monthlyTicketSeries = useMemo(
		() => buildMonthlyTicketSeries(filteredTickets, parsedTicketDateRange.startDate, parsedTicketDateRange.endDate),
		[filteredTickets, parsedTicketDateRange.endDate, parsedTicketDateRange.startDate],
	);
	const stats = useMemo(() => {
		const activeStatuses = ["ouvert", "assigne", "en_cours", "waiting_validation", "pending_quote", "reschedule_requested"];

		return {
			properties: scopedProperties.length,
			occupied: new Set(filteredBookings.map((booking) => booking.property_id)).size,
			totalTickets: filteredTickets.length,
			activeTickets: filteredTickets.filter((ticket) => activeStatuses.includes(ticket.status || "")).length,
			resolvedTickets: filteredTickets.filter((ticket) => ["resolu", "completed"].includes(ticket.status || "")).length,
			urgentTickets: filteredTickets.filter((ticket) => ticket.is_emergency).length,
		};
	}, [filteredBookings, filteredTickets, scopedProperties.length]);

	if (loading) {
		return (
			<div className="p-4 md:p-8">
				<div className="h-40 animate-pulse rounded-3xl border border-border bg-muted/40" />
			</div>
		);
	}

	return (
		<section className="space-y-6 bg-background p-4 text-foreground md:p-8">
			<Card className="rounded-[2rem] border border-sky-200/50 bg-gradient-to-br from-sky-50 via-white to-emerald-50 p-6 text-slate-900 shadow-sm dark:border-sky-500/20 dark:from-[#0b1728] dark:via-[#0a1422] dark:to-[#0c1a18] dark:text-slate-100">
				<div className="grid gap-6 xl:grid-cols-[1.7fr_1fr] xl:items-start">
					<div>
						<div className="flex flex-wrap items-start justify-between gap-4">
							<div>
								<div className="inline-flex items-center gap-2 rounded-full border border-sky-200 bg-white/90 px-3 py-1 text-xs font-semibold uppercase tracking-[0.24em] text-sky-700 dark:border-sky-400/30 dark:bg-sky-500/10 dark:text-sky-200">
									<Activity className="h-3.5 w-3.5" />
									Stats proprietaire
								</div>
								{publicRender ? (
									<div className="mt-3 inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-white/90 px-3 py-1 text-xs font-semibold uppercase tracking-[0.2em] text-emerald-700 dark:border-emerald-400/30 dark:bg-emerald-500/10 dark:text-emerald-200">
										Rendu public partage
									</div>
								) : null}
								<h1 className="mt-4 text-3xl font-semibold">Vue d'exploitation du parc</h1>
								<p className="mt-2 max-w-2xl text-sm text-slate-600 dark:text-slate-300">
									Cette page suit les tickets, l'activite recente et le niveau d'occupation, sans melanger les revenus.
								</p>
							</div>

							<div className="rounded-[1.75rem] border border-sky-100 bg-white/90 px-5 py-4 shadow-sm dark:border-sky-500/20 dark:bg-slate-950/40">
								<div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.2em] text-sky-700">
									<Ticket className="h-4 w-4" />
									Tickets actifs
								</div>
								<p className="mt-3 text-4xl font-semibold">{stats.activeTickets}</p>
								<div className="mt-3 inline-flex items-center gap-2 rounded-full bg-amber-100 px-3 py-1 text-xs font-medium text-amber-800">
									<Siren className="h-3.5 w-3.5" />
									{stats.urgentTickets} urgence{stats.urgentTickets > 1 ? "s" : ""}
								</div>
							</div>
						</div>

						<div className="mt-6 grid gap-3 lg:grid-cols-[minmax(0,1.2fr)_repeat(2,minmax(0,1fr))_auto]">
							<div className="rounded-2xl border border-sky-100 bg-white/85 px-4 py-3 dark:border-sky-500/20 dark:bg-slate-950/40">
								<p className="text-xs uppercase tracking-[0.18em] text-sky-700">Bien</p>
								<Select value={selectedPropertyId} onValueChange={setSelectedPropertyId}>
									<SelectTrigger className="mt-2 border-sky-100 bg-white dark:border-sky-500/20 dark:bg-slate-950/60 dark:text-slate-100">
										<SelectValue placeholder="Tous les biens" />
									</SelectTrigger>
									<SelectContent>
										<SelectItem value="all">Tous les biens</SelectItem>
										{properties.map((property) => (
											<SelectItem key={property.id} value={property.id}>
												{property.title || "Bien sans titre"}
											</SelectItem>
										))}
									</SelectContent>
								</Select>
							</div>
							<div className="rounded-2xl border border-sky-100 bg-white/85 px-4 py-3 dark:border-sky-500/20 dark:bg-slate-950/40">
								<p className="text-xs uppercase tracking-[0.18em] text-sky-700">Tickets depuis</p>
								<Input type="date" value={ticketDateFrom} onChange={(event) => setTicketDateFrom(event.target.value)} className="mt-2 border-sky-100 bg-white dark:border-sky-500/20 dark:bg-slate-950/60 dark:text-slate-100" />
							</div>
							<div className="rounded-2xl border border-sky-100 bg-white/85 px-4 py-3 dark:border-sky-500/20 dark:bg-slate-950/40">
								<p className="text-xs uppercase tracking-[0.18em] text-sky-700">Tickets jusqu'au</p>
								<Input type="date" value={ticketDateTo} onChange={(event) => setTicketDateTo(event.target.value)} className="mt-2 border-sky-100 bg-white dark:border-sky-500/20 dark:bg-slate-950/60 dark:text-slate-100" />
							</div>
							<div className="rounded-2xl border border-border bg-card/90 px-4 py-3 lg:self-end">
								<Button
									type="button"
									variant="outline"
									onClick={() => {
										setSelectedPropertyId("all");
										setTicketDateFrom("");
										setTicketDateTo("");
									}}
									className="w-full rounded-xl"
								>
									Reinitialiser
								</Button>
							</div>
						</div>

						{parsedTicketDateRange.isInvalid ? (
							<p className="mt-3 text-sm text-rose-700">La date de fin doit etre posterieure a la date de debut.</p>
						) : null}

						<div className="mt-6 grid gap-3 md:grid-cols-4">
							<div className="rounded-2xl border border-sky-100 bg-white/80 px-4 py-3 dark:border-sky-500/20 dark:bg-slate-950/40">
								<p className="text-xs uppercase tracking-[0.18em] text-sky-700">Biens</p>
								<p className="mt-2 text-2xl font-semibold">{stats.properties}</p>
							</div>
							<div className="rounded-2xl border border-emerald-100 bg-white/80 px-4 py-3 dark:border-emerald-500/20 dark:bg-slate-950/40">
								<p className="text-xs uppercase tracking-[0.18em] text-emerald-700">Occupes</p>
								<p className="mt-2 text-2xl font-semibold">{stats.occupied}</p>
							</div>
							<div className="rounded-2xl border border-amber-100 bg-white/80 px-4 py-3 dark:border-amber-500/20 dark:bg-slate-950/40">
								<p className="text-xs uppercase tracking-[0.18em] text-amber-700">Total tickets</p>
								<p className="mt-2 text-2xl font-semibold">{stats.totalTickets}</p>
							</div>
							<div className="rounded-2xl border border-emerald-100 bg-white/80 px-4 py-3 dark:border-emerald-500/20 dark:bg-slate-950/40">
								<p className="text-xs uppercase tracking-[0.18em] text-emerald-700">Resolus</p>
								<p className="mt-2 text-2xl font-semibold">{stats.resolvedTickets}</p>
							</div>
						</div>
					</div>

					<div className="rounded-[1.75rem] border border-border bg-card/90 p-5 shadow-sm">
						<div className="flex items-center justify-between gap-3">
							<div>
								<p className="text-xs font-semibold uppercase tracking-[0.24em] text-slate-500">Synthese</p>
								<h2 className="mt-2 text-lg font-semibold text-slate-900">Charge d'exploitation</h2>
							</div>
							<CalendarClock className="h-5 w-5 text-slate-400" />
						</div>
						<div className="mt-5 grid gap-3">
							<div className="rounded-2xl bg-slate-50 px-4 py-3">
								<p className="text-xs uppercase tracking-[0.18em] text-slate-500">Taux d'occupation</p>
								<p className="mt-2 text-2xl font-semibold text-slate-900">
									{stats.properties === 0 ? "0%" : `${Math.round((stats.occupied / stats.properties) * 100)}%`}
								</p>
							</div>
							<div className="rounded-2xl bg-amber-50 px-4 py-3">
								<p className="text-xs uppercase tracking-[0.18em] text-amber-700">Tickets actifs</p>
								<p className="mt-2 text-2xl font-semibold text-amber-900">{stats.activeTickets}</p>
							</div>
							<div className="rounded-2xl bg-emerald-50 px-4 py-3">
								<p className="text-xs uppercase tracking-[0.18em] text-emerald-700">Tickets resolus</p>
								<p className="mt-2 text-2xl font-semibold text-emerald-900">{stats.resolvedTickets}</p>
							</div>
							<div className="rounded-2xl bg-rose-50 px-4 py-3">
								<p className="text-xs uppercase tracking-[0.18em] text-rose-700">Urgences</p>
								<p className="mt-2 text-2xl font-semibold text-rose-900">{stats.urgentTickets}</p>
							</div>
						</div>
					</div>
				</div>
			</Card>

			<div className="grid gap-4 xl:grid-cols-[1.5fr_1fr]">
				<Card className="rounded-[2rem] border border-border bg-card p-5 text-card-foreground shadow-sm">
					<div className="flex items-center justify-between gap-3">
						<div>
							<p className="text-xs font-semibold uppercase tracking-[0.24em] text-slate-500">Flux d'activite</p>
							<h2 className="mt-2 text-lg font-semibold text-slate-900">Evolution des tickets sur 6 mois</h2>
						</div>
						<Activity className="h-5 w-5 text-slate-400" />
					</div>
					<div className="mt-5 flex h-[340px] items-center justify-center p-8" style={{ minWidth: 0, minHeight: 0 }}>
						<ResponsiveContainer width="100%" height="100%" aspect={2}>
							<AreaChart data={monthlyTicketSeries}>
								<defs>
									<linearGradient id="ownerTicketArea" x1="0" y1="0" x2="0" y2="1">
										<stop offset="5%" stopColor="#6366f1" stopOpacity={0.5} />
										<stop offset="95%" stopColor="#6366f1" stopOpacity={0} />
									</linearGradient>
								</defs>
								<CartesianGrid vertical={false} stroke="#1e293b" strokeDasharray="3 3" />
								<XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fill: "#64748b", fontSize: 13 }} />
								<YAxis tickLine={false} axisLine={false} tick={{ fill: "#64748b", fontSize: 13 }} allowDecimals={false} />
								<Tooltip contentStyle={{ background: "rgba(15,23,42,0.9)", border: "1px solid #334155", borderRadius: 16, backdropFilter: "blur(8px)", color: "#fff" }} itemStyle={{ color: "#fff" }} labelStyle={{ color: "#a5b4fc" }} formatter={(value: number) => [`${value}`, "Tickets"]} />
								<Area type="monotone" dataKey="total" name="Tickets" stroke="#6366f1" fill="url(#ownerTicketArea)" strokeWidth={3} />
							</AreaChart>
						</ResponsiveContainer>
					</div>
					{/* Légende stylisée */}
					<div className="flex justify-center mt-2">
						<span className="inline-flex items-center gap-2 text-xs font-medium text-indigo-700 dark:text-indigo-300"><span className="inline-block h-3 w-3 rounded-full bg-indigo-500" /> Tickets</span>
					</div>
				</Card>

				<Card className="rounded-[2rem] border border-border bg-card p-5 text-card-foreground shadow-sm">
					<div className="flex items-center justify-between gap-3">
						<div>
							<p className="text-xs font-semibold uppercase tracking-[0.24em] text-slate-500">Statuts</p>
							<h2 className="mt-2 text-lg font-semibold text-slate-900">Repartition des interventions</h2>
						</div>
						<Ticket className="h-5 w-5 text-slate-400" />
					</div>
					<div className="mt-5 flex h-[340px] items-center justify-center p-8" style={{ minWidth: 0, minHeight: 0 }}>
						<ResponsiveContainer width="100%" height="100%" aspect={2}>
							<BarChart data={ticketStatusSeries} layout="vertical" margin={{ top: 8, right: 16, left: 16, bottom: 8 }}>
								<CartesianGrid horizontal={false} stroke="#1e293b" strokeDasharray="3 3" />
								<XAxis type="number" tickLine={false} axisLine={false} tick={{ fill: "#64748b", fontSize: 13 }} allowDecimals={false} />
								<YAxis dataKey="label" type="category" tickLine={false} axisLine={false} tick={{ fill: "#475569", fontSize: 14 }} width={140} />
								<Tooltip contentStyle={{ background: "rgba(15,23,42,0.9)", border: "1px solid #334155", borderRadius: 16, backdropFilter: "blur(8px)", color: "#fff" }} itemStyle={{ color: "#fff" }} labelStyle={{ color: "#a5b4fc" }} formatter={(value: number) => [`${value}`, "Tickets"]} />
								<Bar dataKey="total" radius={[0, 12, 12, 0]} fill="#6366f1" />
							</BarChart>
						</ResponsiveContainer>
					</div>
					{/* Légende stylisée */}
					<div className="flex justify-center mt-2">
						<span className="inline-flex items-center gap-2 text-xs font-medium text-indigo-700 dark:text-indigo-300"><span className="inline-block h-3 w-3 rounded-full bg-indigo-500" /> Tickets</span>
					</div>
				</Card>
			</div>

			<Card className="rounded-[2rem] border border-border bg-card p-5 text-card-foreground shadow-sm">
				<div className="flex flex-wrap items-center justify-between gap-3">
					<div>
						<p className="text-xs font-semibold uppercase tracking-[0.24em] text-slate-500">Recents</p>
						<h2 className="mt-2 text-lg font-semibold text-slate-900">Dernieres interventions remontees</h2>
					</div>
					<Badge variant="outline" className="rounded-full border-border bg-muted/40 text-muted-foreground">
						{filteredTickets.length} ticket{filteredTickets.length > 1 ? "s" : ""}
					</Badge>
				</div>

				<div className="mt-5 space-y-3">
					{filteredTickets.length === 0 ? (
						<p className="rounded-2xl border border-dashed border-border px-4 py-10 text-center text-sm text-muted-foreground">
							Aucun ticket d'exploitation ne correspond aux filtres actuels.
						</p>
					) : (
						filteredTickets.slice(0, 8).map((ticket) => (
							<div key={ticket.id} className="rounded-[1.5rem] border border-border bg-card/70 p-4">
								<div className="flex flex-wrap items-start justify-between gap-3">
									<div>
										<div className="flex flex-wrap items-center gap-2">
											<p className="text-sm font-semibold text-slate-900">{ticket.title}</p>
											<Badge variant="outline" className="rounded-full border-border bg-muted/40 text-muted-foreground">
												{getStatusLabel(ticket.status || "ouvert")}
											</Badge>
											{ticket.is_emergency ? (
												<Badge variant="outline" className="rounded-full border-rose-200 bg-rose-50 text-rose-700">
													Urgence
												</Badge>
											) : null}
										</div>
										<p className="mt-1 text-sm text-slate-600">
											{ticket.property_id ? propertyById[ticket.property_id]?.title || "Bien rattache" : "Sans bien rattache"}
										</p>
									</div>

									<p className="text-xs text-slate-500">
										{format(parseISO(ticket.created_at), "dd MMM yyyy", { locale: fr })}
									</p>
								</div>
							</div>
						))
					)}
				</div>
			</Card>
		</section>
	);
}
